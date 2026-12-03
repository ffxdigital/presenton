"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { notify } from "@/components/ui/sonner";
import { formatFastApiDetail } from "@/utils/authErrors";
import { formatCredits, formatPrice, type BillingPlan } from "@/lib/billing";
import {
  AdminUserRow,
  OverviewUser,
  UsageReport,
  filterUsers,
  formatTokens,
  mergeUsers,
  parseCreditsInput,
  parsePriceToCents,
} from "@/lib/billing-admin";

type AdminPlan = BillingPlan & { is_active: boolean; sort_order: number };
type Dialogue =
  | { kind: "credits"; user: AdminUserRow }
  | { kind: "plan"; user: AdminUserRow }
  | { kind: "edit-plan"; plan: AdminPlan }
  | null;

const PERIODS = [7, 30, 90];
const inputClass =
  "h-10 w-full rounded-lg border border-[#d9d9e1] bg-white px-3 text-sm text-[#191923] outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15";

async function call(path: string, method = "GET", body?: object) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(formatFastApiDetail(payload?.detail) || "Não foi possível concluir a ação.");
  }
  return payload;
}

export default function AdminBilling() {
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [users, setUsers] = useState<OverviewUser[]>([]);
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialogue>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [creditsValue, setCreditsValue] = useState("");
  const [creditsDays, setCreditsDays] = useState("");
  const [creditsNote, setCreditsNote] = useState("");
  const [planCode, setPlanCode] = useState("");
  const [planDraft, setPlanDraft] = useState({ name: "", price: "", credits: "", active: true });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usageData, overview, planData] = await Promise.all([
        call(`/api/v1/admin/usage?days=${days}`),
        call("/api/v1/admin/billing/overview"),
        call("/api/v1/admin/billing/plans"),
      ]);
      setUsage(usageData);
      setUsers(overview.users);
      setEnabled(Boolean(overview.enabled));
      setPlans(planData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => filterUsers(mergeUsers(users, usage), search), [users, usage, search]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      notify.success(success);
      setDialog(null);
      await load();
    } catch (actionError) {
      notify.error("Não foi possível concluir", actionError instanceof Error ? actionError.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const syncStripe = async () => {
    setSyncing(true);
    try {
      const result = await call("/api/v1/admin/billing/stripe/sync", "POST");
      const count = Object.keys(result?.prices ?? {}).length;
      notify.success("Catálogo sincronizado com o Stripe", `${count} preços e portal de troca de plano atualizados.`);
    } catch (syncError) {
      notify.error("Não foi possível sincronizar", syncError instanceof Error ? syncError.message : undefined);
    } finally {
      setSyncing(false);
    }
  };

  const openCredits = (user: AdminUserRow) => {
    setCreditsValue("");
    setCreditsDays("");
    setCreditsNote("");
    setDialog({ kind: "credits", user });
  };
  const openPlan = (user: AdminUserRow) => {
    setPlanCode(user.plan_code ?? plans.find((plan) => plan.is_active)?.code ?? "");
    setDialog({ kind: "plan", user });
  };
  const openEditPlan = (plan: AdminPlan) => {
    setPlanDraft({
      name: plan.name,
      price: (plan.price_cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }),
      credits: String(plan.credits_per_period),
      active: plan.is_active,
    });
    setDialog({ kind: "edit-plan", plan });
  };

  const submitCredits = () => {
    if (dialog?.kind !== "credits") return;
    const credits = parseCreditsInput(creditsValue);
    if (credits === null) return notify.warning("Quantidade inválida", "Informe um número maior que zero.");
    const expires = creditsDays.trim() ? Number(creditsDays) : null;
    if (expires !== null && (!Number.isInteger(expires) || expires <= 0)) {
      return notify.warning("Validade inválida", "Use um número inteiro de dias ou deixe em branco.");
    }
    void run(
      () =>
        call(`/api/v1/admin/billing/users/${dialog.user.user_id}/credits`, "POST", {
          credits,
          expires_in_days: expires,
          note: creditsNote.trim() || null,
        }),
      "Créditos concedidos"
    );
  };

  const submitPlan = () => {
    if (dialog?.kind !== "plan" || !planCode) return;
    void run(
      () => call(`/api/v1/admin/billing/users/${dialog.user.user_id}/plan`, "POST", { plan_code: planCode }),
      "Plano ativado"
    );
  };

  const submitEditPlan = () => {
    if (dialog?.kind !== "edit-plan") return;
    const priceCents = parsePriceToCents(planDraft.price);
    const credits = Number(planDraft.credits);
    if (priceCents === null || !Number.isFinite(credits) || credits < 0 || !planDraft.name.trim()) {
      return notify.warning("Dados inválidos", "Confira nome, preço e créditos.");
    }
    void run(
      () =>
        call(`/api/v1/admin/billing/plans/${dialog.plan.id}`, "PATCH", {
          name: planDraft.name.trim(),
          price_cents: priceCents,
          credits_per_period: credits,
          is_active: planDraft.active,
        }),
      "Plano atualizado"
    );
  };

  if (loading && !usage) {
    return <p className="p-6 text-sm text-[#656570]">Carregando…</p>;
  }
  if (error) {
    return (
      <div className="space-y-3 p-6 text-sm text-[#656570]">
        <p role="alert">{error}</p>
        <Button variant="outline" onClick={() => void load()}>Tentar de novo</Button>
      </div>
    );
  }

  const totals = usage?.totals;
  const cards = [
    { label: "Créditos consumidos", value: formatCredits(totals?.credits ?? 0) },
    { label: "Chamadas de IA", value: String(totals?.events ?? 0) },
    { label: "Tokens (entrada + saída)", value: formatTokens((totals?.input_tokens ?? 0) + (totals?.output_tokens ?? 0)) },
    { label: "Imagens geradas", value: String(totals?.images ?? 0) },
  ];

  return (
    <div className="space-y-8 p-6">
      {!enabled ? (
        <p className="rounded-lg border border-[#EDEEEF] bg-[#F9F8F8] px-4 py-3 text-sm text-[#656570]">
          A cobrança está desligada (<code>BILLING_ENABLED</code>). Nada é medido nem debitado enquanto isso não mudar.
        </p>
      ) : null}

      <section aria-labelledby="billing-usage" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="billing-usage" className="text-base font-semibold text-[#191923]">Consumo</h2>
          <div role="group" aria-label="Período" className="inline-flex rounded-lg border border-[#d9d9e1] p-0.5">
            {PERIODS.map((period) => (
              <button
                key={period}
                type="button"
                aria-pressed={days === period}
                onClick={() => setDays(period)}
                className={`h-8 rounded-md px-3 text-xs font-medium ${days === period ? "bg-[#0078D4] text-white" : "text-[#656570]"}`}
              >
                {period} dias
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          {cards.map((card) => (
            <div key={card.label} className="rounded-xl border border-[#EDEEEF] bg-white p-4">
              <p className="text-xs text-[#656570]">{card.label}</p>
              <p className="mt-1 text-xl font-bold text-[#191923]">{card.value}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="billing-users" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="billing-users" className="text-base font-semibold text-[#191923]">Usuários</h2>
          <div className="relative w-full max-w-xs">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#73717c]" />
            <input
              aria-label="Buscar usuário"
              placeholder="Buscar por usuário ou e-mail"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={`${inputClass} pl-9`}
            />
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#EDEEEF]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F8] text-xs text-[#656570]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Usuário</th>
                <th className="px-4 py-2.5 font-medium">Plano</th>
                <th className="px-4 py-2.5 text-right font-medium">Saldo</th>
                <th className="px-4 py-2.5 text-right font-medium">Consumo ({days}d)</th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.user_id} className="border-t border-[#EDEEEF]">
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-[#191923]">{row.username}</p>
                    {row.email ? <p className="text-xs text-[#656570]">{row.email}</p> : null}
                  </td>
                  <td className="px-4 py-2.5 text-[#656570]">{row.role === "admin" ? "Administrador" : row.plan_name ?? "Sem plano"}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${row.role === "user" && row.balance <= 0 ? "font-semibold text-red-600" : ""}`}>
                    {row.role === "admin" ? "Ilimitado" : formatCredits(row.balance)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatCredits(row.usedCredits)}</td>
                  <td className="space-x-2 px-4 py-2.5 text-right">
                    {row.role === "user" ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openPlan(row)}>Plano</Button>
                        <Button size="sm" onClick={() => openCredits(row)}>Créditos</Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#656570]">Nenhum usuário encontrado.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="billing-plans" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="billing-plans" className="text-base font-semibold text-[#191923]">Planos</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void syncStripe()}
            disabled={syncing}
            title="Cria os preços fixos no Stripe e configura o portal de troca de plano"
          >
            {syncing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Sincronizar com o Stripe
          </Button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#EDEEEF]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F8] text-xs text-[#656570]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Plano</th>
                <th className="px-4 py-2.5 text-right font-medium">Preço</th>
                <th className="px-4 py-2.5 text-right font-medium">Créditos por ciclo</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((plan) => (
                <tr key={plan.id} className="border-t border-[#EDEEEF]">
                  <td className="px-4 py-2.5 font-medium text-[#191923]">{plan.name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatPrice(plan.price_cents, plan.currency)}/{plan.interval === "year" ? "ano" : "mês"}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatCredits(plan.credits_per_period)}</td>
                  <td className="px-4 py-2.5 text-[#656570]">{plan.is_active ? "Ativo" : "Oculto"}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => openEditPlan(plan)}>Editar</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[#656570]">
          Alterar o preço aqui vale para novos checkouts; planos com preço fixo no Stripe (<code>stripe_price_id</code>) mantêm o preço de lá.
        </p>
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="max-w-[440px] rounded-2xl">
          {dialog?.kind === "credits" ? (
            <>
              <DialogHeader>
                <DialogTitle>Conceder créditos</DialogTitle>
                <DialogDescription>Para {dialog.user.username}. Saldo atual: {formatCredits(dialog.user.balance)}.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <input aria-label="Quantidade de créditos" placeholder="Quantidade (ex.: 200)" value={creditsValue} onChange={(e) => setCreditsValue(e.target.value)} className={inputClass} />
                <input aria-label="Validade em dias" placeholder="Validade em dias (vazio = não expira)" value={creditsDays} onChange={(e) => setCreditsDays(e.target.value)} className={inputClass} />
                <input aria-label="Observação" placeholder="Observação (opcional)" maxLength={256} value={creditsNote} onChange={(e) => setCreditsNote(e.target.value)} className={inputClass} />
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setDialog(null)}>Cancelar</Button>
                <Button disabled={busy} onClick={submitCredits}>{busy ? <Loader2 className="animate-spin" /> : "Conceder"}</Button>
              </DialogFooter>
            </>
          ) : null}
          {dialog?.kind === "plan" ? (
            <>
              <DialogHeader>
                <DialogTitle>Ativar plano</DialogTitle>
                <DialogDescription>
                  Para {dialog.user.username}. Substitui o plano atual e concede os créditos do ciclo. Não gera cobrança no Stripe.
                </DialogDescription>
              </DialogHeader>
              <select aria-label="Plano" value={planCode} onChange={(e) => setPlanCode(e.target.value)} className={inputClass}>
                {plans.filter((plan) => plan.is_active).map((plan) => (
                  <option key={plan.code} value={plan.code}>
                    {plan.name} — {formatCredits(plan.credits_per_period)} créditos
                  </option>
                ))}
              </select>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setDialog(null)}>Cancelar</Button>
                <Button disabled={busy || !planCode} onClick={submitPlan}>{busy ? <Loader2 className="animate-spin" /> : "Ativar"}</Button>
              </DialogFooter>
            </>
          ) : null}
          {dialog?.kind === "edit-plan" ? (
            <>
              <DialogHeader>
                <DialogTitle>Editar plano</DialogTitle>
                <DialogDescription>Código: {dialog.plan.code}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <input aria-label="Nome do plano" value={planDraft.name} onChange={(e) => setPlanDraft({ ...planDraft, name: e.target.value })} className={inputClass} />
                <input aria-label="Preço em reais" placeholder="Preço (ex.: 49,90)" value={planDraft.price} onChange={(e) => setPlanDraft({ ...planDraft, price: e.target.value })} className={inputClass} />
                <input aria-label="Créditos por ciclo" value={planDraft.credits} onChange={(e) => setPlanDraft({ ...planDraft, credits: e.target.value })} className={inputClass} />
                <label className="flex items-center gap-2 text-sm text-[#191923]">
                  <input type="checkbox" checked={planDraft.active} onChange={(e) => setPlanDraft({ ...planDraft, active: e.target.checked })} />
                  Visível para os usuários
                </label>
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setDialog(null)}>Cancelar</Button>
                <Button disabled={busy} onClick={submitEditPlan}>{busy ? <Loader2 className="animate-spin" /> : "Salvar"}</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
