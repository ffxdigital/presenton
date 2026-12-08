"use client";

import React, { createContext, useContext, useMemo } from "react";
import { buildBrandRecolor, type BrandRecolor } from "@/lib/brand-recolor";

const BrandRecolorContext = createContext<BrandRecolor | null>(null);

/**
 * Faz os slides de template dentro dele usarem as cores do kit de marca da
 * apresentação (`theme.source === "brand_kit"`). Fora do provider, e em decks
 * sem kit, os slides seguem com as cores do template.
 */
export function BrandRecolorProvider({
  theme,
  children,
}: {
  theme: unknown;
  children: React.ReactNode;
}) {
  const recolor = useMemo(() => buildBrandRecolor(theme), [theme]);
  return (
    <BrandRecolorContext.Provider value={recolor}>
      {children}
    </BrandRecolorContext.Provider>
  );
}

export function useBrandRecolor(): BrandRecolor | null {
  return useContext(BrandRecolorContext);
}
