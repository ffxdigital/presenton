import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/presentation/components";

const compiled = await build({
  entryPoints: [`${dir}/chat/chat-activity.ts`],
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const { formatTraceActivity, humanizeStatus } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

test("IA-1L: a atividade do chat nunca repete a mensagem técnica do servidor", () => {
  const label = (trace) => formatTraceActivity(trace)?.label;
  assert.equal(
    label({ kind: "tool_call", tool: "saveSlide", status: "success", message: "Smart slide at index 4 was replaced." }),
    "Alteração aplicada.",
  );
  assert.equal(
    label({ kind: "tool_call", tool: "saveSlide", status: "error", message: "saveSlide failed: invalid html Recovery: retry" }),
    "Não consegui concluir essa etapa.",
  );
  assert.equal(
    label({ kind: "tool_call", tool: "generateAssets", status: "start", message: "Running generateAssets" }),
    "Preparando recursos visuais.",
  );
  assert.equal(label({ kind: "limit", message: "Reached tool-call limit before final answer" }), "Finalizando a resposta.");
  assert.equal(formatTraceActivity({ kind: "model_note", status: "info", message: "The user wants me to..." }), null);
  assert.equal(
    label({ kind: "tool_call", tool: "saveSlide", status: "start", message: "Saving the slide" }),
    "Salvando as alterações do slide.",
  );
});

test("IA-1L: os avisos de andamento saem em português, inclusive os desconhecidos", () => {
  assert.equal(humanizeStatus("Saving chat"), "Salvando a conversa.");
  assert.equal(humanizeStatus("Reading deck context"), "Revisando o contexto da apresentação.");
  assert.equal(humanizeStatus("Finalizing response"), "Finalizando a resposta.");
  assert.equal(humanizeStatus("Some new backend status"), "Trabalhando nisso.");
});

test("IA-1L: o chat assina como Rainha IA, sem nome de modelo", async () => {
  const chat = await readFile(new URL(`../${dir}/Chat.tsx`, import.meta.url), "utf8");
  assert.doesNotMatch(chat, /selectedTextModel/);
  assert.match(chat, />\s*Rainha IA\s*</);
  assert.match(chat, /label: humanizeStatus\(status\)/);
});
