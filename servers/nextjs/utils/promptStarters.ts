export type PromptStarter = {
  id: string;
  label: string;
  prompt: string;
};

// Exemplos que tiram a pessoa da página em branco no briefing e no painel vazio.
export const PROMPT_STARTERS: readonly PromptStarter[] = [
  {
    id: "pitch",
    label: "Pitch para investidores",
    prompt:
      "Pitch para investidores de uma startup: problema, solução, mercado, modelo de negócio, tração, time e pedido de investimento.",
  },
  {
    id: "results",
    label: "Resultados do trimestre",
    prompt:
      "Apresentação de resultados do trimestre para a diretoria: metas, indicadores principais, destaques, desafios e próximos passos.",
  },
  {
    id: "proposal",
    label: "Proposta comercial",
    prompt:
      "Proposta comercial para um cliente: diagnóstico do problema, solução proposta, entregas, cronograma, investimento e próximos passos.",
  },
  {
    id: "training",
    label: "Treinamento de equipe",
    prompt:
      "Treinamento interno para a equipe: objetivo, conceitos principais, passo a passo, erros comuns e checklist final.",
  },
];

export function findPromptStarter(id: string): PromptStarter | undefined {
  return PROMPT_STARTERS.find((starter) => starter.id === id);
}

// Link do painel que abre o gerador já com o briefing preenchido (/upload lê ?prompt=).
export function buildPromptStarterHref(starter: PromptStarter): string {
  return `/upload?${new URLSearchParams({ prompt: starter.prompt }).toString()}`;
}
