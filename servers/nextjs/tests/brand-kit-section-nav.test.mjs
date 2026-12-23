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

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-brand-nav-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/sectionProgress.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  mod = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("IA-1C A3: sem atalhos no topo nem contador de seções prontas", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  const progress = await readFile(`${dir}/sectionProgress.ts`, "utf8");
  assert.doesNotMatch(page, /brand-section-nav/);
  assert.doesNotMatch(page, /seções prontas|brandProgressLabel|brandSectionProgress/);
  assert.doesNotMatch(progress, /brandSectionProgress|brandProgressLabel|BRAND_SECTIONS/);
  for (const label of ["Identidade", "Tipografia", "Rodapé", "Conteúdo"]) assert.ok(page.includes(label), label);
});

test("as quatro seções ficam uma abaixo da outra, e dentro de Identidade a ordem é nome, importação, cores, logo, interruptor", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  for (const id of ["identidade", "tipografia", "rodape", "conteudo"]) {
    assert.match(page, new RegExp(`<section id="${id}"`));
  }
  const order = ['id="brand-name"', 'data-testid="brand-import-deck"', 'data-testid="brand-import-site"', 'data-testid="brand-manual"', '<Card id="cores"', 'testId="brand-logo-main"', "Usar nas novas apresentações"].map((marker) => page.indexOf(marker));
  assert.ok(order.every((index) => index > 0), "falta um bloco");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "ordem dos blocos de Identidade");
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
  const title = 'font-display text-2xl font-bold tracking-[-0.02em] text-[#0E1116]';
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
  assert.deepEqual([...mod.sectionsWithIssues({ primary: "x", tagline: "y", footerText: "z", textContrast: "aviso" })].sort(), ["conteudo", "identidade", "rodape"]);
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
  for (const id of ["identidade", "tipografia", "rodape", "conteudo"]) {
    assert.match(page, new RegExp(`aria-controls="${id}-body"`));
    assert.match(page, new RegExp(`id="${id}-body" hidden=\\{!sectionOpen\\("${id}"\\)\\}`));
  }
  assert.match(page, /addEventListener\("beforeunload"/);
  assert.match(page, /data-testid="brand-save-state"/);
  assert.match(page, /Alterações não salvas/);
  assert.match(page, /data-testid="brand-import-collapsed"/);
  assert.match(page, /importOpen \?\? \(!kit \|\| importStatus !== "idle"\)/);
  assert.match(page, /max-w-\[1480px\]/);
});

test("sections scroll clear of the sticky title bar and section menu", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  for (const id of ["identidade", "tipografia", "rodape", "conteudo"]) {
    assert.match(page, new RegExp(`<section id="${id}" className="scroll-mt-40 `));
  }
});

test("a prévia dos slides fica presa abaixo da barra do título, não por baixo dela", async () => {
  const page = await readFile(`${dir}/page.tsx`, "utf8");
  assert.match(page, /lg:sticky lg:top-\[9\.5rem\]/);
});
