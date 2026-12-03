"use client";

import { useEffect, useState } from "react";
import { getApiUrl } from "@/utils/api";
import type { BillingMe } from "@/lib/billing";

/** Busca o saldo sob demanda (não vai em /auth/status para não pesar toda página). */
export function useBilling() {
  const [billing, setBilling] = useState<BillingMe | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl("/api/v1/billing/me"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled) setBilling(data as BillingMe | null);
      })
      .catch(() => {
        if (!cancelled) setBilling(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { billing, loading };
}
