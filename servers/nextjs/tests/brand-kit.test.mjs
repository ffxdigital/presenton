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
      `export { LOCAL_FONT_OPTIONS } from ${JSON.stringify(path.resolve("components/slide-editor/text/local-fonts.ts"))};`,
      `export { pickPresentationTheme, DEFAULT_TEMPLATE_THEME, contrastRatio, normalizeTemplateTheme, extractBrandLogoOptions } from ${JSON.stringify(path.resolve("lib/template-theme.ts"))};`,
      `export { createBrandLogoInsertContent, createImageInsertContent } from ${JSON.stringify(path.resolve("components/slide-editor/insert/insert-elements.ts"))};`,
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
  const withoutSlides = ({ slide_options, ...rest }) => rest;
  assert.deepEqual(withoutSlides(lib.toBrandKitPayload(form({ name: "  Acme ", primary: "#0A5" }))), {
    name: "Acme",
    enabled: true,
    colors: { primary: "#00aa55" },
  });
  const full = withoutSlides(
    lib.toBrandKitPayload(
      form({
        primary: "#0a5",
        background: "FFF",
        text: "#111",
        bodyFont: { name: "Acme Sans", url: "/f.woff2" },
        voice: "  Tom direto.  ",
        enabled: false,
      }),
    ),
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
    card: "",
    stroke: "",
    graph: [],
    headingFont: null,
    bodyFont: { name: "Acme Sans", url: "/f.woff2" },
    voice: "",
    company: "",
    tagline: "",
    audience: "",
    preferredTerms: "",
    bannedTerms: "",
    logoPosition: "bottom_right",
    logoSize: "medium",
    logoScope: "all",
    footerText: "",
    closingSlide: true,
    closingMessage: "",
    closingContact: "",
  });
});

test("full palette and heading font go to the payload and come back from the API", () => {
  const payload = lib.toBrandKitPayload(
    form({
      card: "F5F5F5",
      stroke: "#ddd",
      graph: ["#0a5", "", " #FF6600 "],
      headingFont: { name: "Montserrat", url: "/vendor/fonts/sans_serif/montserrat/Montserrat[wght].ttf" },
      bodyFont: { name: "Lora", url: "/vendor/fonts/serif/lora/Lora[wght].ttf" },
    }),
  );
  assert.deepEqual(payload.colors, {
    primary: "#0078d4",
    card: "#f5f5f5",
    stroke: "#dddddd",
    graph: ["#00aa55", "#ff6600"],
  });
  assert.equal(payload.heading_font.name, "Montserrat");
  assert.equal(payload.body_font.name, "Lora");
  assert.equal("heading_font" in lib.toBrandKitPayload(form()), false);

  const restored = lib.brandFormFromKit({
    name: "",
    enabled: true,
    colors: payload.colors,
    heading_font: payload.heading_font,
    body_font: payload.body_font,
  });
  assert.equal(restored.card, "#f5f5f5");
  assert.deepEqual(restored.graph, ["#00aa55", "#ff6600"]);
  assert.equal(restored.headingFont.name, "Montserrat");
});

test("palette validation and preview use the chosen card, border and chart colors", () => {
  const issues = lib.validateBrandForm(form({ card: "x", stroke: "y", graph: ["#000", "nope"] }));
  for (const key of ["card", "stroke", "graph"]) assert.ok(issues[key], key);
  assert.equal(lib.hasBlockingIssues(issues), true);
  assert.ok(lib.validateBrandForm(form({ graph: Array.from({ length: 11 }, () => "#000000") })).graph);
  assert.deepEqual(lib.validateBrandForm(form({ graph: ["", "#123456"] })), {});

  const preview = lib.buildPreviewTheme(
    form({ primary: "#0078D4", card: "#eeeeee", stroke: "#cccccc", graph: ["#ff6600"] }),
  );
  assert.equal(preview.card, "#eeeeee");
  assert.equal(preview.stroke, "#cccccc");
  assert.equal(preview.graph_0, "#ff6600");
  assert.notEqual(preview.graph_1, "#ff6600");
});

