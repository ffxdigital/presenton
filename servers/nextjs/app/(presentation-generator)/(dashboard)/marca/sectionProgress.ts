import type { BrandKitForm } from "@/lib/brand-kit";

export type BrandSectionId = "identidade" | "tipografia" | "slides" | "conteudo";

export const BRAND_SECTIONS: { id: BrandSectionId; label: string }[] = [
  { id: "identidade", label: "Identidade" },
  { id: "tipografia", label: "Tipografia" },
  { id: "slides", label: "Slides" },
  { id: "conteudo", label: "Conteúdo" },
];

type ProgressInput = Pick<
  BrandKitForm,
  "name" | "primary" | "headingFont" | "bodyFont" | "footerText" | "closingMessage" | "closingContact" | "voice" | "company"
>;

/** Quais seções já têm o essencial preenchido, para o menu marcar com check. */
export function brandSectionProgress(form: ProgressInput, hasLogo: boolean): Record<BrandSectionId, boolean> {
  return {
    identidade: Boolean(form.name.trim() && form.primary.trim() && hasLogo),
    tipografia: Boolean(form.headingFont || form.bodyFont),
    // O encerramento é sempre incluído: a seção só conta como pronta com rodapé ou dados de fechamento.
    slides: Boolean(form.footerText.trim() || form.closingMessage.trim() || form.closingContact.trim()),
    conteudo: Boolean(form.voice.trim() || form.company.trim()),
  };
}

export function brandProgressLabel(progress: Record<BrandSectionId, boolean>): string {
  const done = Object.values(progress).filter(Boolean).length;
  return `${done} de ${BRAND_SECTIONS.length} seções prontas`;
}

/** Seção de cada campo com erro: uma seção recolhida com erro abre sozinha. */
const ISSUE_SECTION: Record<string, BrandSectionId> = {
  name: "identidade",
  primary: "identidade",
  background: "identidade",
  text: "identidade",
  card: "identidade",
  stroke: "identidade",
  graph: "identidade",
  footerText: "slides",
  closingMessage: "slides",
  closingContact: "slides",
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
