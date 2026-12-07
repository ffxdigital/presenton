/**
 * Validação da entrada colada no login manual do ChatGPT (Codex).
 *
 * A OpenAI redireciona o navegador para http://localhost:1455/auth/callback.
 * Quando o app roda em um servidor, esse endereço aponta para o computador de
 * quem faz o login, a página dá erro e a pessoa precisa colar a URL da barra de
 * endereços. Esta função confere o que foi colado antes de enviar ao backend e
 * devolve uma mensagem clara quando a URL não serve.
 */

export type CodexManualInputCheck =
  | { ok: true; kind: "url" | "code" }
  | { ok: false; error: string | null };

const LOOKS_LIKE_URL = /^(https?:\/\/|localhost[:/]|127\.0\.0\.1[:/])/i;

export function checkCodexManualInput(raw: string): CodexManualInputCheck {
  const value = (raw ?? "").trim();
  if (!value) {
    return { ok: false, error: null };
  }

  if (!LOOKS_LIKE_URL.test(value)) {
    // Código avulso (ou "code#state"): o backend decide se vale.
    return { ok: true, kind: "code" };
  }

  let params: URLSearchParams;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
    params = url.searchParams;
  } catch {
    return {
      ok: false,
      error: "Não consegui ler essa URL. Copie o endereço inteiro da barra do navegador.",
    };
  }

  const oauthError = params.get("error");
  if (oauthError) {
    return {
      ok: false,
      error:
        "A OpenAI recusou o login nessa URL. Clique em Cancelar, inicie o login de novo e use a URL da nova tentativa.",
    };
  }

  if (!params.get("code")) {
    return {
      ok: false,
      error:
        "Essa URL não tem o parâmetro code=. Use o endereço da página que abriu depois do login, que termina com code=… e state=….",
    };
  }

  return { ok: true, kind: "url" };
}
