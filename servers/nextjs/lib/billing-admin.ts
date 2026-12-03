export type UsageTotals = {
  events: number;
  input_tokens: number;
  output_tokens: number;
  images: number;
  credits: number;
};

export type UsageReport = {
  days: number;
  totals: UsageTotals;
  by_user: Array<UsageTotals & { user_id: string | null; username: string | null }>;
  by_day: Array<UsageTotals & { day: string }>;
};

export type OverviewUser = {
  user_id: string;
  username: string;
  email: string | null;
  role: "admin" | "user";
  balance: number;
  plan_code: string | null;
  plan_name: string | null;
};

export type AdminUserRow = OverviewUser & { usedCredits: number; events: number };

/** Junta saldo/plano com o consumo do período; mais consumo primeiro. */
export function mergeUsers(users: OverviewUser[], usage: UsageReport | null): AdminUserRow[] {
  const byId = new Map((usage?.by_user ?? []).map((row) => [row.user_id, row]));
  return users
    .map((user) => ({
      ...user,
      usedCredits: byId.get(user.user_id)?.credits ?? 0,
      events: byId.get(user.user_id)?.events ?? 0,
    }))
    .sort((a, b) => b.usedCredits - a.usedCredits || a.username.localeCompare(b.username));
}

export function filterUsers(rows: AdminUserRow[], search: string): AdminUserRow[] {
  const term = search.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(
    (row) =>
      row.username.toLowerCase().includes(term) ||
      (row.email ?? "").toLowerCase().includes(term)
  );
}

/** Lê um número digitado em pt-BR ("1.500,5" ou "1500.5"); null se inválido ou ≤ 0. */
export function parseCreditsInput(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Preço digitado em reais ("49,90") para centavos; null se inválido. */
export function parsePriceToCents(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (value >= 1_000) return `${(value / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return String(value);
}
