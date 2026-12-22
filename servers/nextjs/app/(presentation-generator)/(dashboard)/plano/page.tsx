"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Coins, Minus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useBilling } from "@/hooks/useBilling";
import { getApiUrl } from "@/utils/api";
import { requestCheckout } from "@/utils/billingCheckout";
import EmbeddedCheckout from "@/components/billing/EmbeddedCheckout";
import {
  BillingPlan,
  formatCredits,
  formatPeriodEnd,
  formatPrice,
  getBalanceState,
  getUsedPercent,
  groupPlans,
  monthlyView,
  planFeatureList,
} from "@/lib/billing";

const POPULAR_PLAN = "pro";

export default function PlanoPage() {
  const { billing, loading } = useBilling();
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [annual, setAnnual] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [embedded, setEmbedded] = useState<{ clientSecret: string; publishableKey: string } | null>(null);

  useEffect(() => {
    fetch(getApiUrl("/api/v1/billing/plans"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => setPlans(Array.isArray(data) ? data : []))
      .catch(() => setPlans([]));
  }, []);

  const groups = useMemo(() => groupPlans(plans), [plans]);
  const hasAnnual = groups.some((group) => group.annual);

  const start = async (key: string, path: string, body?: object) => {
    setBusy(key);
    setError(null);
    const result = await requestCheckout(path, body);
    if (result.kind === "embedded") {
      setEmbedded({ clientSecret: result.clientSecret, publishableKey: result.publishableKey });
      setBusy(null);
    } else if (result.kind === "error") {
      setError(result.message);
      setBusy(null);
    }
  };

  if (loading) {
    return <div className="p-10 font-syne text-sm text-[#6B6B6B]">Carregando…</div>;
  }
  if (!billing || !billing.enabled) {
    return (
      <div className="p-10 font-syne text-sm text-[#6B6B6B]">
        A cobrança por créditos não está ativada nesta instalação.
      </div>
    );
  }
  if (billing.unlimited) {
    return (
      <div className="p-10 font-syne text-sm text-[#6B6B6B]">
        Contas de administrador têm uso ilimitado.
      </div>
    );
  }

  // Quem já assina no Stripe troca de plano pelo portal (um novo checkout cobraria em dobro).
  const switchesViaPortal = Boolean(billing.subscription?.managed_by_stripe);
  const perPeriod = billing.plan?.credits_per_period ?? 0;
  const state = getBalanceState(billing.balance, perPeriod);
  const used = getUsedPercent(billing.balance, perPeriod);

  return (
    <main className="mx-auto max-w-6xl space-y-10 px-6 py-8 font-syne">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-[#0E1116]">Planos</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              state === "empty"
                ? "border-red-200 bg-red-50 text-red-600"
                : "border-[#E1E1E5] bg-white text-[#2C2B37]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-brand-blue" aria-hidden="true" />
            {formatCredits(Math.max(billing.balance, 0))} créditos
          </span>
        </div>
        {billing.subscription ? (
          <Button
            variant="outline"
            disabled={busy === "portal"}
            onClick={() => start("portal", "/api/v1/billing/portal")}
          >
            Gerenciar assinatura
          </Button>
        ) : null}
      </header>

      {billing.subscription?.status === "past_due" ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          Não conseguimos cobrar o seu cartão. Seu plano continua ativo por enquanto, mas atualize a forma de pagamento em
          “Gerenciar assinatura” para não perdê-lo.
        </p>
      ) : null}

      {state !== "ok" ? (
        <p role="status" className="rounded-xl border border-[#EDEEEF] bg-[#F9F8F8] px-4 py-3 text-sm font-medium text-[#1F1D2A]">
          {state === "empty"
            ? "Seus créditos acabaram. Escolha um plano ou compre créditos avulsos para continuar gerando."
            : "Seus créditos estão acabando."}
        </p>
      ) : null}

      {hasAnnual ? (
        <div className="flex justify-center">
          <div role="group" aria-label="Ciclo de cobrança" className="inline-flex rounded-xl border border-[#EDEEEF] bg-white p-1 text-sm">
            <button
              type="button"
              aria-pressed={!annual}
              onClick={() => setAnnual(false)}
              className={`rounded-lg px-5 py-2 font-medium ${!annual ? "bg-brand-blue/10 text-brand-blue" : "text-[#2C2B37]"}`}
            >
              Mensal
            </button>
            <button
              type="button"
              aria-pressed={annual}
              onClick={() => setAnnual(true)}
              className={`rounded-lg px-5 py-2 font-medium ${annual ? "bg-brand-blue/10 text-brand-blue" : "text-[#2C2B37]"}`}
            >
              Anual{" "}
              <span className="block whitespace-nowrap text-xs font-semibold text-brand-green sm:ml-1 sm:inline">
                <span className="hidden sm:inline">· </span>economize 30%
              </span>
            </button>
          </div>
        </div>
      ) : null}

      <section aria-label="Planos disponíveis" className="grid gap-5 md:grid-cols-3">
        {groups.map((group) => {
          const plan = (annual ? group.annual : group.monthly) ?? group.monthly ?? group.annual;
          if (!plan) return null;
          const view = monthlyView(plan);
          const isCurrent = plan.code === billing.plan?.code;
          const popular = group.key === POPULAR_PLAN;
          return (
            <Card
              key={group.key}
              accent={popular ? "blue" : undefined}
              className={`relative flex flex-col p-6 ${popular ? "ring-1 ring-brand-blue/40" : ""}`}
            >
              {popular ? (
                <span className="absolute right-0 top-0 rounded-bl-xl rounded-tr-xl bg-brand-blue px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
                  Popular
                </span>
              ) : null}
              <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0E1116]">{group.name}</h2>
              {plan.description ? <p className="mt-1 text-sm text-[#6B6B6B]">{plan.description}</p> : null}

              <p className="mt-6 flex flex-wrap items-baseline gap-x-1 text-[#1F1D2A]">
                <span className="text-4xl font-light tracking-tight xl:text-5xl">
                  {formatPrice(view.pricePerMonthCents, plan.currency)}
                </span>
                <span className="whitespace-nowrap text-sm text-[#6B6B6B]">/mês</span>
              </p>
              <p className="mt-1 h-4 text-xs text-[#6B6B6B]">
                {view.billedYearlyCents !== null
                  ? `cobrado ${formatPrice(view.billedYearlyCents, plan.currency)} por ano`
                  : ""}
              </p>

              <p className="mt-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-brand-green">
                <Coins className="h-4 w-4" aria-hidden="true" />
                {formatCredits(view.creditsPerMonth)} créditos/mês
              </p>

              {isCurrent ? (
                <p className="mt-5 flex h-10 items-center justify-center rounded-full border border-brand-green/40 text-sm font-semibold text-brand-green">
                  Plano atual
                </p>
              ) : (
                <Button
                  variant={popular ? "default" : "outline"}
                  className="mt-5 h-10 w-full"
                  disabled={busy !== null}
                  onClick={() =>
                    switchesViaPortal
                      ? start(plan.code, "/api/v1/billing/portal")
                      : start(plan.code, "/api/v1/billing/checkout", { plan_code: plan.code, embedded: true })
                  }
                >
                  {busy === plan.code ? "Abrindo…" : switchesViaPortal ? "Trocar de plano" : "Assinar"}
                </Button>
              )}

              <ul className="mt-6 divide-y divide-[#EDEEEF] text-sm">
                {planFeatureList(plan).map((feature) => (
                  <li
                    key={feature.label}
                    className={`flex items-center gap-2.5 py-2.5 ${feature.included ? "text-[#2C2B37]" : "text-[#A0A0A8]"}`}
                  >
                    {feature.included ? (
                      <Check className="h-4 w-4 shrink-0 text-brand-green" aria-label="Incluído" />
                    ) : (
                      <Minus className="h-4 w-4 shrink-0" aria-label="Não incluído" />
                    )}
                    {feature.label}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </section>
      {error ? <p role="alert" className="text-center text-sm font-medium text-brand-red">{error}</p> : null}

      <section aria-label="Seu saldo" className="mx-auto max-w-2xl space-y-3">
        <Card accent={state === "empty" ? "red" : "dark"} className="space-y-3 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-semibold text-[#1F1D2A]">
              {billing.plan ? `Plano atual: ${billing.plan.name}` : "Você ainda não tem um plano ativo"}
            </p>
            <p className="text-sm text-[#6B6B6B]">
              Saldo: <strong className="text-[#1F1D2A]">{formatCredits(Math.max(billing.balance, 0))}</strong>
            </p>
          </div>
          {perPeriod > 0 ? (
            <>
              <Progress value={used} className="h-2" />
              <p className="text-xs text-[#6B6B6B]">
                {used}% do ciclo consumido
                {billing.subscription
                  ? ` · ${billing.subscription.cancel_at_period_end ? "cancela em" : "renova em"} ${formatPeriodEnd(billing.subscription.current_period_end)}`
                  : ""}
              </p>
            </>
          ) : null}
        </Card>
      </section>

      <p className="text-center text-sm text-[#6B6B6B]">
        Precisa de mais créditos sem assinar?{" "}
        <Link href="/creditos#adicionar" className="font-semibold text-brand-blue hover:underline">
          Compre créditos avulsos
        </Link>
        .
      </p>

      {embedded ? (
        <EmbeddedCheckout
          clientSecret={embedded.clientSecret}
          publishableKey={embedded.publishableKey}
          onClose={() => setEmbedded(null)}
        />
      ) : null}
    </main>
  );
}
