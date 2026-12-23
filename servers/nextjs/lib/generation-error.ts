/** IA-1F, item 2: falha de geração em português, curta e sem termo técnico. */
export function generationFailureMessage(completed?: number, total?: number): string {
  if (!completed || !Number.isFinite(completed) || completed <= 0) {
    return "Não consegui terminar a sua apresentação desta vez.";
  }
  const of = total && Number.isFinite(total) && total > 0 ? ` de ${total}` : "";
  return `Parei no slide ${completed}${of}. Os slides prontos foram salvos.`;
}
