// "Visual da apresentação": o usuário escolhe a aparência; o modo (Padrão ou
// Inteligente) é decidido aqui e não aparece para ele.
//
// - Visual da empresa: Inteligente com o Kit quando o plano permite; senão Padrão
//   com a recoloração do Kit.
// - Visual pronto (Estilo da Rainha): Padrão com o template de origem do estilo,
//   que é barato e previsível. Sem estilo escolhido, Padrão sem identidade.
export type VisualChoice = { kind: "company" } | { kind: "style"; styleId: string | null };

export type GenerationModeName = "standard" | "smart";

export type VisualRouteInput = {
  choice: VisualChoice;
  /** Modos que o servidor oferece (`PRESENTATION_GENERATION_MODE`). */
  standardAvailable: boolean;
  smartAvailable: boolean;
  /** O plano inclui a geração inteligente (cobrança desligada = true). */
  smartAllowedByPlan: boolean;
  /** `template_id` do estilo escolhido, quando houver. */
  styleTemplateId?: string | null;
};

export type VisualRoute = {
  generationMode: GenerationModeName;
  brandStyleId?: string;
  /** Falso quando o usuário escolheu um visual pronto ou nenhum: o kit da conta não entra. */
  useBrandKit: boolean;
  /** Template do modo Padrão a pré-selecionar no roteiro. */
  templateId?: string;
};

export function defaultVisualChoice(hasKit: boolean): VisualChoice {
  return hasKit ? { kind: "company" } : { kind: "style", styleId: null };
}

export function resolveVisualRoute(input: VisualRouteInput): VisualRoute {
  const { choice, standardAvailable, smartAvailable, smartAllowedByPlan } = input;
  const preferred: GenerationModeName =
    choice.kind === "company" && smartAvailable && smartAllowedByPlan ? "smart" : "standard";
  const generationMode: GenerationModeName =
    preferred === "standard" && !standardAvailable && smartAvailable ? "smart" : preferred;

  if (choice.kind === "company") {
    return { generationMode, useBrandKit: true };
  }
  if (!choice.styleId) {
    return { generationMode, useBrandKit: false };
  }
  return {
    generationMode,
    brandStyleId: choice.styleId,
    useBrandKit: false,
    // O template só vale no Padrão; no Inteligente a IA desenha os layouts.
    templateId: generationMode === "standard" ? input.styleTemplateId || undefined : undefined,
  };
}

/** Por que ainda não dá para gerar com a escolha atual (ou undefined). */
export function visualBlockReason(choice: VisualChoice, hasKit: boolean): string | undefined {
  if (choice.kind === "company" && !hasKit) {
    return "Cadastre o visual da sua empresa ou escolha um visual pronto";
  }
  return undefined;
}

export function smartAllowedByPlan(
  billing: { enabled?: boolean; unlimited?: boolean; features?: Record<string, boolean> | null } | null,
): boolean {
  if (!billing || !billing.enabled || billing.unlimited) return true;
  return billing.features?.smart_generation !== false;
}

/** Destino depois de criar a apresentação, com o template do estilo pré-selecionado. */
export function appendTemplateParam(destination: string, templateId?: string): string {
  if (!templateId) return destination;
  return `${destination}${destination.includes("?") ? "&" : "?"}template=${encodeURIComponent(templateId)}`;
}
