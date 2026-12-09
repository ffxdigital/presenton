"use client";
import { useEffect, useRef, useState } from "react";
import { useCodexAuthPolling, type CodexAuthStatus as StatusResponse } from "@/hooks/useCodexAuthPolling";
import {
    Loader2,
    RefreshCw,
    Trash2,
    Crown,
    User,
    UserCheck,
} from "lucide-react";
import { notify } from "@/components/ui/sonner";
import { getApiUrl } from "@/utils/api";
import CodexModelPicker from "@/components/CodexModelPicker";
import { useCodexModels } from "@/components/CodexModelCatalog";
import { useRouter } from "next/navigation";
import { syncStoreAfterCodexSignOut } from "@/utils/storeHelpers";
import { MixpanelEvent, trackEvent } from "@/utils/mixpanel";
import { sanitizeAnalyticsError } from "@/utils/analytics";
import { checkCodexManualInput } from "@/lib/codex-manual-input";
import {
    isChatGptAuthRequiredResponse,
    normalizeChatGptAuthMessage,
    requestChatGptReauth,
} from "@/utils/chatgptAuth";

interface CodexConfigProps {
    codexModel: string;
    onInputChange: (value: string | boolean, field: string) => void;
}

type AuthStatus = "checking" | "unauthenticated" | "polling" | "authenticated";

