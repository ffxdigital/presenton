"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, Coins, CreditCard, HelpCircle, UserRound } from "lucide-react";
import LogoutButton from "@/components/Auth/LogoutButton";
import { useBilling } from "@/hooks/useBilling";

export const ACCOUNT_PATHS = ["/perfil", "/plano", "/creditos"];

const itemClass = "flex flex-col items-center gap-1.5 text-[11px] font-medium transition-colors";

/** Menu lateral das páginas de conta (perfil, plano e créditos). */
export default function AccountSidebar() {
  const pathname = usePathname();
  const { billing } = useBilling();
  const showBilling = Boolean(billing && billing.enabled && !billing.unlimited);

  const items = [
    { href: "/perfil", label: "Perfil", icon: UserRound, show: true },
    { href: "/plano", label: "Planos", icon: CreditCard, show: showBilling },
    { href: "/creditos", label: "Créditos", icon: Coins, show: showBilling },
  ].filter((item) => item.show);

  return (
    <aside
      className="sticky top-0 flex h-screen w-[104px] shrink-0 flex-col justify-between border-r border-[#E1E1E5] bg-[#F6F6F9] px-3 py-6 font-syne"
      aria-label="Menu da conta"
    >
      <div>
        <Link
          href="/dashboard"
          className="flex items-center justify-center gap-1 border-b border-[#E1E1E5] pb-5 text-sm font-medium text-[#1F1D2A] hover:text-brand-blue"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Voltar
        </Link>
        <nav className="space-y-6 pt-6" aria-label="Seções da conta">
          {items.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                className={`${itemClass} ${active ? "text-brand-blue" : "text-slate-800 hover:text-brand-blue"}`}
              >
                <Icon className={`h-5 w-5 ${active ? "text-brand-blue" : "text-slate-600"}`} aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-6 border-t border-[#E1E1E5] pt-6">
        <a
          href="https://docs.presenton.ai/help"
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} text-slate-800 hover:text-brand-blue`}
        >
          <HelpCircle className="h-5 w-5 text-slate-600" aria-hidden="true" />
          Ajuda
        </a>
        <div className="border-t border-[#E1E1E5] pt-6">
          <LogoutButton
            label="Sair"
            className={`${itemClass} w-full text-slate-800 hover:text-brand-blue`}
          />
        </div>
      </div>
    </aside>
  );
}
