"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getApiUrl } from "@/utils/api";
import { formatFastApiDetail } from "@/utils/authErrors";

type State = { kind: "loading" } | { kind: "ok" } | { kind: "error"; message: string };

export default function VerificarEmailPage() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setState({ kind: "error", message: "Link de confirmação ausente." });
      return;
    }
    fetch(getApiUrl("/api/v1/auth/verify-email"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (response.ok) {
          setState({ kind: "ok" });
          return;
        }
        const payload = await response.json().catch(() => ({}));
        setState({
          kind: "error",
          message: formatFastApiDetail(payload?.detail) || "Link inválido ou expirado.",
        });
      })
      .catch(() => setState({ kind: "error", message: "Não foi possível confirmar agora." }));
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-white p-6 font-syne">
      <section className="w-full max-w-md space-y-4 rounded-[20px] border border-[#EDEEEF] bg-[#F9F8F8] p-8 text-center">
        {state.kind === "loading" ? <p className="text-sm text-[#6B7280]">Confirmando seu e-mail…</p> : null}
        {state.kind === "ok" ? (
          <>
            <h1 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0E1116]">E-mail confirmado</h1>
            <p className="text-sm text-[#6B7280]">Sua conta está ativa. Entre para começar a criar.</p>
            <Link href="/" className="inline-block rounded-[8px] bg-[#0078D4] px-6 py-3 text-xs font-semibold text-white hover:bg-[#0064B0]">
              Entrar
            </Link>
          </>
        ) : null}
        {state.kind === "error" ? (
          <>
            <h1 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0E1116]">Não foi possível confirmar</h1>
            <p className="text-sm text-[#6B7280]">{state.message}</p>
            <Link href="/" className="text-xs font-semibold text-[#0078D4] hover:underline">Voltar ao início</Link>
          </>
        ) : null}
      </section>
    </main>
  );
}
