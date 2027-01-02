"use client";

import { useEffect, useState } from "react";

import { BrandKitApi } from "@/app/(presentation-generator)/services/api/brand-kit";
import { apiFetch } from "@/app/(presentation-generator)/services/api/api-error-handler";
import { getApiUrl } from "@/utils/api";

export const DEFAULT_TEAM_COLOR = "#0078D4";

/** Se o Revisor está ligado e a cor principal do Kit do usuário. */
export function useTeam() {
  const [reviewer, setReviewer] = useState<boolean | null>(null);
  const [color, setColor] = useState(DEFAULT_TEAM_COLOR);

  useEffect(() => {
    let active = true;
    apiFetch(getApiUrl("/api/v1/ppt/review/status"), { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { enabled: false }))
      .then((data) => active && setReviewer(data?.enabled === true))
      .catch(() => active && setReviewer(false));
    BrandKitApi.get()
      .then((kit) => {
        const primary = kit?.colors?.primary;
        if (active && kit?.enabled && typeof primary === "string" && primary) {
          setColor(primary.startsWith("#") ? primary : `#${primary}`);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return { reviewer, color };
}
