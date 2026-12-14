import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("o estado vazio do chat do editor está em português", async () => {
  const source = await readFile(
    "app/(presentation-generator)/presentation/components/Chat.tsx",
    "utf8",
  );
  assert.ok(!source.includes("What can I do"));
  assert.ok(source.includes("O que posso fazer"));
  assert.ok(source.includes("pela sua apresentação hoje?"));
});

test("o estado vazio separa título e subtítulo com um divisor", async () => {
  const source = await readFile(
    "app/(presentation-generator)/presentation/components/Chat.tsx",
    "utf8",
  );
  assert.ok(source.includes('data-testid="chat-empty-state"'));
  assert.ok(source.includes('className="my-3 h-px w-12'));
});

test("a barra de ferramentas do editor tem divisor à esquerda, separando-a do chat", async () => {
  const source = await readFile(
    "app/(presentation-generator)/presentation/components/PresentationActions.tsx",
    "utf8",
  );
  const rail = source.split('aria-label="Ferramentas do editor"')[1].split("\n")[1];
  assert.ok(rail.includes("border-l border-[#E6E6E6]"));
});
