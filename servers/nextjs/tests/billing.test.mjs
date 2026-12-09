import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const compiled = await build({
  stdin: {
    contents: 'export * from "./lib/billing";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const { formatCredits, getBalanceState, getUsedPercent, formatPeriodEnd, getGenerationBlockReason, groupPlans, monthlyView, planFeatureList, grantLabel, grantValidity } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

test("formata créditos sem casas quando inteiros", () => {
  assert.equal(formatCredits(1500), "1.500");
  assert.equal(formatCredits(12.34), "12,3");
});

test("estado do saldo: vazio, baixo e ok", () => {
  assert.equal(getBalanceState(0, 500), "empty");
  assert.equal(getBalanceState(-3, 500), "empty");
  assert.equal(getBalanceState(50, 500), "low");
  assert.equal(getBalanceState(400, 500), "ok");
  assert.equal(getBalanceState(10, 0), "ok");
});

test("porcentagem consumida fica entre 0 e 100", () => {
  assert.equal(getUsedPercent(250, 500), 50);
  assert.equal(getUsedPercent(900, 500), 0);
  assert.equal(getUsedPercent(-10, 500), 100);
  assert.equal(getUsedPercent(0, 0), 100);
});

test("data inválida vira texto vazio", () => {
  assert.equal(formatPeriodEnd("não é data"), "");
});

test("motivo de bloqueio do botão Gerar", () => {
  const user = (balance, smart) => ({
    enabled: true, unlimited: false, balance, plan: null, subscription: null,
    features: { smart_generation: smart },
  });
  assert.equal(getGenerationBlockReason(null, "standard"), undefined);
  assert.equal(getGenerationBlockReason({ enabled: false }, "smart"), undefined);
  assert.equal(getGenerationBlockReason({ enabled: true, unlimited: true }, "smart"), undefined);
  assert.match(getGenerationBlockReason(user(0, true), "standard"), /créditos acabaram/);
  assert.match(getGenerationBlockReason(user(10, false), "smart"), /inteligente/);
  assert.equal(getGenerationBlockReason(user(10, false), "standard"), undefined);
  assert.equal(getGenerationBlockReason(user(10, true), "smart"), undefined);
});

const adminCompiled = await build({
  stdin: { contents: 'export * from "./lib/billing-admin";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const { mergeUsers, filterUsers, parseCreditsInput, parsePriceToCents, formatTokens } = await import(
  `data:text/javascript;base64,${Buffer.from(adminCompiled.outputFiles[0].text).toString("base64")}`
);

const overviewUser = (id, username, extra = {}) => ({
  user_id: id, username, email: null, role: "user", balance: 0, plan_code: null, plan_name: null, ...extra,
});

test("admin: junta consumo aos usuários e ordena por consumo", () => {
  const zero = { events: 0, input_tokens: 0, output_tokens: 0, images: 0 };
  const rows = mergeUsers(
    [overviewUser("1", "ana"), overviewUser("2", "bia"), overviewUser("3", "caio")],
    { days: 30, totals: { ...zero, credits: 9 }, by_day: [], by_user: [
      { user_id: "2", username: "bia", ...zero, events: 4, credits: 7 },
      { user_id: "1", username: "ana", ...zero, events: 1, credits: 2 },
    ] },
  );
  assert.deepEqual(rows.map((r) => r.username), ["bia", "ana", "caio"]);
  assert.equal(rows[2].usedCredits, 0);
  assert.equal(mergeUsers([overviewUser("1", "ana")], null)[0].usedCredits, 0);
});

test("admin: busca por usuário ou e-mail", () => {
  const rows = mergeUsers([overviewUser("1", "ana", { email: "Ana@x.com" }), overviewUser("2", "bia")], null);
  assert.equal(filterUsers(rows, "ANA").length, 1);
  assert.equal(filterUsers(rows, "x.com").length, 1);
  assert.equal(filterUsers(rows, "  ").length, 2);
});

test("admin: leitura de créditos e preços em pt-BR", () => {
  assert.equal(parseCreditsInput("1.500,5"), 1500.5);
  assert.equal(parseCreditsInput("200"), 200);
  assert.equal(parseCreditsInput("0"), null);
  assert.equal(parseCreditsInput("abc"), null);
  assert.equal(parsePriceToCents("49,90"), 4990);
  assert.equal(parsePriceToCents("1.249,00"), 124900);
  assert.equal(parsePriceToCents("-1"), null);
  assert.equal(formatTokens(1500), "1,5 mil");
  assert.equal(formatTokens(2_500_000), "2,5 mi");
  assert.equal(formatTokens(999), "999");
});

const plan = (code, name, interval, price, credits, features = {}) => ({
  id: code, code, name, description: null, price_cents: price, currency: "BRL",
  interval, credits_per_period: credits, features,
});

test("planos: agrupa mensal e anual pelo código", () => {
  const groups = groupPlans([
    plan("starter", "Starter", "month", 4900, 500),
    plan("pro", "Pro", "month", 9900, 1500),
    plan("starter-anual", "Starter Anual", "year", 41160, 6000),
  ]);
  assert.deepEqual(groups.map((g) => g.key), ["starter", "pro"]);
  assert.equal(groups[0].name, "Starter");
  assert.equal(groups[0].annual.code, "starter-anual");
  assert.equal(groups[1].annual, null);
});

test("planos: visão mensal do plano anual", () => {
  const annual = monthlyView(plan("starter-anual", "Starter Anual", "year", 41160, 6000));
  assert.equal(annual.pricePerMonthCents, 3430);
  assert.equal(annual.creditsPerMonth, 500);
  assert.equal(annual.billedYearlyCents, 41160);
  const monthly = monthlyView(plan("starter", "Starter", "month", 4900, 500));
  assert.equal(monthly.billedYearlyCents, null);
  assert.equal(monthly.pricePerMonthCents, 4900);
});

test("planos: recursos incluídos dependem do plano", () => {
  const list = planFeatureList(plan("pro", "Pro", "month", 1, 1, { smart_generation: true, custom_templates: false }));
  const byLabel = Object.fromEntries(list.map((f) => [f.label, f.included]));
  assert.equal(byLabel["Geração inteligente"], true);
  assert.equal(byLabel["Templates personalizados"], false);
  assert.equal(byLabel["Templates padrão"], true);
  assert.equal(byLabel["Kit de Marca"], false);
  const paid = planFeatureList(plan("starter", "Starter", "month", 1, 1, { brand_kit: true }));
  assert.equal(Object.fromEntries(paid.map((f) => [f.label, f.included]))["Kit de Marca"], true);
});

test("histórico: rótulos e validade dos lotes", () => {
  assert.equal(grantLabel("topup"), "Compra avulsa");
  assert.equal(grantLabel("novo-tipo"), "Créditos");
  const base = { id: "1", source: "welcome", credits: 50, remaining: 50, created_at: "2026-12-01T00:00:00Z", note: null };
  const now = new Date("2026-12-10T00:00:00Z");
  assert.equal(grantValidity({ ...base, expires_at: null }, now), "Não expira");
  assert.equal(grantValidity({ ...base, expires_at: "2026-12-05T00:00:00Z" }, now), "Vencido");
  assert.match(grantValidity({ ...base, expires_at: "2026-12-20T12:00:00Z" }, now), /^Vence em /);
  assert.equal(grantValidity({ ...base, credits: -3, expires_at: null }, now), "—");
});
