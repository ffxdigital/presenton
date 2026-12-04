import assert from "node:assert/strict";
import test from "node:test";
import { checkRender } from "./render-check.mjs";

const deck = (...slides) =>
  `<!DOCTYPE html><html><body style="margin:0"><div id="presentation-slides-wrapper">${slides.join("")}</div></body></html>`;
const slide = (inner) =>
  `<section style="position:relative;width:1280px;height:720px;overflow:hidden;background:#fff">${inner}</section>`;

// Sem Chromium (ex.: ambiente enxuto) os testes de navegador são pulados, não falham.
const probe = await checkRender({ html: deck(slide("<p>x</p>")), settleMs: 0 });
const browserTest = (name, fn) => test(name, { skip: probe.status === "unavailable" && "Chromium indisponível" }, fn);

test("sem Chromium devolve status unavailable em vez de lançar", async () => {
  const fake = { launch: async () => { throw new Error("no chrome"); } };
  const result = await checkRender({ html: deck(slide("")), puppeteerModule: fake });
  assert.equal(result.status, "unavailable");
  assert.match(result.reason, /no chrome/);
});

test("exige url ou html", async () => {
  await assert.rejects(() => checkRender({}), /url or html/);
});

browserTest("slide que cabe no canvas passa limpo", async () => {
  const result = await checkRender({ html: deck(slide('<h1 style="margin:40px">Título</h1><p style="margin:40px">Texto curto</p>')), settleMs: 0 });
  assert.equal(result.status, "ok");
  assert.equal(result.slides.length, 1);
  assert.equal(result.issueCount, 0);
});

browserTest("texto que estoura o slide é apontado com o número do slide", async () => {
  const long = "<p style=\"margin:0;font-size:40px\">linha</p>".repeat(40);
  const result = await checkRender({ html: deck(slide("<p>ok</p>"), slide(long)), settleMs: 0 });
  assert.equal(result.status, "issues");
  assert.equal(result.slides[0].issues.length, 0);
  const kinds = result.slides[1].issues.map((i) => i.kind);
  assert.ok(kinds.includes("slide-content-clipped"), kinds.join());
  assert.ok(result.slides[1].issues.find((i) => i.kind === "slide-content-clipped").overflowY > 0);
});

browserTest("texto posicionado fora do canvas é apontado", async () => {
  const result = await checkRender({
    html: deck(slide('<div style="position:absolute;left:1200px;top:100px;width:300px">fora da borda</div>')),
    settleMs: 0,
  });
  assert.ok(result.slides[0].issues.some((i) => i.kind === "text-outside-slide"));
});

browserTest("caixa de texto com overflow oculto cortando conteúdo é apontada", async () => {
  const result = await checkRender({
    html: deck(slide('<div style="width:200px;height:30px;overflow:hidden"><p style="font-size:30px">uma<br>duas<br>três<br>quatro</p></div>')),
    settleMs: 0,
  });
  assert.ok(result.slides[0].issues.some((i) => i.kind === "content-clipped"));
});

browserTest("canvas sem desenho é apontado; canvas desenhado não", async () => {
  const blank = '<canvas id="vazio" width="300" height="200"></canvas>';
  const drawn = '<canvas id="cheio" width="300" height="200"></canvas><script>var c=document.getElementById("cheio").getContext("2d");c.fillStyle="#f00";c.fillRect(0,0,50,50)</script>';
  const result = await checkRender({ html: deck(slide(blank), slide(drawn)), settleMs: 0 });
  assert.ok(result.slides[0].issues.some((i) => i.kind === "blank-canvas"));
  assert.equal(result.slides[1].issues.length, 0);
});

browserTest("invólucro ausente vira status error", async () => {
  const result = await checkRender({ html: "<html><body><p>sem deck</p></body></html>", settleMs: 0 });
  assert.equal(result.status, "error");
});

test("o runner sobrevive sem render-check.mjs ao lado e deixa o check desligado por padrão", async () => {
  const { readFileSync } = await import("node:fs");
  const runner = readFileSync(new URL("./run-presentation-export.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(runner, /^import .* from "\.\/render-check\.mjs"/m, "import estático quebraria o runner copiado sozinho");
  assert.match(runner, /PRESENTON_RENDER_CHECK !== "1"/);
});
