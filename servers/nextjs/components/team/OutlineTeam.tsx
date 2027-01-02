"use client";

import { RoleMessage } from "@/components/team/RoleMessage";
import { TeamBar } from "@/components/team/TeamBar";
import { useTeam } from "@/components/team/useTeam";
import { handoffsUpTo } from "@/lib/team";

/** Roteiro: o Analista prepara o material e o Redator escreve. */
export function OutlineTeam({ streaming, slide, ready }: { streaming: boolean; slide: number; ready: boolean }) {
  const { reviewer, color } = useTeam();
  if (reviewer === null) return null;
  const writing = slide >= 0;
  const role = streaming && !writing ? "analista" : "redator";
  return (
    <div className="sticky top-2 z-30 mb-4 space-y-2">
      <TeamBar
        reviewer={reviewer}
        color={color}
        done={streaming ? (writing ? 2 : 1) : ready ? 3 : 1}
        active={streaming ? role : undefined}
      />
      {streaming && (
        <>
          <p className="text-center text-xs text-[#6B7280]">{handoffsUpTo(role, reviewer).at(-1)}</p>
          <RoleMessage role={role} testId="team-status">
            {writing ? `Redator escrevendo o roteiro do slide ${slide + 1}...` : "Analista de dados preparando o material..."}
          </RoleMessage>
        </>
      )}
    </div>
  );
}
