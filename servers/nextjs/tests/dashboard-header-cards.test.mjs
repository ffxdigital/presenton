import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/(dashboard)/dashboard";
let meta;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-dashboard-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/presentationMeta.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  meta = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("dashboard subtitle and slide labels", () => {
  assert.equal(meta.dashboardSubtitle(null), "Suas apresentações em um só lugar.");
  assert.equal(meta.dashboardSubtitle(0), "Crie sua primeira apresentação em minutos.");
  assert.equal(meta.dashboardSubtitle(1), "1 apresentação criada por você.");
  assert.equal(meta.dashboardSubtitle(6), "6 apresentações criadas por você.");
  assert.equal(meta.slidesLabel(1), "1 slide");
  assert.equal(meta.slidesLabel(13), "13 slides");
  assert.equal(meta.slidesLabel(undefined), "0 slides");
});

test("cards label slides and drop the 'Padrão' badge", async () => {
  const card = await readFile(`${dir}/components/PresentationCard.tsx`, "utf8");
  assert.doesNotMatch(card, /"Padrão"/);
  assert.match(card, /data-testid="presentation-meta"[\s\S]*slidesLabel\(/);
  assert.match(card, /min-w-0 flex-1 flex-col/);
  assert.match(card, /w-full text-sm text-\[#191919\]/);
  assert.match(await readFile(`${dir}/components/DashboardPage.tsx`, "utf8"), /\{isAdmin \|\| isElectronApp \? \(/);
  const page = await readFile(`${dir}/components/DashboardPage.tsx`, "utf8");
  assert.match(page, /<DashboardHeader count=\{isLoading \? null : presentations\?\.length \?\? 0\} \/>/);
});
