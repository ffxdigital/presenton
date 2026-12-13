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
  "name" | "primary" | "headingFont" | "bodyFont" | "footerText" | "closingSlide" | "voice" | "company"
>;

/** Quais seções já têm o essencial preenchido, para o menu marcar com check. */
export function brandSectionProgress(form: ProgressInput, hasLogo: boolean): Record<BrandSectionId, boolean> {
  return {
    identidade: Boolean(form.name.trim() && form.primary.trim() && hasLogo),
    tipografia: Boolean(form.headingFont || form.bodyFont),
    slides: Boolean(form.footerText.trim() || form.closingSlide),
    conteudo: Boolean(form.voice.trim() || form.company.trim()),
  };
}

export function brandProgressLabel(progress: Record<BrandSectionId, boolean>): string {
  const done = Object.values(progress).filter(Boolean).length;
  return `${done} de ${BRAND_SECTIONS.length} seções prontas`;
}
