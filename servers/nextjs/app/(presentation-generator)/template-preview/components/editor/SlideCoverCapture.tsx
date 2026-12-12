"use client";

import { useEffect, useMemo, useRef } from "react";
import type { TemplateV2Layout } from "@/components/slide-editor/importing/template-v2-import";
import {
  EDITOR_STAGE_HEIGHT,
  EDITOR_STAGE_WIDTH,
} from "@/components/slide-editor/types";
import { TemplateV2HtmlSlidePreview } from "../../../components/TemplateV2HtmlSlidePreview";

type SlideCoverCaptureProps = {
  layout: TemplateV2Layout;
  fonts?: unknown;
  onReady: (element: HTMLElement) => void;
};

/**
 * Desenha o slide em tamanho natural, fora da área visível, para ser
 * rasterizado como capa. Usa a prévia HTML (a mesma da faixa de miniaturas),
 * que não carrega seleção, guias nem barras de ferramenta do editor.
 */
export function SlideCoverCapture({ layout, fonts, onReady }: SlideCoverCaptureProps) {
  const captureRef = useRef<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);
  // Atualiza a ref num efeito: escrever em ref durante a renderização quebra o lint do React.
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);
  const previewSlide = useMemo(() => ({ ui: layout }), [layout]);

  useEffect(() => {
    if (captureRef.current) onReadyRef.current(captureRef.current);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none"
      data-template-cover-capture="true"
      style={{
        position: "fixed",
        left: -(EDITOR_STAGE_WIDTH * 2),
        top: 0,
        zIndex: -1,
      }}
    >
      <div
        ref={captureRef}
        className="relative overflow-hidden bg-white"
        style={{ width: EDITOR_STAGE_WIDTH, height: EDITOR_STAGE_HEIGHT }}
      >
        <TemplateV2HtmlSlidePreview slide={previewSlide} fonts={fonts} fixedSize />
      </div>
    </div>
  );
}
