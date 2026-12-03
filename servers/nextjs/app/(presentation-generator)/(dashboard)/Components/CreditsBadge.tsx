"use client";

import Link from "next/link";
import { Coins } from "lucide-react";
import { useBilling } from "@/hooks/useBilling";
import { formatCredits, getBalanceState } from "@/lib/billing";

const STATE_CLASS = {
  ok: "text-slate-800",
  low: "text-amber-600",
  empty: "text-red-600",
} as const;

/** Selo de saldo na barra lateral. Some quando a cobrança está desligada ou o usuário é admin. */
export default function CreditsBadge() {
  const { billing } = useBilling();
  if (!billing || !billing.enabled || billing.unlimited) return null;

  const state = getBalanceState(billing.balance, billing.plan?.credits_per_period ?? 0);
  return (
    <Link
      href="/plano"
      aria-label={`Créditos: ${formatCredits(billing.balance)}`}
      title="Ver plano e créditos"
      className="mb-5 flex flex-col items-center gap-2 transition-colors"
    >
      <Coins className={`h-4 w-4 ${STATE_CLASS[state]}`} />
      <span className={`text-[11px] font-semibold ${STATE_CLASS[state]}`}>
        {formatCredits(Math.max(billing.balance, 0))}
      </span>
    </Link>
  );
}
