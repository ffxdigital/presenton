"use client";

import type { ReactNode } from "react";

import { ROLE_ICONS } from "@/components/team/TeamBar";
import { RoleId, roleName } from "@/lib/team";

/** Mensagem de um agente: ícone do papel (sem foto) e etiqueta. */
export function RoleMessage({
  role,
  children,
  testId,
}: {
  role: RoleId;
  children: ReactNode;
  testId?: string;
}) {
  const Icon = ROLE_ICONS[role];
  return (
    <div className="flex items-start gap-3" data-testid={testId ?? "role-bubble"}>
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E5F1FB] text-[#0064B0]"
      >
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p>
          <span className="rounded-full bg-[#E5F1FB] px-2 py-0.5 text-[11px] font-semibold text-[#0064B0]">
            {roleName(role)}
          </span>
        </p>
        <div className="mt-1 rounded-2xl rounded-tl-sm border border-[#E3E6EB] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#0E1116] shadow-[0_1px_3px_rgba(14,17,22,0.06)]">
          {children}
        </div>
      </div>
    </div>
  );
}
