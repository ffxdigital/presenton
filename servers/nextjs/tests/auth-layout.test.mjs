import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const layout = read("../components/Auth/AuthLayout.tsx");
const gate = read("../components/Auth/AuthGate.tsx");
const signup = read("../components/Auth/SignupCard.tsx");

test("login e cadastro usam o layout dividido compartilhado", () => {
  for (const [name, source] of [["AuthGate", gate], ["SignupCard", signup]]) {
    assert.match(source, /from "\.\/AuthLayout"/, `${name} não importa o AuthLayout`);
    assert.match(source, /<AuthLayout[\s>]/, `${name} não renderiza o AuthLayout`);
    assert.doesNotMatch(source, /max-w-lg rounded-\[20px\]/, `${name} ainda usa o cartão antigo`);
  }
});

test("o painel de imagem fica no topo no celular e à direita no desktop", () => {
  assert.match(layout, /AUTH_COVER_IMAGE = "\/auth-cover\.jpg"/);
  assert.match(layout, /backgroundImage: `url\(\$\{AUTH_COVER_IMAGE\}\)`/);
  // Sem a imagem, o painel não pode ficar branco: precisa do fundo de reserva.
  assert.match(layout, /data-testid="auth-cover"[\s\S]*?bg-\[#1C1A14\]/);
  assert.match(layout, /lg:flex-row/);
  assert.match(layout, /lg:order-2/);
  assert.match(layout, /lg:order-1/);
});

test("o login não oferece ações sem backend (login social)", () => {
  // "Esqueceu a senha?" ganhou backend (/api/v1/auth/forgot-password) e é coberto
  // em tests/password-reset.test.mjs.
  for (const source of [gate, signup, layout]) {
    assert.doesNotMatch(source, /Google|Facebook/i);
  }
});

test("a imagem do painel existe em public/ e é um JPEG leve", () => {
  // Sem o arquivo, /auth-cover.jpg responde 404 e o painel fica só escuro.
  const cover = readFileSync(new URL("../public/auth-cover.jpg", import.meta.url));
  assert.deepEqual([...cover.subarray(0, 3)], [0xff, 0xd8, 0xff], "auth-cover.jpg não é JPEG");
  assert.ok(cover.length < 300 * 1024, `auth-cover.jpg tem ${cover.length} bytes; mantenha abaixo de 300 KB`);
});
