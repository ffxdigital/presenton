import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let lib;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-export-title-"));
  const entryFile = path.join(temporaryDirectory, "entry.ts");
  const outputFile = path.join(temporaryDirectory, "bundle.mjs");
  await writeFile(
    entryFile,
    `export { stripAccents } from ${JSON.stringify(path.resolve("lib/export-file-title.ts"))};`,
  );
  await build({
    entryPoints: [entryFile],
    outfile: outputFile,
    bundle: true,
    format: "esm",
    platform: "node",
    logLevel: "silent",
    tsconfig: path.resolve("tsconfig.json"),
  });
  lib = await import(pathToFileURL(outputFile).href);
});

test.after(async () => {
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

test("stripAccents remove acentos em vez de apagar a letra", () => {
  assert.equal(lib.stripAccents("História da Coca-Cola"), "Historia da Coca-Cola");
  assert.equal(lib.stripAccents("Ação e Coração"), "Acao e Coracao");
  assert.equal(lib.stripAccents("Éramos Três"), "Eramos Tres");
});

test("stripAccents tolera vazio e preserva o resto do texto", () => {
  assert.equal(lib.stripAccents(null), "");
  assert.equal(lib.stripAccents(undefined), "");
  assert.equal(lib.stripAccents("Plano 2026 - Q&A"), "Plano 2026 - Q&A");
});
