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
const { formatCredits, getBalanceState, getUsedPercent, formatPeriodEnd, getGenerationBlockReason } = await import(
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
