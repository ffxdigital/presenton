import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const dir = "app/(presentation-generator)";

test("IA-1J: usuário comum não vê o contador técnico nem os ícones de provedor", async () => {
  assert.match(
    await read(`${dir}/presentation/components/PresentationHeader.tsx`),
    /isAdmin && generationMode === "smart" && generationMetrics/,
  );
  assert.match(await read(`${dir}/upload/components/GenerateHeader.tsx`), /\{isAdmin \? <div/);
});
