import { getApiUrl } from "@/utils/api";

/**
 * Pede ao backend uma sessão de pagamento e redireciona o navegador para ela.
 * Devolve a mensagem de erro, ou null quando o redirecionamento começou.
 */
export async function redirectToCheckout(path: string, body?: object): Promise<string | null> {
  try {
    const response = await fetch(getApiUrl(path), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.url) {
      window.location.assign(data.url);
      return null;
    }
    return typeof data.detail === "string" ? data.detail : "Não foi possível abrir o pagamento.";
  } catch {
    return "Não foi possível abrir o pagamento.";
  }
}

export type CheckoutResult =
  | { kind: "redirect" }
  | { kind: "embedded"; clientSecret: string; publishableKey: string }
  | { kind: "error"; message: string };

/**
 * Pede a sessão de pagamento. Com `embedded`, o backend devolve o `client_secret` para o
 * formulário dentro da página; sem chave publicável configurada ele cai na página do Stripe
 * (redirecionamento), então o chamador trata os dois casos.
 */
export async function requestCheckout(path: string, body?: object): Promise<CheckoutResult> {
  try {
    const response = await fetch(getApiUrl(path), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.client_secret && data.publishable_key) {
      return { kind: "embedded", clientSecret: data.client_secret, publishableKey: data.publishable_key };
    }
    if (response.ok && data.url) {
      window.location.assign(data.url);
      return { kind: "redirect" };
    }
    return {
      kind: "error",
      message: typeof data.detail === "string" ? data.detail : "Não foi possível abrir o pagamento.",
    };
  } catch {
    return { kind: "error", message: "Não foi possível abrir o pagamento." };
  }
}
