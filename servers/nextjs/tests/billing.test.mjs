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
