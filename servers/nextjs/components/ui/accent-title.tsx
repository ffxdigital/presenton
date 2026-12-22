import * as React from "react";

import { cn } from "@/lib/utils";

const ACCENT_TEXT = {
  blue: "text-brand-blue",
  red: "brand-accent-text",
  yellow: "text-brand-yellow",
  green: "text-brand-green",
} as const;

/** Título com um trecho em cor de destaque, no estilo do site da Rainha do PPT. */
export function AccentTitle({
  children,
  accent,
  color = "red",
  className,
}: {
  children?: React.ReactNode;
  accent: React.ReactNode;
  color?: keyof typeof ACCENT_TEXT;
  className?: string;
}) {
  return (
    <span className={className}>
      {children}
      {children ? " " : null}
      <span className={cn(ACCENT_TEXT[color])}>{accent}</span>
    </span>
  );
}
