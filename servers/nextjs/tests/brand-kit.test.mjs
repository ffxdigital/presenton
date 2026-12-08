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
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-brand-kit-"));
  const entryFile = path.join(temporaryDirectory, "entry.ts");
  const outputFile = path.join(temporaryDirectory, "bundle.mjs");
  await writeFile(
    entryFile,
    [
      `export * from ${JSON.stringify(path.resolve("lib/brand-kit.ts"))};`,
      `export { pickPresentationTheme, DEFAULT_TEMPLATE_THEME, contrastRatio, normalizeTemplateTheme } from ${JSON.stringify(path.resolve("lib/template-theme.ts"))};`,
      `export { default as presentationReducer, setPresentationData } from ${JSON.stringify(path.resolve("store/slices/presentationGeneration.ts"))};`,
    ].join("\n"),
  );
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

test("normalizeHexInput accepts 3 and 6 digits with or without # and rejects the rest", () => {
  assert.equal(lib.normalizeHexInput("#0A5"), "#00aa55");
  assert.equal(lib.normalizeHexInput("00AA55"), "#00aa55");
  assert.equal(lib.normalizeHexInput("  #112233 "), "#112233");
  for (const bad of ["", "red", "#12", "#GGGGGG", "#1234567", "url(x)"]) {
    assert.equal(lib.normalizeHexInput(bad), null, bad);
  }
});

test("validateBrandForm blocks invalid colors and oversized text, mirroring the backend", () => {
  assert.deepEqual(lib.validateBrandForm(form()), {});
  const issues = lib.validateBrandForm(
    form({ primary: "azul", background: "x", text: "y", name: "n".repeat(81), voice: "v".repeat(2001) }),
  );
  for (const key of ["primary", "background", "text", "name", "voice"]) assert.ok(issues[key], key);
  assert.equal(lib.hasBlockingIssues(issues), true);
});

test("low text contrast is a warning, not a blocking error", () => {
  const issues = lib.validateBrandForm(form({ background: "#ffffff", text: "#eeeeee" }));
  assert.ok(issues.textContrast);
  assert.equal(lib.hasBlockingIssues(issues), false);
  assert.equal(lib.validateBrandForm(form({ background: "#ffffff", text: "#222222" })).textContrast, undefined);
});

test("toBrandKitPayload sends normalized colors and omits empty optional fields", () => {
  assert.deepEqual(lib.toBrandKitPayload(form({ name: "  Acme ", primary: "#0A5" })), {
    name: "Acme",
    enabled: true,
    colors: { primary: "#00aa55" },
  });
  const full = lib.toBrandKitPayload(
    form({
      primary: "#0a5",
      background: "FFF",
      text: "#111",
      bodyFont: { name: "Acme Sans", url: "/f.woff2" },
      voice: "  Tom direto.  ",
      enabled: false,
    }),
  );
  assert.deepEqual(full, {
    name: "",
    enabled: false,
    colors: { primary: "#00aa55", background: "#ffffff", text: "#111111" },
    body_font: { name: "Acme Sans", url: "/f.woff2" },
    voice: "Tom direto.",
  });
});

test("brandFormFromKit restores what the API returned", () => {
  const restored = lib.brandFormFromKit({
    name: "Acme",
    enabled: false,
    colors: { primary: "#00AA55", text: "#111111" },
    body_font: { name: "Acme Sans", url: "/f.woff2" },
    voice: null,
  });
  assert.deepEqual(restored, {
    name: "Acme",
    enabled: false,
    primary: "#00AA55",
    background: "",
    text: "#111111",
    bodyFont: { name: "Acme Sans", url: "/f.woff2" },
    voice: "",
  });
});

