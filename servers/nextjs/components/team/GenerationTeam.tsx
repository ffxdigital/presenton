"use client";

import { useEffect, useRef, useState } from "react";

import { RoleMessage } from "@/components/team/RoleMessage";
import { TeamBar } from "@/components/team/TeamBar";
import { useTeam } from "@/components/team/useTeam";
import { Button } from "@/components/ui/button";
import { closingMessage, generationStage, handoffsUpTo, Review, RoleId, teamRoles } from "@/lib/team";
import { apiFetch } from "@/app/(presentation-generator)/services/api/api-error-handler";
import { getApiUrl } from "@/utils/api";

/** Acompanha uma geração nova: passagens, status, revisão e fechamento. */
export function GenerationTeam({
  presentationId,
  streaming,
  failed,
  received,
  total,
  brandKit,
}: {
  presentationId: string;
  streaming: boolean;
  failed: boolean;
  received: number;
  total: number;
  brandKit: boolean;
}) {
  const { reviewer, color } = useTeam();
  const [started, setStarted] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [hidden, setHidden] = useState(false);
  const requested = useRef(false);

  useEffect(() => {
    if (streaming) setStarted(true);
  }, [streaming]);

  const finished = started && !streaming && !failed && received > 0;

  useEffect(() => {
    if (!finished || !reviewer || requested.current) return;
    requested.current = true;
    apiFetch(getApiUrl(`/api/v1/ppt/review/${presentationId}`), { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Review | null) => setReview(data))
      .catch(() => setReview(null))
      .finally(() => setReviewed(true));
  }, [finished, reviewer, presentationId]);

  if (hidden || failed || !started || reviewer === null) return null;

  const closed = finished && (!reviewer || reviewed);
  const stage = finished
    ? { role: "revisor" as RoleId, status: "Revisor conferindo os slides..." }
    : generationStage({ streaming, received, total, brandKit });
  const roles = teamRoles(reviewer);
  const index = roles.findIndex((role) => role.id === stage.role);
  const shown: RoleId = closed ? roles[roles.length - 1].id : stage.role;

  return (
    <aside
      aria-live="polite"
      data-testid="generation-team"
      className="fixed inset-x-2 bottom-2 z-[60] flex max-h-[60vh] flex-col gap-2 overflow-y-auto rounded-3xl border border-[#E3E6EB] bg-[#F7F8FA] p-3 shadow-xl sm:left-auto sm:w-[420px]"
    >
      <div className="sticky top-0 z-10">
        <TeamBar
          reviewer={reviewer}
          color={color}
          done={closed ? roles.length : index}
          active={closed ? undefined : stage.role}
        />
      </div>
      {handoffsUpTo(shown, reviewer).map((line) => (
        <p key={line} className="text-center text-xs text-[#6B7280]">
          {line}
        </p>
      ))}
      {closed ? (
        <div data-testid="team-closing" className="rounded-2xl border border-[#E3E6EB] bg-white px-4 py-3">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[#0E1116]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ana-freire-avatar.webp" alt="" width={32} height={32} className="h-8 w-8 rounded-full object-cover" />
            Ana Freire
            <span className="rounded-full bg-[#E5F1FB] px-2 py-0.5 text-[11px] text-[#0064B0]">IA da Ana Freire</span>
          </p>
          {closingMessage(review).map((line) => (
            <p key={line} className="mt-1 text-sm leading-relaxed text-[#0E1116]">
              {line}
            </p>
          ))}
          {reviewer && !review && (
            <p className="mt-1 text-sm text-[#6B7280]">Não consegui fazer a revisão desta vez.</p>
          )}
          <Button type="button" variant="link" onClick={() => setHidden(true)} className="mt-1 h-auto px-0 text-[#0064B0]">
            Fechar
          </Button>
        </div>
      ) : (
        <RoleMessage role={stage.role} testId="team-status">
          {stage.status}
        </RoleMessage>
      )}
    </aside>
  );
}
