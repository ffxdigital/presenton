// Lógica da conversa da Ana Freire em /upload (Parte IA-1). Tudo roda no navegador,
// sem chamar modelo: as sugestões de slides, idioma e tom têm custo zero por apresentação.
import { LanguageType, ToneType } from "@/app/(presentation-generator)/upload/type";
import { MAX_NUMBER_OF_SLIDES } from "@/utils/presentationLimits";
import { BRAND_VOICE_OPTIONS } from "@/lib/brand-kit";

export type FlowStep = "content" | "attachments" | "size" | "tone" | "visual" | "summary";

export const FLOW_STEPS: readonly FlowStep[] = [
  "content",
  "attachments",
  "size",
  "tone",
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

/** Índice (IA-1C, D2): a conversa não pergunta mais. Regra provisória, no lugar da decisão da IA
 *  no esboço: índice quando a apresentação tem mais de 12 slides. A regra das 4 seções fica no servidor. */
export const INDEX_MIN_SLIDES_EXCLUSIVE = 12;
export function defaultIncludeIndex(slides: number): boolean {
  return slides > INDEX_MIN_SLIDES_EXCLUSIVE;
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
  // IA-1D, item 9: serviços, produtos e clientes são briefing de venda.
  { tone: ToneType.Sales_Pitch, pattern: /\b(pitch|investidor|investidores|vendas?|venda|vender|proposta|propostas|orçamento|orçamentos|clientes?|possível cliente|serviços?|produtos?|captação|rodada)\b/i },
  { tone: ToneType.Educational, pattern: /\b(aula|curso|treinamento|workshop|tutorial|ensinar|alunos?|palestra|educacional)\b/i },
  { tone: ToneType.Funny, pattern: /\b(divertid\w*|descontra\w*|brincadeira|comemora\w*|confraterniza\w*|evento|festa|redes sociais)\b/i },
];

/** Tom do Kit de marca (IA-1C, C8): o texto salvo é o de uma das quatro opções, ou texto livre (sem tom). */
export function toneFromBrandVoice(voice: string | null | undefined): ToneType | null {
  const option = BRAND_VOICE_OPTIONS.find((item) => item.text === (voice ?? "").trim());
  return option ? (option.id as ToneType) : null;
}

/** Tom sugerido: pelas palavras do briefing; sem sinal, o tom de voz do Kit de marca; sem ele, Profissional. */
export function suggestTone(text: string, brandVoice?: string | null): ToneType {
  for (const hint of TONE_HINTS) {
    if (hint.pattern.test(text)) return hint.tone;
  }
  return toneFromBrandVoice(brandVoice) ?? ToneType.Professional;
}

/** Tons da conversa (IA-1C, B1): quatro, bem diferentes entre si, cada um com uma linha de descrição.
 *  Padrão ("default") e Casual continuam existindo no app, em Opções avançadas. */
export const FLOW_TONE_OPTIONS: ReadonlyArray<{ tone: ToneType; label: string; description: string }> = [
  { tone: ToneType.Professional, label: "Profissional", description: "Sério e confiável, para clientes, diretoria e reuniões." },
  { tone: ToneType.Educational, label: "Educacional", description: "Explica passo a passo, para aulas, treinamentos e tutoriais." },
  { tone: ToneType.Sales_Pitch, label: "Venda", description: "Persuasivo, destaca benefícios e chama para a ação, para propostas e pitch." },
  { tone: ToneType.Funny, label: "Divertido", description: "Leve e bem-humorado, para eventos, redes sociais e equipes." },
];

const EXTRA_TONE_LABELS: Partial<Record<ToneType, string>> = {
  [ToneType.Default]: "Padrão",
  [ToneType.Casual]: "Casual",
};

export function toneLabel(tone: ToneType): string {
  return (
    FLOW_TONE_OPTIONS.find((option) => option.tone === tone)?.label ?? EXTRA_TONE_LABELS[tone] ?? "Profissional"
  );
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
  /** Saiu na IA-1C (o passo do índice não existe mais); só aparece em conversas guardadas antes. */
  structureConfirmed?: boolean;
  visual: { kind: "company" } | { kind: "style"; styleId: string | null } | null;
};

// v3: o passo do índice saiu (IA-1C), então os índices salvos na v2 não valem mais.
export const FLOW_STORAGE_KEY = "rainha-ia:conversa:v3";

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

/** Espera da geração (IA-1C, B3): uma mensagem e uma barra só, do /upload até o editor. */
export const CREATING_MESSAGE = "Estou criando a sua apresentação.";
export const CREATING_EXTRA = "Pode levar alguns minutos, dependendo da quantidade de slides.";
export const CREATING_PROGRESS_KEY = "geracao";

/** IA-1D, item 1: parâmetro que o Kit de marca usa para pedir "continue de onde parou". */
export const RESUME_PARAM = "retomar";

/** A conversa só continua quando a pessoa volta do Kit de marca; em qualquer outro caminho recomeça. */
export function shouldResumeConversation(params: URLSearchParams): boolean {
  return params.get(RESUME_PARAM) === "1" || params.get("visual") === "empresa";
}
