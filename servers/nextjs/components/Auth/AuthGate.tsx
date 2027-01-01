"use client";

import { fetchWithStartupRetry } from "./authStatusRetry";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { getApiUrl } from "@/utils/api";
import { isAuthDisabled } from "@/utils/auth";
import { formatFastApiDetail, UNAUTHORIZED_DETAIL } from "@/utils/authErrors";
import {
  PRESENTON_SPLASH_MIN_DURATION_MS,
  PresentonSplashLoader,
} from "@/components/ui/presenton-splash-loader";
import { notify } from "@/components/ui/sonner";
import { sanitizeAnalyticsError } from "@/utils/analytics";
import { MixpanelEvent, trackEvent } from "@/utils/mixpanel";
import SignupCard from "./SignupCard";
import ForgotPasswordCard from "./ForgotPasswordCard";
import AuthLayout, {
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
} from "./AuthLayout";

import { Button } from "@/components/ui/button";
type AuthStatus = {
  configured: boolean;
  authenticated: boolean;
  username: string | null;
  role?: "admin" | "user" | null;
  signup_enabled?: boolean;
  turnstile_site_key?: string | null;
};

// Intervalo entre as consultas enquanto o serviço de login não responde.
const UNAVAILABLE_RECHECK_MS = 5000;

const initialStatus: AuthStatus = {
  configured: false,
  authenticated: false,
  username: null,
  role: null,
};

