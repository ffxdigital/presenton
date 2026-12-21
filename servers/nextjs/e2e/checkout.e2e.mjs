// Teste de navegador do checkout embutido (Playwright). Sob demanda, fora do gate de push:
//   scripts/run-e2e-browser.sh
// Precisa do app em E2E_BASE_URL (padrão http://127.0.0.1:5001) com BILLING_ENABLED,
// ENABLE_PUBLIC_SIGNUP e STRIPE_PUBLISHABLE_KEY, e do container de desenvolvimento
// (cria e apaga um usuário de teste). Não digita cartão: confere até o formulário do Stripe.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { chromium } from "playwright-core";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5001";
const CONTAINER = process.env.PRESENTOR_DEV_CONTAINER ?? "presentor-development-1";
const SUFFIX = Date.now().toString(36);
const USER = { username: `e2e_${SUFFIX}`, email: `e2e_${SUFFIX}@example.com`, password: `E2e-${SUFFIX}-Pass1`, accept_terms: true };

function chromiumLaunchOptions() {
  const override = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  if (override) return { executablePath: override };
  const cached = join(
    homedir(), "Library/Caches/ms-playwright/chromium-1234/chrome-mac-x64",
    "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
  );
  if (existsSync(cached)) return { executablePath: cached };
  return { channel: "chrome" };
}

function inContainer(script) {
  return execFileSync("docker", ["exec", CONTAINER, "sh", "-c", script], { encoding: "utf8" });
}

async function api(path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response;
}

let browser;
let page;

before(async () => {
  assert.equal((await api("/api/v1/auth/register", USER)).status, 202, "cadastro público desligado?");
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const logs = execFileSync("sh", ["-c", `docker logs ${CONTAINER} 2>&1`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const token = [...logs.matchAll(/verificar-email\?token=([^\s"&]+)/g)].pop()?.[1];
  assert.ok(token, "token de verificação não encontrado nos logs");
  assert.equal((await api("/api/v1/auth/verify-email", { token })).status, 200);

  browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() });
  page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await page.goto(`${BASE}/`);
  await page.getByPlaceholder("Usuário").fill(USER.username);
  await page.getByPlaceholder("Digite sua senha").fill(USER.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/(upload|dashboard)/, { timeout: 30000 });
});

after(async () => {
  await browser?.close();
  // Remove o usuário de teste e o que o cadastro criou (sem arquivos nem assinatura paga).
  inContainer(
    `cd /app/servers/fastapi && PYTHONPATH=. python - <<'PY'
import asyncio
from sqlalchemy import text
from services.database import async_session_maker
async def go():
    async with async_session_maker() as s:
        ids = (await s.execute(text("select id from \\"user\\" where username like 'e2e%'"))).scalars().all()
        for uid in ids:
            for table in ("credit_grants", "subscriptions", "usage_events"):
                await s.execute(text(f"delete from {table} where owner_id=:i"), {"i": uid})
            await s.execute(text('delete from "user" where id=:i'), {"i": uid})
        await s.commit()
asyncio.run(go())
PY`
  );
});

test("Assinar abre o checkout do Stripe dentro da página, sem redirecionar", async () => {
  await page.goto(`${BASE}/plano`);
  await page.getByRole("button", { name: "Assinar" }).first().click();

  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 20000 });
  assert.match(page.url(), /\/plano/, "não deve sair do site");

  const frame = dialog.frameLocator("iframe").first();
  await frame.getByText("Starter", { exact: false }).first().waitFor({ timeout: 45000 });
  await frame.getByText("49,00", { exact: false }).first().waitFor({ timeout: 15000 });
  assert.match(page.url(), /\/plano/);
});

test("fechar o modal volta à página de planos sem assinar", async () => {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 10000 });
  await page.getByText("Você ainda não tem um plano ativo").waitFor({ timeout: 10000 });
});

test("Comprar créditos avulsos abre o checkout embutido em /creditos", async () => {
  await page.goto(`${BASE}/creditos`);
  await page.getByRole("button", { name: "Comprar" }).first().click();

  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 20000 });
  assert.match(page.url(), /\/creditos/, "não deve sair do site");

  const frame = dialog.frameLocator("iframe").first();
  await frame.getByText("200 créditos avulsos", { exact: false }).first().waitFor({ timeout: 45000 });
  await frame.getByText("19,00", { exact: false }).first().waitFor({ timeout: 15000 });

  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  await page.getByRole("heading", { name: "Histórico de créditos" }).waitFor({ timeout: 10000 });
});
