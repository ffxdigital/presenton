"use client";

import React, { useEffect, useState } from "react";
import { Coins, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AccentTitle } from "@/components/ui/accent-title";
import { IconChip } from "@/components/ui/icon-chip";
import { Progress } from "@/components/ui/progress";
import { useBilling } from "@/hooks/useBilling";
import { getApiUrl } from "@/utils/api";
import {
  BillingPlan,
  formatCredits,
  formatPeriodEnd,
  formatPrice,
  getBalanceState,
  getUsedPercent,
} from "@/lib/billing";

const STATE_MESSAGE = {
  ok: null,
  low: "Seus créditos estão acabando.",
  empty: "Seus créditos acabaram. Para continuar gerando, fale com a administração para ativar um plano.",
} as const;

type TopupPack = { pack: string; credits: number; price_cents: number; currency: string };

async function redirectTo(path: string, body?: object): Promise<string | null> {
  try {
    const response = await fetch(getApiUrl(path), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.url) {
      window.location.assign(data.url);
      return null;
    }
    return typeof data.detail === "string" ? data.detail : "Não foi possível abrir o pagamento.";
  } catch {
    return "Não foi possível abrir o pagamento.";
  }
}

export default function PlanoPage() {
  const { billing, loading } = useBilling();
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [packs, setPacks] = useState<TopupPack[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (key: string, path: string, body?: object) => {
    setBusy(key);
    setError(null);
    const failure = await redirectTo(path, body);
    if (failure) {
      setError(failure);
      setBusy(null);
    }
  };

  useEffect(() => {
    fetch(getApiUrl("/api/v1/billing/plans"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => setPlans(Array.isArray(data) ? data : []))
      .catch(() => setPlans([]));
    fetch(getApiUrl("/api/v1/billing/topup-packs"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => setPacks(Array.isArray(data) ? data : []))
      .catch(() => setPacks([]));
  }, []);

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

  const perPeriod = billing.plan?.credits_per_period ?? 0;
  const state = getBalanceState(billing.balance, perPeriod);
  const message = STATE_MESSAGE[state];

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-10 font-syne">
      <h1 className="text-3xl font-bold text-[#1F1D2A]">
        <AccentTitle accent="Plano">Seu </AccentTitle> e créditos
      </h1>

      <Card accent={state === "empty" ? "red" : "blue"} className="space-y-4 p-6">
        <div className="flex items-center gap-3">
          <IconChip tone={state === "empty" ? "red" : "blue"}>
            <Coins className="h-5 w-5" />
          </IconChip>
          <div>
            <p className="text-sm text-[#6B6B6B]">Saldo disponível</p>
            <p className="text-2xl font-bold text-[#1F1D2A]">
              {formatCredits(Math.max(billing.balance, 0))} créditos
            </p>
          </div>
        </div>
        {perPeriod > 0 ? (
          <div className="space-y-1.5">
            <Progress value={getUsedPercent(billing.balance, perPeriod)} className="h-2" />
            <p className="text-xs text-[#6B6B6B]">
              {getUsedPercent(billing.balance, perPeriod)}% do ciclo consumido
              {billing.subscription
                ? ` · renova em ${formatPeriodEnd(billing.subscription.current_period_end)}`
                : ""}
            </p>
          </div>
        ) : null}
        {message ? <p className="text-sm font-medium text-[#1F1D2A]">{message}</p> : null}
        <p className="text-sm text-[#6B6B6B]">
          {billing.plan ? `Plano atual: ${billing.plan.name}` : "Você ainda não tem um plano ativo."}
        </p>
        {billing.subscription ? (
          <Button
            variant="outline"
            disabled={busy === "portal"}
            onClick={() => start("portal", "/api/v1/billing/portal")}
          >
            Gerenciar assinatura
          </Button>
        ) : null}
      </Card>

      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold text-[#1F1D2A]">
          <Sparkles className="h-4 w-4" /> Planos disponíveis
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {plans.map((plan) => (
            <Card
              key={plan.id}
              accent={plan.code === billing.plan?.code ? "green" : "dark"}
              className="space-y-2 p-5"
            >
              <p className="text-base font-bold text-[#1F1D2A]">{plan.name}</p>
              <p className="text-2xl font-bold text-brand-blue">
                {formatPrice(plan.price_cents, plan.currency)}
                <span className="text-xs font-medium text-[#6B6B6B]">
                  /{plan.interval === "year" ? "ano" : "mês"}
                </span>
              </p>
              <p className="text-sm text-[#2C2B37]">
                {formatCredits(plan.credits_per_period)} créditos por ciclo
              </p>
              {plan.description ? (
                <p className="text-xs text-[#6B6B6B]">{plan.description}</p>
              ) : null}
              {plan.code === billing.plan?.code ? (
                <p className="text-xs font-semibold text-brand-green">Plano atual</p>
              ) : (
                <Button
                  className="w-full"
                  disabled={busy !== null}
                  onClick={() => start(plan.code, "/api/v1/billing/checkout", { plan_code: plan.code })}
                >
                  {busy === plan.code ? "Abrindo…" : "Assinar"}
                </Button>
              )}
            </Card>
          ))}
        </div>
        {error ? <p role="alert" className="text-sm font-medium text-brand-red">{error}</p> : null}
      </section>

      {packs.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-[#1F1D2A]">Créditos avulsos</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {packs.map((pack) => (
              <Card key={pack.pack} accent="yellow" className="space-y-2 p-5">
                <p className="text-base font-bold text-[#1F1D2A]">
                  {formatCredits(pack.credits)} créditos
                </p>
                <p className="text-xl font-bold text-brand-blue">
                  {formatPrice(pack.price_cents, pack.currency)}
                </p>
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={busy !== null}
                  onClick={() => start(pack.pack, "/api/v1/billing/topup", { pack: pack.pack })}
                >
                  {busy === pack.pack ? "Abrindo…" : "Comprar"}
                </Button>
              </Card>
            ))}
          </div>
          <p className="text-xs text-[#6B6B6B]">Créditos avulsos valem por 12 meses.</p>
        </section>
      ) : null}
    </main>
  );
}
