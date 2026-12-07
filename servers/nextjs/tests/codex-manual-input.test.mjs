import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let mod;
let dir;

test.before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-codex-manual-"));
  const outputFile = path.join(dir, "bundle.mjs");
  await build({
    entryPoints: [path.resolve("lib/codex-manual-input.ts")],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  mod = await import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test("entrada vazia não é válida e não mostra erro", () => {
  assert.deepEqual(mod.checkCodexManualInput(""), { ok: false, error: null });
  assert.deepEqual(mod.checkCodexManualInput("   "), { ok: false, error: null });
});

test("URL de retorno completa com code é aceita", () => {
  const url =
    "http://localhost:1455/auth/callback?code=ac_abc123&scope=openid+profile&state=xyz&iss=https%3A%2F%2Fauth.openai.com";
  assert.deepEqual(mod.checkCodexManualInput(url), { ok: true, kind: "url" });
  assert.deepEqual(mod.checkCodexManualInput(`  ${url}\n`), { ok: true, kind: "url" });
});

test("URL sem esquema (copiada da barra) também é aceita", () => {
  assert.deepEqual(
    mod.checkCodexManualInput("localhost:1455/auth/callback?code=ac_1&state=s"),
    { ok: true, kind: "url" },
  );
});

test("URL de retorno sem code explica o que falta", () => {
  const result = mod.checkCodexManualInput("http://localhost:1455/auth/callback");
  assert.equal(result.ok, false);
  assert.match(result.error, /code=/);
});

test("URL de login da OpenAI colada por engano é recusada", () => {
  const result = mod.checkCodexManualInput(
    "https://auth.openai.com/log-in?client_id=app_x&state=abc",
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /code=/);
});

test("URL com error= manda refazer o login", () => {
  const result = mod.checkCodexManualInput(
    "http://localhost:1455/auth/callback?error=access_denied&state=s",
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /Cancelar/);
});

test("código avulso e code#state passam para o backend decidir", () => {
  assert.deepEqual(mod.checkCodexManualInput("ac_abc123"), { ok: true, kind: "code" });
  assert.deepEqual(mod.checkCodexManualInput("ac_abc123#state9"), { ok: true, kind: "code" });
});

test("o componente usa a validação e mostra o passo a passo do redirecionamento", async () => {
  const source = await readFile(
    path.resolve("app/(presentation-generator)/(dashboard)/settings/SettingCodex.tsx"),
    "utf8",
  );
  assert.match(source, /checkCodexManualInput/);
  assert.match(source, /localhost:1455/);
  assert.match(source, /barra de endereços/);
});