export default function CodexConfig({
    codexModel,
    onInputChange,
}: CodexConfigProps) {
    const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
    const [accountId, setAccountId] = useState<string | null>(null);
    const [username, setUsername] = useState<string | null>(null);
    const [email, setEmail] = useState<string | null>(null);
    const [isPro, setIsPro] = useState<boolean | null>(null);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [manualCode, setManualCode] = useState("");
    const [isExchanging, setIsExchanging] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const { updateConnection, refresh: refreshModels } = useCodexModels();
    const { startPolling, stopPolling } = useCodexAuthPolling();
    const signInRequest = useRef<AbortController | null>(null);
    const router = useRouter();

    useEffect(() => {
        checkCurrentAuthStatus();
        return () => signInRequest.current?.abort();
    }, []);

    useEffect(() => {
        updateConnection(authStatus === "authenticated", accountId);
    }, [authStatus, accountId, updateConnection]);

    const applyProfile = (data: Partial<StatusResponse>) => {
        setAccountId(data.account_id ?? null);
        setUsername(data.username ?? null);
        setEmail(data.email ?? null);
        setIsPro(typeof data.is_pro === "boolean" ? data.is_pro : null);
    };

    const checkCurrentAuthStatus = async () => {
        try {
            const res = await fetch(getApiUrl("/api/v1/ppt/codex/auth/status"));
            if (!res.ok) {
                setAuthStatus("unauthenticated");
                applyProfile({});
                return;
            }
            const data: StatusResponse = await res.json();
            if (data.status === "authenticated") {
                setAuthStatus("authenticated");
                applyProfile(data);
            } else {
                setAuthStatus("unauthenticated");
                applyProfile({});
            }
        } catch {
            setAuthStatus("unauthenticated");
            applyProfile({});
        }
    };

    const handleSignIn = async () => {
        stopPolling();
        signInRequest.current?.abort();
        const request = new AbortController();
        signInRequest.current = request;
        trackEvent(MixpanelEvent.Provider_Login_Clicked, {
            provider: "chatgpt",
            implementation: "codex",
            source: "settings",
        });
        try {
            onInputChange('codex', 'LLM');
            trackEvent(MixpanelEvent.Codex_SignIn_API_Call);
            const res = await fetch(getApiUrl("/api/v1/ppt/codex/auth/initiate"), {
                method: "POST",
                signal: request.signal,
            });
            if (!res.ok) throw new Error("Failed to initiate auth");
            const data = await res.json();
            const { session_id, url } = data;
            if (request.signal.aborted) return;

            setSessionId(session_id);
            setAuthStatus("polling");
            window.open(url, "_blank", "noopener,noreferrer");

            startPolling(session_id, (result) => {
                request.abort();
                setIsExchanging(false);
                setSessionId(null);
                setManualCode("");
                if (result.status === "connected") {
                    if (!result.recovered) {
                        trackEvent(MixpanelEvent.Codex_SignIn_Completed, { method: "browser_poll" });
                        trackEvent(MixpanelEvent.Provider_Connection_Completed, {
                            provider: "chatgpt",
                            implementation: "codex",
                            source: "settings",
                            method: "browser_poll",
                        });
                    }
                    setAuthStatus("authenticated");
                    applyProfile(result.profile);
                    notify.success("Login no ChatGPT realizado", "Sua conta do ChatGPT está conectada e pronta para uso.");
                } else {
                    trackEvent(MixpanelEvent.Codex_SignIn_Failed, { method: "browser_poll" });
                    setAuthStatus("unauthenticated");
                    applyProfile({});
                    notify.error("Falha ao entrar", result.message);
                }
            });
        } catch (err) {
            if (request.signal.aborted) return;
            trackEvent(MixpanelEvent.Codex_SignIn_Failed, {
                method: "initiate",
                error_message: sanitizeAnalyticsError(err, "Failed to initiate auth"),
            });
            notify.error(
                "Falha ao entrar",
                "Não foi possível iniciar o login. Tente novamente."
            );
            setAuthStatus("unauthenticated");
            applyProfile({});
        }
    };

    const manualCheck = checkCodexManualInput(manualCode);
    const manualError = manualCheck.ok ? null : manualCheck.error;

    const handleManualExchange = async () => {
        if (!sessionId || !manualCode.trim() || !manualCheck.ok) return;
        const signal = signInRequest.current?.signal;
        setIsExchanging(true);
        try {
            const res = await fetch(getApiUrl("/api/v1/ppt/codex/auth/exchange"), {
                method: "POST",
                signal,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ session_id: sessionId, code: manualCode.trim() }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.detail || "Exchange failed");
            }
            const data = await res.json();
            if (signal?.aborted) return;
            stopPolling();
            trackEvent(MixpanelEvent.Codex_SignIn_Completed, {
                method: "manual_exchange",
            });
            trackEvent(MixpanelEvent.Provider_Connection_Completed, {
                provider: "chatgpt",
                implementation: "codex",
                source: "settings",
                method: "manual_exchange",
            });
            setAuthStatus("authenticated");
            applyProfile(data);
            setSessionId(null);
            setManualCode("");
            notify.success(
                "Login no ChatGPT realizado",
                "Sua conta do ChatGPT está conectada e pronta para uso."
            );
        } catch (err: any) {
            if (signal?.aborted) return;
            trackEvent(MixpanelEvent.Codex_SignIn_Failed, {
                method: "manual_exchange",
                error_message: sanitizeAnalyticsError(err, "Exchange failed"),
            });
            notify.error(
                "Falha ao entrar",
                err.message || "Não foi possível aceitar o código de verificação. Tente novamente."
            );
        } finally {
            if (!signal?.aborted) setIsExchanging(false);
        }
    };

    const handleCancelPolling = () => {
        signInRequest.current?.abort();
        setIsExchanging(false);
        stopPolling();
        trackEvent(MixpanelEvent.Codex_SignIn_Cancelled);
        setSessionId(null);
        setManualCode("");
        setAuthStatus("unauthenticated");
    };

    const handleSignOut = async () => {
        trackEvent(MixpanelEvent.Provider_Logout_Clicked, {
            provider: "chatgpt",
            implementation: "codex",
            source: "settings",
        });
        setIsLoggingOut(true);
        try {
            const response = await fetch(getApiUrl("/api/v1/ppt/codex/auth/logout"), {
                method: "POST",
            });
            if (!response.ok) {
                throw new Error(`Codex logout returned ${response.status}`);
            }
            trackEvent(MixpanelEvent.Codex_Signed_Out);
            trackEvent(MixpanelEvent.Provider_Connection_Deleted, {
                provider: "chatgpt",
                implementation: "codex",
                source: "settings",
            });
            setAuthStatus("unauthenticated");
            applyProfile({});
            onInputChange("codex", "LLM");
            onInputChange('', "codex_model");
            onInputChange("", "CODEX_ACCESS_TOKEN");
            onInputChange("", "CODEX_REFRESH_TOKEN");
            onInputChange("", "CODEX_TOKEN_EXPIRES");
            onInputChange("", "CODEX_ACCOUNT_ID");
            onInputChange("", "CODEX_USERNAME");
            onInputChange("", "CODEX_EMAIL");
            onInputChange(false, "CODEX_IS_PRO");
            syncStoreAfterCodexSignOut();
            router.replace("/settings");
            notify.success(
                "Sessão encerrada",
                "Você foi desconectado do ChatGPT."
            );
        } catch {
            notify.error(
                "Falha ao sair",
                "Não foi possível desconectar do ChatGPT. Tente novamente."
            );
        } finally {
            setIsLoggingOut(false);
        }
    };

    const handleRefreshToken = async () => {
        setIsRefreshing(true);
        try {
            const res = await fetch(getApiUrl("/api/v1/ppt/codex/auth/refresh"), {
                method: "POST",
            });
            if (!res.ok) {
                let errorData: { detail?: unknown; message?: string; error?: string } | null = null;
                let message = "Your ChatGPT session could not be renewed. Please sign in again.";
                try {
                    const parsedError: { detail?: unknown; message?: string; error?: string } = await res.json();
                    errorData = parsedError;
                    message =
                        (typeof parsedError.detail === "string" && parsedError.detail) ||
                        parsedError.message ||
                        parsedError.error ||
                        message;
                } catch {}
                if (isChatGptAuthRequiredResponse(res, errorData, message)) {
                    requestChatGptReauth({
                        message: normalizeChatGptAuthMessage(message),
                        source: "codex-refresh",
                    });
                    return;
                }
                throw new Error(message);
            }
            const data = await res.json();
            applyProfile(data);
            refreshModels();
            notify.success(
                "Sessão atualizada",
                "Sua conexão com o ChatGPT foi renovada com sucesso."
            );
        } catch {
            notify.error(
                "Falha ao atualizar a sessão",
                "Não foi possível renovar sua sessão do ChatGPT. Entre novamente."
            );
            setAuthStatus("unauthenticated");
            applyProfile({});
        } finally {
            setIsRefreshing(false);
        }
    };

    if (authStatus === "checking") {
        return (
            <div className="flex items-center gap-2 py-3 text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-xs">Verificando status…</span>
            </div>
        );
    }

    if (authStatus === "polling") {
        return (
            <div className="space-y-4">
                <div className="flex items-center gap-3 py-2">
                    <Loader2 className="w-4 h-4 text-gray-500 animate-spin" />
                    <span className="text-sm text-gray-600">Aguardando login…</span>
                    <button
                        onClick={handleCancelPolling}
                        className="text-xs text-gray-400 hover:text-gray-600 underline underline-offset-2 ml-auto"
                    >
                        Cancelar
                    </button>
                </div>

                <div className="space-y-3">
                    <div className="rounded-lg bg-[#F7F7F8] p-3 space-y-1.5">
                        <p className="text-xs font-medium text-gray-600">
                            Se a página depois do login não carregar
                        </p>
                        <ol className="list-decimal pl-4 space-y-1 text-xs text-gray-500">
                            <li>
                                Faça o login e autorize na aba da OpenAI. No final, ela abre um endereço
                                {" "}<code className="text-[11px]">localhost:1455</code>{" "}
                                e mostra erro de página. Isso é esperado quando o app não roda no seu computador.
                            </li>
                            <li>
                                Copie o endereço inteiro da barra de endereços dessa aba
                                (ele contém <code className="text-[11px]">code=</code> e{" "}
                                <code className="text-[11px]">state=</code>).
                            </li>
                            <li>Cole abaixo e clique em Enviar. Faça isso em poucos minutos e sem iniciar outro login.</li>
                        </ol>
                    </div>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            placeholder="Cole aqui o endereço da barra (http://localhost:1455/auth/callback?code=…)"
                            aria-label="URL de redirecionamento do login"
                            data-cy="codex-manual-input"
                            aria-invalid={manualError ? true : undefined}
                            className="flex-1 px-2 py-2 outline-none border border-gray-300 rounded-lg text-xs focus:border-gray-400 transition-colors"
                            value={manualCode}
                            onChange={(e) => setManualCode(e.target.value)}
                        />
                        <button
                            onClick={handleManualExchange}
                            disabled={isExchanging || !manualCheck.ok}
                            className="px-3 py-2 bg-[#EDEEEF] hover:bg-[#E4E5E6] disabled:opacity-40 rounded-lg text-xs font-medium text-[#101323] transition-colors"
                        >
                            {isExchanging ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                "Enviar"
                            )}
                        </button>
                    </div>
                    {manualError && (
                        <p role="alert" className="text-xs text-red-600">{manualError}</p>
                    )}
                </div>
            </div>
        );
    }

    if (authStatus === "authenticated") {
        const planLabel = isPro === true ? "Pro" : isPro === false ? "Gratuito" : "Desconhecido";

        return (
            <div className="space-y-4">
                <div className="flex items-center gap-3 p-3  border border-[#EDEEEF] rounded-lg">
                    <UserCheck className="w-5 h-5 text-black shrink-0" />
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                            <p className="text-sm font-medium text-gray-800 truncate">
                                {username || email || (accountId ? `Conta ${accountId}` : "Conta do ChatGPT")}
                            </p>

                        </div>
                        {email && username && (
                            <p className="text-xs text-gray-500 truncate">{email}</p>
                        )}
                        {!email && accountId && (
                            <p className="text-xs text-gray-500 truncate">ID: {accountId}</p>
                        )}
                        <p className="text-xs text-gray-400">Conectado ao ChatGPT</p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                        <button
                            onClick={handleRefreshToken}
                            disabled={isRefreshing}
                            title="Atualizar token"
                            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#EDEEEF] hover:bg-[#E4E5E6] disabled:opacity-40 transition-colors"
                        >
                            {isRefreshing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-500" />
                            ) : (
                                <RefreshCw className="w-3.5 h-3.5 text-gray-500" />
                            )}
                        </button>
                        <button
                            onClick={handleSignOut}
                            disabled={isLoggingOut}
                            title="Sair"
                            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#EDEEEF] hover:bg-[#E4E5E6] disabled:opacity-40 transition-colors"
                        >
                            {isLoggingOut ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-500" />
                            ) : (
                                <Trash2 className="w-3.5 h-3.5 text-gray-500" />
                            )}
                        </button>
                    </div>
                </div>

                <CodexModelPicker value={codexModel} onChange={(model) => {
                    trackEvent(MixpanelEvent.Settings_Model_Selected, { provider: "codex", model });
                    onInputChange(model, "codex_model");
                }} />
            </div>
        );
    }

    return (
        <button
            onClick={handleSignIn}
            className="mt-8 py-2.5 px-3.5 bg-[#EDEEEF] hover:bg-[#E4E5E6] rounded-[48px] text-xs font-semibold text-[#101323] transition-colors"
        >
            Entrar com o ChatGPT
        </button>
    );
}
