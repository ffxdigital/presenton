"use client";

import { FormEvent, useState } from "react";
import { getApiUrl } from "@/utils/api";
import { formatFastApiDetail } from "@/utils/authErrors";
import { notify } from "@/components/ui/sonner";
import AuthLayout, {
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_LINK_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
} from "./AuthLayout";
import { TurnstileWidget } from "./SignupCard";

/** Pede o e-mail e envia o link de redefinição de senha. */
export default function ForgotPasswordCard({
  turnstileSiteKey,
  onBack,
}: {
  turnstileSiteKey: string | null;
  onBack: () => void;
}) {
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (turnstileSiteKey && !turnstileToken) {
      notify.warning("Verificação pendente", "Conclua a verificação anti-robô.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(getApiUrl("/api/v1/auth/forgot-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), turnstile_token: turnstileToken }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        notify.error(
          "Não foi possível enviar o e-mail",
          formatFastApiDetail(payload?.detail) || "Algo deu errado. Tente novamente.",
        );
        return;
      }
      setSentTo(email.trim());
    } catch {
      notify.error("Envio indisponível", "Tente novamente em instantes.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={sentTo ? "Confira seu e-mail" : "Esqueceu a senha?"}
      description={
        sentTo ? null : (
          <p>Informe o e-mail da sua conta. Enviaremos um link para você escolher uma senha nova.</p>
        )
      }
    >
      {sentTo ? (
        <div className="space-y-6 text-base leading-relaxed text-[#313957]">
          <p>
            Se existir uma conta com <strong className="text-[#0C1421]">{sentTo}</strong>, você
            vai receber um link para redefinir a senha. Ele vale por 1 hora.
          </p>
          <button type="button" onClick={onBack} className={AUTH_PRIMARY_BUTTON_CLASS}>
            Voltar para o login
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="forgot-email" className={AUTH_LABEL_CLASS}>E-mail</label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={255}
              required
              placeholder="exemplo@email.com"
              className={AUTH_INPUT_CLASS}
              disabled={isSubmitting}
            />
          </div>
          {turnstileSiteKey ? (
            <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
          ) : null}
          <button type="submit" disabled={isSubmitting} className={AUTH_PRIMARY_BUTTON_CLASS}>
            {isSubmitting ? "Enviando…" : "Enviar link"}
          </button>
          <p className="pt-6 text-center text-base text-[#313957]">
            Lembrou a senha?{" "}
            <button type="button" onClick={onBack} className={AUTH_LINK_CLASS}>
              Entrar
            </button>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
