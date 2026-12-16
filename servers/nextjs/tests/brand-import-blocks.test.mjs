// IA-1C: importação do Kit de marca em dois blocos (site e apresentação), cada um
// funcionando sozinho; quando usados juntos, o segundo soma ao primeiro com as
// regras do C1 e nunca apaga o que a pessoa editou à mão. Linha de status do A5.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let lib;
let temporaryDirectory;
const pagePath = path.resolve("app/(presentation-generator)/(dashboard)/marca/page.tsx");

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-brand-import-"));
  const entryFile = path.join(temporaryDirectory, "entry.ts");
  const outputFile = path.join(temporaryDirectory, "bundle.mjs");
  await writeFile(entryFile, `export * from ${JSON.stringify(path.resolve("lib/brand-kit.ts"))};`);
  await build({
    entryPoints: [entryFile],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  lib = await import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

const form = (overrides = {}) => ({ ...lib.EMPTY_BRAND_FORM, ...overrides });
const logo = (id) => ({ format: "png", data_base64: Buffer.from(id).toString("base64"), variant: "light", source_url: id });

const site = () => ({
  source_url: "https://rainhadoppt.com.br/",
  name: "Rainha do PPT",
  colors: { primary: "#0078D4", background: "#FBFCFD", text: "#0E1116", card: "#FFFFFF", stroke: "#E3E6EB" },
  graph: ["#0078D4", "#0064B0", "#D3423D", "#FDBE4A"],
  brand_colors: ["#0078D4", "#D3423D", "#FDBE4A"],
  heading_font: { name: "Sora", url: "/sora.ttf" },
  body_font: { name: "Manrope", url: "/manrope.ttf" },
  unmatched_fonts: [],
  font_substitutions: [],
  footer_text: "rainhadoppt.com.br",
  closing_contact: "contato@rainhadoppt.com.br",
  logo: logo("site"),
  stylesheets_read: 3,
});

const deck = (overrides = {}) => ({
  source_url: "institucional.pptx",
  name: "Institucional 2026",
  colors: { primary: "#C8102E", background: "#FFFFFF", text: "#111111", card: "#F4F4F4", stroke: "#DDDDDD" },
  graph: ["#C8102E", "#0A7C59", "#E06C7E", "#7A0A1C"],
  brand_colors: ["#C8102E", "#0A7C59"],
  heading_font: null,
  body_font: { name: "Calibri", url: "" },
  unmatched_fonts: [],
  font_substitutions: [],
  logo: logo("deck"),
  stylesheets_read: 0,
  ...overrides,
});

test("each source works alone and never fills the footer", () => {
  const onlySite = lib.combineBrandImports({ site: site() });
  assert.equal(onlySite.name, "Rainha do PPT");
  assert.equal(onlySite.colors.primary, "#0078D4");
  assert.equal(onlySite.footer_text, null);
  const onlyDeck = lib.combineBrandImports({ pptx: deck() });
  assert.equal(onlyDeck.colors.primary, "#C8102E");
  assert.equal(onlyDeck.logo.source_url, "deck");
  assert.equal(lib.combineBrandImports({}), null);
  const applied = lib.applyBrandImport(form(), onlySite);
  assert.equal(applied.footerText, "");
});

test("site and deck together follow the C1 rules", () => {
  const both = lib.combineBrandImports({ site: site(), pptx: deck() });
  // Nome do site; logo do site.
  assert.equal(both.name, "Rainha do PPT");
  assert.equal(both.logo.source_url, "site");
  // Cores: a apresentação é a base; as do site que não estão nela entram como destaque.
  assert.equal(both.colors.primary, "#C8102E");
  assert.equal(both.colors.background, "#FFFFFF");
  assert.deepEqual(both.graph.slice(0, 5), ["#c8102e", "#0a7c59", "#0078d4", "#d3423d", "#fdbe4a"]);
  assert.equal(both.graph.length, 6);
  // Tema com 6 destaques próprios: ficam só eles (no máximo 6 cores, como no backend).
  const fullDeck = lib.combineBrandImports({
    site: site(),
    pptx: deck({ brand_colors: ["#C8102E", "#0A7C59", "#6A1B9A", "#EF6C00", "#00838F", "#558B2F"] }),
  });
  assert.deepEqual(fullDeck.graph, ["#c8102e", "#0a7c59", "#6a1b9a", "#ef6c00", "#00838f", "#558b2f"]);
  // Fontes: própria (Sora/Manrope do site) ganha da genérica (Calibri da apresentação).
  assert.equal(both.heading_font.name, "Sora");
  assert.equal(both.body_font.name, "Manrope");
  // Rodapé nunca.
  assert.equal(both.footer_text, null);
});

test("deck without logo or brand colors falls back to the site", () => {
  const both = lib.combineBrandImports({ site: site(), pptx: deck({ logo: null, colors: {}, graph: [], brand_colors: [] }) });
  assert.equal(both.logo.source_url, "site");
  assert.equal(both.colors.primary, "#0078D4");
  const noSiteLogo = lib.combineBrandImports({ site: { ...site(), logo: null }, pptx: deck() });
  assert.equal(noSiteLogo.logo.source_url, "deck");
});

test("two brand fonts that differ: the deck wins", () => {
  const both = lib.combineBrandImports({
    site: site(),
    pptx: deck({ heading_font: { name: "Montserrat", url: "/m.ttf" }, body_font: { name: "Lora", url: "/l.ttf" } }),
  });
  assert.equal(both.heading_font.name, "Montserrat");
  assert.equal(both.body_font.name, "Lora");
  assert.ok(lib.isGenericBrandFont("Aptos") && lib.isGenericBrandFont("times new roman"));
  assert.equal(lib.isGenericBrandFont("Sora"), false);
});

test("second import adds to the first and keeps what the person edited by hand", () => {
  // 1º import: só o site.
  let current = lib.applyBrandImport(form(), lib.combineBrandImports({ site: site() }));
  assert.equal(current.name, "Rainha do PPT");
  assert.equal(current.primary, "#0078d4");
  // A pessoa troca o nome e a cor de fundo à mão.
  current = { ...current, name: "Minha Rainha", background: "#fefefe" };
  const edited = new Set(["name", "background"]);
  // 2º import: a apresentação, somada ao site.
  const next = lib.applyBrandImport(current, lib.combineBrandImports({ site: site(), pptx: deck() }), edited);
  assert.equal(next.name, "Minha Rainha");
  assert.equal(next.background, "#fefefe");
  assert.equal(next.primary, "#c8102e");
  assert.equal(next.headingFont.name, "Sora");
  assert.equal(next.bodyFont.name, "Manrope");
  // Nome digitado (sem import) também fica: só entra o encontrado quando o campo está vazio.
  assert.equal(lib.applyBrandImport(form({ name: "Acme" }), site()).name, "Acme");
});

test("status line texts are the A5 ones, for the site and the deck", () => {
  assert.equal(lib.brandImportStatusText("idle", "site"), null);
  assert.equal(lib.brandImportStatusText("reading", "pptx"), "Estou lendo o que a sua empresa já tem…");
  assert.equal(
    lib.brandImportStatusText("done", "pptx"),
    "Pronto! Preenchi o seu kit com o que encontrei. Confira e edite o que quiser.",
  );
  assert.equal(
    lib.brandImportStatusText("error", "site"),
    "Não consegui ler esse site. Tente outro endereço ou preencha abaixo.",
  );
  assert.match(lib.brandImportStatusText("error", "pptx"), /apresentação/);
});

test("page shows two stacked blocks, auto-reads the deck and has no confirmation card", async () => {
  const page = await readFile(pagePath, "utf8");
  const at = (text) => {
    const index = page.indexOf(text);
    assert.ok(index > 0, text);
    return index;
  };
  assert.ok(at("Importar da sua empresa") < at('data-testid="brand-import-site"'));
  assert.ok(at('data-testid="brand-import-site"') < at('data-testid="brand-import-deck"'));
  // Um embaixo do outro: sem a grade de duas colunas dos cartões antigos.
  const card = page.slice(at('data-testid="brand-import-card"'), at('id="cores"'));
  assert.doesNotMatch(card, /sm:grid-cols-2/);
  // Bloco do site: campo e botão Importar. Bloco da apresentação: anexar já lê.
  assert.match(card, /aria-label="Endereço do site"/);
  assert.match(card, />\s*Importar\s*</);
  assert.match(card, /onChange=\{\(event\) => importDeck\(event\.target\.files\?\.\[0\]\)\}/);
  assert.equal((card.match(/<Button/g) ?? []).length, 2);
  // Linha de status nos dois blocos; nada de cartão de confirmação.
  assert.match(card, /statusLine\("site"\)/);
  assert.match(card, /statusLine\("pptx"\)/);
  for (const gone of ["Encontrei isto na sua empresa", "Usar no meu kit", "Descartar", "Você revisa antes de usar", "Lemos só as cores"]) {
    assert.doesNotMatch(page, new RegExp(gone), gone);
  }
  // Soma dos dois e respeito ao que foi editado à mão.
  assert.match(page, /combineBrandImports\(next\)/);
  assert.match(page, /applyBrandImport\(current, combined, handEdited\.current\)/);
  assert.match(page, /scrollIntoView\(\{ behavior: "smooth"/);
});
