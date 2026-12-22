import * as React from "react"

import { cn } from "@/lib/utils"

export type CardAccent = "blue" | "red" | "yellow" | "dark" | "green"

const ACCENT_BAR: Record<CardAccent, string> = {
  blue: "before:bg-brand-blue",
  red: "before:bg-brand-red",
  yellow: "before:bg-brand-yellow",
  dark: "before:bg-brand-dark",
  green: "before:bg-brand-green",
}

const ACCENT_CYCLE: CardAccent[] = ["blue", "red", "yellow", "dark"]

/** Escolhe sempre a mesma cor de faixa para a mesma chave (id, nome...). */
export function accentFromKey(key: string | number | null | undefined): CardAccent {
  const text = String(key ?? "")
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  return ACCENT_CYCLE[hash % ACCENT_CYCLE.length]
}

type CardProps = React.HTMLAttributes<HTMLDivElement> & { accent?: CardAccent }

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, accent, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-[20px] border bg-card text-card-foreground shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        accent &&
          cn(
            "relative overflow-hidden before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-[3px] before:content-['']",
            ACCENT_BAR[accent]
          ),
        className
      )}
      {...props}
    />
  )
)
Card.displayName = "Card"

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
))
CardHeader.displayName = "CardHeader"

const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn("font-display font-bold leading-tight tracking-[-0.02em]", className)}
    {...props}
  />
))
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
))
CardContent.displayName = "CardContent"

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
))
CardFooter.displayName = "CardFooter"

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }
