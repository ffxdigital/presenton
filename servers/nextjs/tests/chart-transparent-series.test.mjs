import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

async function loadChartData() {
  const directory = await mkdtemp(path.join(tmpdir(), "presenton-chart-data-"));
  const output = path.join(directory, "chart-data.mjs");
  await build({
    entryPoints: [path.resolve("components/slide-editor/charts/chart-data.ts")],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  return { module: await import(pathToFileURL(output).href), directory };
}

test("a fully transparent series colour hides the series data labels (Gantt offset series)", async () => {
  const { module, directory } = await loadChartData();
  try {
    assert.equal(module.isTransparentChartColor("rgba(0, 0, 0, 0)"), true);
    assert.equal(module.isTransparentChartColor("rgba(10,20,30,0)"), true);
    assert.equal(module.isTransparentChartColor("transparent"), true);
    assert.equal(module.isTransparentChartColor("rgba(0, 0, 0, 0.5)"), false);
    assert.equal(module.isTransparentChartColor("#7B3FE4"), false);
    assert.equal(module.isTransparentChartColor(undefined), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the chart element wires the transparent check into the data labels", async () => {
  const source = await readFile(
    path.resolve("components/slide-editor/charts/TemplateV2ChartJsElement.tsx"),
    "utf8",
  );
  assert.match(source, /showValues && !isTransparentDataset\(context\)/);
});