test("slide options go to the payload only when they differ from the default", () => {
  // O encerramento é sempre incluído (IA-1B): o resto segue o padrão e só ele vai no payload.
  assert.deepEqual(lib.toBrandKitPayload(form()).slide_options, {
    ...lib.DEFAULT_SLIDE_OPTIONS,
    closing_slide: true,
  });
  const payload = lib.toBrandKitPayload(
    form({
      logoPosition: "top_left",
      logoSize: "large",
      logoScope: "first",
      footerText: "  acme.com.br ",
      closingSlide: true,
      closingMessage: " Vamos conversar? ",
      closingContact: " contato@acme.com.br \n\n acme.com.br ",
    }),
  );
  assert.deepEqual(payload.slide_options, {
    logo_position: "top_left",
    logo_size: "large",
    logo_scope: "first",
    footer_text: "acme.com.br",
    closing_slide: true,
    closing_message: "Vamos conversar?",
    closing_contact: "contato@acme.com.br\nacme.com.br",
  });
  const restored = lib.brandFormFromKit({
    name: "",
    enabled: true,
    colors: { primary: "#000000" },
    slide_options: payload.slide_options,
  });
  assert.equal(restored.logoPosition, "top_left");
  assert.equal(restored.footerText, "acme.com.br");
  assert.equal(restored.closingContact, "contato@acme.com.br\nacme.com.br");
  assert.deepEqual(lib.slideOptionsFromForm(restored), payload.slide_options);
});

test("validateBrandForm blocks slide options the backend would refuse", () => {
  const issues = lib.validateBrandForm(
    form({
      footerText: "a\nb",
      closingMessage: "m".repeat(81),
      closingContact: "1\n2\n3\n4",
    }),
  );
  for (const key of ["footerText", "closingMessage", "closingContact"]) assert.ok(issues[key], key);
  assert.equal(lib.hasBlockingIssues(issues), true);
  assert.ok(lib.validateBrandForm(form({ footerText: "f".repeat(121) })).footerText);
  assert.deepEqual(lib.validateBrandForm(form({ footerText: "acme.com.br", closingContact: "a\nb\nc" })), {});
});

test("preview logo and footer use the backend geometry on the 1280x720 canvas", () => {
  // Mesmos números de utils/brand_kit.py: margem 32, caixa 180x56, escala do tamanho.
  assert.deepEqual(lib.previewLogoBox("bottom_right", "medium"), { left: 1068, top: 632, width: 180, height: 56 });
  assert.deepEqual(lib.previewLogoBox("top_left", "small"), { left: 32, top: 32, width: 120, height: 37 });
  assert.deepEqual(lib.previewLogoBox("top_right", "large"), { left: 1008, top: 32, width: 240, height: 75 });

  // Rodapé fica do lado oposto ao logo quando ele está embaixo.
  assert.deepEqual(lib.previewFooterBox("bottom_left", "medium", "all"), {
    left: 228, top: 668, width: 1020, height: 20, align: "right",
  });
  assert.deepEqual(lib.previewFooterBox("bottom_right", "medium", "all"), {
    left: 32, top: 668, width: 1020, height: 20, align: "left",
  });
  // Logo em cima ou desligado: rodapé ocupa a largura toda.
  assert.equal(lib.previewFooterBox("top_left", "large", "all").width, 1216);
  assert.equal(lib.previewFooterBox("bottom_left", "large", "none").width, 1216);
});

test("site import fills only what was found and keeps the rest of the form", () => {
  const suggestion = {
    source_url: "https://acme.com.br/",
    name: "Acme Consultoria",
    colors: { primary: "#0057b8", text: "#1F1D2A" },
    heading_font: { name: "Montserrat", url: "/vendor/fonts/m.ttf" },
    body_font: null,
    unmatched_fonts: [],
    logo: null,
    stylesheets_read: 1,
  };
  const before = form({ background: "#fafafa", bodyFont: { name: "Lora", url: "/l.ttf" }, voice: "Direto." });
  const after = lib.applyBrandImport(before, suggestion);
  assert.equal(after.name, "Acme Consultoria");
  assert.equal(after.primary, "#0057b8");
  assert.equal(after.text, "#1f1d2a");
  assert.equal(after.background, "#fafafa");
  assert.equal(after.headingFont.name, "Montserrat");
  assert.equal(after.bodyFont.name, "Lora");
  assert.equal(after.voice, "Direto.");
  assert.notEqual(after, before);
  assert.deepEqual(lib.describeBrandImport(suggestion), ["nome", "cor principal", "cor do texto", "fonte dos títulos"]);
  assert.deepEqual(
    lib.describeBrandImport({ ...suggestion, name: null, colors: {}, heading_font: null }),
    [],
  );
});

test("imported logo becomes a data URL for preview and a file for the normal upload", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const logo = { format: "svg", data_base64: Buffer.from(svg).toString("base64"), variant: "light", source_url: "x" };
  assert.equal(lib.brandImportLogoDataUrl(logo), `data:image/svg+xml;base64,${logo.data_base64}`);
  const file = lib.brandImportLogoFile(logo);
  assert.equal(file.name, "logo-importado.svg");
  assert.equal(file.type, "image/svg+xml");
  assert.equal(await file.text(), svg);
  assert.equal(lib.brandImportLogoFile({ ...logo, format: "jpeg" }).name, "logo-importado.jpg");
});

