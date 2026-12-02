import * as React from "react";

import { cn } from "@/lib/utils";

const TONES = {
  blue: "bg-brand-blue/10 text-brand-blue",
  red: "bg-brand-red/10 text-brand-red",
  yellow: "bg-brand-yellow/20 text-amber-700",
  green: "bg-brand-green/10 text-brand-green",
  dark: "bg-brand-dark/10 text-brand-dark",
} as const;

/** Ícone dentro de um quadrado de fundo suave, como nos cartões do site. */
export function IconChip({
  children,
  tone = "blue",
  className,
}: {
  children: React.ReactNode;
  tone?: keyof typeof TONES;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl [&_svg]:h-5 [&_svg]:w-5",
        TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
