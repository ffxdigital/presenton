import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

let mod;
let dir;

test.before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-postprocess-"));
  const outputFile = path.join(dir, "bundle.mjs");
  await build({
    entryPoints: [path.resolve("lib/postprocess-pptx-export.ts")],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  mod = await import(`${pathToFileURL(outputFile).href}?cache=${Date.now()}`);
});

test.after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const okCharts = { status: "ok", charts: [{ slide: 1, id: "c1", type: "bar" }] };

function recorder(status = 200, body = { native_charts: { replaced: 1, skipped: [] } }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetchImpl };
}

test("o export do Next envia os gráficos nativos ao FastAPI com o cookie do usuário", async () => {
  const { calls, fetchImpl } = recorder();
  const result = await mod.postprocessPptxExport({
    path: "/app_data/exports/deck.pptx",
    nativeCharts: okCharts,
    cookieHeader: "presenton_session=abc",
    fetchImpl,
    env: {},
  });
  assert.deepEqual(result, { called: true, ok: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/v1\/ppt\/export\/postprocess-pptx$/);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Cookie, "presenton_session=abc");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    path: "/app_data/exports/deck.pptx",
    native_charts: okCharts,
  });
});

test("sem gráficos e sem a flag de fontes, o FastAPI não é chamado", async () => {
  for (const nativeCharts of [undefined, null, { status: "unavailable" }, { status: "ok", charts: [] }]) {
    const { calls, fetchImpl } = recorder();
    const result = await mod.postprocessPptxExport({
      path: "/app_data/exports/deck.pptx",
      nativeCharts,
      fetchImpl,
      env: {},
    });
    assert.deepEqual(result, { called: false, ok: true });
    assert.equal(calls.length, 0);
  }
});

test("PRESENTON_EMBED_FONTS=1 chama o FastAPI mesmo sem gráficos, sem enviar payload de gráficos", async () => {
  const { calls, fetchImpl } = recorder(200, { embedded_fonts: { embedded: { Inter: ["regular"] } } });
  const result = await mod.postprocessPptxExport({
    path: "/app_data/exports/deck.pptx",
    nativeCharts: undefined,
    cookieHeader: "presenton_session=abc",
    fetchImpl,
    env: { PRESENTON_EMBED_FONTS: "1" },
  });
  assert.deepEqual(result, { called: true, ok: true });
  assert.equal(JSON.parse(calls[0].init.body).native_charts, null);
});

test("PRESENTON_TEXT_SLACK=1 chama o FastAPI mesmo sem gráficos, fontes ou tema", async () => {
  const { calls, fetchImpl } = recorder(200, {});
  const result = await mod.postprocessPptxExport({
    path: "/app_data/exports/deck.pptx",
    nativeCharts: undefined,
    cookieHeader: "presenton_session=abc",
    fetchImpl,
    env: { PRESENTON_TEXT_SLACK: "1" },
  });
  assert.deepEqual(result, { called: true, ok: true });
  assert.equal(calls.length, 1);
});

test("falha ou recusa do FastAPI não derruba o export", async () => {
  const refused = recorder(403, { detail: "x" });
  assert.deepEqual(
    await mod.postprocessPptxExport({ path: "/a.pptx", nativeCharts: okCharts, cookieHeader: "c=1", fetchImpl: refused.fetchImpl, env: {} }),
    { called: true, ok: false },
  );
  const boom = async () => {
    throw new Error("ECONNREFUSED");
  };
  assert.deepEqual(
    await mod.postprocessPptxExport({ path: "/a.pptx", nativeCharts: okCharts, cookieHeader: "c=1", fetchImpl: boom, env: {} }),
    { called: true, ok: false },
  );
});

test("o wrapper repassa native_charts do runner ao pós-processamento só no PPTX", async () => {
  const source = await readFile(path.resolve("lib/run-bundled-presentation-export.ts"), "utf8");
  assert.match(source, /postprocessPptxExport/);
  assert.match(source, /format === "pptx"/);
  assert.match(source, /nativeCharts: responseData\?\.native_charts/);
});

test("com presentationId, o FastAPI é chamado para gravar o tema da marca, mesmo sem gráficos ou fontes", async () => {
  const { calls, fetchImpl } = recorder();
  const result = await mod.postprocessPptxExport({
    path: "/app_data/exports/deck.pptx",
    presentationId: "4d5c87d2-c125-4ad5-8996-a196c3f4e242",
    nativeCharts: undefined,
    cookieHeader: "presenton_session=abc",
    fetchImpl,
    env: {},
  });
  assert.deepEqual(result, { called: true, ok: true });
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    path: "/app_data/exports/deck.pptx",
    native_charts: null,
    presentation_id: "4d5c87d2-c125-4ad5-8996-a196c3f4e242",
  });
});
