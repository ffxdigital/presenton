import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const component = path.join(
  root,
  "app/(presentation-generator)/template-preview/components/editor/SlideCoverCapture.tsx",
);

// O job "Test Next.js" do CI roda `next lint`; atribuir `ref.current` no corpo do
// componente ("Cannot access refs during render") o deixava vermelho.
test("SlideCoverCapture não acessa refs durante a renderização", async () => {
  const eslint = new ESLint({ cwd: root });
  const [result] = await eslint.lintText(await readFile(component, "utf8"), {
    filePath: component,
  });
  const errors = result.messages.filter((message) => message.severity === 2);

  assert.deepEqual(
    errors.map((message) => `${message.line}:${message.column} ${message.message}`),
    [],
  );
});
