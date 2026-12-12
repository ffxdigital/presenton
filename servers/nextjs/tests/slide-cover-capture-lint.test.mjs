import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

// O job "Test Next.js" roda `npm run lint`; escrever em ref durante a
// renderização é erro na regra react-hooks/refs e derrubava o CI.
test("SlideCoverCapture passes the project lint without errors", async () => {
  const eslint = new ESLint();
  const [result] = await eslint.lintFiles([
    "app/(presentation-generator)/template-preview/components/editor/SlideCoverCapture.tsx",
  ]);
  assert.equal(result.errorCount, 0, result.messages.map((m) => m.message).join("\n"));
});
