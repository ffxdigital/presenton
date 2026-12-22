"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Coins, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useBilling } from "@/hooks/useBilling";
import { getApiUrl } from "@/utils/api";
import EmbeddedCheckout from "@/components/billing/EmbeddedCheckout";
import { requestCheckout } from "@/utils/billingCheckout";
import {
  CreditGrantRow,
  formatCredits,
  formatPeriodEnd,
  formatPrice,
  getBalanceState,
  getUsedPercent,
  grantLabel,
  grantValidity,
} from "@/lib/billing";

type TopupPack = { pack: string; credits: number; price_cents: number; currency: string };

export default function CreditosPage() {
  const { billing, loading } = useBilling();
  const [packs, setPacks] = useState<TopupPack[]>([]);
  const [history, setHistory] = useState<CreditGrantRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [embedded, setEmbedded] = useState<{ clientSecret: string; publishableKey: string } | null>(null);

  useEffect(() => {
    fetch(getApiUrl("/api/v1/billing/topup-packs"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => setPacks(Array.isArray(data) ? data : []))
      .catch(() => setPacks([]));
    fetch(getApiUrl("/api/v1/billing/history"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => setHistory(Array.isArray(data) ? data : []))
      .catch(() => setHistory([]));
  }, []);

  const buy = async (pack: string) => {
    setBusy(pack);
    setError(null);
    const result = await requestCheckout("/api/v1/billing/topup", { pack, embedded: true });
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

  const perPeriod = billing.plan?.credits_per_period ?? 0;
  const state = getBalanceState(billing.balance, perPeriod);
  const used = getUsedPercent(billing.balance, perPeriod);
  const balance = Math.max(billing.balance, 0);

  return (
    <main className="mx-auto max-w-3xl space-y-10 px-6 py-8 font-syne">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-[#0E1116]">Créditos</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E1E1E5] bg-white px-3 py-1 text-xs font-semibold text-[#2C2B37]">
          <Sparkles className="h-3.5 w-3.5 text-brand-blue" aria-hidden="true" />
          {formatCredits(balance)} créditos
        </span>
      </header>

      <Card accent={state === "empty" ? "red" : "blue"} className="relative overflow-hidden p-6">
        <Coins
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 text-brand-blue/10"
        />
        <div className="relative space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0E1116]">Saldo de créditos</h2>
            <span className="rounded-full bg-[#F3F3F6] px-3 py-1 text-xs font-medium text-[#2C2B37]">
              {billing.plan ? `Plano ${billing.plan.name}` : "Sem plano"}
            </span>
          </div>
          <p className="text-sm text-[#6B6B6B]">Acompanhe seus créditos disponíveis.</p>

          <div className="flex items-baseline justify-between gap-3">
            <p className={state === "empty" ? "text-red-600" : "text-[#1F1D2A]"}>
              <span className="text-5xl font-light tracking-tight">{formatCredits(balance)}</span>{" "}
              <span className="text-base font-medium">créditos restantes</span>
            </p>
            {perPeriod > 0 ? (
              <p className="text-sm text-[#6B6B6B]">de {formatCredits(perPeriod)} no ciclo</p>
            ) : null}
          </div>

          {perPeriod > 0 ? (
            <div className="space-y-1.5">
              <Progress value={used} className="h-2" />
              <p className="text-xs text-[#6B6B6B]">
                {used}% do ciclo consumido
                {billing.subscription
                  ? ` · renova em ${formatPeriodEnd(billing.subscription.current_period_end)}`
                  : ""}
              </p>
            </div>
          ) : null}

          {state !== "ok" ? (
            <p role="status" className="text-sm font-medium text-[#1F1D2A]">
              {state === "empty"
                ? "Seus créditos acabaram. Adicione créditos ou escolha um plano para continuar gerando."
                : "Seus créditos estão acabando."}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <a href="#historico" className="inline-flex items-center gap-1 text-sm font-medium text-brand-blue hover:underline">
              Ver histórico de créditos <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" asChild>
                <Link href="/plano">Ver planos</Link>
              </Button>
              <Button asChild>
                <a href="#adicionar">Adicionar créditos</a>
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <section id="adicionar" aria-label="Adicionar créditos" className="scroll-mt-6 space-y-4">
        <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0E1116]">Créditos avulsos</h2>
        <p className="text-sm text-[#6B6B6B]">
          Compre uma vez, sem assinatura. Os créditos avulsos valem por 12 meses e são usados depois dos que vencem antes.
        </p>
        {packs.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-3">
            {packs.map((pack) => (
              <Card key={pack.pack} accent="yellow" className="space-y-3 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-green">
                  {formatCredits(pack.credits)} créditos
                </p>
                <p className="text-3xl font-light tracking-tight text-[#1F1D2A]">
                  {formatPrice(pack.price_cents, pack.currency)}
                </p>
                <Button className="w-full" disabled={busy !== null} onClick={() => buy(pack.pack)}>
                  {busy === pack.pack ? "Abrindo…" : "Comprar"}
                </Button>
              </Card>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#6B6B6B]">Nenhum pacote disponível no momento.</p>
        )}
        {error ? <p role="alert" className="text-sm font-medium text-brand-red">{error}</p> : null}
      </section>

      <section id="historico" aria-label="Histórico de créditos" className="scroll-mt-6 space-y-4">
        <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0E1116]">Histórico de créditos</h2>
        <div className="overflow-x-auto rounded-xl border border-[#EDEEEF] bg-white">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="bg-[#F9F8F8] text-xs text-[#6B6B6B]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Data</th>
                <th className="px-4 py-2.5 font-medium">Origem</th>
                <th className="px-4 py-2.5 text-right font-medium">Créditos</th>
                <th className="px-4 py-2.5 text-right font-medium">Restante</th>
                <th className="px-4 py-2.5 font-medium">Validade</th>
              </tr>
            </thead>
            <tbody>
              {history.map((grant) => (
                <tr key={grant.id} className="border-t border-[#EDEEEF]">
                  <td className="px-4 py-2.5 text-[#6B6B6B]">{formatPeriodEnd(grant.created_at)}</td>
                  <td className="px-4 py-2.5 text-[#1F1D2A]">
                    {grantLabel(grant.source)}
                    {grant.note ? <span className="block text-xs text-[#6B6B6B]">{grant.note}</span> : null}
                  </td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${grant.credits < 0 ? "text-red-600" : ""}`}>
                    {grant.credits > 0 ? "+" : ""}{formatCredits(grant.credits)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatCredits(grant.remaining)}</td>
                  <td className="px-4 py-2.5 text-[#6B6B6B]">{grantValidity(grant)}</td>
                </tr>
              ))}
              {history.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#6B6B6B]">Nenhum lançamento ainda.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      {embedded ? (
        <EmbeddedCheckout
          title="Pagamento dos créditos avulsos"
          clientSecret={embedded.clientSecret}
          publishableKey={embedded.publishableKey}
          onClose={() => setEmbedded(null)}
        />
      ) : null}
    </main>
  );
}
