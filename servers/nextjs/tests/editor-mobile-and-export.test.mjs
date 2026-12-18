import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/presentation";
let pager;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-pager-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/mobileSlidePager.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  ({ getMobileSlidePagerState: pager } = await import(pathToFileURL(outfile).href));
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("mobile pager shows position and stops at the ends", () => {
  assert.deepEqual(pager(0, 5), { label: "1 / 5", previousIndex: null, nextIndex: 1 });
  assert.deepEqual(pager(2, 5), { label: "3 / 5", previousIndex: 1, nextIndex: 3 });
  assert.deepEqual(pager(4, 5), { label: "5 / 5", previousIndex: 3, nextIndex: null });
  assert.deepEqual(pager(9, 5), { label: "5 / 5", previousIndex: 3, nextIndex: null });
  assert.deepEqual(pager(0, 0), { label: "", previousIndex: null, nextIndex: null });
});

test("editor wires the pager on phones and uses the solid export button", async () => {
  const page = await readFile(`${dir}/components/PresentationPage.tsx`, "utf8");
  assert.match(page, /getMobileSlidePagerState\(activeSlideIndex, totalSlides\)/);
  assert.match(page, /data-testid="mobile-slide-pager"[\s\S]*?md:hidden/);
  const header = await readFile(`${dir}/components/PresentationHeader.tsx`, "utf8");
  // O botão Exportar usa o <Button> padrão (primário sólido), sem gradiente próprio.
  assert.match(header, /<Button[^>]*disabled=\{isExporting[\s\S]*?"Exportar"/);
  assert.doesNotMatch(header, /linear-gradient/);
  assert.doesNotMatch(header, /font-syne text-lg w-\[450px\]/);
});

test("mobile assistant trigger is a secondary icon button on narrow phones", async () => {
  const page = await readFile(`${dir}/components/PresentationPage.tsx`, "utf8");
  const trigger = page.slice(page.indexOf('data-testid="mobile-assistant-trigger"'));
  assert.ok(trigger.length > 0);
  const block = trigger.slice(0, trigger.indexOf("</button>"));
  assert.match(block, /bg-white/);
  assert.match(block, /h-11 w-11/);
  assert.match(block, /hidden sm:inline">Assistente de IA/);
  assert.doesNotMatch(block, /linear-gradient/);
});
