export type BillingPlan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  interval: "month" | "year";
  credits_per_period: number;
};

export type BillingMe =
  | { enabled: false }
  | { enabled: true; unlimited: true }
  | {
      enabled: true;
      unlimited: false;
      balance: number;
      plan: BillingPlan | null;
      features?: { smart_generation?: boolean; custom_templates?: boolean };
      subscription: {
        status: string;
        current_period_end: string;
        cancel_at_period_end: boolean;
      } | null;
    };

export type BalanceState = "ok" | "low" | "empty";

/** Créditos arredondados para exibição (sem casas quando o valor é inteiro). */
export function formatCredits(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

export function formatPrice(priceCents: number, currency = "BRL"): string {
  return (priceCents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency,
  });
}

/** Saldo zerado ou negativo bloqueia; abaixo de 15% do ciclo é "baixo". */
export function getBalanceState(balance: number, creditsPerPeriod: number): BalanceState {
  if (balance <= 0) return "empty";
  if (creditsPerPeriod > 0 && balance / creditsPerPeriod < 0.15) return "low";
  return "ok";
}

/** Porcentagem já consumida do ciclo (0–100), para a barra de progresso. */
export function getUsedPercent(balance: number, creditsPerPeriod: number): number {
  if (creditsPerPeriod <= 0) return balance > 0 ? 0 : 100;
  const used = ((creditsPerPeriod - Math.max(balance, 0)) / creditsPerPeriod) * 100;
  return Math.min(100, Math.max(0, Math.round(used)));
}

export function formatPeriodEnd(isoDate: string): string {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("pt-BR");
}

/**
 * Motivo para desabilitar o botão "Gerar", ou undefined se pode gerar.
 * Cobrança desligada, admin e dados ainda não carregados nunca bloqueiam.
 */
export function getGenerationBlockReason(
  billing: BillingMe | null,
  mode: "standard" | "smart"
): string | undefined {
  if (!billing || !billing.enabled || billing.unlimited) return undefined;
  if (billing.balance <= 0) {
    return "Seus créditos acabaram. Veja seu plano para continuar gerando";
  }
  if (mode === "smart" && billing.features && billing.features.smart_generation === false) {
    return "A geração inteligente não está incluída no seu plano";
  }
  return undefined;
}
