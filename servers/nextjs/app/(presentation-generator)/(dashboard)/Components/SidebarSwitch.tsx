"use client";

import React from "react";
import { usePathname } from "next/navigation";
import AccountSidebar, { ACCOUNT_PATHS } from "./AccountSidebar";
import DashboardSidebar from "./DashboardSidebar";

type Props = { showCommunity?: boolean; showTemplates?: boolean };

/** Páginas de conta usam o menu próprio; as demais, o menu do painel. */
export default function SidebarSwitch(props: Props) {
  const pathname = usePathname();
  return ACCOUNT_PATHS.includes(pathname) ? <AccountSidebar /> : <DashboardSidebar {...props} />;
}