test("preview theme keeps readable text and falls back when colors are empty or invalid", () => {
  const dark = lib.buildPreviewTheme(form({ primary: "#ff6600", background: "#101010" }));
  assert.equal(dark.background_text, "#ffffff");
  assert.ok(lib.contrastRatio(dark.primary_text, dark.primary) >= 4.5);
  assert.equal(dark.graph_0, "#ff6600");

  const repaired = lib.buildPreviewTheme(form({ background: "#ffffff", text: "#eeeeee" }));
  assert.equal(repaired.background_text, "#000000");
  const kept = lib.buildPreviewTheme(form({ background: "#ffffff", text: "#222222" }));
  assert.equal(kept.background_text, "#222222");

  const broken = lib.buildPreviewTheme(form({ primary: "nope", background: "nope" }));
  assert.equal(broken.primary, lib.DEFAULT_TEMPLATE_THEME.primary);
  assert.equal(broken.background, "#ffffff");
});

test("preview theme only carries a font that has a URL", () => {
  assert.equal(lib.buildPreviewTheme(form({ bodyFont: { name: "Georgia", url: "" } })).fonts, undefined);
  assert.deepEqual(
    lib.buildPreviewTheme(form({ bodyFont: { name: "Acme", url: "/a.woff2" } })).fonts,
    { textFont: { name: "Acme", url: "/a.woff2" } },
  );
});

test("pickLogoForBackground chooses by luminance and falls back to the other logo", () => {
  const both = { forLight: "/for-light.png", forDark: "/for-dark.png" };
  assert.equal(lib.pickLogoForBackground("#ffffff", both), "/for-light.png");
  assert.equal(lib.pickLogoForBackground("#101010", both), "/for-dark.png");
  assert.equal(lib.pickLogoForBackground("#ffffff", { forLight: null, forDark: "/for-dark.png" }), "/for-dark.png");
  assert.equal(lib.pickLogoForBackground("#101010", { forLight: "/for-light.png", forDark: null }), "/for-light.png");
  assert.equal(lib.pickLogoForBackground("#ffffff", { forLight: null, forDark: null }), null);
});

test("pickPresentationTheme lets a brand kit theme beat the template theme, and only that", () => {
  const colors = (primary) => ({
    primary,
    background: "#ffffff",
    card: "#eeeeee",
    stroke: "#dddddd",
    primary_text: "#ffffff",
    background_text: "#000000",
  });
  const template = { ...lib.DEFAULT_TEMPLATE_THEME, primary: "#111111" };
  const brand = { source: "brand_kit", data: { colors: colors("#00aa55") } };
  const fromTemplateSource = { source: "template", data: { colors: colors("#aa0000") } };

  assert.equal(lib.pickPresentationTheme({ storedTheme: brand, templateTheme: template }).primary, "#00aa55");
  assert.equal(lib.pickPresentationTheme({ storedTheme: fromTemplateSource, templateTheme: template }).primary, "#111111");
  assert.equal(lib.pickPresentationTheme({ storedTheme: null, templateTheme: template }).primary, "#111111");
  assert.equal(lib.pickPresentationTheme({ storedTheme: fromTemplateSource, templateTheme: null }).primary, "#aa0000");
  assert.equal(
    lib.pickPresentationTheme({ storedTheme: null, templateTheme: null }).primary,
    lib.DEFAULT_TEMPLATE_THEME.primary,
  );
  assert.equal(
    lib.pickPresentationTheme({ storedTheme: { source: "brand_kit" }, templateTheme: template }).primary,
    "#111111",
  );
});

