type GenerateButtonLabelInput = {
  loadingMessage?: string;
  isLoading: boolean;
  isStreaming: boolean;
  hasTemplate: boolean;
  slideCount: number;
};

// Texto do botão principal da estrutura: diz o que acontece e quantos slides saem.
export function getGenerateButtonLabel({
  loadingMessage,
  isLoading,
  isStreaming,
  hasTemplate,
  slideCount,
}: GenerateButtonLabelInput): string {
  if (loadingMessage) return loadingMessage;
  if (isLoading || isStreaming) return "Montando a estrutura...";
  if (!hasTemplate) return "Selecione um template";
  if (slideCount <= 0) return "Gerar apresentação";
  return `Gerar apresentação · ${slideCount} ${slideCount === 1 ? "slide" : "slides"}`;
}
