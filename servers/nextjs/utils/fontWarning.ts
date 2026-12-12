export type MissingFontInfo = { family: string; install_url: string | null };

/** Texto do aviso depois de exportar o PPTX com fontes que não vão embutidas no arquivo. */
export function buildFontWarning(fonts: MissingFontInfo[]): {
  title: string;
  description: string;
  installUrl: string | null;
} {
  const names = fonts.map((font) => font.family);
  const list =
    names.length <= 1
      ? names[0] ?? ""
      : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
  const one = names.length === 1;
  return {
    title: one ? "Instale a fonte para ver igual" : "Instale as fontes para ver igual",
    description: `Para ver igual no PowerPoint, instale ${one ? "a fonte" : "as fontes"} ${list}. Sem ${one ? "ela" : "elas"}, o PowerPoint troca por outra e o layout pode mudar. O PDF sai idêntico.`,
    installUrl: fonts.find((font) => font.install_url)?.install_url ?? null,
  };
}
