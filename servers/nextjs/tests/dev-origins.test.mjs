import assert from "node:assert/strict";
import test from "node:test";

import { resolveAllowedDevOrigins } from "../lib/dev-origins.mjs";

test("sem PRESENTON_PUBLIC_URL, libera só o loopback", () => {
  assert.deepEqual(resolveAllowedDevOrigins({}), ["127.0.0.1", "localhost"]);
});

test("libera o host da URL pública para acesso pela rede local", () => {
  assert.deepEqual(
    resolveAllowedDevOrigins({ PRESENTON_PUBLIC_URL: "http://192.168.1.25:5001" }),
    ["127.0.0.1", "localhost", "192.168.1.25"],
  );
});

test("não duplica o loopback", () => {
  assert.deepEqual(
    resolveAllowedDevOrigins({ PRESENTON_PUBLIC_URL: "http://127.0.0.1:5001" }),
    ["127.0.0.1", "localhost"],
  );
});

test("ignora URL inválida", () => {
  assert.deepEqual(
    resolveAllowedDevOrigins({ PRESENTON_PUBLIC_URL: "não é url" }),
    ["127.0.0.1", "localhost"],
  );
});

test("next.config usa a resolução dinâmica", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../next.config.mjs", import.meta.url), "utf8");
  assert.match(source, /allowedDevOrigins: resolveAllowedDevOrigins\(\)/);
});
