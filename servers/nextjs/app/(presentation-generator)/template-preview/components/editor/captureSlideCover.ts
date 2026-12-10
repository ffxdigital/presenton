"use client";

import { toJpeg } from "html-to-image";
import {
  EDITOR_STAGE_HEIGHT,
  EDITOR_STAGE_WIDTH,
} from "@/components/slide-editor/types";

const READY_TIMEOUT_MS = 8000;
const POLL_INTERVAL_MS = 50;

function nextFrame() {
  return new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
}

async function waitUntil(check: () => boolean, timeoutMs = READY_TIMEOUT_MS) {
  const startedAt = Date.now();
  while (!check()) {
    if (Date.now() - startedAt > timeoutMs) return;
    await new Promise((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

function chartsSettled(element: HTMLElement) {
  const scope = element.querySelector<HTMLElement>("[data-tailwind-runtime-scope]");
  if (!scope) return true;
  const state = scope.dataset.presentonCharts;
  return state === "ready" || state === "error";
}

function previewVisible(element: HTMLElement) {
  const scope = element.querySelector<HTMLElement>("[data-tailwind-runtime-scope]");
  const viewport = scope?.parentElement;
  return !viewport || viewport.style.opacity !== "0";
}

async function waitForImages(element: HTMLElement) {
  const images = Array.from(element.querySelectorAll("img"));
  await Promise.all(
    images.map((image) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        }),
    ),
  );
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

/**
 * Rasteriza a prévia HTML de um slide (1280x720) em JPEG.
 *
 * Espera fontes, imagens e gráficos antes de capturar. Se o embutimento das
 * fontes falhar (folha de estilo de outra origem, por exemplo), tenta de novo
 * sem embuti-las para ainda entregar uma capa.
 */
export async function captureSlideCoverBlob(element: HTMLElement): Promise<Blob> {
  await nextFrame();
  await waitUntil(() => previewVisible(element) && chartsSettled(element));
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }
  await waitForImages(element);
  await nextFrame();

  const options = {
    width: EDITOR_STAGE_WIDTH,
    height: EDITOR_STAGE_HEIGHT,
    canvasWidth: EDITOR_STAGE_WIDTH,
    canvasHeight: EDITOR_STAGE_HEIGHT,
    pixelRatio: 1,
    quality: 0.9,
    backgroundColor: "#ffffff",
  };

  try {
    return await dataUrlToBlob(await toJpeg(element, options));
  } catch {
    return dataUrlToBlob(await toJpeg(element, { ...options, skipFonts: true }));
  }
}
