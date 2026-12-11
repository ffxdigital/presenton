// Templates do próprio usuário como referência de design do modo inteligente.
// O backend aceita no máximo 3 referências somando comunidade e templates.
export const MAX_DESIGN_REFERENCES = 3;

export function toggleTemplateReference(
  selectedIds: string[],
  templateId: string,
  communityReferenceCount: number,
): string[] {
  if (selectedIds.includes(templateId)) {
    return selectedIds.filter((id) => id !== templateId);
  }
  const room = MAX_DESIGN_REFERENCES - Math.max(communityReferenceCount, 0);
  if (selectedIds.length >= room) return selectedIds;
  return [...selectedIds, templateId];
}

// Só o modo inteligente envia referências; o padrão usa o template escolhido
// no fluxo de outline e o backend recusa o campo fora do inteligente.
export function buildReferenceTemplateIds(
  generationMode: "standard" | "smart",
  selectedIds: string[],
): string[] | undefined {
  if (generationMode !== "smart" || selectedIds.length === 0) return undefined;
  return selectedIds.slice(0, MAX_DESIGN_REFERENCES);
}
