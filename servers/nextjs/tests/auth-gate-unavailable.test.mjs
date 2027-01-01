// Com o backend fora do ar, a tela de login não pode oferecer o cadastro do
// administrador. Monta o AuthGate real no Chromium, com a API simulada.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || "/usr/bin/chromium";
const skip = existsSync(executablePath) ? false : `Chromium ausente em ${executablePath}`;

const SETUP = "Crie seu login de administração";
const UNAVAILABLE = "O serviço está iniciando";
const SIGN_IN = "Bem-vindo de volta";

let browser;
let bundle;

const stubs = {
  name: "stubs",
  setup(builder) {
    builder.onResolve({ filter: /^(@\/utils\/mixpanel|next\/link)$/ }, ({ path }) => ({
      path,
      namespace: "stub",
    }));
    builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
      contents:
        path === "next/link"
          ? `import { createElement } from "react";
             export default (props) => createElement("a", props);`
          : `export const MixpanelEvent = new Proxy({}, { get: (_, name) => name });
             export const trackEvent = (name, props) => window.__events.push({ name, props });`,
      loader: "js",
      resolveDir: process.cwd(),
    }));
  },
};

test.before(async () => {
  if (skip) return;
  const result = await build({
    stdin: {
      contents: `import { createElement } from "react";
        import { createRoot } from "react-dom/client";
        import AuthGate from "./components/Auth/AuthGate";
        createRoot(document.getElementById("root")).render(createElement(AuthGate));`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    plugins: [stubs],
    logLevel: "silent",
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
});

test.after(async () => {
  await browser?.close();
});

async function openGate(t, reply) {
  const page = await browser.newPage();
  t.after(() => page.close());
  const api = { reply, calls: 0 };
  await page.clock.install();
  await page.addInitScript(() => {
    window.__events = [];
  });
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/v1/auth/status") {
      api.calls += 1;
      return route.fulfill(api.reply);
    }
    if (pathname === "/bundle.js") {
      return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: bundle });
    }
    if (pathname === "/") {
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<div id="root"></div><script src="/bundle.js"></script>',
      });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://gate.test/");
  return { page, api };
}

// Avança o relógio falso até o título aparecer, sem esperar o tempo real.
async function advanceTo(page, title) {
  for (let step = 0; step < 60; step += 1) {
    const heading = await page.locator("h1").allTextContents();
    if (heading.some((text) => text.includes(title))) return;
    await page.clock.runFor(500);
  }
  assert.fail(`"${title}" não apareceu; tela: ${await page.locator("body").innerText()}`);
}

const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const configured = json({ configured: true, authenticated: false, signup_enabled: true });

test("backend fora do ar mostra indisponibilidade e se recupera sozinho", { skip }, async (t) => {
  const { page, api } = await openGate(t, { status: 502, body: "Bad Gateway" });
  await advanceTo(page, UNAVAILABLE);
  assert.equal(await page.getByText(SETUP).count(), 0);
  assert.equal(await page.locator("input").count(), 0);

  const callsBefore = api.calls;
  await page.clock.runFor(5000);
  await page.getByRole("button", { name: "Tentar novamente" }).waitFor();
  assert.ok(api.calls > callsBefore, "a tela deve consultar de novo sem recarregar");
  assert.equal(await page.locator("h1").innerText(), UNAVAILABLE);

  api.reply = configured;
  await advanceTo(page, SIGN_IN);
  const callsAfter = api.calls;
  await page.clock.runFor(20000);
  assert.equal(api.calls, callsAfter, "as consultas param depois da recuperação");

  const views = await page.evaluate(() => window.__events.filter((e) => e.name === "Auth_Gate_Viewed"));
  assert.deepEqual(views.map((e) => e.props.flow), ["sign_in"]);
});

test("o botão consulta na hora", { skip }, async (t) => {
  const { page, api } = await openGate(t, { status: 503, body: "" });
  await advanceTo(page, UNAVAILABLE);
  api.reply = configured;
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await page.getByText(SIGN_IN).waitFor({ timeout: 5000 });
});

test("resposta 200 sem o estado do login não vira cadastro", { skip }, async (t) => {
  const { page } = await openGate(t, json({}));
  await advanceTo(page, UNAVAILABLE);
});

test("instalação nova continua oferecendo o cadastro do administrador", { skip }, async (t) => {
  const { page } = await openGate(t, json({ configured: false, authenticated: false }));
  await advanceTo(page, SETUP);
  assert.equal(await page.locator("#confirmPassword").count(), 1);
});
