import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const dir = "app/(presentation-generator)/upload/components";

test("briefing comes before mode and settings on /upload", async () => {
  const page = await readFile(`${dir}/UploadPage.tsx`, "utf8");
  const prompt = page.indexOf('data-generate-guide="prompt"');
  const setup = page.indexOf('data-generate-guide="setup"');
  assert.ok(prompt > 0 && setup > 0);
  assert.ok(prompt < setup, "o briefing deve vir antes dos seletores");
});

test("user guide follows the page order and does not cover the briefing on phones", async () => {
  const guide = await readFile(`${dir}/GenerateUserGuide.tsx`, "utf8");
  const targets = [...guide.matchAll(/target: "(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(targets.slice(0, 2), ["prompt", "setup"]);
  assert.match(guide, /block: compactViewport \? "start" : "center"/);
  assert.match(guide, /max-h-\[45dvh\]/);
  assert.doesNotMatch(guide, /seta roxa/);
});
