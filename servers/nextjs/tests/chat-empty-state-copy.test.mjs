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

test("a barra de ferramentas só tem divisor com o chat aberto e sem vão quando recolhida", async () => {
  const actions = await readFile(
    "app/(presentation-generator)/presentation/components/PresentationActions.tsx",
    "utf8",
  );
  const page = await readFile(
    "app/(presentation-generator)/presentation/components/PresentationPage.tsx",
    "utf8",
  );
  assert.ok(actions.includes('" border-l border-[#E6E6E6]"'));
  assert.ok(actions.includes("divided={panelOpen}"));
  assert.ok(page.includes('"xl:w-[70px]"'));
  assert.ok(!page.includes('"xl:w-[78px]"'));
});
