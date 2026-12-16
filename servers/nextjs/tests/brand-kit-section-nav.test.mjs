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
const empty = { name: "", primary: "#0078D4", headingFont: null, bodyFont: null, footerText: "", closingMessage: "", closingContact: "", voice: "", company: "" };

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
  const full = mod.brandSectionProgress({ ...empty, name: "Acme", headingFont: { name: "Inter" }, closingContact: "oi@acme.com", voice: "direto" }, true);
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

test("brand kit page header follows the templates page title pattern", async () => {
  const brand = await readFile(`${dir}/page.tsx`, "utf8");
  const templates = await readFile("app/(presentation-generator)/(dashboard)/templates/components/TemplatePanel.tsx", "utf8");
  const bar = 'sticky top-0 right-0 z-50 border-b border-[#EDEEEF] bg-white/80 px-4 py-5 backdrop-blur sm:px-6';
  const title = 'font-syne text-2xl font-semibold tracking-[-0.6px] text-[#101828]';
  const subtitle = 'mt-1 font-manrope text-sm text-[#667085]';

  for (const source of [templates, brand]) {
    assert.ok(source.includes(bar), "sticky header bar");
    assert.ok(source.includes(title), "page title style");
    assert.ok(source.includes(subtitle), "page subtitle style");
  }
  assert.ok(!brand.includes("<Palette"), "no icon beside the title");
});

test("a closed section opens by itself when one of its fields has an error", () => {
  assert.deepEqual([...mod.sectionsWithIssues({})], []);
  assert.deepEqual([...mod.sectionsWithIssues({ primary: "x", tagline: "y", footerText: "z", textContrast: "aviso" })].sort(), ["conteudo", "identidade", "slides"]);
  assert.deepEqual([...mod.sectionsWithIssues({ primary: undefined })], []);
  assert.deepEqual(mod.DEFAULT_OPEN_SECTIONS, ["identidade"]);
});

test("form is dirty only when it differs from the saved kit or a logo is waiting", () => {
  assert.equal(mod.isBrandFormDirty({ a: 1 }, { a: 1 }, false), false);
  assert.equal(mod.isBrandFormDirty({ a: 2 }, { a: 1 }, false), true);
  assert.equal(mod.isBrandFormDirty({ a: 1 }, { a: 1 }, true), true);
});

test("page has collapsible sections, an unsaved-changes notice and a compact import card", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  for (const id of ["identidade", "tipografia", "slides", "conteudo"]) {
    assert.match(page, new RegExp(`aria-controls="${id}-body"`));
    assert.match(page, new RegExp(`id="${id}-body" hidden=\\{!sectionOpen\\("${id}"\\)\\}`));
  }
  assert.match(page, /onClick=\{\(\) => openSection\(section\.id\)\}/);
  assert.match(page, /addEventListener\("beforeunload"/);
  assert.match(page, /data-testid="brand-save-state"/);
  assert.match(page, /Alterações não salvas/);
  assert.match(page, /data-testid="brand-import-collapsed"/);
  assert.match(page, /importOpen \?\? \(!kit \|\| Boolean\(suggestion\)\)/);
  assert.match(page, /max-w-\[1480px\]/);
});

test("sections scroll clear of the sticky title bar and section menu", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  for (const id of ["identidade", "tipografia", "slides", "conteudo"]) {
    assert.match(page, new RegExp(`<section id="${id}" className="scroll-mt-40 `));
  }
});

test("section menu and slide preview stick below the sticky title bar, not under it", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  assert.match(page, /data-testid="brand-section-nav"\s+className="sticky top-\[117px\] z-20 [^"]*sm:top-\[97px\]/);
  assert.match(page, /lg:sticky lg:top-\[9\.5rem\]/);
});