export default function AuthGate() {
  const [status, setStatus] = useState<AuthStatus>(initialStatus);
  const [isLoading, setIsLoading] = useState(true);
  // Sem resposta do backend não sabemos se já existe administrador: nesse caso
  // mostramos a indisponibilidade, nunca o cadastro inicial.
  const [isUnavailable, setIsUnavailable] = useState(false);
  const [isRechecking, setIsRechecking] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasMetSplashDuration, setHasMetSplashDuration] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showSignup, setShowSignup] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const isSetupMode = useMemo(() => !status.configured, [status.configured]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setHasMetSplashDuration(true);
    }, PRESENTON_SPLASH_MIN_DURATION_MS);

    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (isAuthDisabled()) {
      trackEvent(MixpanelEvent.Auth_Status_Checked, {
        configured: true,
        authenticated: true,
        auth_disabled: true,
      });
      setStatus({
        configured: true,
        authenticated: true,
        username: "electron",
        role: "admin",
      });
      setIsLoading(false);
      return;
    }

    void refreshStatus();
  }, []);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      isLoading ||
      !status.authenticated ||
      isRedirecting
    ) {
      return;
    }

    setIsRedirecting(true);
    window.location.replace("/");
  }, [isLoading, isRedirecting, status.authenticated]);

  useEffect(() => {
    if (typeof window === "undefined" || isLoading || isUnavailable) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get("reason") === "unauthorized") {
      if (status.configured && !status.authenticated) {
        trackEvent(MixpanelEvent.Auth_Unauthorized_Redirect, {
          configured: true,
        });
        notify.error("Não autorizado", "Entre para ver esta página.", {
          id: "auth-unauthorized-redirect",
          duration: 5000,
        });
      }
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [isLoading, isUnavailable, status.authenticated, status.configured]);

  const refreshStatus = async (isRecheck = false) => {
    if (isRecheck) {
      setIsRechecking(true);
    } else {
      setIsLoading(true);
    }

    try {
      const response = await fetchWithStartupRetry(() =>
        fetch(getApiUrl("/api/v1/auth/status"), {
          method: "GET",
          cache: "no-store",
          credentials: "include",
        }),
        // A tela de indisponibilidade já repete a consulta por conta própria.
        isRecheck ? [] : undefined,
      );

      if (!response.ok) {
        throw new Error(`Could not load login state (HTTP ${response.status})`);
      }

      const data = (await response.json()) as AuthStatus;
      if (typeof data?.configured !== "boolean") {
        throw new Error("Could not load login state (unexpected response)");
      }
      trackEvent(MixpanelEvent.Auth_Status_Checked, {
        configured: Boolean(data.configured),
        authenticated: Boolean(data.authenticated),
        auth_disabled: false,
        role: data.role ?? null,
      });
      setStatus({
        configured: Boolean(data.configured),
        authenticated: Boolean(data.authenticated),
        username: data.username ?? null,
        role: data.role ?? null,
        signup_enabled: Boolean(data.signup_enabled),
        turnstile_site_key: data.turnstile_site_key ?? null,
      });
      setIsUnavailable(false);
    } catch (fetchError) {
      setIsUnavailable(true);
      if (isRecheck) {
        return;
      }
      console.warn(fetchError);
      trackEvent(MixpanelEvent.Auth_Status_Checked, {
        configured: null,
        authenticated: false,
        auth_disabled: false,
        error_message: sanitizeAnalyticsError(
          fetchError,
          "Could not load login state"
        ),
      });
    } finally {
      setIsLoading(false);
      setIsRechecking(false);
    }
  };

  useEffect(() => {
    if (!isUnavailable || isRechecking) {
      return;
    }

    const timeout = window.setTimeout(() => {
      void refreshStatus(true);
    }, UNAVAILABLE_RECHECK_MS);

    return () => window.clearTimeout(timeout);
  }, [isRechecking, isUnavailable]);

  useEffect(() => {
    if (
      isLoading ||
      isUnavailable ||
      isRedirecting ||
      status.authenticated ||
      !hasMetSplashDuration
    ) {
      return;
    }

    trackEvent(MixpanelEvent.Auth_Gate_Viewed, {
      flow: status.configured ? "sign_in" : "setup",
    });
  }, [
    hasMetSplashDuration,
    isLoading,
    isUnavailable,
    isRedirecting,
    status.authenticated,
    status.configured,
  ]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanedUsername = username.trim();
    if (cleanedUsername.length < 3) {
      trackEvent(MixpanelEvent.Auth_Validation_Failed, {
        flow: isSetupMode ? "setup" : "sign_in",
        reason: "username_too_short",
      });
      notify.warning(
        "Usuário muito curto",
        "Seu usuário deve ter pelo menos 3 caracteres."
      );
      return;
    }

    const minimumPasswordLength = isSetupMode ? 8 : 6;
    if (password.length < minimumPasswordLength) {
      trackEvent(MixpanelEvent.Auth_Validation_Failed, {
        flow: isSetupMode ? "setup" : "sign_in",
        reason: "password_too_short",
      });
      notify.warning(
        "Senha muito curta",
        `Sua senha deve ter pelo menos ${minimumPasswordLength} caracteres.`
      );
      return;
    }

    if (isSetupMode && password !== confirmPassword) {
      trackEvent(MixpanelEvent.Auth_Validation_Failed, {
        flow: "setup",
        reason: "passwords_do_not_match",
      });
      notify.warning(
        "As senhas não coincidem",
        "Verifique se os dois campos de senha são iguais antes de continuar."
      );
      return;
    }

    setIsSubmitting(true);
    trackEvent(
      isSetupMode
        ? MixpanelEvent.Auth_Setup_Started
        : MixpanelEvent.Auth_SignIn_Started,
      {
        username_length: cleanedUsername.length,
      }
    );

    try {
      const response = await fetch(
        getApiUrl(isSetupMode ? "/api/v1/auth/setup" : "/api/v1/auth/login"),
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            username: cleanedUsername,
            password,
          }),
        }
      );

      const payload = await response.json();
      if (!response.ok) {
        const detail = formatFastApiDetail(payload?.detail);
        trackEvent(
          isSetupMode
            ? MixpanelEvent.Auth_Setup_Failed
            : MixpanelEvent.Auth_SignIn_Failed,
          {
            status_code: response.status,
            error_message: sanitizeAnalyticsError(
              detail,
              isSetupMode ? "Could not create account" : "Sign-in failed"
            ),
          }
        );
        if (response.status === 401) {
          notify.error(
            "Falha ao entrar",
            detail === UNAUTHORIZED_DETAIL
              ? "Usuário ou senha incorretos. Tente novamente."
              : detail
          );
        } else {
          notify.error(
            isSetupMode ? "Não foi possível criar a conta" : "Falha ao entrar",
            detail || "Algo deu errado. Tente novamente."
          );
        }
        return;
      }

      if (isSetupMode) {
        trackEvent(MixpanelEvent.Auth_Setup_Completed, {
          username_length: cleanedUsername.length,
        });
        setStatus((previous) => ({
          ...previous,
          configured: true,
          authenticated: false,
          username: (payload as AuthStatus).username ?? cleanedUsername,
          role: (payload as AuthStatus).role ?? "admin",
        }));
        setPassword("");
        setConfirmPassword("");
        notify.success("Conta criada", "Entre com seu novo usuário e senha para continuar.", {
          duration: 6000,
        });
        return;
      }

      setStatus((previous) => ({
        ...previous,
        configured: Boolean((payload as AuthStatus).configured),
        authenticated: Boolean((payload as AuthStatus).authenticated),
        username: (payload as AuthStatus).username ?? cleanedUsername,
        role: (payload as AuthStatus).role ?? null,
      }));
      trackEvent(MixpanelEvent.Auth_SignIn_Completed, {
        username_length: cleanedUsername.length,
        role: (payload as AuthStatus).role ?? null,
      });
      setPassword("");
      setConfirmPassword("");
      notify.success(
        "Login realizado",
        "Bem-vindo de volta. Carregando seu espaço de trabalho."
      );
    } catch (submitError) {
      console.error(submitError);
      trackEvent(
        isSetupMode
          ? MixpanelEvent.Auth_Setup_Failed
          : MixpanelEvent.Auth_SignIn_Failed,
        {
          status_code: null,
          error_message: sanitizeAnalyticsError(
            submitError,
            isSetupMode ? "Could not create account" : "Login unavailable"
          ),
        }
      );
      notify.error(
        "Login indisponível",
        "O serviço de login está indisponível no momento. Tente novamente em instantes."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (
    isLoading ||
    isRedirecting ||
    status.authenticated ||
    !hasMetSplashDuration
  ) {
    return <PresentonSplashLoader message="Preparando seu espaço de trabalho..." />;
  }

  if (isUnavailable) {
    return (
      <AuthLayout
        title="O serviço está iniciando"
        description={
          <p role="status">
            Ainda não conseguimos conectar ao serviço de login. Vamos tentar de
            novo automaticamente em alguns segundos.
          </p>
        }
      >
        <Button size="lg" className="w-full"
          type="button"
          onClick={() => void refreshStatus(true)}
          disabled={isRechecking}
        >
          {isRechecking ? "Verificando…" : "Tentar novamente"}
        </Button>
      </AuthLayout>
    );
  }

  if (showForgot && status.signup_enabled && status.configured) {
    return (
      <ForgotPasswordCard
        turnstileSiteKey={status.turnstile_site_key ?? null}
        onBack={() => setShowForgot(false)}
      />
    );
  }

  if (showSignup && status.signup_enabled && status.configured) {
    return (
      <SignupCard
        turnstileSiteKey={status.turnstile_site_key ?? null}
        onBack={() => setShowSignup(false)}
      />
    );
  }

  return (
    <AuthLayout
      title={
        isSetupMode ? (
          "Crie seu login de administração"
        ) : (
          <>
            Bem-vindo de volta <span aria-hidden="true">👋</span>
          </>
        )
      }
      description={
        isSetupMode ? (
          <p>
            Configuração única para esta instalação. Você usará o mesmo usuário e
            senha nas próximas visitas.
          </p>
        ) : (
          <p>
            Hoje é um novo dia. É o seu dia, você decide o rumo.
            <br className="hidden sm:inline" /> Entre para começar a criar suas
            apresentações.
          </p>
        )
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <label htmlFor="username" className={AUTH_LABEL_CLASS}>
            Usuário
          </label>
          <input
            id="username"
            autoComplete="username"
            value={username}
            onChange={(event) =>
              setUsername(event.target.value.replace(/\s/g, ""))
            }
            placeholder="Seu usuário"
            minLength={3}
            maxLength={128}
            pattern="\S+"
            title="O usuário não pode conter espaços"
            required
            spellCheck={false}
            className={AUTH_INPUT_CLASS}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="password" className={AUTH_LABEL_CLASS}>
            Senha
          </label>
          <input
            id="password"
            type="password"
            autoComplete={isSetupMode ? "new-password" : "current-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={
              isSetupMode ? "Pelo menos 8 caracteres" : "Digite sua senha"
            }
            minLength={isSetupMode ? 8 : 6}
            maxLength={128}
            required
            className={AUTH_INPUT_CLASS}
            disabled={isSubmitting}
          />
          {!isSetupMode && status.configured && status.signup_enabled ? (
            <div className="text-right">
              <Button variant="link"
                type="button"
                onClick={() => setShowForgot(true)}
                disabled={isSubmitting}
              >
                Esqueceu a senha?
              </Button>
            </div>
          ) : null}
        </div>

        {isSetupMode ? (
          <div className="space-y-2">
            <label htmlFor="confirmPassword" className={AUTH_LABEL_CLASS}>
              Confirmar senha
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Digite a senha novamente"
              minLength={8}
              maxLength={128}
              required
              className={AUTH_INPUT_CLASS}
              disabled={isSubmitting}
            />
          </div>
        ) : null}

        {!isSetupMode && status.configured && !status.signup_enabled ? (
          <p className="rounded-xl border border-[#D4D7E3] bg-[#F7FBFF] px-4 py-3 text-xs leading-relaxed text-[#313957]">
            Use o usuário e a senha fornecidos pela administração.
          </p>
        ) : null}

        <Button size="lg" className="w-full"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? isSetupMode
              ? "Salvando credenciais…"
              : "Entrando…"
            : isSetupMode
              ? "Criar conta"
              : "Entrar"}
        </Button>

        {!isSetupMode && status.configured && status.signup_enabled ? (
          <p className="pt-6 text-center text-base text-[#313957]">
            Ainda não tem conta?{" "}
            <Button variant="link"
              type="button"
              onClick={() => setShowSignup(true)}
              disabled={isSubmitting}
            >
              Criar conta
            </Button>
          </p>
        ) : null}
      </form>
    </AuthLayout>
  );
}
