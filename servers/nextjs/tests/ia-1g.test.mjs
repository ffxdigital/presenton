import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

test("IA-1G item 1: falta de saldo mostra a frase de instabilidade", async () => {
  const source = await read("lib/generation-error.ts");
  assert.match(source, /provider_balance_exhausted/);
  assert.match(source, /Estamos com instabilidade momentânea\. Tente de novo em alguns minutos\./);
  const hook = await read("app/(presentation-generator)/presentation/hooks/usePresentationStreaming.ts");
  assert.match(hook, /generationFailureMessage\(completedSlides, totalSlides, data\.code\)/);
});

test("IA-1G item 3: a prévia da capa não tem círculos decorativos", async () => {
  const preview = await read("app/(presentation-generator)/(dashboard)/marca/BrandPreview.tsx");
  const cover = preview.slice(preview.indexOf('kind === "cover" ? ('), preview.indexOf("<ContentSlide form"));
  assert.doesNotMatch(cover, /borderRadius: 999/);
  assert.match(cover, /previewLogoBox\(form\.logoPosition, form\.logoSize, "cover"\)/);
});
