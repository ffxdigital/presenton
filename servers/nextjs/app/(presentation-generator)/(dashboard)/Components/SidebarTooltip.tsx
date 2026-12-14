"use client";
import React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const sidebarTooltipClass =
    "rounded-lg bg-[#101323] px-2.5 py-1.5 text-xs font-medium text-white shadow-lg";

// Mostra o rótulo ao lado do item só quando a barra está recolhida (sem texto visível).
export default function SidebarTooltip({
    label,
    enabled,
    children,
}: {
    label: string;
    enabled: boolean;
    children: React.ReactElement;
}) {
    if (!enabled) return children;
    return (
        <Tooltip>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent side="right" sideOffset={12} className={sidebarTooltipClass}>
                {label}
            </TooltipContent>
        </Tooltip>
    );
}
