"use client";

import React, { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import AccountSidebar, { ACCOUNT_PATHS } from "./AccountSidebar";
import DashboardSidebar from "./DashboardSidebar";

type Props = { showCommunity?: boolean; showTemplates?: boolean };

const noopSubscribe = () => () => {};

/** /marca aberto pela conversa (?retorno=upload): sem menu, só "Voltar para a conversa" (IA-1C, B4). */
export function isReturningToConversation(pathname: string | null, search: string): boolean {
  return pathname === "/marca" && new URLSearchParams(search).get("retorno") === "upload";
}

/** Páginas de conta usam o menu próprio; as demais, o menu do painel. */
export default function SidebarSwitch(props: Props) {
  const pathname = usePathname();
  // O valor do servidor é "falso": o menu vem no HTML e some no cliente se a URL pedir.
  const hidden = useSyncExternalStore(
    noopSubscribe,
    () => isReturningToConversation(pathname, window.location.search),
    () => false,
  );
  if (hidden) return null;
  return ACCOUNT_PATHS.includes(pathname) ? <AccountSidebar /> : <DashboardSidebar {...props} />;
}
