import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { parseEnv, checkEnvMode } = createRequire(import.meta.url)("./check-env-mode.cjs");

test("homologação local recusa chave live do Stripe", () => {
  const errors = checkEnvMode("local", { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_live_x" });
  assert.equal(errors.length, 2);
});

test("homologação local aceita chaves de teste e Stripe vazio", () => {
  assert.deepEqual(checkEnvMode("local", { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PUBLISHABLE_KEY: "pk_test_x" }), []);
  assert.deepEqual(checkEnvMode("local", {}), []);
});

test("produção recusa chave de teste e SMTP de captura local", () => {
  const errors = checkEnvMode("production", { STRIPE_SECRET_KEY: "sk_test_x", SMTP_HOST: "mailpit" });
  assert.equal(errors.length, 2);
});

test("produção aceita chaves live", () => {
  assert.deepEqual(checkEnvMode("production", { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_live_x", SMTP_HOST: "smtp.hostinger.com" }), []);
});

test("chave restrita rk_ segue a mesma regra de live e teste", () => {
  assert.deepEqual(checkEnvMode("production", { STRIPE_SECRET_KEY: "rk_live_x" }), []);
  assert.equal(checkEnvMode("production", { STRIPE_SECRET_KEY: "rk_test_x" }).length, 1);
  assert.deepEqual(checkEnvMode("local", { STRIPE_SECRET_KEY: "rk_test_x" }), []);
  assert.equal(checkEnvMode("local", { STRIPE_SECRET_KEY: "rk_live_x" }).length, 1);
});

test("modo desconhecido é erro", () => {
  assert.equal(checkEnvMode("staging", {}).length, 1);
});

test("parseEnv ignora comentários e aspas", () => {
  assert.deepEqual(parseEnv('# c\nA="1"\nB=2\n\nC='), { A: "1", B: "2", C: "" });
});
