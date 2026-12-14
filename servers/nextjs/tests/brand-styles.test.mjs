import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { build } from "esbuild";

let dir;
let mod;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-brand-styles-"));
  const outfile = path.join(dir, "brandStyles.mjs");
  await build({ entryPoints: [path.resolve("utils/brandStyles.ts")], outfile, bundle: true, format: "esm", platform: "node" });
  mod = await import(outfile);
});
after(async () => rm(dir, { recursive: true, force: true }));

test("o estilo escolhido é enviado nos dois modos", () => {
  assert.equal(mod.buildBrandStyleId("creme-coral"), "creme-coral");
});

test("sem estilo escolhido nada é enviado (vale o kit da conta)", () => {
  assert.equal(mod.buildBrandStyleId(null), undefined);
  assert.equal(mod.buildBrandStyleId(""), undefined);
});
