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
