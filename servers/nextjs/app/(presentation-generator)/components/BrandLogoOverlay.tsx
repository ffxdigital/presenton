"use client";
import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";

import type { RootState } from "@/store/store";

import {
  BRAND_LOGO_MARGIN,
  brandLogoPlacement,
  pickBrandLogoSrc,
  shouldDrawBrandLogoOverlay,
} from "@/lib/brand-kit";

/**
 * Camada fixa com o logo do kit no slide (canvas 1280x720), no canto, tamanho e
 * escopo escolhidos no kit (`brandLogoPlacement`; capa e último slide saem maiores), só para o que não tem o logo como elemento próprio: apresentações
 * criadas antes do logo virar elemento e slides em HTML do modo Inteligente
 * (ver `shouldDrawBrandLogoOverlay`). Sem logo no tema, não renderiza nada; se a
 * imagem falhar ao carregar, some em vez de quebrar.
 */
export default function BrandLogoOverlay({
  theme,
  slide,
}: {
  theme?: unknown;
  slide?: unknown;
}) {
  const slideCount = useSelector(
    (state: RootState) => state.presentationGeneration?.presentationData?.slides?.length ?? null
  );
  const rawIndex = (slide as { index?: unknown } | null | undefined)?.index;
  const placement = brandLogoPlacement(
    theme,
    typeof rawIndex === "number" ? rawIndex : null,
    slideCount
  );
  const src =
    placement && shouldDrawBrandLogoOverlay(theme, slide) ? pickBrandLogoSrc(theme) : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed || !placement) return null;
  return (
    <img
      src={src}
      alt=""
      data-brand-logo
      onError={() => setFailed(true)}
      draggable={false}
      style={{
        position: "absolute",
        ...(placement.position.endsWith("left")
          ? { left: BRAND_LOGO_MARGIN }
          : { right: BRAND_LOGO_MARGIN }),
        ...(placement.position.startsWith("top")
          ? { top: BRAND_LOGO_MARGIN }
          : { bottom: BRAND_LOGO_MARGIN }),
        maxWidth: placement.maxWidth,
        maxHeight: placement.maxHeight,
        objectFit: "contain",
        pointerEvents: "none",
        zIndex: 20,
      }}
    />
  );
}
