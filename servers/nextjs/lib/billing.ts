export type BillingPlan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  interval: "month" | "year";
  credits_per_period: number;
  features?: { smart_generation?: boolean; custom_templates?: boolean; brand_kit?: boolean };
};

export type BillingMe =
  | { enabled: false }
  | { enabled: true; unlimited: true }
  | {
      enabled: true;
      unlimited: false;
      balance: number;
      plan: BillingPlan | null;
      features?: { smart_generation?: boolean; custom_templates?: boolean; brand_kit?: boolean };
      subscription: {
        status: string;
        current_period_end: string;
        cancel_at_period_end: boolean;
        managed_by_stripe?: boolean;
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

export type PlanGroup = {
  key: string;
  name: string;
  monthly: BillingPlan | null;
  annual: BillingPlan | null;
};

const ANNUAL_SUFFIX = "-anual";

/** Junta a variante mensal e a anual (`<código>-anual`) de cada plano, na ordem recebida. */
export function groupPlans(plans: BillingPlan[]): PlanGroup[] {
  const groups = new Map<string, PlanGroup>();
  for (const plan of plans) {
    const isAnnual = plan.code.endsWith(ANNUAL_SUFFIX);
    const key = isAnnual ? plan.code.slice(0, -ANNUAL_SUFFIX.length) : plan.code;
    const group = groups.get(key) ?? { key, name: plan.name.replace(/\s+Anual$/i, ""), monthly: null, annual: null };
    if (isAnnual) group.annual = plan;
    else group.monthly = plan;
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.monthly || group.annual);
}

/** Valores para exibir um plano num ciclo: preço e créditos sempre por mês. */
export function monthlyView(plan: BillingPlan): {
  pricePerMonthCents: number;
  creditsPerMonth: number;
  billedYearlyCents: number | null;
} {
  if (plan.interval === "year") {
    return {
      pricePerMonthCents: Math.round(plan.price_cents / 12),
      creditsPerMonth: plan.credits_per_period / 12,
      billedYearlyCents: plan.price_cents,
    };
  }
  return {
    pricePerMonthCents: plan.price_cents,
    creditsPerMonth: plan.credits_per_period,
    billedYearlyCents: null,
  };
}

export type PlanFeature = { label: string; included: boolean };

/** Lista de recursos do cartão: o que todo plano tem e o que depende do plano. */
export function planFeatureList(plan: BillingPlan): PlanFeature[] {
  return [
    { label: "Apresentações no modo padrão", included: true },
    { label: "Templates padrão", included: true },
    { label: "Exportar PPTX e PDF", included: true },
    { label: "Geração inteligente", included: Boolean(plan.features?.smart_generation) },
    { label: "Templates personalizados", included: Boolean(plan.features?.custom_templates) },
    { label: "Kit de Marca", included: Boolean(plan.features?.brand_kit) },
  ];
}

export type CreditGrantRow = {
  id: string;
  source: string;
  credits: number;
  remaining: number;
  expires_at: string | null;
  created_at: string;
  note: string | null;
};

const GRANT_LABELS: Record<string, string> = {
  welcome: "Boas-vindas",
  plan_cycle: "Ciclo do plano",
  topup: "Compra avulsa",
  admin: "Ajuste da administração",
  overdraft: "Consumo acima do saldo",
  refund: "Devolução",
};

export function grantLabel(source: string): string {
  return GRANT_LABELS[source] ?? "Créditos";
}

/** Texto de validade de um lote: vencido, data ou "não expira". */
export function grantValidity(grant: CreditGrantRow, now: Date = new Date()): string {
  if (grant.credits < 0) return "—";
  if (!grant.expires_at) return "Não expira";
  const expires = new Date(grant.expires_at);
  if (Number.isNaN(expires.getTime())) return "—";
  return expires.getTime() <= now.getTime()
    ? "Vencido"
    : `Vence em ${expires.toLocaleDateString("pt-BR")}`;
}
