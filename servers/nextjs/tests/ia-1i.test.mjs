import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

test("IA-1I: o aviso de que nada foi cobrado só sai com a confirmação do servidor", async () => {
  const source = await read("lib/generation-error.ts");
  assert.match(source, /Não descontamos créditos desta tentativa\./);
  assert.match(source, /refunded === true/);
  for (const path of [
    "app/(presentation-generator)/presentation/hooks/usePresentationStreaming.ts",
    "app/(presentation-generator)/outline/hooks/useOutlineStreaming.ts",
  ]) {
    assert.match(await read(path), /withChargeNote\([\s\S]*?data\.credits_refunded/, path);
  }
});

test("IA-1I: a devolução aparece no histórico de créditos com nome próprio", async () => {
  assert.match(await read("lib/billing.ts"), /refund: "Devolução"/);
});
