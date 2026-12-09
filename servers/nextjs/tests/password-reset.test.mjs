import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";

const compiled = await build({
  stdin: { contents: 'export * from "./lib/password-reset";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const { newPasswordProblem, resetTokenFromSearch } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("senha nova: tamanho mínimo, máximo e confirmação", () => {
  assert.match(newPasswordProblem("curta", "curta"), /pelo menos 8/);
  assert.match(newPasswordProblem("a".repeat(129), "a".repeat(129)), /no máximo 128/);
  assert.match(newPasswordProblem("senha-boa-1", "senha-boa-2"), /não coincidem/);
  assert.equal(newPasswordProblem("senha-boa-1", "senha-boa-1"), null);
});

test("token do link: lido da query e ausente quando vazio", () => {
  assert.equal(resetTokenFromSearch("?token=abc123"), "abc123");
  assert.equal(resetTokenFromSearch("?token="), null);
  assert.equal(resetTokenFromSearch(""), null);
});

test("o login oferece 'Esqueceu a senha?' só com cadastro público ligado", () => {
  const source = read("../components/Auth/AuthGate.tsx");
  const link = source.indexOf("setShowForgot(true)");
  assert.ok(link > 0, "login sem o link de redefinição");
  const guard = source.lastIndexOf("status.signup_enabled", link);
  assert.ok(guard > 0 && link - guard < 300, "link sem a condição signup_enabled");
  assert.match(source, /<ForgotPasswordCard/);
});

test("o cartão pede o link e a página envia a senha nova aos endpoints certos", () => {
  assert.match(read("../components/Auth/ForgotPasswordCard.tsx"), /\/api\/v1\/auth\/forgot-password/);
  assert.match(read("../app/redefinir-senha/page.tsx"), /\/api\/v1\/auth\/reset-password/);
});
