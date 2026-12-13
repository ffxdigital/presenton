"use client";
import React, { useEffect, useState } from "react";
import { LayoutDashboard, Star, Brain, Settings, UsersRound, Palette, Plus, PanelLeft } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { cn } from "@/lib/utils";
import TemplateNavIcon from "./TemplateNavIcon";
import CreditsBadge from "./CreditsBadge";
import UserMenu from "./UserMenu";
import {
    SIDEBAR_COLLAPSED_KEY,
    isNavItemActive,
    isSidebarCompact,
    readSidebarCollapsed,
} from "../utils/sidebarState";

export const defaultNavItems = [
    { key: "dashboard" as const, label: "Painel", icon: LayoutDashboard },
    { key: "templates" as const, label: "Padrão", icon: Star },
    { key: "designs" as const, label: "Inteligente", icon: Brain },
    { key: "community" as const, label: "Comunidade", icon: UsersRound },
];

export const BelongingNavItems = [
    { key: "settings" as const, label: "Configurações", icon: Settings },
]

type DashboardSidebarProps = {
    showCommunity?: boolean;
    showTemplates?: boolean;
};

type NavLink = {
    href: string;
    label: string;
    title: string;
    icon: (active: boolean) => React.ReactNode;
};

const DashboardSidebar = ({
    showCommunity = true,
    showTemplates = true,
}: DashboardSidebarProps) => {
    const pathname = usePathname();
    const [collapsedByUser, setCollapsedByUser] = useState(false);
    const [viewportWidth, setViewportWidth] = useState(1440);

    useEffect(() => {
        try {
            setCollapsedByUser(readSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)));
        } catch {
            // Sem armazenamento, a barra começa aberta.
        }
        const update = () => setViewportWidth(window.innerWidth);
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, []);

    const compact = isSidebarCompact(collapsedByUser, viewportWidth);
    const canToggle = !isSidebarCompact(false, viewportWidth);

    const toggle = () => {
        const next = !collapsedByUser;
        setCollapsedByUser(next);
        try {
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
        } catch {
            // A escolha vale só nesta visita.
        }
    };

    const links: NavLink[] = [
        {
            href: "/dashboard",
            label: "Painel",
            title: "Painel",
            icon: () => <LayoutDashboard className="h-[18px] w-[18px]" aria-hidden="true" />,
        },
        ...(showTemplates
            ? [{
                href: "/templates",
                label: "Templates",
                title: "Templates padrão",
                icon: (active: boolean) => <TemplateNavIcon active={active} className="h-[18px] w-[18px] text-current" />,
            }]
            : []),
        ...(showCommunity
            ? [{
                href: "/community",
                label: "Comunidade",
                title: "Comunidade",
                icon: () => <UsersRound className="h-[18px] w-[18px]" aria-hidden="true" />,
            }]
            : []),
        {
            href: "/marca",
            label: "Kit de marca",
            title: "Kit de marca",
            icon: () => <Palette className="h-[18px] w-[18px]" aria-hidden="true" />,
        },
    ];

    return (
        <aside
            data-testid="dashboard-sidebar"
            data-compact={compact ? "true" : "false"}
            className={cn(
                "sticky top-0 flex h-screen shrink-0 flex-col gap-5 border-r border-[#E6E6EB] bg-[#F6F6F9] py-5 font-syne transition-[width] duration-200",
                compact ? "w-[72px] items-center px-3" : "w-[248px] px-3.5",
            )}
            aria-label="Barra lateral do painel"
        >
            <div className={cn("flex items-center gap-2.5", compact ? "justify-center" : "px-1.5")}>
                <Link href="/dashboard" aria-label="Ir para o painel" className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#0078D4]">
                        <img src="/logo-with-bg.png" alt="" className="h-9 w-9 object-contain" />
                    </span>
                    {!compact && (
                        <span className="truncate text-[15px] font-bold text-[#101323]">Rainha do PPT</span>
                    )}
                </Link>
                {!compact && canToggle && (
                    <button
                        type="button"
                        onClick={toggle}
                        aria-label="Recolher menu"
                        className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5B5B6B] transition-colors hover:bg-white hover:text-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
                    >
                        <PanelLeft className="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                )}
            </div>

            <Link
                href="/upload"
                prefetch={false}
                aria-label="Nova apresentação"
                title="Nova apresentação"
                className={cn(
                    "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0078D4] text-sm font-semibold text-white shadow-[0_6px_18px_rgba(0,120,212,0.28)] transition-colors hover:bg-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] focus-visible:ring-offset-2",
                    compact ? "w-11" : "w-full",
                )}
            >
                <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
                {!compact && "Nova apresentação"}
            </Link>

            <nav className={cn("flex flex-col gap-1", compact && "items-center")} aria-label="Seções do painel">
                {links.map((link) => {
                    const active = isNavItemActive(pathname, link.href);
                    return (
                        <Link
                            key={link.href}
                            prefetch={false}
                            href={link.href}
                            aria-label={link.label}
                            aria-current={active ? "page" : undefined}
                            title={link.title}
                            className={cn(
                                "flex h-10 items-center rounded-[10px] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]",
                                compact ? "w-11 justify-center" : "gap-3 px-3",
                                active
                                    ? "bg-white font-semibold text-[#0064B0] shadow-[0_1px_3px_rgba(16,19,35,0.08)]"
                                    : "font-medium text-[#3D3D4A] hover:bg-white/70 hover:text-[#0064B0]",
                            )}
                        >
                            {link.icon(active)}
                            {!compact && link.label}
                        </Link>
                    );
                })}
            </nav>

            <div className={cn("mt-auto flex w-full flex-col gap-3", compact && "items-center")}>
                <CreditsBadge compact={compact} />
                <UserMenu compact={compact} />
                {compact && canToggle && (
                    <button
                        type="button"
                        onClick={toggle}
                        aria-label="Expandir menu"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5B5B6B] transition-colors hover:bg-white hover:text-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
                    >
                        <PanelLeft className="h-[18px] w-[18px] rotate-180" aria-hidden="true" />
                    </button>
                )}
            </div>
        </aside>
    );
};

export default DashboardSidebar;
