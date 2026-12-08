"use client";
import React, { useEffect, useState } from "react";

import {
  BRAND_LOGO_MARGIN,
  BRAND_LOGO_MAX_HEIGHT,
  BRAND_LOGO_MAX_WIDTH,
  pickBrandLogoSrc,
  shouldDrawBrandLogoOverlay,
} from "@/lib/brand-kit";

/**
 * Camada fixa com o logo do kit no canto inferior direito do slide (canvas
 * 1280x720), só para o que não tem o logo como elemento próprio: apresentações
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
  const src = shouldDrawBrandLogoOverlay(theme, slide) ? pickBrandLogoSrc(theme) : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return null;
  return (
    <img
      src={src}
      alt=""
      data-brand-logo
      onError={() => setFailed(true)}
      draggable={false}
      style={{
        position: "absolute",
        right: BRAND_LOGO_MARGIN,
        bottom: BRAND_LOGO_MARGIN,
        maxWidth: BRAND_LOGO_MAX_WIDTH,
        maxHeight: BRAND_LOGO_MAX_HEIGHT,
        objectFit: "contain",
        pointerEvents: "none",
        zIndex: 20,
      }}
    />
  );
}
