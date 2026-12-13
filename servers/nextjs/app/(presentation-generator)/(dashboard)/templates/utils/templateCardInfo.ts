const BRAND_PREFIX = /^Rainha do PPT\s*[-–—]\s*/i;

/** Templates da marca (pasta `templates/rainha-*`). */
export function isBrandTemplate(template: { id?: string | null }): boolean {
  return (template.id ?? "").startsWith("rainha-");
}

/** Nome sem o prefixo "Rainha do PPT - ", que se repete em todo card. */
export function templateDisplayName(name?: string | null): string {
  const clean = (name ?? "").replace(BRAND_PREFIX, "").trim();
  return clean || (name ?? "").trim() || "Sem nome";
}

/** Linha de apoio do card: o "Indicado para" da descrição, ou a descrição inteira. */
export function templateUseCase(description?: string | null): string {
  const text = (description ?? "").trim();
  const match = text.match(/Indicado para:\s*(.+)$/i);
  return (match ? match[1] : text).replace(/\.\s*$/, "").trim();
}

export function templateLayoutsLabel(count?: number | null): string {
  const value = count ?? 0;
  return `${value} ${value === 1 ? "layout" : "layouts"}`;
}

/** Na aba padrão, templates da marca vêm antes dos genéricos, mantendo a ordem escolhida. */
export function brandFirst<T extends { id?: string | null }>(items: T[]): T[] {
  return [...items.filter(isBrandTemplate), ...items.filter((item) => !isBrandTemplate(item))];
}
