"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getApiUrl } from "@/utils/api";
import { formatFastApiDetail } from "@/utils/authErrors";
import { notify } from "@/components/ui/sonner";
import AuthLayout, {
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
} from "./AuthLayout";

import { Button } from "@/components/ui/button";
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => void;
    };
  }
}

export function TurnstileWidget({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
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
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      notify.warning("As senhas não coincidem", "Confira os dois campos de senha.");
      return;
    }
    if (!acceptTerms) {
      notify.warning("Aceite pendente", "Aceite os Termos de Uso e a Política de Privacidade para continuar.");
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
          accept_terms: acceptTerms,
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
    <AuthLayout
      title={sentTo ? "Confira seu e-mail" : "Crie sua conta"}
      description={
        sentTo ? null : (
          <p>Leva um minuto. Depois é só confirmar o e-mail para começar.</p>
        )
      }
    >
      {sentTo ? (
        <div className="space-y-6 text-base leading-relaxed text-[#313957]">
          <p>
            Enviamos um link de confirmação para{" "}
            <strong className="text-[#0C1421]">{sentTo}</strong>. Ao confirmar,
            sua conta é ativada e você recebe os créditos de boas-vindas.
          </p>
          <Button size="lg" className="w-full" type="button" onClick={onBack}>
            Voltar para o login
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="signup-username" className={AUTH_LABEL_CLASS}>Usuário</label>
            <input id="signup-username" autoComplete="username" value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
              placeholder="Escolha um usuário"
              minLength={3} maxLength={128} required spellCheck={false}
              className={AUTH_INPUT_CLASS} disabled={isSubmitting} />
          </div>
          <div className="space-y-2">
            <label htmlFor="signup-email" className={AUTH_LABEL_CLASS}>E-mail</label>
            <input id="signup-email" type="email" autoComplete="email" value={email}
              onChange={(e) => setEmail(e.target.value)} maxLength={255} required
              placeholder="exemplo@email.com"
              className={AUTH_INPUT_CLASS} disabled={isSubmitting} />
          </div>
          <div className="space-y-2">
            <label htmlFor="signup-password" className={AUTH_LABEL_CLASS}>Senha</label>
            <input id="signup-password" type="password" autoComplete="new-password" value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder="Pelo menos 8 caracteres"
              minLength={8} maxLength={128} required className={AUTH_INPUT_CLASS} disabled={isSubmitting} />
          </div>
          <div className="space-y-2">
            <label htmlFor="signup-confirm" className={AUTH_LABEL_CLASS}>Confirmar senha</label>
            <input id="signup-confirm" type="password" autoComplete="new-password" value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Digite a senha novamente"
              minLength={8} maxLength={128} required className={AUTH_INPUT_CLASS} disabled={isSubmitting} />
          </div>
          <label className="flex items-start gap-3 text-sm leading-snug text-[#313957]">
            <input
              type="checkbox"
              data-testid="signup-accept-terms"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              disabled={isSubmitting}
              required
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#162D3A]"
            />
            <span>
              Li e aceito os{" "}
              <Link href="/termos" target="_blank" className="font-semibold text-[#162D3A] underline">
                Termos de Uso
              </Link>{" "}
              e a{" "}
              <Link href="/privacidade" target="_blank" className="font-semibold text-[#162D3A] underline">
                Política de Privacidade
              </Link>
              .
            </span>
          </label>
          {turnstileSiteKey ? <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} /> : null}
          <Button size="lg" className="w-full" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Criando conta…" : "Criar conta"}
          </Button>
          <p className="pt-6 text-center text-base text-[#313957]">
            Já tem conta?{" "}
            <Button variant="link" type="button" onClick={onBack}>
              Entrar
            </Button>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
