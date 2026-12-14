/**
 * O runtime de exportação apaga todo caractere não ASCII do nome do arquivo
 * ("História" virava "Histria"). Decompõe e remove os acentos antes de enviar
 * o título: "História" -> "Historia".
 */
export function stripAccents(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    
    .replace(/[̀-ͯ]/g, "")
    .normalize("NFC");
}