test("the editor hook, the sidebar and the page are wired to the brand kit", async () => {
  const { readFile } = await import("node:fs/promises");
  const hook = await readFile(
    path.resolve("app/(presentation-generator)/presentation/hooks/usePresentationData.ts"),
    "utf8",
  );
  assert.match(hook, /pickPresentationTheme\(\{\s*storedTheme: normalizedData\.theme/);
  const sidebar = await readFile(
    path.resolve("app/(presentation-generator)/(dashboard)/Components/DashboardSidebar.tsx"),
    "utf8",
  );
  assert.match(sidebar, /href="\/marca"/);
  const page = await readFile(path.resolve("app/(presentation-generator)/(dashboard)/marca/page.tsx"), "utf8");
  assert.match(page, /BrandKitApi\.save\(toBrandKitPayload\(form\)\)/);
});

// --- logo sobre os slides (Fase 5) -------------------------------------------

const brandTheme = (logo, background = "#ffffff", source = "brand_kit") => ({
  source,
  logo,
  data: { colors: { background } },
});

test("pickBrandLogoSrc picks by theme background and falls back to the other logo", () => {
  const both = { light: "/app_data/l.png", dark: "/app_data/d.png" };
  assert.equal(lib.pickBrandLogoSrc(brandTheme(both, "#ffffff")), "/app_data/l.png");
  assert.equal(lib.pickBrandLogoSrc(brandTheme(both, "#101010")), "/app_data/d.png");
  assert.equal(lib.pickBrandLogoSrc(brandTheme({ light: "/app_data/l.png", dark: null }, "#101010")), "/app_data/l.png");
  assert.equal(lib.pickBrandLogoSrc(brandTheme({ light: null, dark: "/app_data/d.png" }, "#ffffff")), "/app_data/d.png");
});

test("pickBrandLogoSrc draws nothing without a brand-kit logo", () => {
  assert.equal(lib.pickBrandLogoSrc(null), null);
  assert.equal(lib.pickBrandLogoSrc(undefined), null);
  assert.equal(lib.pickBrandLogoSrc("x"), null);
  assert.equal(lib.pickBrandLogoSrc(brandTheme(undefined)), null);
  assert.equal(lib.pickBrandLogoSrc(brandTheme({ light: " ", dark: null })), null);
  // tema de template com logo plantado não conta: só source=brand_kit
  assert.equal(lib.pickBrandLogoSrc(brandTheme({ light: "/x.png", dark: null }, "#fff", "template")), null);
});

test("logo overlay is wired into slides, editor render and export page", async () => {
  const { readFile } = await import("node:fs/promises");
  const render = await readFile("app/(presentation-generator)/components/PresentationRender.tsx", "utf8");
  const pdf = await readFile("app/(export)/pdf-maker/PdfMakerPage.tsx", "utf8");
  assert.match(render, /<BrandLogoOverlay theme=\{theme\} \/>/);
  assert.equal((pdf.match(/<BrandLogoOverlay theme=\{presentationData\?\.theme\} \/>/g) ?? []).length, 2);
  assert.match(pdf, /\.slide-export-inner \{\s*position: relative !important;/);
});

test("the Redux theme (what editor and export page render with) keeps the brand logo", () => {
  const stored = {
    source: "brand_kit",
    logo: { light: "/app_data/l.png", dark: null },
    data: { colors: { primary: "#112233", background: "#ffffff" } },
  };
  const reduce = (theme) =>
    lib.presentationReducer(undefined, lib.setPresentationData({ id: "p", slides: [], theme }))
      .presentationData.theme;

  // página de exportação: tema bruto da API direto no reducer
  assert.equal(lib.pickBrandLogoSrc(reduce(stored)), "/app_data/l.png");
  // editor: pickPresentationTheme e, em seguida, o mesmo reducer (dupla normalização)
  const editorTheme = lib.pickPresentationTheme({ storedTheme: stored, templateTheme: null });
  assert.equal(lib.pickBrandLogoSrc(reduce(editorTheme)), "/app_data/l.png");
  // pelo fundo do tema: escuro usa o logo escuro e, sem ele, o claro
  const darkBg = { ...stored, logo: { light: "/l.png", dark: "/d.png" }, data: { colors: { primary: "#112233", background: "#101010" } } };
  assert.equal(lib.pickBrandLogoSrc(reduce(darkBg)), "/d.png");
  assert.equal(lib.pickBrandLogoSrc(reduce({ ...darkBg, logo: { light: "/l.png", dark: null } })), "/l.png");
  // sem logo, ou tema que não é do kit, não desenha nada
  assert.equal(lib.pickBrandLogoSrc(reduce({ ...stored, logo: undefined })), null);
  assert.equal(lib.pickBrandLogoSrc(reduce({ ...stored, source: "template" })), null);
  assert.equal(lib.pickBrandLogoSrc(reduce(null)), null);
});
