import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

// O Konva desenha cada caractere com a largura dele mais `letterSpacing`,
// inclusive o último (Text.js: `measureText(text).width + letterSpacing * length`).
// A medição do editor precisa seguir a mesma regra: com `length - 1`, cada
// palavra invadia o espaço seguinte e títulos espaçados ("EXCELÊNCIA JURÍDICA")
// apareciam sem espaços.

const CHAR_WIDTH = 10;
let textLayout;
let temporaryDirectory;
let previousDocument;

const font = {
  family: "Heebo",
  size: 20,
  color: "#000000",
  bold: false,
  italic: false,
  underline: false,
  lineHeight: 1,
  letterSpacing: 4,
};

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presentor-letter-spacing-"));
  const output = path.join(temporaryDirectory, "text-layout.mjs");
  await build({
    entryPoints: [path.resolve("components/slide-editor/text/template-v2-text.ts")],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  textLayout = await import(`${pathToFileURL(output).href}?cache=${Date.now()}`);
  previousDocument = globalThis.document;
});

test.after(async () => {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("a largura medida soma o espaçamento depois de cada caractere, como o Konva", () => {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        font: "",
        measureText: (text) => ({ width: text.length * CHAR_WIDTH }),
      }),
    }),
  };

  assert.equal(textLayout.measureNoWrapTextWidth("ABC", font), 3 * CHAR_WIDTH + 3 * 4);
  // Um espaço isolado também ganha o espaçamento: é o que o Konva desenha.
  assert.equal(textLayout.measureNoWrapTextWidth(" ", font), CHAR_WIDTH + 4);
  assert.equal(
    textLayout.measureNoWrapTextWidth("ABC", { ...font, letterSpacing: 0 }),
    3 * CHAR_WIDTH,
  );
});

test("a estimativa sem canvas também considera o espaçamento entre letras", () => {
  delete globalThis.document;
  const spaced = textLayout.measureNoWrapTextWidth("ABCD", font);
  const plain = textLayout.measureNoWrapTextWidth("ABCD", { ...font, letterSpacing: 0 });
  assert.equal(Math.round((spaced - plain) * 1000) / 1000, 4 * 4);
});
