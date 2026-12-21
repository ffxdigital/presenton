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

/** IA-1D, item 11: no celular a barra do painel some em /upload e /marca; a conversa usa a largura toda. */
export const HIDE_ON_PHONE_PATHS = ["/upload", "/marca"];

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
  const sidebar = ACCOUNT_PATHS.includes(pathname) ? <AccountSidebar /> : <DashboardSidebar {...props} />;
  if (pathname && HIDE_ON_PHONE_PATHS.includes(pathname)) {
    // "contents" no computador: o invólucro não existe para o layout, nada muda lá.
    return <div className="hidden sm:contents" data-testid="sidebar-phone-wrapper">{sidebar}</div>;
  }
  return sidebar;
}
