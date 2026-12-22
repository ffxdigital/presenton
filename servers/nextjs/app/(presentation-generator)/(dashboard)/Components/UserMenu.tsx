"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronsUpDown, Coins, CreditCard, HelpCircle, Settings, ShieldCheck, UserRound } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import LogoutButton from "@/components/Auth/LogoutButton";
import { useBilling } from "@/hooks/useBilling";
import { formatCredits } from "@/lib/billing";
import { getApiUrl } from "@/utils/api";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { sidebarTooltipClass } from "./SidebarTooltip";

type Me = { username: string | null; role: "admin" | "user" | null };

const itemClass =
  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[#2C2B37] transition-colors hover:bg-[#F3FAFF] hover:text-[#0064B0]";

/** Bloco do usuário no pé da barra lateral, com o menu de conta. */
export default function UserMenu({ compact = false }: { compact?: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const { billing } = useBilling();

  useEffect(() => {
    fetch(getApiUrl("/api/v1/auth/status"), { credentials: "include", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setMe(data ? { username: data.username ?? null, role: data.role ?? null } : null))
      .catch(() => setMe(null));
  }, []);

  const username = me?.username ?? "";
  const initial = (username[0] ?? "?").toUpperCase();
  const showCredits = Boolean(billing && billing.enabled && !billing.unlimited);
  const balance = billing && billing.enabled && !billing.unlimited ? billing.balance : 0;

  return (
    <Popover>
      <Tooltip open={compact ? undefined : false}>
      <PopoverTrigger asChild>
        <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Menu da conta"
          className={
            compact
              ? "flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-[#F1F3F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
              : "flex h-[52px] w-full items-center gap-2.5 rounded-xl px-2 text-left transition-colors hover:bg-[#F1F3F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
          }
        >
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-brand-blue text-sm font-bold text-white">
            {initial}
          </span>
          {!compact ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold text-[#101323]">{username || "Conta"}</span>
              <span className="truncate text-xs text-[#56606E]">Conta e configurações</span>
            </span>
          ) : null}
          {!compact ? <ChevronsUpDown className="h-4 w-4 shrink-0 text-[#56606E]" aria-hidden="true" /> : null}
        </button>
        </TooltipTrigger>
      </PopoverTrigger>
      <TooltipContent side="right" sideOffset={12} className={sidebarTooltipClass}>
        Conta e configurações
      </TooltipContent>
      </Tooltip>
      <PopoverContent side="right" align="end" sideOffset={12} className="w-60 rounded-2xl border-[#EDEEEF] bg-white p-2 font-syne">
        <div className="px-3 pb-2 pt-1">
          <p className="truncate text-sm font-semibold text-[#1F1D2A]">{username}</p>
          <p className="text-xs text-[#6B6B6B]">{me?.role === "admin" ? "Administrador" : "Usuário"}</p>
        </div>
        <div className="my-1 h-px bg-[#EDEEEF]" />
        <Link href="/perfil" className={itemClass}>
          <UserRound className="h-4 w-4" aria-hidden="true" />
          Perfil
        </Link>
        {showCredits ? (
          <>
            <Link href="/creditos" className={itemClass}>
              <Coins className="h-4 w-4" aria-hidden="true" />
              <span className="flex-1">Créditos</span>
              <span className="text-xs font-semibold text-[#6B6B6B]">{formatCredits(Math.max(balance, 0))}</span>
            </Link>
            <Link href="/plano" className={itemClass}>
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Planos
            </Link>
          </>
        ) : null}
        {me?.role === "admin" ? (
          <Link href="/admin" className={itemClass}>
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Administração
          </Link>
        ) : null}
        {me?.role === "admin" ? (
          <Link href="/settings" className={itemClass}>
            <Settings className="h-4 w-4" aria-hidden="true" />
            Configurações
          </Link>
        ) : null}
        <a href="https://docs.presenton.ai/help" target="_blank" rel="noreferrer" className={itemClass}>
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
          Ajuda
        </a>
        <div className="my-1 h-px bg-[#EDEEEF]" />
        <LogoutButton className={itemClass} />
      </PopoverContent>
    </Popover>
  );
}
