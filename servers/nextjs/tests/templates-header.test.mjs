import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/(dashboard)/templates";
let copy;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-templates-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/templateLibraryCopy.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  copy = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("subtitle counts templates per tab", () => {
  assert.equal(copy.templateLibrarySubtitle("default", 12), "12 templates prontos para começar em segundos.");
  assert.equal(copy.templateLibrarySubtitle("default", 1), "1 template pronto para começar em segundos.");
  assert.equal(copy.templateLibrarySubtitle("custom", 2), "2 templates seus, prontos para usar.");
  assert.match(copy.templateLibrarySubtitle("custom", 0), /\.pptx/);
  assert.match(copy.templateLibrarySubtitle("default", 0), /Escolha um estilo/);
});

test("header uses solid blue CTA and drops the redundant line", async () => {
  const panel = await readFile(`${dir}/components/TemplatePanel.tsx`, "utf8");
  assert.match(panel, /data-testid="new-template-cta"[\s\S]*bg-\[#0078D4\]/);
  assert.doesNotMatch(panel, /#FDE4C2/);
  assert.doesNotMatch(panel, /Escolha um template ou/);
  assert.match(panel, /<h1 data-testid="templates-title"/);
});

test("template cards read clearly and put the brand first", async () => {
  const outfile = path.join(temporaryDirectory, "card.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/templateCardInfo.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const info = await import(pathToFileURL(outfile).href);
  assert.equal(info.templateDisplayName("Rainha do PPT - Comercial"), "Comercial");
  assert.equal(info.templateDisplayName("Civic"), "Civic");
  assert.equal(info.templateUseCase("Vendas, tom claro. Indicado para: Apresentação de vendas, proposta comercial."), "Apresentação de vendas, proposta comercial");
  assert.equal(info.templateUseCase("Bold layouts."), "Bold layouts");
  assert.equal(info.templateLayoutsLabel(1), "1 layout");
  assert.equal(info.templateLayoutsLabel(29), "29 layouts");
  const ordered = info.brandFirst([{ id: "civic" }, { id: "rainha-b" }, { id: "dynamic" }, { id: "rainha-a" }]);
  assert.deepEqual(ordered.map((item) => item.id), ["rainha-b", "rainha-a", "civic", "dynamic"]);

  const card = await readFile(`${dir}/components/TemplateLibraryUi.tsx`, "utf8");
  assert.match(card, /templateUseCase\(template\.description\)/);
  assert.match(card, /data-testid="brand-template-badge"/);
  assert.doesNotMatch(card, /toLocaleDateString/);
  const panel = await readFile(`${dir}/components/TemplatePanel.tsx`, "utf8");
  assert.match(panel, /tab === "default" \? brandFirst\(sorted\)/);
});
