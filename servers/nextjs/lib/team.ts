/** IA-1H: equipe de agentes do chat. Só texto pronto, sem chamada de IA. */

export type RoleId = "atendimento" | "analista" | "redator" | "designer" | "revisor";

export const ROLES: { id: RoleId; name: string; short: string }[] = [
  { id: "atendimento", name: "Atendimento", short: "Atendimento" },
  { id: "analista", name: "Analista de dados", short: "Analista" },
  { id: "redator", name: "Redator", short: "Redator" },
  { id: "designer", name: "Designer", short: "Designer" },
  { id: "revisor", name: "Revisor", short: "Revisor" },
];

export function roleName(id: RoleId): string {
  return ROLES.find((role) => role.id === id)!.name;
}

/** Com o Revisor desligado o app fala em 4 agentes. */
export function teamRoles(reviewer: boolean) {
  return reviewer ? ROLES : ROLES.filter((role) => role.id !== "revisor");
}

export const HANDOFF: Record<RoleId, string> = {
  atendimento: "",
  analista: "Chamei o Analista de dados.",
  redator: "Passando para o Redator.",
  designer: "Passando para o Designer.",
  revisor: "Passando para o Revisor.",
};

/** Passagens já acontecidas até o agente informado (inclusive). */
export function handoffsUpTo(role: RoleId, reviewer: boolean): string[] {
  const roles = teamRoles(reviewer);
  const index = roles.findIndex((item) => item.id === role);
  return roles.slice(1, index + 1).map((item) => HANDOFF[item.id]);
}

export interface GenerationProgress {
  streaming: boolean;
  received: number;
  total: number;
  brandKit: boolean;
}

/** Agente e linha de status só com o que o app sabe do andamento. */
export function generationStage({ received, total, brandKit }: GenerationProgress): {
  role: RoleId;
  status: string;
} {
  const known = total > 0;
  if (known && received >= total) {
    return {
      role: "designer",
      status: brandKit ? "Designer aplicando o seu Kit..." : "Designer aplicando o visual...",
    };
  }
  const of = known ? ` de ${total}` : "";
  return { role: "redator", status: `Redator escrevendo o slide ${received + 1}${of}...` };
}

export interface Review {
  slides: { requested: number; delivered: number; closing: boolean } | null;
  files: string[];
  files_unavailable: boolean;
  numbers: { checked: number; missing: string[] } | null;
  differences: { item: string; values: { file: string; value: string }[]; used: string | null }[] | null;
  unsupported: string[];
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Fechamento da Ana. Nunca afirma conferência que não aconteceu. */
export function closingMessage(review: Review | null): string[] {
  const lines = ["Pronto, a sua apresentação está aqui."];
  if (!review) return lines;

  const { slides, numbers } = review;
  if (slides) {
    if (slides.closing) {
      lines.push(`São ${slides.requested} slides, como você pediu, mais o encerramento do seu Kit.`);
    } else if (slides.delivered === slides.requested) {
      lines.push(`São ${slides.requested} slides, como você pediu.`);
    } else {
      lines.push(`Você pediu ${slides.requested} slides e eu entreguei ${slides.delivered}.`);
    }
  }
  if (review.files_unavailable) {
    lines.push("Não consegui abrir os seus arquivos, então não conferi os números.");
    return lines;
  }
  if (!numbers) return lines;

  const source = review.files.length === 1 ? `o arquivo ${review.files[0]}` : "os seus arquivos";
  const differences = review.differences ?? [];
  lines.push(
    numbers.checked === 0
      ? "Não encontrei números nos slides para conferir."
      : `Conferi ${plural(numbers.checked, "número", "números")} com ${source}.`,
  );
  if (differences.length) {
    lines.push(`${plural(differences.length, "diferença", "diferenças")} entre os arquivos:`);
    for (const difference of differences) {
      const values = difference.values.map((entry) => `${entry.value} em ${entry.file}`).join(" e ");
      const used = difference.used
        ? `Usei ${difference.used}.`
        : "Confira nos slides qual valor vale.";
      lines.push(`${difference.item}: ${values}. ${used}`);
    }
  }
  if (numbers.missing.length) {
    lines.push(`Não encontrei nos arquivos nem no pedido: ${numbers.missing.join(", ")}.`);
  }
  if (review.unsupported.length) {
    lines.push(`Confira também: ${review.unsupported.join(", ")}.`);
  }
  if (numbers.checked > 0 && !differences.length && !numbers.missing.length && !review.unsupported.length) {
    lines.push("Está tudo batendo.");
  }
  return lines;
}
