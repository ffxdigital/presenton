"use client";

import Link from "next/link";
import SidebarTooltip from "./SidebarTooltip";
import { Coins } from "lucide-react";
import { useBilling } from "@/hooks/useBilling";
import { formatCredits, getBalanceState, getUsedPercent } from "@/lib/billing";

const STATE_TEXT = {
  ok: "text-[#101323]",
  low: "text-amber-700",
  empty: "text-red-700",
} as const;

const STATE_BAR = {
  ok: "bg-[#0078D4]",
  low: "bg-amber-500",
  empty: "bg-red-600",
} as const;

/** Saldo na barra lateral. Some quando a cobrança está desligada ou o usuário é admin. */
export default function CreditsBadge({ compact = false }: { compact?: boolean }) {
  const { billing } = useBilling();
  if (!billing || !billing.enabled || billing.unlimited) return null;

  const perPeriod = billing.plan?.credits_per_period ?? 0;
  const state = getBalanceState(billing.balance, perPeriod);
  const balance = formatCredits(Math.max(billing.balance, 0));

  if (compact) {
    return (
      <SidebarTooltip label={`Créditos: ${balance} · ver detalhes`} enabled>
        <Link
          href="/creditos"
          aria-label={`Créditos: ${balance}`}
          className="flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 transition-colors hover:bg-[#F1F3F6]"
        >
          <Coins className={`h-[18px] w-[18px] ${STATE_TEXT[state]}`} aria-hidden="true" />
          <span className={`text-[11px] font-semibold ${STATE_TEXT[state]}`}>{balance}</span>
        </Link>
      </SidebarTooltip>
    );
  }

  const remainingPercent = 100 - getUsedPercent(billing.balance, perPeriod);
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[#E3E6EB] bg-white p-3.5">
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-semibold text-[#101323]">Créditos</span>
        <span className={STATE_TEXT[state]}>
          {balance}
          {perPeriod > 0 ? <span className="text-[#5B5B6B]"> de {formatCredits(perPeriod)}</span> : null}
        </span>
      </div>
      {perPeriod > 0 ? (
        <div
          className="h-1.5 rounded-full bg-[#E5F1FB]"
          role="progressbar"
          aria-label="Créditos restantes"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(remainingPercent)}
        >
          <div className={`h-1.5 rounded-full ${STATE_BAR[state]}`} style={{ width: `${remainingPercent}%` }} />
        </div>
      ) : null}
      <Link href="/plano" className="text-[13px] font-semibold text-[#0064B0] hover:text-[#004E8A]">
        Ver planos
      </Link>
    </div>
  );
}
