import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let lib;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-slide-layout-"));
  const entryFile = path.join(temporaryDirectory, "entry.ts");
  const outputFile = path.join(temporaryDirectory, "bundle.mjs");
  await writeFile(
    entryFile,
    [
      `export * from ${JSON.stringify(path.resolve("app/(presentation-generator)/outline/utils/slideLayoutChoice.ts"))};`,
      `export { limitOutlines } from ${JSON.stringify(path.resolve("utils/presentationLimits.ts"))};`,
      `export { default as reducer, setOutlines, deleteSlideOutline } from ${JSON.stringify(path.resolve("store/slices/presentationGeneration.ts"))};`,
    ].join("\n"),
  );
  await build({
    entryPoints: [entryFile],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  lib = await import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

const LAYOUTS = [{ id: "cover" }, { id: 7 }, { description: "sem id" }, { id: "chart" }];
const slides = (...contents) => contents.map((content) => ({ content }));

test("layout ids, positions and labels follow the template order", () => {
  assert.equal(lib.templateLayoutId(LAYOUTS[1]), "7");
  assert.equal(lib.templateLayoutId(LAYOUTS[2]), null);
  assert.equal(lib.templateLayoutIndex(LAYOUTS, "chart"), 3);
  assert.equal(lib.templateLayoutLabel(LAYOUTS, "chart"), "Layout 4");
  assert.equal(lib.templateLayoutLabel(LAYOUTS, "nao-existe"), "Automático");
  assert.equal(lib.templateLayoutLabel(LAYOUTS, undefined), "Automático");
});

test("choosing and resetting a slide layout only touches that slide", () => {
  const base = slides("a", "b", "c");
  const chosen = lib.setSlideLayout(base, 1, "chart");
  assert.deepEqual(chosen, [{ content: "a" }, { content: "b", layoutId: "chart" }, { content: "c" }]);
  assert.equal(chosen[0], base[0]);
  assert.deepEqual(lib.setSlideLayout(chosen, 1, null), base);
  assert.equal(lib.hasSlideLayouts(chosen), true);
  assert.equal(lib.hasSlideLayouts(base), false);
});

test("the choice follows the slide through the store: reorder, delete and word limit", () => {
  let state = lib.reducer(undefined, { type: "init" });
  state = lib.reducer(state, lib.setOutlines(lib.setSlideLayout(slides("a", "b", "c"), 2, "cover")));
  // Reordenar = setOutlines com os mesmos objetos em outra ordem.
  state = lib.reducer(state, lib.setOutlines([state.outlines[2], state.outlines[0], state.outlines[1]]));
  assert.deepEqual(state.outlines.map((o) => o.layoutId ?? null), ["cover", null, null]);
  state = lib.reducer(state, lib.deleteSlideOutline({ index: 1 }));
  assert.deepEqual(state.outlines, [{ content: "c", layoutId: "cover" }, { content: "b" }]);
  assert.equal(lib.limitOutlines(state.outlines)[0].layoutId, "cover");
});

test("changing template clears choices and reloaded outlines keep them only when the count matches", () => {
  const chosen = lib.setSlideLayout(slides("a", "b"), 0, "cover");
  assert.deepEqual(lib.clearSlideLayouts(chosen), slides("a", "b"));
  const untouched = slides("a");
  assert.equal(lib.clearSlideLayouts(untouched), untouched);

  assert.deepEqual(lib.keepSlideLayouts(chosen, slides("A", "B")), [
    { content: "A", layoutId: "cover" },
    { content: "B" },
  ]);
  assert.deepEqual(lib.keepSlideLayouts(chosen, slides("A", "B", "C")), slides("A", "B", "C"));
});

test("reloaded outlines with slides added or removed keep the choice of unchanged slides", () => {
  let before = slides("capa", "dados", "riscos", "fim");
  before = lib.setSlideLayout(before, 1, "chart");
  before = lib.setSlideLayout(before, 3, "closing");

  // Slide novo no meio: as escolhas seguem o texto, não a posição.
  assert.deepEqual(lib.keepSlideLayouts(before, slides("capa", "novo", "dados", "riscos", "fim")), [
    { content: "capa" },
    { content: "novo" },
    { content: "dados", layoutId: "chart" },
    { content: "riscos" },
    { content: "fim", layoutId: "closing" },
  ]);
  // Slide removido do começo.
  assert.deepEqual(lib.keepSlideLayouts(before, slides("dados", "riscos", "fim")), [
    { content: "dados", layoutId: "chart" },
    { content: "riscos" },
    { content: "fim", layoutId: "closing" },
  ]);
  // Texto reescrito perde a escolha; nada é inventado.
  assert.deepEqual(lib.keepSlideLayouts(before, slides("capa", "dados 2", "fim")), [
    { content: "capa" },
    { content: "dados 2" },
    { content: "fim", layoutId: "closing" },
  ]);
  // Textos repetidos não reaproveitam a mesma escolha duas vezes.
  const twins = lib.setSlideLayout(slides("x", "x"), 0, "cover");
  assert.deepEqual(lib.keepSlideLayouts(twins, slides("x", "x", "x")), [
    { content: "x", layoutId: "cover" },
    { content: "x" },
    { content: "x" },
  ]);
});

test("prepare payload sends text only and slide_layouts only when something was chosen", () => {
  assert.deepEqual(lib.prepareOutlinePayload(slides("a", "b")), { outlines: slides("a", "b") });
  assert.deepEqual(lib.prepareOutlinePayload(lib.setSlideLayout(slides("a", "b"), 1, "chart")), {
    outlines: slides("a", "b"),
    slide_layouts: [null, "chart"],
  });
});

test("outline page, card and generation hook are wired to the picker", async () => {
  const read = (file) => readFile(path.resolve(file), "utf8");
  const page = await read("app/(presentation-generator)/outline/components/OutlinePage.tsx");
  const item = await read("app/(presentation-generator)/outline/components/OutlineItem.tsx");
  const hook = await read("app/(presentation-generator)/outline/hooks/usePresentationGeneration.ts");
  const picker = await read("app/(presentation-generator)/outline/components/SlideLayoutPicker.tsx");

  assert.match(hook, /\.\.\.prepareOutlinePayload\(preparedOutlines\)/);
  assert.match(page, /useTemplateDetails\(selectedTemplateId \?\? ""\)/);
  assert.match(page, /setSlideLayout\(current, slideIndex, layoutId\)/);
  assert.match(page, /clearSlideLayouts\(current\)/);
  assert.match(page, /keepSlideLayouts\(/);
  assert.match(item, /<SlideLayoutPicker/);
  assert.match(item, /layoutOptions && !isStreaming/);
  assert.match(picker, /Automático/);
  // O botão tem a mesma altura com e sem escolha: o card do roteiro não pula.
  assert.match(picker, /const BADGE_HEIGHT = /);
  assert.match(picker, /style=\{\{ minHeight: BADGE_HEIGHT \}\}/);
  assert.match(picker, /TemplateV2HtmlSlidePreview/);
});
