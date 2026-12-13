/** Subtítulo do painel: quantas apresentações existem (null = ainda carregando). */
export function dashboardSubtitle(count: number | null): string {
  if (count === null) return "Suas apresentações em um só lugar.";
  if (count === 0) return "Crie sua primeira apresentação em minutos.";
  return count === 1 ? "1 apresentação criada por você." : `${count} apresentações criadas por você.`;
}

export function slidesLabel(count?: number | null): string {
  const value = count ?? 0;
  return `${value} ${value === 1 ? "slide" : "slides"}`;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[*_#`>~[\]]/g, "")
    .toLowerCase()
    .trim();
}

/** Busca do painel: título sem acento nem markdown, todas as palavras precisam aparecer. */
export function filterPresentationsByQuery<T extends { title?: string | null }>(items: T[], query: string): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const title = normalize(item.title ?? "");
    return words.every((word) => title.includes(word));
  });
}
