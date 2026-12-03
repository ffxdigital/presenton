"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { getApiUrl } from "@/utils/api";
import { formatFastApiDetail } from "@/utils/authErrors";
import { notify } from "@/components/ui/sonner";

const INPUT_CLASS =
  "h-12 w-full rounded-lg border border-[#E1E1E5] bg-white px-4 text-sm text-[#191919] outline-none transition placeholder:text-[#9CA3AF] focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => void;
    };
  }
}

function TurnstileWidget({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const render = () => {
      if (ref.current && window.turnstile && !ref.current.hasChildNodes()) {
        window.turnstile.render(ref.current, { sitekey: siteKey, callback: onToken });
      }
    };
    if (window.turnstile) {
      render();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.onload = render;
    document.head.appendChild(script);
  }, [siteKey, onToken]);

  return <div ref={ref} />;
}

export default function SignupCard({
  turnstileSiteKey,
  onBack,
}: {
  turnstileSiteKey: string | null;
  onBack: () => void;
}) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      notify.warning("As senhas não coincidem", "Confira os dois campos de senha.");
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      notify.warning("Verificação pendente", "Conclua a verificação anti-robô.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(getApiUrl("/api/v1/auth/register"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          email: email.trim(),
          password,
          turnstile_token: turnstileToken,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        notify.error(
          "Não foi possível criar a conta",
          formatFastApiDetail(payload?.detail) || "Algo deu errado. Tente novamente."
        );
        return;
      }
      setSentTo(email.trim());
    } catch {
      notify.error("Cadastro indisponível", "Tente novamente em instantes.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-white p-6 font-syne">
      <section className="relative z-10 w-full max-w-lg rounded-[20px] border border-[#EDEEEF] bg-[#F9F8F8] p-7 sm:p-10">
        <div className="mb-7 flex items-center gap-4">
          <div className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-[4px] bg-[#F3FAFF] p-3">
            <Image src="/logo-with-bg.png" alt="" width={161} height={166} className="h-10 w-auto object-contain" />
          </div>
          <h1 className="text-xl leading-tight tracking-[-0.03em] text-black sm:text-[22px]">
            {sentTo ? "Confira seu e-mail" : "Crie sua conta"}
          </h1>
        </div>

        {sentTo ? (
          <div className="space-y-5 text-sm leading-relaxed text-[#6B7280]">
            <p>
              Enviamos um link de confirmação para <strong className="text-[#191919]">{sentTo}</strong>.
              Ao confirmar, sua conta é ativada e você recebe os créditos de boas-vindas.
            </p>
            <button type="button" onClick={onBack} className="font-semibold text-[#0078D4] hover:underline">
              Voltar para o login
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="signup-username" className="block text-sm font-medium text-[#374151]">Usuário</label>
              <input id="signup-username" autoComplete="username" value={username}
                onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
                minLength={3} maxLength={128} required spellCheck={false}
                className={INPUT_CLASS} disabled={isSubmitting} />
            </div>
            <div className="space-y-2">
              <label htmlFor="signup-email" className="block text-sm font-medium text-[#374151]">E-mail</label>
              <input id="signup-email" type="email" autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)} maxLength={255} required
                className={INPUT_CLASS} disabled={isSubmitting} />
            </div>
            <div className="space-y-2">
              <label htmlFor="signup-password" className="block text-sm font-medium text-[#374151]">Senha</label>
              <input id="signup-password" type="password" autoComplete="new-password" value={password}
                onChange={(e) => setPassword(e.target.value)} placeholder="Pelo menos 8 caracteres"
                minLength={8} maxLength={128} required className={INPUT_CLASS} disabled={isSubmitting} />
            </div>
            <div className="space-y-2">
              <label htmlFor="signup-confirm" className="block text-sm font-medium text-[#374151]">Confirmar senha</label>
              <input id="signup-confirm" type="password" autoComplete="new-password" value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)} minLength={8} maxLength={128} required
                className={INPUT_CLASS} disabled={isSubmitting} />
            </div>
            {turnstileSiteKey ? <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} /> : null}
            <button type="submit" disabled={isSubmitting}
              className="w-full rounded-[58px] border border-[#EDEEEF] bg-[#0078D4] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#0064B0] disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? "Criando conta…" : "Criar conta"}
            </button>
            <button type="button" onClick={onBack} className="block w-full text-center text-xs font-semibold text-[#0078D4] hover:underline">
              Já tenho conta
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
