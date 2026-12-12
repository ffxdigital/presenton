import {
  LanguageType,
  ToneType,
  VerbosityType,
  type PresentationConfig,
} from "../../upload/type";

type StoredPresentation = {
  content?: unknown;
  language?: unknown;
  tone?: unknown;
  verbosity?: unknown;
  instructions?: unknown;
  include_table_of_contents?: unknown;
  include_title_slide?: unknown;
  web_search?: unknown;
};

const isOneOf = <T extends string>(values: Record<string, T>, value: unknown): value is T =>
  typeof value === "string" && (Object.values(values) as string[]).includes(value);

// Quem abre /outline direto pela URL não tem o briefing no Redux: ele vem da
// apresentação salva. Só preenche o que ainda está vazio, sem apagar edições.
export function fillConfigFromPresentation(
  current: PresentationConfig,
  presentation: StoredPresentation | null | undefined,
): PresentationConfig {
  if (!presentation || current.prompt.trim()) return current;
  const prompt = typeof presentation.content === "string" ? presentation.content.trim() : "";
  if (!prompt) return current;

  return {
    ...current,
    prompt,
    language: isOneOf(LanguageType, presentation.language) ? presentation.language : current.language,
    tone: isOneOf(ToneType, presentation.tone) ? presentation.tone : current.tone,
    verbosity: isOneOf(VerbosityType, presentation.verbosity) ? presentation.verbosity : current.verbosity,
    instructions:
      current.instructions || (typeof presentation.instructions === "string" ? presentation.instructions : ""),
    includeTableOfContents: presentation.include_table_of_contents === true || current.includeTableOfContents,
    includeTitleSlide: presentation.include_title_slide === true || current.includeTitleSlide,
    webSearch: presentation.web_search === true || current.webSearch,
  };
}
