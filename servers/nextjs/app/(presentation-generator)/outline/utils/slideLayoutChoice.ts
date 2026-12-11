/**
 * Layout escolhido pelo usuário para cada slide do roteiro.
 *
 * A escolha mora no próprio item do roteiro (`layoutId`), então acompanha o
 * slide quando ele é reordenado ou apagado. No `/prepare` ela vai num campo
 * separado (`slide_layouts`, o `id` do layout do template ou `null` =
 * automático); o texto do roteiro segue só com `content`.
 * Quando o roteiro é recarregado do servidor (chat), `keepSlideLayouts`
 * devolve as escolhas, mesmo se slides entraram ou saíram.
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
 *
 * Com o mesmo número de slides, vale a posição (o chat pode reescrever o
 * texto). Com slides a mais ou a menos, a posição não diz mais nada; então
 * cada slide recarregado herda a escolha do slide anterior de texto idêntico,
 * respeitando a ordem. Slide novo ou reescrito fica em "Automático".
 */
export function keepSlideLayouts(
  previous: readonly OutlineSlide[],
  next: readonly OutlineSlide[],
): OutlineSlide[] {
  if (!hasSlideLayouts(previous)) return next as OutlineSlide[];
  if (previous.length === next.length) {
    return next.map((outline, index) =>
      previous[index]?.layoutId ? { ...outline, layoutId: previous[index].layoutId } : outline,
    );
  }
  let cursor = 0;
  return next.map((outline) => {
    const text = outline.content.trim();
    for (let candidate = cursor; candidate < previous.length; candidate += 1) {
      if (previous[candidate].content.trim() !== text) continue;
      cursor = candidate + 1;
      const layoutId = previous[candidate].layoutId;
      return layoutId ? { ...outline, layoutId } : outline;
    }
    return outline;
  });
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
