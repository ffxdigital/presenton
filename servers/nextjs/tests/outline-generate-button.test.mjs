import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/outline";
let label;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-outline-btn-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/generateButtonLabel.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  ({ getGenerateButtonLabel: label } = await import(pathToFileURL(outfile).href));
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

const base = { isLoading: false, isStreaming: false, hasTemplate: true, slideCount: 6 };

test("generate button says what it does and how many slides", () => {
  assert.equal(label(base), "Gerar apresentação · 6 slides");
  assert.equal(label({ ...base, slideCount: 1 }), "Gerar apresentação · 1 slide");
  assert.equal(label({ ...base, slideCount: 0 }), "Gerar apresentação");
  assert.equal(label({ ...base, isStreaming: true }), "Montando a estrutura...");
  assert.equal(label({ ...base, hasTemplate: false }), "Selecione um template");
  assert.equal(label({ ...base, loadingMessage: "Gerando..." }), "Gerando...");
});

test("outline page wires the slide count and uses the brand blue", async () => {
  const page = await readFile(`${dir}/components/OutlinePage.tsx`, "utf8");
  assert.match(page, /slideCount=\{outlines\.length\}/);
  const button = await readFile(`${dir}/components/GenerateButton.tsx`, "utf8");
  assert.match(button, /bg-\[#0078D4\]/);
  assert.doesNotMatch(button, /linear-gradient/);
  const check = await readFile("public/figma/outline-check.svg", "utf8");
  assert.match(check, /#0078D4/);
});
