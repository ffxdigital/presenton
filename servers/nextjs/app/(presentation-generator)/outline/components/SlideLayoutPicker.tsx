"use client";

import { memo, useMemo, useState } from "react";
import { LayoutTemplate, Sparkles } from "lucide-react";

import { useNearViewport } from "@/app/hooks/useNearViewport";
import { EDITOR_STAGE_HEIGHT, EDITOR_STAGE_WIDTH } from "@/components/slide-editor/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { TemplateV2HtmlSlidePreview } from "../../components/TemplateV2HtmlSlidePreview";
import { templateLayoutId, templateLayoutIndex, templateLayoutLabel } from "../utils/slideLayoutChoice";

/** Layouts do template escolhido, compartilhados por todos os slides do roteiro. */
export type SlideLayoutOptions = {
  layouts: readonly unknown[];
  fonts?: unknown;
  loading: boolean;
  onChoose: (slideIndex: number, layoutId: string | null) => void;
};

const PICKER_WIDTH = 220;
const BADGE_WIDTH = 96;
// Altura do botão com a miniatura (miniatura + borda e respiro do botão). O
// botão sem escolha ("Automático") usa a mesma altura, para o card do roteiro
// não crescer quando um layout é escolhido.
const BADGE_HEIGHT = Math.ceil(BADGE_WIDTH * (EDITOR_STAGE_HEIGHT / EDITOR_STAGE_WIDTH)) + 10;

const LayoutThumbnail = memo(function LayoutThumbnail({
  layout,
  fonts,
  width,
  eager = false,
}: {
  layout: unknown;
  fonts?: unknown;
  width: number;
  eager?: boolean;
}) {
  const scale = width / EDITOR_STAGE_WIDTH;
  const previewSlide = useMemo(() => ({ ui: layout }), [layout]);
  const { isNearViewport, ref } = useNearViewport<HTMLSpanElement>({
    forceActive: eager,
    rootMargin: "200px 0px",
  });
  return (
    <span
      ref={ref}
      className="block overflow-hidden rounded-[6px] border border-[#E7E7E7] bg-white"
      style={{ width, height: EDITOR_STAGE_HEIGHT * scale }}
    >
      <span
        className="pointer-events-none block"
        style={{
          width: EDITOR_STAGE_WIDTH,
          height: EDITOR_STAGE_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {isNearViewport ? <TemplateV2HtmlSlidePreview slide={previewSlide} fonts={fonts} fixedSize /> : null}
      </span>
    </span>
  );
});

export function SlideLayoutPicker({
  slideIndex,
  layoutId,
  options,
}: {
  /** Posição do slide no roteiro (base 0). */
  slideIndex: number;
  layoutId?: string;
  options: SlideLayoutOptions;
}) {
  const [open, setOpen] = useState(false);
  const { layouts, fonts, loading, onChoose } = options;
  const chosenIndex = templateLayoutIndex(layouts, layoutId);
  const chosen = chosenIndex >= 0 ? layouts[chosenIndex] : null;
  const choose = (next: string | null) => {
    onChoose(slideIndex, next);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        data-testid="slide-layout-button"
        aria-label={`Layout do slide ${slideIndex + 1}: ${templateLayoutLabel(layouts, layoutId)}. Trocar layout`}
        disabled={loading || layouts.length === 0}
        onClick={() => setOpen(true)}
        style={{ minHeight: BADGE_HEIGHT }}
        className={cn(
          "inline-flex w-fit items-center gap-2 rounded-[8px] border px-2 py-1 text-left font-syne text-xs transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]/30 disabled:cursor-not-allowed disabled:opacity-50",
          chosen
            ? "border-[#B4DEFE] bg-[#F5FBFF] text-[#0064B0]"
            : "border-[#EDEEEF] bg-white text-[#666666] hover:border-[#B4DEFE] hover:text-[#0064B0]",
        )}
      >
        {chosen ? (
          <LayoutThumbnail layout={chosen} fonts={fonts} width={BADGE_WIDTH} eager />
        ) : (
          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
        )}
        <span>
          {loading ? "Carregando layouts…" : `Layout: ${templateLayoutLabel(layouts, layoutId)}`}
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-[760px] overflow-y-auto font-syne">
          <DialogHeader>
            <DialogTitle>Layout do slide {slideIndex + 1}</DialogTitle>
            <DialogDescription>
              Escolha como este slide vai ficar. Em “Automático”, a IA escolhe o layout que combina com o conteúdo.
            </DialogDescription>
          </DialogHeader>
          <div role="listbox" aria-label="Layouts do template" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <button
              type="button"
              role="option"
              aria-selected={!chosen}
              onClick={() => choose(null)}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-[10px] border-2 p-2 text-sm",
                !chosen ? "border-[#0078D4] bg-[#F5FBFF] text-[#0064B0]" : "border-[#EDEEEF] text-[#666666] hover:border-[#B4DEFE]",
              )}
              style={{ minHeight: EDITOR_STAGE_HEIGHT * (PICKER_WIDTH / EDITOR_STAGE_WIDTH) + 30 }}
            >
              <Sparkles aria-hidden="true" className="h-5 w-5" />
              Automático
            </button>
            {layouts.map((layout, index) => {
              const id = templateLayoutId(layout);
              if (!id) return null;
              const selected = index === chosenIndex;
              return (
                <button
                  key={id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(id)}
                  className={cn(
                    "flex flex-col gap-1 rounded-[10px] border-2 p-1.5 text-left text-xs",
                    selected ? "border-[#0078D4] bg-[#F5FBFF]" : "border-transparent hover:border-[#B4DEFE]",
                  )}
                >
                  <LayoutThumbnail layout={layout} fonts={fonts} width={PICKER_WIDTH} />
                  <span className="flex items-center gap-1 px-0.5 text-[#191919]">
                    <LayoutTemplate aria-hidden="true" className="h-3 w-3 text-[#9A9AA5]" />
                    Layout {index + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
