"use client";

import Link from "next/link";
import { Presentation } from "lucide-react";
import { IconChip } from "@/components/ui/icon-chip";
import { MixpanelEvent, trackEvent } from "@/utils/mixpanel";

export const EmptyState = () => {
  return (
    <div className="w-full border-y border-[#EDEEEF]">
      <Link
        href="/upload"
        aria-label="Criar sua primeira apresentação"
        className="group mx-auto flex h-[250px] w-full max-w-[577px] flex-col items-center justify-center gap-[14px] border-x border-[#EDEEEF] bg-white px-5 outline-none transition-colors hover:bg-[#FDFEFF] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0078D4]"
        onClick={() =>
          trackEvent(MixpanelEvent.Dashboard_New_Presentation_Clicked, {
            source: "dashboard_empty_state",
          })
        }
      >
        <IconChip tone="blue" className="h-12 w-12 transition-transform group-hover:-translate-y-0.5">
          <Presentation />
        </IconChip>
        <span className="flex flex-wrap items-center justify-center gap-x-1.5 text-center font-syne text-sm font-medium">
          <span className="text-[#191919]">Nenhuma apresentação ainda.</span>
          <span className="text-[#0078D4]">Comece agora</span>
        </span>
      </Link>
    </div>
  );
};
