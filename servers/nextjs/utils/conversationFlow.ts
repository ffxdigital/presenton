// Lógica da conversa da Ana Freire em /upload (Parte IA-1). Tudo roda no navegador,
// sem chamar modelo: as sugestões de slides, idioma e tom têm custo zero por apresentação.
import { LanguageType, ToneType } from "@/app/(presentation-generator)/upload/type";
import { MAX_NUMBER_OF_SLIDES } from "@/utils/presentationLimits";

export type FlowStep = "content" | "attachments" | "size" | "tone" | "structure" | "visual" | "summary";

export const FLOW_STEPS: readonly FlowStep[] = [
  "content",
  "attachments",
  "size",
  "tone",
  "structure",
  "visual",
  "summary",
];

/** Passos seguintes ao atual, pulando o visual quando o servidor não oferece o seletor. */
export function stepsFor(visualEnabled: boolean): FlowStep[] {
  return FLOW_STEPS.filter((step) => visualEnabled || step !== "visual");
}

const DEFAULT_SLIDES = 10;
const MIN_SLIDES = 6;
const MAX_SUGGESTED_SLIDES = 20;

const wordCount = (text: string) => (text.match(/\S+/g) ?? []).length;

/**
 * Sugere a quantidade de slides pelo tamanho do briefing e dos anexos.
 * Sem briefing relevante e sem anexo não há como calcular: volta 10.
 */
export function suggestSlideCount(prompt: string, files: ReadonlyArray<{ size: number }>): number {
  const words = wordCount(prompt);
  const attachedKb = files.reduce((total, file) => total + file.size, 0) / 1024;
  if (words < 15 && files.length === 0) return DEFAULT_SLIDES;
  const raw = 8 + words / 50 + attachedKb / 150;
  return Math.max(MIN_SLIDES, Math.min(MAX_SUGGESTED_SLIDES, Math.round(raw)));
}

/** Índice só aparece por padrão em apresentações com mais de 10 slides. */
export function defaultIncludeIndex(slides: number): boolean {
  return slides > 10;
}

const STOPWORDS: Array<{ language: LanguageType; words: string[] }> = [
  {
    language: LanguageType.Portuguese,
    words: ["de", "da", "do", "que", "para", "com", "uma", "um", "não", "os", "as", "em", "é", "mais", "como", "seu", "sua", "nosso", "são", "você", "pelo", "pela", "sobre", "apresentação"],
  },
  {
    language: LanguageType.English,
    words: ["the", "and", "of", "to", "for", "with", "that", "this", "is", "are", "our", "your", "on", "in", "from", "about", "presentation", "will", "we"],
  },
  {
    language: LanguageType.Spanish,
    words: ["el", "la", "los", "las", "de", "que", "para", "con", "una", "un", "por", "es", "nuestro", "sobre", "como", "más", "presentación", "usted"],
  },
  {
    language: LanguageType.French,
    words: ["le", "la", "les", "des", "du", "que", "pour", "avec", "une", "un", "est", "nous", "vous", "sur", "dans", "présentation", "et"],
  },
];

/** Idioma do briefing pelas palavras mais comuns. Sem sinal claro, português. */
export function detectLanguage(text: string): LanguageType {
  const tokens = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (tokens.length < 4) return LanguageType.Portuguese;
  let best = LanguageType.Portuguese;
  let bestScore = 0;
  let secondScore = 0;
  for (const entry of STOPWORDS) {
    const set = new Set(entry.words);
    const score = tokens.reduce((total, token) => total + (set.has(token) ? 1 : 0), 0);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = entry.language;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  // Português e espanhol dividem várias palavras: exige vantagem para trocar de idioma.
  if (best !== LanguageType.Portuguese && bestScore < secondScore + 2) return LanguageType.Portuguese;
  return bestScore === 0 ? LanguageType.Portuguese : best;
}

const TONE_HINTS: Array<{ tone: ToneType; pattern: RegExp }> = [
  { tone: ToneType.Sales_Pitch, pattern: /\b(pitch|investidor|investidores|vendas?|venda|proposta comercial|cliente novo|captação|rodada)\b/i },
  { tone: ToneType.Educational, pattern: /\b(aula|curso|treinamento|workshop|tutorial|ensinar|alunos?|palestra|educacional)\b/i },
  { tone: ToneType.Casual, pattern: /\b(equipe|time|amigos?|comemora\w*|confraterniza\w*|boas-vindas|integração)\b/i },
];

/** Tom sugerido pelo briefing; sem sinal, Profissional. */
export function suggestTone(text: string): ToneType {
  for (const hint of TONE_HINTS) {
    if (hint.pattern.test(text)) return hint.tone;
  }
  return ToneType.Professional;
}

/** Rótulo do tom na conversa. "Direto" é o tom padrão do app (antes "Padrão"). */
export const FLOW_TONE_OPTIONS: ReadonlyArray<{ tone: ToneType; label: string }> = [
  { tone: ToneType.Professional, label: "Profissional" },
  { tone: ToneType.Default, label: "Direto" },
  { tone: ToneType.Casual, label: "Amigável" },
  { tone: ToneType.Educational, label: "Educacional" },
  { tone: ToneType.Sales_Pitch, label: "Venda" },
  { tone: ToneType.Funny, label: "Divertido" },
];

export function toneLabel(tone: ToneType): string {
  return FLOW_TONE_OPTIONS.find((option) => option.tone === tone)?.label ?? "Profissional";
}

export const BRIEF_PLACEHOLDERS: readonly string[] = [
  "Ex.: pitch para investidores da minha startup",
  "Ex.: resultados do trimestre para a diretoria",
  "Ex.: proposta comercial para um cliente novo",
];

export const EMPTY_BRIEF_MESSAGE = "Preciso de pelo menos uma frase sobre o que você vai apresentar.";

export function clampSuggestedSlides(value: number): number {
  return Math.max(1, Math.min(MAX_NUMBER_OF_SLIDES, Math.round(value)));
}

export type FlowSnapshot = {
  stepIndex: number;
  prompt: string;
  slides: string | null;
  language: string | null;
  tone: string;
  includeTitleSlide: boolean;
  includeTableOfContents: boolean;
  attachmentsConfirmed?: boolean;
  sizeConfirmed: boolean;
  toneConfirmed: boolean;
  structureConfirmed: boolean;
  visual: { kind: "company" } | { kind: "style"; styleId: string | null } | null;
};

// v2: a conversa ganhou o passo de anexos, então os índices salvos na v1 não valem mais.
export const FLOW_STORAGE_KEY = "rainha-ia:conversa:v2";

export function parseFlowSnapshot(raw: string | null): FlowSnapshot | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || typeof value.prompt !== "string") return null;
    return value as FlowSnapshot;
  } catch {
    return null;
  }
}
