import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

async function load(entry) {
  const dir = await mkdtemp(path.join(tmpdir(), "presenton-fontwarn-"));
  const outputFile = path.join(dir, "bundle.mjs");
  await build({
    entryPoints: [path.resolve(entry)],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  return import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
}

test("aviso de uma fonte cita o nome, o link e oferece o PDF", async () => {
  const { buildFontWarning } = await load("utils/fontWarning.ts");
  const warning = buildFontWarning([
    { family: "Inter", install_url: "https://fonts.google.com/specimen/Inter" },
  ]);
  assert.match(warning.description, /instale a fonte Inter/);
  assert.match(warning.description, /PDF/);
  assert.equal(warning.installUrl, "https://fonts.google.com/specimen/Inter");
});

test("aviso de várias fontes lista todas e usa o primeiro link", async () => {
  const { buildFontWarning } = await load("utils/fontWarning.ts");
  const warning = buildFontWarning([
    { family: "Inter", install_url: null },
    { family: "Lato", install_url: "https://fonts.google.com/specimen/Lato" },
    { family: "Manrope", install_url: "https://fonts.google.com/specimen/Manrope" },
  ]);
  assert.match(warning.description, /Inter, Lato e Manrope/);
  assert.equal(warning.installUrl, "https://fonts.google.com/specimen/Lato");
});

test("fetchMissingFonts devolve as faltantes, descarta link fora do Google Fonts e nunca lança", async () => {
  const { fetchMissingFonts } = await load("lib/pptx-font-report.ts");
  const ok = async () =>
    new Response(
      JSON.stringify({
        missing: [
          { family: "Inter", install_url: "https://fonts.google.com/specimen/Inter" },
          { family: "Ruim", install_url: "https://evil.example/x" },
          { nope: 1 },
        ],
      }),
      { status: 200 },
    );
  const missing = await fetchMissingFonts({ path: "/a.pptx", cookieHeader: "c=1", fetchImpl: ok });
  assert.deepEqual(missing, [
    { family: "Inter", install_url: "https://fonts.google.com/specimen/Inter" },
    { family: "Ruim", install_url: null },
  ]);
  const refused = async () => new Response("{}", { status: 403 });
  assert.deepEqual(await fetchMissingFonts({ path: "/a.pptx", cookieHeader: "c=1", fetchImpl: refused }), []);
  const boom = async () => {
    throw new Error("ECONNREFUSED");
  };
  assert.deepEqual(await fetchMissingFonts({ path: "/a.pptx", cookieHeader: "c=1", fetchImpl: boom }), []);
});
