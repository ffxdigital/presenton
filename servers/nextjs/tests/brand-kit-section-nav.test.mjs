import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/(dashboard)/marca";
let mod;
let temporaryDirectory;
const empty = { name: "", primary: "#0078D4", headingFont: null, bodyFont: null, footerText: "", closingSlide: false, voice: "", company: "" };

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-brand-nav-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/sectionProgress.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  mod = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("section progress marks only filled sections", () => {
  assert.deepEqual(mod.brandSectionProgress(empty, false), { identidade: false, tipografia: false, slides: false, conteudo: false });
  assert.equal(mod.brandSectionProgress({ ...empty, name: "Acme" }, false).identidade, false);
  const full = mod.brandSectionProgress({ ...empty, name: "Acme", headingFont: { name: "Inter" }, closingSlide: true, voice: "direto" }, true);
  assert.deepEqual(full, { identidade: true, tipografia: true, slides: true, conteudo: true });
  assert.equal(mod.brandProgressLabel(full), "4 de 4 seções prontas");
});

test("page links each section from a sticky nav", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  assert.match(page, /data-testid="brand-section-nav"/);
  for (const id of ["identidade", "tipografia", "slides", "conteudo"]) {
    assert.match(page, new RegExp(`<section id="${id}"`));
  }
});

test("mobile preview starts collapsed behind a toggle", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  assert.match(page, /useState\(false\);[\s\S]*data-testid="brand-preview-toggle"/);
  assert.match(page, /data-testid="brand-preview-toggle"[\s\S]*lg:hidden/);
  assert.match(page, /id="brand-preview-panel" className=\{`\$\{previewOpen \? "mt-3 block" : "hidden"\} lg:mt-0 lg:block`\}/);
});
