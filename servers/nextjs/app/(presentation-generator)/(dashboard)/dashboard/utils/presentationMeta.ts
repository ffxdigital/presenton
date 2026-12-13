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
