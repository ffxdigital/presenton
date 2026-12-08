import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let mod;
let dir;

const MOMENTUM = {
  primary: "#213ebb",
  graph_0: "#4f68c4",
  graph_1: "#213ebb",
  graph_2: "#2745bf",
  graph_3: "#7d92d8",
  graph_4: "#d1daf1",
  graph_5: "#1a3db3",
  graph_6: "#1e43c6",
  graph_7: "#dde3f5",
  graph_8: "#2e3545",
  graph_9: "#f6f5f4",
};

function kitTheme(primary = "#0b5fa5", extra = {}) {
  const colors = { primary, background: "#ffffff", card: "#f0f0f0", stroke: "#dbdbdb",
    primary_text: "#ffffff", background_text: "#000000" };
  for (let i = 0; i < 10; i += 1) colors[`graph_${i}`] = primary;
  return {
    name: "Kit",
    source: "brand_kit",
    data: { colors, fonts: {} },
    template_colors: MOMENTUM,
    ...extra,
  };
}

test.before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-brand-recolor-"));
  const outputFile = path.join(dir, "bundle.mjs");
  await build({
    entryPoints: [path.resolve("lib/brand-recolor.ts")],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  mod = await import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

function hueOf(hex) {
  const v = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

test("só tema do kit com paleta do template gera regra de troca", () => {
  assert.equal(mod.buildBrandRecolor(null), null);
  assert.equal(mod.buildBrandRecolor({ source: "template", data: { colors: MOMENTUM } }), null);
  const semPaleta = kitTheme();
  delete semPaleta.template_colors;
  assert.equal(mod.buildBrandRecolor(semPaleta), null, "deck antigo, sem paleta do template");
  assert.notEqual(mod.buildBrandRecolor(kitTheme()), null);
});

test("cor da paleta do template vira a do kit", () => {
  const recolor = mod.buildBrandRecolor(kitTheme());
  assert.equal(mod.recolorHex("#213EBB", recolor), "#0b5fa5");
  assert.equal(mod.recolorHex("#4f68c4", recolor), "#0b5fa5");
});

test("azul fora da paleta, mas da mesma família, segue o matiz do kit", () => {
  const recolor = mod.buildBrandRecolor(kitTheme());
  // 0037C2 é a cor das barras do gráfico do Momentum (fora da paleta do template).
  const result = mod.recolorHex("#0037c2", recolor);
  assert.notEqual(result, "#0037c2");
  assert.ok(Math.abs(hueOf(result) - hueOf("#0b5fa5")) <= 3, `matiz de ${result}`);
});

test("neutros e cores de outra família não mudam", () => {
  const recolor = mod.buildBrandRecolor(kitTheme());
  for (const hex of ["#000000", "#ffffff", "#2e3545", "#f6f7fc", "#d50e1e", "#65d50e"]) {
    assert.equal(mod.recolorHex(hex, recolor), hex);
  }
});

test("kit igual ao template não troca nada", () => {
  const same = kitTheme("#213ebb");
  same.data.colors = { ...same.data.colors, ...MOMENTUM };
  assert.equal(mod.buildBrandRecolor(same), null);
});

test("recolorUi troca em profundidade, preserva alfa e URLs e não altera o original", () => {
  const recolor = mod.buildBrandRecolor(kitTheme());
  const ui = {
    elements: [
      { font: { color: "#000000" }, fill: { color: "#213ebb" } },
      { chart: { colors: ["#0037c2", "#2e3545"], bg: "linear-gradient(#213ebb, #0037c2cc)" } },
      { src: "https://example.com/a.png#213ebb", n: 3, ok: true, none: null },
    ],
  };
  const copy = JSON.parse(JSON.stringify(ui));
  const out = mod.recolorUi(ui, recolor);
  assert.deepEqual(ui, copy, "original intacto");
  assert.equal(out.elements[0].font.color, "#000000");
  assert.equal(out.elements[0].fill.color, "#0b5fa5");
  assert.equal(out.elements[1].chart.colors[1], "#2e3545");
  assert.notEqual(out.elements[1].chart.colors[0], "#0037c2");
  assert.match(out.elements[1].chart.bg, /^linear-gradient\(#0b5fa5, #[0-9a-f]{6}cc\)$/);
  assert.equal(out.elements[2].src, "https://example.com/a.png#213ebb");
  assert.equal(out.elements[2].n, 3);
  assert.equal(out.elements[2].none, null);
});

test("no Momentum real, nenhuma cor da família azul sobra com o valor original", async () => {
  const template = JSON.parse(
    await readFile(path.resolve("../../templates/momentum/template.json"), "utf8"),
  );
  const recolor = mod.buildBrandRecolor(kitTheme("#c2410c", { template_colors: template.theme.colors }));
  assert.notEqual(recolor, null);
  const before = JSON.stringify(template.layouts);
  const after = JSON.stringify(mod.recolorUi(template.layouts, recolor));
  const chromatic = (text) =>
    [...new Set(text.match(/#[0-9a-fA-F]{6}/g) ?? [])].map((h) => h.toLowerCase());
  const blues = chromatic(before).filter((hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    return Math.max(r, g, b) - Math.min(r, g, b) > 30 && Math.abs(hueOf(hex) - hueOf("#213ebb")) <= 28;
  });
  assert.ok(blues.length >= 3, "o Momentum tem vários azuis fora da paleta");
  const remaining = chromatic(after);
  for (const blue of blues) {
    assert.ok(!remaining.includes(blue), `${blue} ainda aparece depois de recolorir`);
  }
  // Os neutros dominantes do layout seguem iguais.
  assert.ok(remaining.includes("#000000") && remaining.includes("#ffffff"));
});

test("editor, exportação e prévia ligam o kit à renderização dos slides", async () => {
  const read = (file) => readFile(path.resolve(file), "utf8");
  const preview = await read("app/(presentation-generator)/components/TemplateV2HtmlSlidePreview.tsx");
  assert.match(preview, /useBrandRecolor\(\)/);
  assert.match(preview, /recolorLayout\(ui, brandRecolor\)/);
  // O editor de slides (Konva) é outro caminho de renderização: precisa da mesma troca.
  const konvaEntry = await read("app/(presentation-generator)/components/V1ContentRender.tsx");
  assert.match(konvaEntry, /useBrandRecolor\(\)/);
  assert.match(konvaEntry, /recolorLayout\(templateV2Layout, brandRecolor\)/);
  const editor = await read("app/(presentation-generator)/presentation/components/PresentationPage.tsx");
  assert.ok((editor.match(/<BrandRecolorProvider theme=\{presentationData\?\.theme\}>/g) ?? []).length >= 2,
    "editor e modo apresentação");
  const pdfMaker = await read("app/(export)/pdf-maker/PdfMakerPage.tsx");
  assert.match(pdfMaker, /<BrandRecolorProvider theme=\{presentationData\?\.theme\}>/);
});

test("recolorLayout troca o layout uma única vez e não repete em layout já marcado", () => {
  const recolor = mod.buildBrandRecolor(kitTheme());
  const layout = { components: [{ chart: { colors: ["#2444B8"] } }] };
  const first = mod.recolorLayout(layout, recolor);
  assert.notEqual(first.components[0].chart.colors[0].toLowerCase(), "#2444b8");
  assert.equal(first[mod.RECOLORED_MARK], true);
  assert.equal(layout[mod.RECOLORED_MARK], undefined, "o original não muda");
  assert.equal(mod.recolorLayout(first, recolor), first, "já recolorido: mesmo objeto");
  assert.equal(mod.recolorLayout(layout, null), layout, "sem kit: mesmo objeto");
});

test("o tema normalizado do store ainda recolore (a paleta do template atravessa o normalizador)", async () => {
  const out = path.join(dir, "theme-bundle.mjs");
  await build({
    entryPoints: [path.resolve("lib/template-theme.ts")],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  const themeMod = await import(`${pathToFileURL(out).href}?cache=${Date.now()}`);

  // O store guarda `normalizeTemplateTheme(theme)`: sem `source` nem `template_colors`.
  const stored = themeMod.normalizeTemplateTheme(kitTheme());
  assert.equal(stored.source, undefined);
  assert.equal(stored.template_colors, undefined);
  const recolor = mod.buildBrandRecolor(stored);
  assert.notEqual(recolor, null, "tema normalizado do kit precisa gerar a regra");
  assert.equal(mod.recolorHex("#213EBB", recolor), "#0b5fa5");
  assert.equal(mod.recolorHex("#0037C2", recolor).toLowerCase() !== "#0037c2", true);

  // Tema comum de template não carrega paleta e não recolore.
  const plain = themeMod.normalizeTemplateTheme({ ...kitTheme(), source: "template" });
  assert.equal(plain.brandTemplateColors, undefined);
  assert.equal(mod.buildBrandRecolor(plain), null);
});
