import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const dir = "app/(presentation-generator)/upload/components";

test("briefing (the conversation) is the whole /upload page; no advanced options, no user guide", async () => {
  const page = await readFile(`${dir}/UploadPage.tsx`, "utf8");
  const flow = await readFile(`${dir}/ConversationFlow.tsx`, "utf8");
  assert.ok(flow.includes('data-generate-guide="prompt"'));
  assert.ok(page.indexOf("<ConversationFlow") > 0);
  // IA-1D, item 7: sem "Opções avançadas" e sem nada do que ela abria no resumo.
  assert.ok(!page.includes("moreAdjustments") && !flow.includes("moreAdjustments"));
  assert.ok(!flow.includes("Opções avançadas") && !flow.includes("flow-more-toggle"));
  assert.ok(!page.includes("<AdvanceSettings") && !page.includes("Ajustes detalhados"));
  // O que valia continua: templates de referência, na tela do Visual.
  const visual = flow.slice(flow.indexOf('case "visual":'), flow.indexOf('case "summary":'));
  assert.ok(visual.includes("{templateReferences}"));
  assert.match(page, /templateReferences=\{templateReferences\}/);
});

test("IA-1D, item 2: o guia do usuário foi removido por completo", async () => {
  const { existsSync } = await import("node:fs");
  const page = await readFile(`${dir}/UploadPage.tsx`, "utf8");
  assert.ok(!existsSync(`${dir}/GenerateUserGuide.tsx`));
  assert.doesNotMatch(page, /GenerateUserGuide|Guia do usuário|Pular guia/);
});
