"use client";
import React, { useEffect, useState } from "react";

import {
  BRAND_LOGO_MARGIN,
  BRAND_LOGO_MAX_HEIGHT,
  BRAND_LOGO_MAX_WIDTH,
  pickBrandLogoSrc,
} from "@/lib/brand-kit";

/**
 * Logo do kit de marca no canto inferior direito do slide (canvas 1280x720).
 * Mesmo componente no editor, no modo apresentação e na página de exportação,
 * para o PPTX/PDF sair igual ao que se vê na tela. Sem logo no tema, não
 * renderiza nada; se a imagem falhar ao carregar, some em vez de quebrar.
 */
export default function BrandLogoOverlay({ theme }: { theme?: unknown }) {
  const src = pickBrandLogoSrc(theme);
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