test("preview shows the logo per slide according to the scope", () => {
  assert.equal(lib.previewShowsLogo("all", "content"), true);
  assert.equal(lib.previewShowsLogo("first", "cover"), true);
  assert.equal(lib.previewShowsLogo("first", "content"), false);
  assert.equal(lib.previewShowsLogo("none", "cover"), false);
  // O encerramento sempre leva o logo quando existe.
  assert.equal(lib.previewShowsLogo("none", "closing"), true);
});

test("font choices list uploads first, then the app catalog grouped by category", () => {
  const choices = lib.brandFontChoices([
    { font_name: "Acme Sans", font_url: "/app_data/fonts/acme.woff2" },
    { font_name: "", font_url: "/x.woff2" },
  ]);
  assert.deepEqual(choices[0], { name: "Acme Sans", url: "/app_data/fonts/acme.woff2", group: "Suas fontes" });
  assert.equal(choices.length, 1 + lib.LOCAL_FONT_OPTIONS.length + lib.OFFICE_FONT_NAMES.length);
  assert.ok(lib.LOCAL_FONT_OPTIONS.length >= 95);
  const groups = [...new Set(choices.slice(1).map((choice) => choice.group))];
  assert.deepEqual(groups, [...lib.CATALOG_FONT_GROUPS.map(([, label]) => label), lib.OFFICE_FONTS_GROUP]);
  const inter = choices.find((choice) => choice.name === "Inter");
  assert.equal(inter.group, "Sem serifa");
  assert.match(inter.url, /^\/vendor\/fonts\/sans_serif\/inter\//);
});

test("font catalog in the kit matches the export catalog, so the chosen font is embedded", async () => {
  const { readFile } = await import("node:fs/promises");
  const catalog = JSON.parse(await readFile(path.resolve("../fastapi/templates/assets/fonts.json"), "utf8"));
  // As do Office vão pelo nome, sem arquivo: ficam fora do catálogo de exportação.
  const kitFonts = lib
    .brandFontChoices([])
    .filter((choice) => !choice.local)
    .map(({ name, url }) => ({ font_name: name, font_url: url }));
  const byName = (list) => [...list].sort((a, b) => a.font_name.localeCompare(b.font_name));
  assert.deepEqual(byName(kitFonts), byName(catalog));
});

test("font search ignores case and accents and matches the category", () => {
  const choices = lib.brandFontChoices([]);
  assert.ok(lib.filterBrandFontChoices(choices, "MONTSERRAT").some((c) => c.name === "Montserrat"));
  const mono = lib.filterBrandFontChoices(choices, "monoespacada");
  assert.ok(mono.length > 5 && mono.every((c) => c.group === "Monoespaçada" || /mono/i.test(c.name)));
  assert.equal(lib.filterBrandFontChoices(choices, "  ").length, choices.length);
  assert.deepEqual(lib.filterBrandFontChoices(choices, "nao-existe-xyz"), []);
});

test("parseTerms splits by comma, semicolon or line, trims and drops repeats", () => {
  assert.deepEqual(lib.parseTerms(" economia, Economia;energia limpa\n\n , retorno "), [
    "economia",
    "energia limpa",
    "retorno",
  ]);
  assert.deepEqual(lib.parseTerms("   "), []);
});

test("guidelines go to the payload only when filled, and come back from the API", () => {
  const payload = lib.toBrandKitPayload(
    form({
      company: "  Consultoria solar. ",
      tagline: " Energia que rende. ",
      audience: "   ",
      preferredTerms: "economia, energia limpa",
      bannedTerms: "sinergia",
    }),
  );
  assert.deepEqual(payload.guidelines, {
    company: "Consultoria solar.",
    tagline: "Energia que rende.",
    preferred_terms: ["economia", "energia limpa"],
    banned_terms: ["sinergia"],
  });
  assert.equal("guidelines" in lib.toBrandKitPayload(form({ bannedTerms: " , " })), false);

  const restored = lib.brandFormFromKit({
    name: "Acme",
    enabled: true,
    colors: { primary: "#00AA55" },
    guidelines: {
      company: "Consultoria solar.",
      tagline: null,
      audience: null,
      preferred_terms: ["economia", "energia limpa"],
      banned_terms: ["sinergia"],
    },
  });
  assert.equal(restored.company, "Consultoria solar.");
  assert.equal(restored.tagline, "");
  assert.equal(restored.preferredTerms, "economia, energia limpa");
  assert.equal(restored.bannedTerms, "sinergia");
});

test("validateBrandForm blocks guidelines the backend would refuse", () => {
  const issues = lib.validateBrandForm(
    form({
      company: "c".repeat(601),
      tagline: "linha 1\nlinha 2",
      audience: "a".repeat(601),
      preferredTerms: Array.from({ length: 31 }, (_, i) => `t${i}`).join(","),
      bannedTerms: "b".repeat(81),
    }),
  );
  for (const key of ["company", "tagline", "audience", "preferredTerms", "bannedTerms"]) {
    assert.ok(issues[key], key);
  }
  assert.equal(lib.hasBlockingIssues(issues), true);
  assert.ok(lib.validateBrandForm(form({ tagline: "t".repeat(161) })).tagline);
  assert.deepEqual(
    lib.validateBrandForm(form({ company: "Ok", preferredTerms: "a, b", bannedTerms: "c" })),
    {},
  );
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
  assert.match(sidebar, /href(=|: )"\/marca"/);
  const page = await readFile(path.resolve("app/(presentation-generator)/(dashboard)/marca/page.tsx"), "utf8");
  assert.match(page, /BrandKitApi\.save\(toBrandKitPayload\(form\)\)/);
  // Regras dos hooks: nenhum hook depois do retorno antecipado ("Carregando…").
  const body = page.slice(page.indexOf("export default function MarcaPage"));
  const earlyReturn = body.search(/\n\s{2,4}return <div[^\n]*Carregando/);
  assert.ok(earlyReturn > 0, "retorno antecipado de carregamento encontrado");
  const finalReturn = body.indexOf("\n  return (", earlyReturn);
  assert.doesNotMatch(body.slice(earlyReturn, finalReturn), /\buse[A-Z]\w*\(/);
  // Paleta completa e fonte dos títulos na tela.
  for (const field of ["card", "stroke", "graph", "headingFont"]) {
    assert.match(page, new RegExp(`update\\(\\{ ${field} \\}\\)`), field);
  }
  assert.match(page, /Fonte dos títulos/);
  // Importar de um site: sugestão revisada antes de aplicar; logo vai junto ao salvar.
  assert.match(page, /Pelo site da empresa/);
  assert.match(page, /BrandKitApi\.importFromSite\(importUrl\.trim\(\)\)/);
  assert.match(page, /applyBrandImport\(current, result\)/);
  assert.match(page, /Usar no meu kit/);
  assert.match(page, /BrandKitApi\.uploadLogo\(pendingLogo\.variant, pendingLogo\.file\)/);
  // Aplicação nos slides: canto, tamanho e escopo do logo, rodapé e encerramento.
  assert.match(page, /Aplicação nos slides/);
  for (const field of ["footerText", "closingMessage", "closingContact"]) {
    assert.match(page, new RegExp(`update\\(\\{ ${field} \\}\\)`), field);
  }
  // IA-1B: logo e encerramento deixam de ser escolha.
  for (const gone of ["Canto do logo", "Tamanho do logo", "Onde aparece o logo", "Acrescentar slide de encerramento"]) {
    assert.doesNotMatch(page, new RegExp(gone), gone);
  }
  // Prévia em destaque: coluna maior, fixa, com capa, interno e encerramento.
  assert.match(page, /<BrandPreview form=\{form\} theme=\{previewTheme\} logos=\{previewLogos\} \/>/);
  assert.match(page, /lg:grid-cols-\[minmax\(0,6fr\)_minmax\(0,5fr\)\]/);
  assert.match(page, /lg:sticky/);
  const preview = await readFile(path.resolve("app/(presentation-generator)/(dashboard)/marca/BrandPreview.tsx"), "utf8");
  for (const label of ["Capa", "Slide interno", "Encerramento"]) assert.match(preview, new RegExp(`label: "${label}"`));
  assert.match(preview, /role="tablist"/);
  assert.match(preview, /previewLogoBox\(form\.logoPosition, form\.logoSize\)/);
  assert.match(preview, /previewFooterBox\(form\.logoPosition, form\.logoSize, form\.logoScope\)/);
  assert.match(preview, /previewShowsLogo\(form\.logoScope, kind\)/);
  assert.match(preview, /var\(--graph-\$\{index\}\)/);
  assert.match(preview, /var\(--card-color\)/);
  assert.doesNotMatch(page, /O logo ainda não é inserido automaticamente/);
  // A fonte do kit vem do seletor pesquisável com o catálogo do app.
  assert.match(page, /brandFontChoices\(fonts\)/);
  assert.match(page, /<FontPicker/);
  assert.match(page, /role="listbox"/);
  // Diretrizes de conteúdo: um campo para cada diretriz que o backend aceita.
  assert.match(page, /Diretrizes de conteúdo/);
  for (const field of ["company", "tagline", "audience", "preferredTerms", "bannedTerms"]) {
    assert.match(page, new RegExp(`update\\(\\{ ${field} \\}\\)`), field);
  }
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
  assert.match(render, /<BrandLogoOverlay theme=\{theme\} slide=\{slide\} \/>/);
  assert.equal((pdf.match(/<BrandLogoOverlay theme=\{presentationData\?\.theme\} slide=\{slide\} \/>/g) ?? []).length, 2);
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

// --- logo como elemento do slide ------------------------------------------------

const elementTheme = (overrides = {}) => ({
  source: "brand_kit",
  logo: {
    light: "/app_data/l.png",
    dark: "/app_data/d.png",
    mode: "element",
    size: { light: [180, 52], dark: [56, 56] },
  },
  data: { colors: { primary: "#112233", background: "#ffffff" } },
  ...overrides,
});
const reduceTheme = (theme) =>
  lib.presentationReducer(undefined, lib.setPresentationData({ id: "p", slides: [], theme }))
    .presentationData.theme;

test("the Redux theme keeps the logo mode and sizes", () => {
  const logo = reduceTheme(elementTheme()).brandLogo;
  assert.equal(logo.mode, "element");
  assert.deepEqual(logo.size, { light: [180, 52], dark: [56, 56] });
  // tamanho inválido é descartado, o logo continua
  const bad = reduceTheme(elementTheme({ logo: { light: "/l.png", dark: null, mode: "element", size: { light: [0, "x"], dark: null } } })).brandLogo;
  assert.equal(bad.size, undefined);
  assert.equal(bad.light, "/l.png");
});

test("shouldDrawBrandLogoOverlay: only where the logo is not a slide element", () => {
  const withUi = { ui: { components: [], elements: [] } };
  const old = { source: "brand_kit", logo: { light: "/l.png", dark: null } };
  // apresentação antiga (sem mode=element): camada fixa em qualquer slide
  assert.equal(lib.shouldDrawBrandLogoOverlay(old, withUi), true);
  // nova: o logo é elemento do slide, nada de camada por cima
  assert.equal(lib.shouldDrawBrandLogoOverlay(elementTheme(), withUi), false);
  assert.equal(lib.shouldDrawBrandLogoOverlay(reduceTheme(elementTheme()), withUi), false);
  // modo Inteligente (HTML) e slide sem ui editável não têm onde guardar o elemento
  assert.equal(lib.shouldDrawBrandLogoOverlay(elementTheme(), { html_content: "<div/>", ui: { components: [] } }), true);
  assert.equal(lib.shouldDrawBrandLogoOverlay(elementTheme(), {}), true);
  assert.equal(lib.shouldDrawBrandLogoOverlay(elementTheme(), undefined), true);
  // sem logo ou tema de template: nunca
  assert.equal(lib.shouldDrawBrandLogoOverlay({ source: "brand_kit" }, {}), false);
  assert.equal(lib.shouldDrawBrandLogoOverlay(null, {}), false);
  assert.equal(lib.shouldDrawBrandLogoOverlay({ ...old, source: "template" }, {}), false);
});

test("brandLogoPlacement: sem opções vale o padrão, igual ao overlay antigo", () => {
  const old = { source: "brand_kit", logo: { light: "/l.png", dark: null } };
  assert.deepEqual(lib.brandLogoPlacement(old, 2, 5), { position: "bottom_right", maxWidth: 180, maxHeight: 56 });
});

test("brandLogoPlacement: respeita posição, tamanho e escopo do kit", () => {
  const kit = (options) => ({ source: "brand_kit", logo: { light: "/l.png", dark: null }, slide_options: options });
  assert.deepEqual(
    lib.brandLogoPlacement(kit({ logo_position: "top_left", logo_size: "large" }), 2, 5),
    { position: "top_left", maxWidth: 240, maxHeight: 75 },
  );
  assert.equal(lib.brandLogoPlacement(kit({ logo_size: "small" }), 2, 5).maxWidth, 120);
  assert.equal(lib.brandLogoPlacement(kit({ logo_scope: "none" }), 0, 5), null);
  // só na capa: o miolo e o último slide ficam sem logo
  assert.ok(lib.brandLogoPlacement(kit({ logo_scope: "first" }), 0, 5));
  assert.equal(lib.brandLogoPlacement(kit({ logo_scope: "first" }), 1, 5), null);
  assert.equal(lib.brandLogoPlacement(kit({ logo_scope: "first" }), 4, 5), null);
  // valor inválido cai no padrão
  assert.equal(lib.brandLogoPlacement(kit({ logo_position: "middle" }), 2, 5).position, "bottom_right");
});

test("brandLogoPlacement: capa e último slide levam o logo 1,5x maior", () => {
  const theme = { source: "brand_kit", logo: { light: "/l.png", dark: null } };
  const middle = lib.brandLogoPlacement(theme, 2, 5);
  const cover = lib.brandLogoPlacement(theme, 0, 5);
  const closing = lib.brandLogoPlacement(theme, 4, 5);
  assert.equal(cover.maxWidth, Math.round(middle.maxWidth * 1.5));
  assert.deepEqual(closing, cover);
  // deck de um slide só não conta o único slide como encerramento extra
  assert.equal(lib.brandLogoPlacement(theme, 0, 1).maxWidth, cover.maxWidth);
  // sem saber o total, só a capa é maior
  assert.equal(lib.brandLogoPlacement(theme, 4, null).maxWidth, middle.maxWidth);
});

test("tema normalizado do Redux leva as opções do logo (posição, tamanho, escopo)", () => {
  const raw = {
    source: "brand_kit",
    data: { colors: { primary: "#0a3d62", background: "#ffffff" } },
    logo: { light: "/l.png", dark: null },
    slide_options: { logo_position: "bottom_left", logo_size: "small", logo_scope: "first" },
  };
  const normalized = lib.normalizeTemplateTheme(raw);
  assert.deepEqual(normalized.brandLogoOptions, { position: "bottom_left", size: "small", scope: "first" });
  assert.deepEqual(lib.brandLogoPlacement(normalized, 0, 4), { position: "bottom_left", maxWidth: 180, maxHeight: 56 });
});

test("the Logo da marca panel item inserts a movable image at the bottom-right", () => {
  const content = lib.createImageInsertContent("brand-logo", reduceTheme(elementTheme()));
  const [component] = content.components;
  const [image] = component.elements;
  assert.equal(image.type, "image");
  assert.equal(image.name, "brand-logo");
  assert.equal(image.data, "/app_data/l.png");
  assert.equal(image.decorative, true);
  assert.deepEqual(image.size, { width: 180, height: 52 });
  assert.deepEqual(component.position, { x: 1280 - 32 - 180, y: 720 - 32 - 52 });
  // fundo escuro: logo escuro, com o próprio tamanho
  const dark = lib.createImageInsertContent(
    "brand-logo",
    reduceTheme(elementTheme({ data: { colors: { primary: "#112233", background: "#101010" } } })),
  ).components[0];
  assert.equal(dark.elements[0].data, "/app_data/d.png");
  assert.deepEqual(dark.position, { x: 1280 - 32 - 56, y: 720 - 32 - 56 });
  // sem tamanho conhecido: caixa padrão 180x56
  const noSize = lib.createBrandLogoInsertContent(
    reduceTheme({ source: "brand_kit", logo: { light: "/l.png", dark: null, mode: "element" }, data: { colors: { primary: "#112233" } } }),
  ).components[0];
  assert.deepEqual(noSize.elements[0].size, { width: 180, height: 56 });
  // sem logo no tema: nada a inserir
  assert.deepEqual(lib.createImageInsertContent("brand-logo", reduceTheme(null)), {});
  assert.deepEqual(lib.createImageInsertContent("brand-logo", lib.DEFAULT_TEMPLATE_THEME), {});
});

test("panel item and overlay rule are wired", async () => {
  const { readFile } = await import("node:fs/promises");
  const actions = await readFile("app/(presentation-generator)/presentation/components/PresentationActions.tsx", "utf8");
  assert.match(actions, /theme\.brandLogo \? \[brandLogoItem\] : \[\]/);
  assert.match(actions, /\.filter\(\(group\) => group\.items\.length > 0\)/);
  const render = await readFile("app/(presentation-generator)/components/PresentationRender.tsx", "utf8");
  assert.match(render, /<BrandLogoOverlay theme=\{theme\} slide=\{slide\} \/>/);
  const pdf = await readFile("app/(export)/pdf-maker/PdfMakerPage.tsx", "utf8");
  assert.equal((pdf.match(/<BrandLogoOverlay theme=\{presentationData\?\.theme\} slide=\{slide\} \/>/g) ?? []).length, 2);
});

test("aviso de plano só aparece quando o servidor diz que o plano não inclui o kit", () => {
  assert.equal(lib.brandKitPlanNotice(null), null);
  assert.equal(lib.brandKitPlanNotice({ generation_enabled: true }), null);
  assert.equal(lib.brandKitPlanNotice({ generation_enabled: true, plan_allowed: true }), null);
  assert.match(
    lib.brandKitPlanNotice({ generation_enabled: true, plan_allowed: false }),
    /planos pagos/,
  );
});

test("sample deck prompt carries the company name and the site text, and forbids inventing facts", () => {
  const base = { source_url: "https://acme.com.br/", name: "Acme", colors: {}, heading_font: null, body_font: null, unmatched_fonts: [], logo: null, stylesheets_read: 0 };
  const prompt = lib.brandSampleDeckPrompt({ ...base, site_summary: "Logística que entrega." });
  assert.match(prompt, /institucional de Acme/);
  assert.match(prompt, /Conteúdo do site:\nLogística que entrega\./);
  assert.match(prompt, /não invente/);
  assert.doesNotMatch(lib.brandSampleDeckPrompt({ ...base, name: null }), /Conteúdo do site/);
  assert.match(lib.brandSampleDeckPrompt({ ...base, name: null }), /acme\.com\.br/);
});

test("brand kit page follows the IA-1B order: name, two import cards, found card, colors", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(path.resolve("app/(presentation-generator)/(dashboard)/marca/page.tsx"), "utf8");
  const at = (text) => {
    const index = page.indexOf(text);
    assert.ok(index > 0, text);
    return index;
  };
  assert.ok(at("Coloque o que você tiver") < at("Nome da marca"));
  assert.match(page, /Esse é o nome com o qual o seu visual fica salvo/);
  assert.match(page, /placeholder="Minha Empresa"/);
  assert.ok(at("Nome da marca") < at("Pelo site da empresa"));
  assert.ok(at("Pelo site da empresa") < at("Por uma apresentação da empresa"));
  assert.ok(at("Por uma apresentação da empresa") < at("Ou preencher à mão"));
  assert.ok(at("Ou preencher à mão") < at("Encontrei isto na sua empresa"));
  assert.ok(at("Encontrei isto na sua empresa") < at('id="cores"'));
  assert.match(page, /Usar no meu kit/);
  assert.match(page, /Descartar/);
  // A apresentação de exemplo saiu: a prévia ao lado já mostra o resultado.
  assert.doesNotMatch(page, /brand-import-sample-deck|Aplicar e gerar apresentação de exemplo|generation_mode: "smart"/);
  // Bolinhas com seletor; o código fica atrás de "Digitar código".
  assert.match(page, /Digitar código/);
  for (const label of ["Cor principal", "Fundo", "Texto", "Cartões", "Bordas", "Cores dos gráficos"]) {
    assert.match(page, new RegExp(label), label);
  }
  assert.doesNotMatch(page, /Automático/);
  // Uma fonte só, com a opção de separar.
  assert.match(page, /Fonte da apresentação/);
  assert.match(page, /Usar fontes diferentes para título e texto/);
  assert.match(page, /Enviar arquivo da fonte \(\.ttf, \.otf, \.woff, \.woff2\)/);
  // A lista de fontes não pode alargar a página no celular (375 px virava 429 px).
  assert.match(page, /role="listbox"[\s\S]{0,200}\[contain:inline-size\]/);
  // O texto do logo não promete o que a IA ainda não faz (posição por slide).
  assert.doesNotMatch(page, /A IA escolhe onde/);
  // Tom de voz em opções, com o campo livre atrás de "Escrever o meu".
  assert.match(page, /BRAND_VOICE_OPTIONS\.map/);
  assert.match(page, /Escrever o meu/);
  // Só o nome é obrigatório.
  assert.match(page, /Dê um nome à marca para salvar/);
  // Volta para a conversa depois de salvar, quando veio dela.
  assert.match(page, /\/upload\?visual=empresa/);
  const preview = await readFile(path.resolve("app/(presentation-generator)/(dashboard)/marca/BrandPreview.tsx"), "utf8");
  assert.doesNotMatch(preview, /grayscale/);
  assert.match(page, /É só uma prévia\. Sua apresentação sai com o desenho completo do estilo\./);
});

test("deriveBrandPalette fills every role from one color with readable text", () => {
  for (const primary of ["#0057B8", "#FDBE4A", "#D3423D", "#222222"]) {
    const palette = lib.deriveBrandPalette(primary);
    for (const key of ["background", "text", "card", "stroke"]) assert.ok(lib.normalizeHexInput(palette[key]), `${primary} ${key}`);
    assert.ok(lib.contrastRatio(palette.text, palette.background) >= lib.MIN_TEXT_CONTRAST, primary);
    assert.ok(palette.graph.length >= 4 && palette.graph.length <= 6);
    assert.equal(palette.graph[0], lib.normalizeHexInput(primary));
  }
  // O que a pessoa já fixou não muda.
  const kept = lib.deriveBrandPalette("#0057B8", { background: "#101418" });
  assert.equal(kept.background, "#101418");
  assert.ok(lib.contrastRatio(kept.text, "#101418") >= lib.MIN_TEXT_CONTRAST);
});

test("withDerivedPalette fills only empty roles and never overwrites", () => {
  const filled = lib.withDerivedPalette(form({ primary: "#0057B8", text: "#111111" }));
  assert.equal(filled.text, "#111111");
  for (const key of ["background", "card", "stroke"]) assert.ok(lib.normalizeHexInput(filled[key]), key);
  assert.ok(filled.graph.length >= 4);
});

test("changing only the primary color re-derives what was derived and keeps what was set", () => {
  const start = lib.withDerivedPalette(form({ primary: "#0078D4", stroke: "#123456" }));
  const next = lib.rederivePaletteForPrimary(start, "#D3423D");
  assert.equal(next.primary, "#D3423D");
  assert.notEqual(next.background, start.background);
  assert.equal(next.stroke, "#123456");
  assert.equal(next.graph[0], "#d3423d");
  assert.ok(lib.contrastRatio(next.text, next.background) >= lib.MIN_TEXT_CONTRAST);
});

test("applyBrandImport applies the full palette, footer and contact, and keeps typed footer", () => {
  const suggestion = {
    source_url: "https://acme.com.br/",
    name: "Acme",
    colors: { primary: "#0078D4", background: "#FBFCFD", text: "#0E1116", card: "#FFFFFF", stroke: "#E3E6EB" },
    graph: ["#0078D4", "#0064B0", "#D3423D", "#FDBE4A"],
    heading_font: { name: "Sora", url: "/vendor/fonts/sans_serif/sora/Sora[wght].ttf" },
    body_font: { name: "Manrope", url: "/m.ttf" },
    unmatched_fonts: [],
    font_substitutions: [{ detected: "Futura", used: "Outfit" }],
    footer_text: "acme.com.br",
    closing_contact: "oi@acme.com.br",
    logo: null,
    stylesheets_read: 3,
  };
  const applied = lib.applyBrandImport(form(), suggestion);
  assert.deepEqual([applied.background, applied.text, applied.card, applied.stroke], ["#fbfcfd", "#0e1116", "#ffffff", "#e3e6eb"]);
  assert.deepEqual(applied.graph, ["#0078d4", "#0064b0", "#d3423d", "#fdbe4a"]);
  assert.equal(applied.footerText, "acme.com.br");
  assert.equal(applied.closingContact, "oi@acme.com.br");
  assert.equal(lib.applyBrandImport(form({ footerText: "meu rodapé" }), suggestion).footerText, "meu rodapé");
  assert.deepEqual(lib.fontSubstitutionNotice(suggestion), [
    "Sua fonte é Futura. Usei Outfit, a mais parecida. Se você tiver o arquivo, envie.",
  ]);
  // Nunca fica cor vazia, mesmo se o servidor mandar só a principal.
  const onlyPrimary = lib.applyBrandImport(form(), { ...suggestion, colors: { primary: "#00aa55" }, graph: [] });
  for (const key of ["background", "text", "card", "stroke"]) assert.ok(onlyPrimary[key], key);
  assert.ok(onlyPrimary.graph.length >= 4);
});

test("voice options write the agreed text and the free field stays for custom text", () => {
  assert.equal(lib.BRAND_VOICE_OPTIONS.length, 6);
  const direct = lib.BRAND_VOICE_OPTIONS[0];
  assert.equal(direct.label, "Direto e objetivo");
  assert.equal(
    direct.text,
    "Tom direto e objetivo. Frases curtas, vá direto ao ponto, sem rodeios e sem adjetivos desnecessários.",
  );
  assert.ok(lib.BRAND_VOICE_OPTIONS.every((option) => option.text.length < lib.BRAND_VOICE_MAX_LENGTH && option.example));
  assert.equal(lib.brandVoiceOptionFor(direct.text).id, "direto");
  assert.equal(lib.brandVoiceOptionFor("Escrevi o meu."), null);
});

test("Office fonts are listed by name without a file and flagged as local", () => {
  const choices = lib.brandFontChoices([]);
  const office = choices.filter((choice) => choice.group === "Do seu computador");
  for (const name of ["Calibri", "Aptos", "Arial", "Cambria", "Segoe UI", "Georgia", "Times New Roman", "Verdana", "Tahoma", "Trebuchet MS", "Century Gothic", "Garamond"]) {
    const font = office.find((choice) => choice.name === name);
    assert.ok(font, name);
    assert.equal(font.url, "");
    assert.equal(font.local, true);
  }
  assert.ok(choices.find((choice) => choice.name === "Sora"));
});

test("the closing slide is always on and logo position stays out of the form UI", () => {
  assert.equal(lib.slideOptionsFromForm(form({ closingSlide: false })).closing_slide, true);
  assert.equal(lib.EMPTY_BRAND_FORM.closingSlide, true);
});
