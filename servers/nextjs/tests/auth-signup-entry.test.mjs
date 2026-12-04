import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../components/Auth/AuthGate.tsx", import.meta.url),
  "utf8",
);

test("a tela de login oferece o caminho para o cadastro", () => {
  // Sem este clique, SignupCard fica inalcançável mesmo com o cadastro ligado.
  assert.match(source, /onClick=\{\(\) => setShowSignup\(true\)\}/);
});

test("o link de cadastro só aparece com cadastro público ligado", () => {
  const link = source.indexOf("setShowSignup(true)");
  const guard = source.lastIndexOf("status.signup_enabled", link);
  assert.ok(guard > 0 && link - guard < 300, "link sem a condição signup_enabled");
});

test("o aviso de 'credenciais da administração' some quando há cadastro", () => {
  assert.match(source, /status\.configured && !status\.signup_enabled/);
});
