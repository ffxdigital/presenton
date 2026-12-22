import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

// Padrão visual de rainhadoppt.com.br na interface: Sora nos títulos, Manrope
// no texto, tinta #0E1116, canto de 8px nos botões e destaque em degradê vermelho.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("app/globals.css");
const group = "app/(presentation-generator)";
const dashboard = `${group}/(dashboard)`;

test("a Sora é servida localmente e exposta como font-display", () => {
  assert.match(css, /font-family: "Sora";[\s\S]*?\/vendor\/fonts\/sans_serif\/sora\/Sora\[wght\]\.ttf/);
  assert.ok(existsSync(new URL("../public/vendor/fonts/sans_serif/sora/Sora[wght].ttf", import.meta.url)));
  assert.match(css, /--font-display: "Sora", "Manrope"/);
  assert.match(read("tailwind.config.ts"), /display: \["var\(--font-display\)"\]/);
});

test("os títulos das telas usam font-display", () => {
  const screens = [
    `${dashboard}/dashboard/components/DashboardPage.tsx`,
    `${dashboard}/templates/components/TemplatePanel.tsx`,
    `${dashboard}/marca/page.tsx`,
    `${dashboard}/plano/page.tsx`,
    `${dashboard}/perfil/page.tsx`,
    `${dashboard}/creditos/page.tsx`,
    `${dashboard}/community/components/CommunityPage.tsx`,
    `${group}/upload/page.tsx`,
    `${group}/custom-template/components/TemplateCreationChrome.tsx`,
    "components/Auth/AuthLayout.tsx",
    "components/Legal/LegalPage.tsx",
  ];
  for (const screen of screens) {
    assert.match(read(screen), /<h1[^>]*className="[^"]*\bfont-display\b/, screen);
  }
});

test("os tokens de texto e borda seguem o site", () => {
  const light = css.slice(css.indexOf("  :root {\n    --background"), css.indexOf("  .dark {"));
  assert.match(light, /--foreground: 218 22% 7%;/);
  assert.match(light, /--muted-foreground: 215 12% 38%;/);
  assert.match(light, /--border: 218 17% 91%;/);
  assert.match(light, /--primary: 206 100% 42%;/);
});

test("o tema da interface não vaza para os slides nem para a exportação", () => {
  // Slides em HTML também têm h1/h2 e herdam a cor do body.
  assert.doesNotMatch(css, /(^|[\s,}])h[1-6]\s*[,{][^}]*font-display/m);
  assert.match(css, /body \{\s*@apply bg-background;[\s\S]*?color: hsl\(240 10% 3\.9%\);/);
});

test("o destaque dos títulos usa o degradê vermelho, com cor sólida de reserva", () => {
  assert.match(read("components/ui/accent-title.tsx"), /red: "brand-accent-text"/);
  assert.match(css, /\.brand-accent-text \{\s*color: hsl\(var\(--brand-red\)\);/);
  assert.match(css, /@supports[\s\S]*?background-image: var\(--brand-accent-gradient\)/);
  assert.match(css, /forced-colors: active[\s\S]*?-webkit-text-fill-color: currentColor/);
});

test("a barra lateral mostra o logotipo do site e o item ativo em azul claro", () => {
  const sidebar = read(`${dashboard}/Components/DashboardSidebar.tsx`);
  assert.match(sidebar, /src="\/Logo\.png"/);
  const account = read(`${dashboard}/Components/AccountSidebar.tsx`);
  for (const source of [sidebar, account]) {
    assert.match(source, /bg-\[#E6F3FB\] font-semibold text-\[#0064B0\]/);
    assert.doesNotMatch(source, /bg-\[#F6F6F9\]/);
  }
});

test("conta, planos e créditos cabem na tela do celular", () => {
  // A barra da conta deixa cerca de 220px para o conteúdo em um celular de 390px.
  const credits = read(`${dashboard}/creditos/page.tsx`);
  assert.match(credits, /flex flex-wrap items-center gap-2">\s*<Button variant="outline" asChild>\s*<Link href="\/plano">/);
  const plan = read(`${dashboard}/plano/page.tsx`);
  assert.match(plan, /block whitespace-nowrap [^"]*sm:inline">[\s\S]{0,80}economize 30%/);
  const profile = read(`${dashboard}/perfil/page.tsx`);
  assert.match(profile, /w-full min-w-0 [^"]*sm:flex-1/);
  assert.match(profile, /min-w-0 break-all">\{profile\.email\}/);
});

test("histórico, conta e onboarding não se sobrepõem no celular", () => {
  // O histórico rola na horizontal em vez de espremer as cinco colunas.
  assert.match(read(`${dashboard}/creditos/page.tsx`), /overflow-x-auto[^>]*>\s*<table className="[^"]*min-w-\[520px\]/);
  // Em cada linha da conta, a ação desce para baixo do texto.
  const profile = read(`${dashboard}/perfil/page.tsx`);
  assert.match(profile, /flex flex-wrap [^"]*sm:flex-nowrap">\s*<Icon/);
  assert.match(profile, /w-full pl-9 sm:w-auto sm:pl-0">\{action\}/);
  assert.match(read("components/OnBoarding/OnBoardingSlidebar.tsx"), /hidden w-\[300px\] shrink-0 lg:block/);
  assert.match(read("components/Home.tsx"), /src="\/Logo\.png"[^>]*lg:hidden/);
});

test("o seletor de templates comporta o rótulo Personalizado", () => {
  assert.match(read(`${group}/components/TemplateListUi.tsx`), /motion-segments flex h-9 w-\[220px\]/);
});

test("o roteiro usa os títulos e o botão do padrão visual", () => {
  assert.match(read(`${group}/outline/components/OutlineStandardHeader.tsx`), /<h1 className="font-display/);
  const empty = read(`${group}/outline/components/EmptyStateView.tsx`);
  assert.match(empty, /<h1 className="font-display/);
  assert.doesNotMatch(empty, /sky-|bg-gradient-to-r/);
});
