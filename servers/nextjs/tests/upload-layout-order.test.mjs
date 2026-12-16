import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const dir = "app/(presentation-generator)/upload/components";

test("briefing (the conversation) comes before mode and settings on /upload", async () => {
  const page = await readFile(`${dir}/UploadPage.tsx`, "utf8");
  const flow = await readFile(`${dir}/ConversationFlow.tsx`, "utf8");
  // O briefing é o primeiro passo da conversa; o resto fica em "Opções avançadas", no resumo.
  assert.ok(flow.includes('data-generate-guide="prompt"'));
  const setup = page.indexOf('data-generate-guide="setup"');
  const conversation = page.indexOf("<ConversationFlow");
  const moreAdjustments = page.indexOf("moreAdjustments={moreAdjustments}");
  assert.ok(setup > 0 && conversation > 0 && moreAdjustments > conversation);
  // As opções avançadas só aparecem na tela do resumo final.
  assert.ok(flow.indexOf("{moreAdjustments}") > flow.indexOf('case "summary":'), "Opções avançadas só no resumo");
});

test("user guide follows the page order and does not cover the briefing on phones", async () => {
  const guide = await readFile(`${dir}/GenerateUserGuide.tsx`, "utf8");
  const targets = [...guide.matchAll(/target: "(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(targets.slice(0, 2), ["prompt", "setup"]);
  assert.match(guide, /block: compactViewport \? "start" : "center"/);
  assert.match(guide, /max-h-\[45dvh\]/);
  assert.doesNotMatch(guide, /seta roxa/);
});
