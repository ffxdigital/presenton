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
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-dash-search-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/presentationMeta.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  meta = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("search ignores accents, case, markdown and word order", () => {
  const items = [{ title: "**Relatório** anual" }, { title: "Pitch para investidores" }, { title: null }];
  assert.deepEqual(meta.filterPresentationsByQuery(items, "relatorio").map((i) => i.title), ["**Relatório** anual"]);
  assert.deepEqual(meta.filterPresentationsByQuery(items, "INVESTIDORES pitch").map((i) => i.title), ["Pitch para investidores"]);
  assert.equal(meta.filterPresentationsByQuery(items, "  ").length, 3);
  assert.equal(meta.filterPresentationsByQuery(items, "orçamento").length, 0);
});

test("dashboard swaps the actions block for search and a blank button", async () => {
  const page = await readFile(`${dir}/components/DashboardPage.tsx`, "utf8");
  assert.doesNotMatch(page, />\s*Ações\s*</);
  assert.match(page, /data-testid="dashboard-search"/);
  assert.match(page, /data-testid="blank-presentation-button"[\s\S]*setIsBlankPresentationDialogOpen\(true\)/);
  assert.match(page, /presentations=\{filteredPresentations\}/);
  assert.match(page, /Limpar busca/);
});
