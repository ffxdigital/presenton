// IA-1C, A3: o menu de atalhos e o contador de seções prontas saíram; as quatro seções seguem uma abaixo da outra.
export type BrandSectionId = "identidade" | "tipografia" | "rodape" | "conteudo";

/** Seção de cada campo com erro: uma seção recolhida com erro abre sozinha. */
const ISSUE_SECTION: Record<string, BrandSectionId> = {
  name: "identidade",
  primary: "identidade",
  background: "identidade",
  text: "identidade",
  card: "identidade",
  stroke: "identidade",
  graph: "identidade",
  footerText: "rodape",
  voice: "conteudo",
  company: "conteudo",
  tagline: "conteudo",
  audience: "conteudo",
  preferredTerms: "conteudo",
  bannedTerms: "conteudo",
};

export function sectionsWithIssues(issues: Record<string, string | undefined>): Set<BrandSectionId> {
  const found = new Set<BrandSectionId>();
  for (const [key, message] of Object.entries(issues)) {
    const section = ISSUE_SECTION[key];
    if (message && section) found.add(section);
  }
  return found;
}

/** Seções que começam abertas: a primeira; as outras abrem pelo menu ou ao clicar. */
export const DEFAULT_OPEN_SECTIONS: BrandSectionId[] = ["identidade"];

/** Alterações do formulário que ainda não foram salvas (ou logo importado pendente). */
export function isBrandFormDirty(current: unknown, saved: unknown, hasPendingLogo: boolean): boolean {
  return hasPendingLogo || JSON.stringify(current) !== JSON.stringify(saved);
}
