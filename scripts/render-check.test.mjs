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

test("a flag PRESENTON_RENDER_CHECK chega ao container e está documentada", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  for (const compose of ["docker-compose.yml", "deploy/hostinger/docker-compose.yml"]) {
    for (const flag of ["PRESENTON_RENDER_CHECK", "PRESENTON_NATIVE_CHARTS", "PRESENTON_EMBED_FONTS"]) {
      assert.match(read(compose), new RegExp(`${flag}=\\$\\{${flag}:-\\}`), `${compose} ${flag}`);
    }
  }
  for (const flag of ["PRESENTON_RENDER_CHECK", "PRESENTON_NATIVE_CHARTS", "PRESENTON_EMBED_FONTS"]) assert.match(read("README.md"), new RegExp(flag));
});

import { extractCharts } from "./render-check.mjs";

const chartDeck = (config, extra = "") => `<!DOCTYPE html><html><body style="margin:0">
<script>${chartLibStub()}</script>
<div id="presentation-slides-wrapper"><section style="position:relative;width:1280px;height:720px;overflow:hidden">
<div style="position:absolute;left:48px;top:127px;width:400px;height:300px"><canvas id="c1" width="400" height="300"></canvas></div>${extra}
</section></div><script>${config}</script></body></html>`;

// Stub mínimo da API do Chart.js usada pelo extrator (getChart, config, data, options, getDatasetMeta).
function chartLibStub() {
  return `window.__charts=new Map();window.Chart=function(canvas,cfg){this.config=cfg;this.data=cfg.data;this.options=cfg.options||{};
  this.getDatasetMeta=function(i){var d=cfg.data.datasets[i];var c=[].concat(d.backgroundColor||[]);var b=[].concat(d.borderColor||[]);
  return{data:cfg.data.labels.map(function(_,j){return{options:{backgroundColor:c[j%c.length],borderColor:b[j%b.length]}}})}};
  window.__charts.set(canvas,this)};window.Chart.getChart=function(c){return window.__charts.get(c)};`;
}

const bar = `new Chart(document.getElementById("c1"),{type:"bar",data:{labels:["A","B"],datasets:[{label:"S",data:[1,2],backgroundColor:"#155DFC"}]},options:{plugins:{title:{display:true,text:"Vendas"},legend:{position:"bottom"}}}});`;

browserTest("extractCharts lê tipo, dados, cores, título e posição relativa ao slide", async () => {
  const result = await extractCharts({ html: chartDeck(bar), settleMs: 0 });
  assert.equal(result.status, "ok");
  assert.equal(result.charts.length, 1);
  const [chart] = result.charts;
  assert.equal(chart.slide, 1);
  assert.equal(chart.type, "bar");
  assert.deepEqual(chart.labels, ["A", "B"]);
  assert.deepEqual(chart.series[0].data, [1, 2]);
  assert.equal(chart.series[0].colors[0], "#155DFC");
  assert.equal(chart.title, "Vendas");
  assert.equal(chart.legend.position, "bottom");
  assert.deepEqual(chart.rect, { x: 48, y: 127, w: 400, h: 300 });
  assert.deepEqual(chart.slideSize, { w: 1280, h: 720 });
});

browserTest("extractCharts lê rótulos de valor (com sufixo do formatador) e escala do eixo, sem executar funções do resolvedor", async () => {
  const config = `new Chart(document.getElementById("c1"),{type:"bar",data:{labels:["A","B"],datasets:[{data:[1,2],backgroundColor:["#111","#222"]}]},options:{indexAxis:"y",scales:{x:{min:0,max:55,ticks:{stepSize:10}}},plugins:{datalabels:{display:true,anchor:"end",align:"end",color:"#123",font:{size:17,weight:"bold"},formatter:function(v){return v+" GW"}}}}});`;
  const result = await extractCharts({ html: chartDeck(config), settleMs: 0 });
  const [chart] = result.charts;
  assert.deepEqual(chart.dataLabels, { prefix: "", suffix: " GW", color: "#123", size: 17, bold: true, anchor: "end", align: "end" });
  assert.deepEqual(chart.valueAxis, { min: 0, max: 55, step: 10 });
});

browserTest("extractCharts sem datalabels não inventa rótulos e tolera formatador que lança", async () => {
  const none = await extractCharts({ html: chartDeck(bar), settleMs: 0 });
  assert.equal(none.charts[0].dataLabels, undefined);
  const throwing = `new Chart(document.getElementById("c1"),{type:"bar",data:{labels:["A"],datasets:[{data:[1]}]},options:{plugins:{datalabels:{display:true,formatter:function(v,ctx){return ctx.nope.x}}}}});`;
  const result = await extractCharts({ html: chartDeck(throwing), settleMs: 0 });
  assert.deepEqual([result.charts.length, result.charts[0].dataLabels.suffix], [1, ""]);
});

browserTest("extractCharts pula o que não sabe reproduzir (tipo misto, dados não numéricos, tipo exótico)", async () => {
  const mixed = `new Chart(document.getElementById("c1"),{type:"bar",data:{labels:["A"],datasets:[{data:[1]},{type:"line",data:[2]}]}});`;
  const bubble = `new Chart(document.getElementById("c1"),{type:"bubble",data:{labels:["A"],datasets:[{data:[{x:1,y:1,r:3}]}]}});`;
  const text = `new Chart(document.getElementById("c1"),{type:"bar",data:{labels:["A"],datasets:[{data:["x"]}]}});`;
  const reasons = [];
  for (const config of [mixed, bubble, text]) {
    const result = await extractCharts({ html: chartDeck(config), settleMs: 0 });
    assert.equal(result.charts.length, 0);
    reasons.push(result.skipped[0].reason);
  }
  assert.deepEqual(reasons, ["mixed-types", "type:bubble", "unsupported-data"]);
});

browserTest("extractCharts sem Chart.js na página devolve lista vazia, sem erro", async () => {
  const html = `<html><body><div id="presentation-slides-wrapper"><section style="width:1280px;height:720px"></section></div></body></html>`;
  const result = await extractCharts({ html, settleMs: 0 });
  assert.deepEqual([result.status, result.charts.length], ["ok", 0]);
});

test("extractCharts exige url ou html e degrada sem Chromium", async () => {
  await assert.rejects(() => extractCharts({}), /url or html/);
  const fake = { launch: async () => { throw new Error("no chrome"); } };
  assert.equal((await extractCharts({ html: "<p/>", puppeteerModule: fake })).status, "unavailable");
});

test("o runner só extrai gráficos com PRESENTON_NATIVE_CHARTS=1, só para pptx, e importa o módulo tarde", async () => {
  const { readFileSync } = await import("node:fs");
  const runner = readFileSync(new URL("./run-presentation-export.mjs", import.meta.url), "utf8");
  assert.match(runner, /PRESENTON_NATIVE_CHARTS !== "1"/);
  assert.match(runner, /task\.format !== "pptx"/);
  assert.doesNotMatch(runner, /^import .* from "\.\/render-check\.mjs"/m);
});
