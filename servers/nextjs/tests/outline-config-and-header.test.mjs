import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/outline";
let fill;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-outline-cfg-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/presentationConfig.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  ({ fillConfigFromPresentation: fill } = await import(pathToFileURL(outfile).href));
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

const empty = {
  slides: null, language: "Auto (English)", prompt: "", tone: "default", verbosity: "standard",
  instructions: "", includeTableOfContents: false, includeTitleSlide: false, webSearch: false,
};

test("fills the outline brief from the saved presentation", () => {
  const next = fill(empty, {
    content: "  Pitch para investidores  ", language: "Portuguese (Português)", tone: "sales_pitch",
    verbosity: "concise", instructions: "Curto", include_title_slide: true, web_search: true,
  });
  assert.equal(next.prompt, "Pitch para investidores");
  assert.equal(next.language, "Portuguese (Português)");
  assert.equal(next.tone, "sales_pitch");
  assert.equal(next.verbosity, "concise");
  assert.equal(next.instructions, "Curto");
  assert.equal(next.includeTitleSlide, true);
  assert.equal(next.webSearch, true);
  assert.equal(next.slides, null);
});

test("never overwrites a brief the user already has, and ignores unknown values", () => {
  const typed = { ...empty, prompt: "Meu texto" };
  assert.equal(fill(typed, { content: "Outro" }), typed);
  assert.equal(fill(empty, { content: "" }), empty);
  assert.equal(fill(empty, null), empty);
  const next = fill(empty, { content: "X", tone: "bogus", language: "Klingon" });
  assert.equal(next.tone, "default");
  assert.equal(next.language, "Auto (English)");
});

test("outline wires the fetch and shows the slide number as a badge", async () => {
  const page = await readFile(`${dir}/components/OutlinePage.tsx`, "utf8");
  assert.match(page, /fillConfigFromPresentation\(current, presentation\)/);
  const item = await readFile(`${dir}/components/OutlineItem.tsx`, "utf8");
  assert.doesNotMatch(item, /Slide: \{index\}/);
  assert.match(item, /aria-label=\{`Slide \$\{index\}`\}/);
});
