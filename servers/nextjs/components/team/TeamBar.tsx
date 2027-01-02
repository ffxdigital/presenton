"use client";

import { BarChart3, Check, MessageCircle, Palette, PenLine, ShieldCheck } from "lucide-react";

import { RoleId, teamRoles } from "@/lib/team";

export const ROLE_ICONS = {
  atendimento: MessageCircle,
  analista: BarChart3,
  redator: PenLine,
  designer: Palette,
  revisor: ShieldCheck,
} as const;

/** `done`: quantos agentes já terminaram. `active`: quem está trabalhando agora. */
export function TeamBar({
  done,
  active,
  reviewer,
  color,
}: {
  done: number;
  active?: RoleId;
  reviewer: boolean;
  color: string;
}) {
  const roles = teamRoles(reviewer);
  return (
    <ol
      aria-label="Equipe de agentes"
      data-testid="team-bar"
      className="flex w-full justify-between rounded-2xl border border-[#E3E6EB] bg-white/95 px-2 py-2 shadow-sm backdrop-blur"
    >
      {roles.map((role, index) => {
        const Icon = ROLE_ICONS[role.id];
        const state = role.id === active ? "active" : index < done ? "done" : "next";
        const tint = state === "active" ? color : state === "done" ? "#15803D" : "#9CA3AF";
        return (
          <li
            key={role.id}
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
            className="flex flex-col items-center gap-1"
            style={{ color: tint }}
          >
            <span className="relative">
              <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
              {state === "done" && (
                <Check aria-label="concluído" className="absolute -right-3 -top-1 h-3 w-3" strokeWidth={3} />
              )}
            </span>
            <span className={`whitespace-nowrap text-[10px] tracking-tight sm:text-[11px] sm:tracking-normal ${state === "active" ? "font-bold" : "font-medium"}`}>
              {role.short}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
