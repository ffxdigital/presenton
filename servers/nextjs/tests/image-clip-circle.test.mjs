import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

test("image clip corners are circular arcs, so a half-size radius is a circle", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "presenton-image-clip-"));
  try {
    const output = path.join(directory, "image-clip.mjs");
    await build({
      entryPoints: [path.resolve("components/slide-editor/surface/image-clip.ts")],
      outfile: output,
      bundle: true,
      platform: "node",
      format: "esm",
      logLevel: "silent",
    });
    const { drawRoundedImageClip } = await import(pathToFileURL(output).href);
    const calls = [];
    const context = new Proxy(
      {},
      { get: (_, name) => (...args) => calls.push([name, ...args]) },
    );
    drawRoundedImageClip(context, 600, 600, [300, 300, 300, 300]);
    assert.deepEqual(calls, [
      ["beginPath"],
      ["moveTo", 300, 0],
      ["arcTo", 600, 0, 600, 600, 300],
      ["arcTo", 600, 600, 0, 600, 300],
      ["arcTo", 0, 600, 0, 0, 300],
      ["arcTo", 0, 0, 600, 0, 300],
      ["closePath"],
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
