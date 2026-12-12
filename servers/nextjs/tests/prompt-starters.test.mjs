import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let starters;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-starters-"));
  const outputFile = path.join(temporaryDirectory, "bundle.mjs");
  await build({
    entryPoints: [path.resolve("utils/promptStarters.ts")],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  starters = await import(pathToFileURL(outputFile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("prompt starters have unique ids and non-empty text", () => {
  const ids = starters.PROMPT_STARTERS.map((s) => s.id);
  assert.ok(ids.length >= 3);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of starters.PROMPT_STARTERS) {
    assert.ok(s.label.trim() && s.prompt.trim().length > s.label.length);
  }
  assert.equal(starters.findPromptStarter("pitch")?.label, "Pitch para investidores");
  assert.equal(starters.findPromptStarter("nope"), undefined);
});

test("starter href opens /upload with the prompt the page reads", () => {
  const starter = starters.PROMPT_STARTERS[0];
  const url = new URL(starters.buildPromptStarterHref(starter), "http://x");
  assert.equal(url.pathname, "/upload");
  assert.equal(url.searchParams.get("prompt"), starter.prompt);
});

test("briefing and empty dashboard render the starters", async () => {
  const prompt = await readFile("app/(presentation-generator)/upload/components/PromptInput.tsx", "utf8");
  assert.match(prompt, /PROMPT_STARTERS/);
  assert.match(prompt, /data-testid="prompt-starter"/);
  const empty = await readFile("app/(presentation-generator)/(dashboard)/dashboard/components/EmptyState.tsx", "utf8");
  assert.match(empty, /buildPromptStarterHref/);
  const page = await readFile("app/(presentation-generator)/upload/page.tsx", "utf8");
  assert.doesNotMatch(page, /Transforme prompts ou documentos/);
});
