// Verificação de renderização de slides: abre o deck num Chromium real e mede o
// que o modelo só consegue "prometer" (texto estourando, conteúdo fora do canvas,
// gráfico em branco, fonte que não carregou). Protótipo: só observa e relata, nunca
// bloqueia nem altera o export.

/**
 * Roda DENTRO da página. Recebe o seletor do invólucro do deck e devolve um relatório
 * por slide. Precisa ser autocontida (é serializada pelo Puppeteer).
 */
export function inPageMeasure(wrapperSelector, tolerance) {
  const wrapper = document.querySelector(wrapperSelector);
  if (!wrapper) return { error: `wrapper ${wrapperSelector} not found`, slides: [] };

  const describe = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    return `${el.tagName.toLowerCase()}${id}${cls ? "." + cls : ""}`;
  };
  const snippet = (el) => (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);

  const slides = [...wrapper.children].map((slide, index) => {
    const root = slide.getBoundingClientRect();
    const issues = [];
    for (const el of slide.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style") continue;

      if (tag === "canvas") {
        const ctx = el.getContext && el.getContext("2d");
        let blank = true;
        if (ctx && el.width && el.height) {
          try {
            const data = ctx.getImageData(0, 0, el.width, el.height).data;
            for (let i = 3; i < data.length; i += 4) {
              if (data[i] !== 0) { blank = false; break; }
            }
          } catch { blank = false; }
        } else blank = false; // WebGL ou tainted: não dá para afirmar
        if (blank) issues.push({ kind: "blank-canvas", element: describe(el) });
        continue;
      }

      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const clips = /(hidden|clip|auto|scroll)/.test(style.overflowY + style.overflowX);
      if (clips && (el.scrollHeight > el.clientHeight + tolerance || el.scrollWidth > el.clientWidth + tolerance)
        && el !== slide && el.clientHeight > 0) {
        issues.push({
          kind: "content-clipped",
          element: describe(el),
          text: snippet(el),
          overflowY: el.scrollHeight - el.clientHeight,
          overflowX: el.scrollWidth - el.clientWidth,
        });
      }
      if (hasOwnText && (rect.bottom > root.bottom + tolerance || rect.right > root.right + tolerance
        || rect.top < root.top - tolerance || rect.left < root.left - tolerance)) {
        issues.push({ kind: "text-outside-slide", element: describe(el), text: snippet(el) });
      }
    }
    // O próprio slide cortando conteúdo (root overflow-hidden é o caso típico).
    if (slide.scrollHeight > slide.clientHeight + tolerance || slide.scrollWidth > slide.clientWidth + tolerance) {
      issues.push({
        kind: "slide-content-clipped",
        element: describe(slide),
        overflowY: slide.scrollHeight - slide.clientHeight,
        overflowX: slide.scrollWidth - slide.clientWidth,
      });
    }
    return { index: index + 1, issues };
  });

  const loaded = [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, ""));
  const failed = [...document.fonts].filter((f) => f.status === "error").map((f) => f.family.replace(/["']/g, ""));
  return { slides, fonts: { loaded: [...new Set(loaded)], failed: [...new Set(failed)] } };
}

// O Puppeteer vem do runtime de export (presentation-export/node_modules), não da raiz.
export async function loadPuppeteer() {
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const here = createRequire(import.meta.url);
  const attempts = [
    () => import("puppeteer"),
    () => import(pathToFileURL(createRequire(here.resolve("@presenton/export-core")).resolve("puppeteer")).href),
    () => import(pathToFileURL(here.resolve("../presentation-export/node_modules/puppeteer")).href),
  ];
  for (const attempt of attempts) {
    try { const mod = await attempt(); return mod.default ?? mod; } catch { /* próxima */ }
  }
  return undefined;
}

/**
 * Abre `url` (ou `html`) e devolve { status, slides, fonts, issueCount }.
 * status: "ok" | "issues" | "unavailable" (sem Chromium) | "error".
 */
export async function checkRender({
  url,
  html,
  cookies,
  wrapperSelector = "#presentation-slides-wrapper",
  viewport = { width: 1280, height: 720 },
  tolerance = 2,
  settleMs = 1500,
  timeoutMs = 45000,
  launchOptions = {},
  puppeteerModule,
} = {}) {
  if (!url && !html) throw new Error("checkRender requires url or html");
  let puppeteer = puppeteerModule;
  if (!puppeteer) puppeteer = await loadPuppeteer();
  if (!puppeteer) return { status: "unavailable", reason: "puppeteer not installed", slides: [], issueCount: 0 };
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"], ...launchOptions });
  } catch (error) {
    return { status: "unavailable", reason: String(error.message || error).slice(0, 200), slides: [], issueCount: 0 };
  }
  try {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    if (cookies && url) {
      await page.setCookie(...Object.entries(cookies).map(([name, value]) => ({ name, value, url })));
    }
    if (url) await page.goto(url, { waitUntil: "networkidle0", timeout: timeoutMs });
    else await page.setContent(html, { waitUntil: "networkidle0", timeout: timeoutMs });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await new Promise((r) => setTimeout(r, settleMs)); // Chart.js e layout assentarem
    const report = await page.evaluate(inPageMeasure, wrapperSelector, tolerance);
    if (report.error) return { status: "error", reason: report.error, slides: [], issueCount: 0 };
    const issueCount = report.slides.reduce((n, s) => n + s.issues.length, 0) + report.fonts.failed.length;
    return { status: issueCount ? "issues" : "ok", ...report, issueCount };
  } catch (error) {
    return { status: "error", reason: String(error.message || error).slice(0, 200), slides: [], issueCount: 0 };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Roda DENTRO da página: lê a configuração de cada gráfico Chart.js do deck, com a
 * posição relativa ao slide, para reconstruí-lo como gráfico nativo do PowerPoint.
 * Só devolve o que sabe reproduzir; o resto entra em `skipped` e continua imagem.
 */
export function inPageExtractCharts(wrapperSelector) {
  const wrapper = document.querySelector(wrapperSelector);
  if (!wrapper) return { error: `wrapper ${wrapperSelector} not found`, charts: [], skipped: [] };
  const ChartLib = window.Chart;
  if (!ChartLib || !ChartLib.getChart) return { charts: [], skipped: [] };
  const SUPPORTED = new Set(["bar", "line", "pie", "doughnut", "radar", "scatter"]);
  const colorOf = (value) => (typeof value === "string" ? value : undefined);
  const charts = [];
  const skipped = [];
  [...wrapper.children].forEach((slide, slideIndex) => {
    const root = slide.getBoundingClientRect();
    for (const canvas of slide.querySelectorAll("canvas")) {
      const chart = ChartLib.getChart(canvas);
      if (!chart) continue;
      const rect = canvas.getBoundingClientRect();
      const where = { slide: slideIndex + 1, id: canvas.id || undefined };
      const type = chart.config.type;
      const datasets = chart.data.datasets || [];
      if (!SUPPORTED.has(type)) { skipped.push({ ...where, reason: `type:${type}` }); continue; }
      if (datasets.some((d) => d.type && d.type !== type)) { skipped.push({ ...where, reason: "mixed-types" }); continue; }
      const scatter = type === "scatter";
      const numeric = (d) => d.data.every((v) => v === null || typeof v === "number");
      const points = (d) => d.data.every((v) => v && typeof v === "object" && typeof v.x === "number" && typeof v.y === "number");
      if (datasets.length === 0 || (scatter ? !datasets.every(points) : !datasets.every(numeric))) {
        skipped.push({ ...where, reason: "unsupported-data" }); continue;
      }
      const options = chart.options || {};
      const scales = options.scales || {};
      const plugins = options.plugins || {};
      const series = datasets.map((dataset, i) => {
        const meta = chart.getDatasetMeta(i);
        const resolved = (meta.data || []).map((el) => el && el.options && el.options.backgroundColor);
        const border = (meta.data || []).map((el) => el && el.options && el.options.borderColor);
        return {
          label: dataset.label == null ? `Series ${i + 1}` : String(dataset.label),
          data: scatter ? dataset.data.map((p) => ({ x: p.x, y: p.y })) : dataset.data,
          colors: resolved.map(colorOf),
          borders: border.map(colorOf),
          fill: Boolean(dataset.fill),
        };
      });
      // Rótulos de valor do plugin datalabels (o modelo os usa em quase todo gráfico).
      // Lê a opção BRUTA: no objeto resolvido do Chart.js, acessar uma função a executa.
      const rawOptions = (chart.config && chart.config.options) || {};
      const dl = rawOptions.plugins && rawOptions.plugins.datalabels;
      let dataLabels;
      if (dl && typeof dl === "object" && dl.display !== false && typeof dl.display !== "function") {
        let prefix = "";
        let suffix = "";
        if (typeof dl.formatter === "function") {
          try {
            const out = String(dl.formatter(7531, { chart, dataIndex: 0, datasetIndex: 0, dataset: datasets[0] }));
            const at = out.indexOf("7531");
            if (at >= 0) { prefix = out.slice(0, at); suffix = out.slice(at + 4); }
          } catch { /* formatador não reproduzível: mostra o valor puro */ }
        }
        const font = dl.font && typeof dl.font === "object" ? dl.font : {};
        dataLabels = {
          prefix, suffix,
          color: colorOf(dl.color),
          size: typeof font.size === "number" ? font.size : undefined,
          bold: font.weight === "bold" || Number(font.weight) >= 600,
          anchor: typeof dl.anchor === "string" ? dl.anchor : undefined,
          align: typeof dl.align === "string" ? dl.align : undefined,
        };
      }
      // Escala fixa do eixo de valores (y; no gráfico horizontal, x).
      const valueScale = scales[options.indexAxis === "y" ? "x" : "y"] || {};
      const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
      const valueAxis = {
        min: num(valueScale.min), max: num(valueScale.max),
        step: valueScale.ticks && typeof valueScale.ticks === "object" ? num(valueScale.ticks.stepSize) : undefined,
      };
      charts.push({
        ...where,
        dataLabels,
        valueAxis,
        type,
        horizontal: options.indexAxis === "y",
        stacked: Boolean((scales.x && scales.x.stacked) || (scales.y && scales.y.stacked)),
        labels: (chart.data.labels || []).map((l) => (Array.isArray(l) ? l.join(" ") : String(l))),
        series,
        title: plugins.title && plugins.title.display && plugins.title.text ? String(plugins.title.text) : undefined,
        legend: {
          display: !(plugins.legend && plugins.legend.display === false),
          position: (plugins.legend && plugins.legend.position) || "top",
        },
        rect: { x: rect.left - root.left, y: rect.top - root.top, w: rect.width, h: rect.height },
        slideSize: { w: root.width, h: root.height },
      });
    }
  });
  return { charts, skipped };
}

/** Abre o deck e devolve { status, charts, skipped } para a conversão em gráficos nativos. */
export async function extractCharts({
  url,
  html,
  cookies,
  wrapperSelector = "#presentation-slides-wrapper",
  viewport = { width: 1280, height: 720 },
  settleMs = 1500,
  timeoutMs = 45000,
  launchOptions = {},
  puppeteerModule,
} = {}) {
  if (!url && !html) throw new Error("extractCharts requires url or html");
  const puppeteer = puppeteerModule || (await loadPuppeteer());
  if (!puppeteer) return { status: "unavailable", reason: "puppeteer not installed", charts: [], skipped: [] };
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"], ...launchOptions });
  } catch (error) {
    return { status: "unavailable", reason: String(error.message || error).slice(0, 200), charts: [], skipped: [] };
  }
  try {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    if (cookies && url) await page.setCookie(...Object.entries(cookies).map(([name, value]) => ({ name, value, url })));
    if (url) await page.goto(url, { waitUntil: "networkidle0", timeout: timeoutMs });
    else await page.setContent(html, { waitUntil: "networkidle0", timeout: timeoutMs });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await new Promise((r) => setTimeout(r, settleMs));
    const report = await page.evaluate(inPageExtractCharts, wrapperSelector);
    if (report.error) return { status: "error", reason: report.error, charts: [], skipped: [] };
    return { status: "ok", ...report };
  } catch (error) {
    return { status: "error", reason: String(error.message || error).slice(0, 200), charts: [], skipped: [] };
  } finally {
    await browser.close().catch(() => {});
  }
}
