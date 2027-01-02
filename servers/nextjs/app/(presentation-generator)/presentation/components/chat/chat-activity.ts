import type { ChatStreamTrace } from "../../../services/api/chat";
import type { AssistantActivity } from "./chat-types";

export const MUTATING_TOOLS = new Set([
  "addOutline",
  "updateOutline",
  "deleteOutline",
  "addNewSlide",
  "addNewSlideLayout",
  "saveSlide",
  "updateSlide",
  "deleteSlide",
  "addElement",
  "updateElement",
  "deleteElement",
  "addComponent",
  "createComponent",
  "updateComponent",
  "deleteComponent",
]);

// Read/open traces can happen ahead of edits and would make follow mode jumpy.
export const SLIDE_FOCUS_TOOLS = new Set([
  "addNewSlide",
  "addNewSlideLayout",
  "saveSlide",
  "updateSlide",
  "deleteSlide",
  "addElement",
  "updateElement",
  "deleteElement",
  "addComponent",
  "createComponent",
  "updateComponent",
  "deleteComponent",
]);

export const SLIDE_FOCUS_STATUSES = new Set(["start"]);
export const MIN_SLIDE_FOCUS_DWELL_MS = 700;

// IA-1L: a tela só mostra texto conhecido, em português. Mensagem nova ou
// técnica do servidor nunca é repetida para o cliente.
const translateTraceMessage = (message: string): string | undefined => {
  const lower = message.trim().toLowerCase();
  const exactMessages: Record<string, string> = {
    "reading deck context": "Revisando o contexto da apresentação.",
    "reading the presentation outline": "Lendo a estrutura da apresentação.",
    "reading the outline draft": "Lendo o rascunho da estrutura.",
    "adding an outline slide": "Adicionando um slide à estrutura.",
    "updating the outline slide": "Atualizando o slide da estrutura.",
    "deleting the outline slide": "Excluindo o slide da estrutura.",
    "reordering outline slides": "Reordenando os slides da estrutura.",
    "searching relevant slides": "Buscando conteúdo relevante nos slides.",
    "opening the requested slide": "Abrindo o slide selecionado.",
    "checking available layouts": "Verificando os layouts disponíveis.",
    "checking the layout schema": "Validando o esquema do slide.",
    "generating slide assets": "Gerando imagens e ícones.",
    "saving the slide": "Salvando as alterações do slide.",
    "deleting the slide": "Excluindo o slide.",
    "applying presentation theme": "Aplicando o tema selecionado.",
    "reading template structure": "Lendo a estrutura do template.",
    "reading source documents": "Lendo os documentos de origem.",
    "opening the requested template slide": "Abrindo o slide de template selecionado.",
    "searching template content": "Buscando conteúdo do template.",
    "finding editable elements": "Localizando elementos editáveis.",
    "updating template content": "Atualizando o conteúdo do template.",
    "deleting the template component": "Excluindo o componente selecionado.",
    "swapping component variant": "Trocando a variante do componente.",
    "finalizing response": "Finalizando a resposta.",
    "saving chat": "Salvando a conversa.",
  };
  return exactMessages[lower];
};

export const humanizeStatus = (status: string) =>
  translateTraceMessage(status) ?? "Trabalhando nisso.";

export const inferStatusState = (
  status: string,
): AssistantActivity["state"] => {
  const normalized = status.trim().toLowerCase();
  if (
    [
      "preparing",
      "thinking",
      "reading",
      "searching",
      "opening",
      "generating",
      "processing",
      "finalizing",
      "saving",
    ].some((term) => normalized.includes(term))
  ) {
    return "running";
  }
  return "info";
};

export const isAbortError = (error: unknown) =>
  (error instanceof DOMException && error.name === "AbortError") ||
  (error instanceof Error &&
    error.message.toLowerCase().includes("aborted") &&
    error.message.toLowerCase().includes("request"));

export const stripBackendContextFromUserMessage = (rawMessage: string) => {
  const message = rawMessage ?? "";
  if (!message.startsWith("UI context:")) return message;

  const marker = "\nUser message:";
  const markerIndex = message.indexOf(marker);
  if (markerIndex === -1) return message;
  return message.slice(markerIndex + marker.length).trimStart();
};

const humanActivityForTool = (
  tool: string | undefined,
  state: "start" | "success",
) => {
  const isDone = state === "success";
  switch (tool) {
    case "searchSlide":
      return isDone
        ? "Conteúdo relevante encontrado."
        : "Procurando no conteúdo.";
    case "getSlideAtIndex":
      return isDone ? "Slide verificado." : "Verificando o slide.";
    case "addNewSlide":
    case "addNewSlideLayout":
    case "updateElement":
    case "updateComponent":
    case "addElement":
    case "addComponent":
    case "createComponent":
    case "updateSlide":
    case "saveSlide":
      return isDone ? "Alteração aplicada." : "Aplicando a alteração.";
    case "deleteComponent":
    case "deleteElement":
    case "deleteSlide":
      return isDone
        ? "Item selecionado removido."
        : "Removendo o item selecionado.";
    case "generateAssets":
      return isDone
        ? "Recursos visuais preparados."
        : "Preparando recursos visuais.";
    default:
      return isDone ? "Etapa concluída." : "Trabalhando nisso.";
  }
};

const traceLabel = (trace: ChatStreamTrace): string | null => {
  // Resumo do raciocínio do modelo: texto livre, fica fora da tela.
  if (trace.kind === "model_note") return null;
  if (trace.kind === "limit") return "Finalizando a resposta.";
  if (trace.kind === "tool_plan") return "Escolhendo a melhor forma de ajudar.";
  if (trace.status === "error") return "Não consegui concluir essa etapa.";
  const known = translateTraceMessage(trace.message ?? "");
  if (known) return known;
  if (!trace.tool) return null;
  return humanActivityForTool(
    trace.tool,
    trace.status === "success" ? "success" : "start",
  );
};

export const formatTraceActivity = (
  trace: ChatStreamTrace,
): Omit<AssistantActivity, "id"> | null => {
  const label = traceLabel(trace);
  if (!label) return null;
  return {
    label,
    kind: trace.kind,
    round: trace.round,
    tool: trace.tool,
    state:
      trace.status === "error"
        ? "error"
        : trace.status === "success"
          ? "success"
          : trace.status === "start"
            ? "running"
            : "info",
  };
};

export const readTraceSlideIndex = (trace: ChatStreamTrace) => {
  if (typeof trace.slideIndex === "number" && trace.slideIndex >= 0) {
    return trace.slideIndex;
  }
  if (typeof trace.slideNumber === "number" && trace.slideNumber > 0) {
    return trace.slideNumber - 1;
  }
  return null;
};
