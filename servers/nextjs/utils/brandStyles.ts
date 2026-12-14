// Estilos da Rainha: kits prontos do servidor para quem não tem identidade visual.
// Valem nos dois modos: no Padrão o estilo vem com o template de origem; no
// Inteligente a IA desenha os layouts com as cores e fontes do estilo.
export function buildBrandStyleId(selectedId: string | null): string | undefined {
  return selectedId || undefined;
}
