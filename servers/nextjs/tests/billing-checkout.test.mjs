import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const compiled = await build({
  stdin: {
    contents: 'export * from "./utils/billingCheckout";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const { requestCheckout } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

function stubFetch(response) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (response instanceof Error) throw response;
    return {
      ok: response.ok,
      json: async () => response.body,
    };
  };
  return calls;
}

function stubLocation() {
  const assigned = [];
  globalThis.window = { location: { assign: (url) => assigned.push(url), origin: "http://localhost" } };
  return assigned;
}

test("checkout embutido devolve o client_secret e a chave publicável", async () => {
  const calls = stubFetch({ ok: true, body: { client_secret: "cs_test_1", publishable_key: "pk_test_1" } });
  const assigned = stubLocation();
  const result = await requestCheckout("/api/v1/billing/checkout", { plan_code: "pro", embedded: true });
  assert.deepEqual(result, { kind: "embedded", clientSecret: "cs_test_1", publishableKey: "pk_test_1" });
  assert.deepEqual(assigned, []); // não redireciona
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), { plan_code: "pro", embedded: true });
});

test("sem chave publicável o backend devolve a url e a página redireciona", async () => {
  stubFetch({ ok: true, body: { url: "https://checkout.stripe.com/c/pay/x" } });
  const assigned = stubLocation();
  const result = await requestCheckout("/api/v1/billing/checkout", { plan_code: "pro", embedded: true });
  assert.deepEqual(result, { kind: "redirect" });
  assert.deepEqual(assigned, ["https://checkout.stripe.com/c/pay/x"]);
});

test("client_secret sem chave publicável não abre o formulário embutido", async () => {
  stubFetch({ ok: true, body: { client_secret: "cs_test_1", publishable_key: "" } });
  stubLocation();
  const result = await requestCheckout("/api/v1/billing/checkout", { plan_code: "pro", embedded: true });
  assert.equal(result.kind, "error");
});

test("erro do backend aparece como mensagem (ex.: já assina)", async () => {
  stubFetch({ ok: false, body: { detail: "Você já tem uma assinatura ativa." } });
  stubLocation();
  const result = await requestCheckout("/api/v1/billing/checkout", { plan_code: "pro" });
  assert.deepEqual(result, { kind: "error", message: "Você já tem uma assinatura ativa." });
});

test("falha de rede vira mensagem genérica", async () => {
  stubFetch(new Error("offline"));
  stubLocation();
  const result = await requestCheckout("/api/v1/billing/checkout", { plan_code: "pro" });
  assert.deepEqual(result, { kind: "error", message: "Não foi possível abrir o pagamento." });
});
