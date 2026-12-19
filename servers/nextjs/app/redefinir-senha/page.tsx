"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { getApiUrl } from "@/utils/api";
import { formatFastApiDetail } from "@/utils/authErrors";
import AuthLayout, {
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_LINK_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
} from "@/components/Auth/AuthLayout";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  newPasswordProblem,
  resetTokenFromSearch,
} from "@/lib/password-reset";

import { Button } from "@/components/ui/button";
type State =
  | { kind: "loading" }
  | { kind: "form" }
  | { kind: "done" }
  | { kind: "invalid"; message: string };

export default function RedefinirSenhaPage() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const value = resetTokenFromSearch(window.location.search);
    setToken(value);
    setState(
      value ? { kind: "form" } : { kind: "invalid", message: "Link de redefinição ausente." },
    );
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = newPasswordProblem(password, confirm);
    setError(problem);
    if (problem || !token) return;
    setIsSubmitting(true);
    try {
      const response = await fetch(getApiUrl("/api/v1/auth/reset-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (response.ok) {
        setState({ kind: "done" });
        return;
      }
      const payload = await response.json().catch(() => ({}));
      const message =
        formatFastApiDetail(payload?.detail) || "Não foi possível redefinir a senha.";
      if (response.status === 400 || response.status === 404) {
        setState({ kind: "invalid", message });
      } else {
        setError(message);
      }
    } catch {
      setError("Não foi possível redefinir agora. Tente novamente em instantes.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (state.kind === "done") {
    return (
      <AuthLayout title="Senha redefinida" description={<p>Entre com a senha nova.</p>}>
        <Link href="/" className={`${AUTH_PRIMARY_BUTTON_CLASS} inline-flex items-center justify-center`}>
          Entrar
        </Link>
      </AuthLayout>
    );
  }

  if (state.kind === "invalid") {
    return (
      <AuthLayout title="Não foi possível redefinir" description={<p>{state.message}</p>}>
        <Link href="/" className={AUTH_LINK_CLASS}>
          Voltar ao início
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Escolha uma senha nova"
      description={<p>Depois de salvar, as sessões abertas com a senha antiga são encerradas.</p>}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <label htmlFor="reset-password" className={AUTH_LABEL_CLASS}>Senha nova</label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={`Pelo menos ${PASSWORD_MIN_LENGTH} caracteres`}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            required
            className={AUTH_INPUT_CLASS}
            disabled={isSubmitting || state.kind === "loading"}
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="reset-confirm" className={AUTH_LABEL_CLASS}>Confirmar senha</label>
          <input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Digite a senha novamente"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            required
            className={AUTH_INPUT_CLASS}
            disabled={isSubmitting || state.kind === "loading"}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-red-700">{error}</p>
        ) : null}
        <Button size="lg" className="w-full"
          type="submit"
          disabled={isSubmitting || state.kind === "loading"}
        >
          {isSubmitting ? "Salvando…" : "Salvar senha nova"}
        </Button>
      </form>
    </AuthLayout>
  );
}
