export type TemplateLibraryTab = "default" | "custom";

/** Subtítulo do cabeçalho da biblioteca: diz o que há na aba e quantos itens. */
export function templateLibrarySubtitle(tab: TemplateLibraryTab, count: number): string {
  if (tab === "custom") {
    if (count <= 0) return "Crie um template a partir de um .pptx da sua marca.";
    return `${count} ${count === 1 ? "template seu" : "templates seus"}, prontos para usar.`;
  }
  if (count <= 0) return "Escolha um estilo para começar sua apresentação.";
  return `${count} ${count === 1 ? "template pronto" : "templates prontos"} para começar em segundos.`;
}
