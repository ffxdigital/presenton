/**
 * Layout escolhido pelo usuário para cada slide do roteiro.
 *
 * A escolha mora no próprio item do roteiro (`layoutId`), então acompanha o
 * slide quando ele é reordenado ou apagado. No `/prepare` ela vai num campo
 * separado (`slide_layouts`, o `id` do layout do template ou `null` =
 * automático); o texto do roteiro segue só com `content`.
 */

export type OutlineSlide = { content: string; layoutId?: string };

/** `id` do layout como o backend o lê (`layouts[].id`); sem `id`, não é escolhível. */
export function templateLayoutId(layout: unknown): string | null {
  if (!layout || typeof layout !== "object") return null;
  const id = (layout as { id?: unknown }).id;
  if (typeof id === "number") return String(id);
  return typeof id === "string" && id.trim() ? id : null;
}

/** Posição (base 0) do layout no template, ou -1. */
export function templateLayoutIndex(layouts: readonly unknown[], layoutId: string | undefined): number {
  if (!layoutId) return -1;
  return layouts.findIndex((layout) => templateLayoutId(layout) === layoutId);
}

/** Nome exibido do layout: "Layout 3" (as descrições do template são em inglês). */
export function templateLayoutLabel(layouts: readonly unknown[], layoutId: string | undefined): string {
  const index = templateLayoutIndex(layouts, layoutId);
  return index >= 0 ? `Layout ${index + 1}` : "Automático";
}

export function setSlideLayout(
  outlines: readonly OutlineSlide[],
  index: number,
  layoutId: string | null,
): OutlineSlide[] {
  return outlines.map((outline, position) => {
    if (position !== index) return outline;
    const { layoutId: _previous, ...rest } = outline;
    return layoutId ? { ...rest, layoutId } : rest;
  });
}

export function hasSlideLayouts(outlines: readonly OutlineSlide[]): boolean {
  return outlines.some((outline) => Boolean(outline.layoutId));
}

/** Remove todas as escolhas (ao trocar de template, os layouts são outros). */
export function clearSlideLayouts(outlines: readonly OutlineSlide[]): OutlineSlide[] {
  if (!hasSlideLayouts(outlines)) return outlines as OutlineSlide[];
  return outlines.map(({ layoutId: _layoutId, ...rest }) => rest);
}

/**
 * Leva as escolhas para um roteiro recarregado (ex.: edição pelo chat).
 * Só quando o número de slides não mudou; senão, a posição não diz mais nada.
 */
export function keepSlideLayouts(
  previous: readonly OutlineSlide[],
  next: readonly OutlineSlide[],
): OutlineSlide[] {
  if (previous.length !== next.length || !hasSlideLayouts(previous)) return next as OutlineSlide[];
  return next.map((outline, index) =>
    previous[index]?.layoutId ? { ...outline, layoutId: previous[index].layoutId } : outline,
  );
}

/** Corpo do `/prepare`: roteiro só com texto e, se houver escolha, `slide_layouts`. */
export function prepareOutlinePayload(outlines: readonly OutlineSlide[]): {
  outlines: { content: string }[];
  slide_layouts?: (string | null)[];
} {
  const payload: { outlines: { content: string }[]; slide_layouts?: (string | null)[] } = {
    outlines: outlines.map((outline) => ({ content: outline.content })),
  };
  if (hasSlideLayouts(outlines)) {
    payload.slide_layouts = outlines.map((outline) => outline.layoutId ?? null);
  }
  return payload;
}
