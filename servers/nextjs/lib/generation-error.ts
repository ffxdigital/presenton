/** IA-1F, item 2: falha de geração em português, curta e sem termo técnico. */
export const PROVIDER_INSTABILITY_MESSAGE =
  "Estamos com instabilidade momentânea. Tente de novo em alguns minutos.";

export function generationFailureMessage(completed?: number, total?: number, code?: unknown): string {
  // IA-1G: sem saldo no provedor, repetir na hora não adianta.
  if (code === "provider_balance_exhausted") return PROVIDER_INSTABILITY_MESSAGE;
  if (!completed || !Number.isFinite(completed) || completed <= 0) {
    return "Não consegui terminar a sua apresentação desta vez.";
  }
  const of = total && Number.isFinite(total) && total > 0 ? ` de ${total}` : "";
  return `Parei no slide ${completed}${of}. Os slides prontos foram salvos.`;
}
