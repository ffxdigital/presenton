import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let refs;
let dir;

test.before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-template-refs-"));
  const entry = path.join(dir, "entry.ts");
  const out = path.join(dir, "bundle.mjs");
  await writeFile(
    entry,
    `export * from ${JSON.stringify(path.resolve("utils/templateReferences.ts"))};`
  );
  await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  refs = await import(`${pathToFileURL(out).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test("só o modo inteligente envia referências de template", () => {
  assert.equal(refs.buildReferenceTemplateIds("standard", ["a"]), undefined);
  assert.equal(refs.buildReferenceTemplateIds("smart", []), undefined);
  assert.deepEqual(refs.buildReferenceTemplateIds("smart", ["a", "b"]), ["a", "b"]);
});

test("o payload nunca passa de 3 referências", () => {
  assert.deepEqual(
    refs.buildReferenceTemplateIds("smart", ["a", "b", "c", "d"]),
    ["a", "b", "c"]
  );
});

test("selecionar alterna e respeita o limite somado com a comunidade", () => {
  assert.deepEqual(refs.toggleTemplateReference([], "a", 0), ["a"]);
  assert.deepEqual(refs.toggleTemplateReference(["a"], "a", 0), []);
  assert.deepEqual(refs.toggleTemplateReference(["a", "b"], "c", 1), ["a", "b"]);
  assert.deepEqual(refs.toggleTemplateReference(["a", "b", "c"], "d", 0), ["a", "b", "c"]);
  assert.deepEqual(refs.toggleTemplateReference(["a", "b"], "b", 1), ["a"]);
});
