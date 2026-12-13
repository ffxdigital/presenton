/**
 * O backend pode estar subindo (reinício do container, troca de branch): nesse
 * intervalo /api/v1/auth/status responde 5xx ou a conexão falha. Tentamos de
 * novo algumas vezes antes de mostrar o erro de login.
 */
export const AUTH_STATUS_RETRY_DELAYS_MS = [1000, 2000, 4000];

export function isRetryableAuthStatus(status: number | null): boolean {
  // null = falha de rede (backend fora do ar).
  return status === null || status === 408 || status === 429 || status >= 500;
}

export async function fetchWithStartupRetry(
  doFetch: () => Promise<Response>,
  delays: number[] = AUTH_STATUS_RETRY_DELAYS_MS,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response | null = null;
    let networkError: unknown = null;
    try {
      response = await doFetch();
    } catch (error) {
      networkError = error;
    }
    if (response && (response.ok || !isRetryableAuthStatus(response.status))) return response;
    if (attempt >= delays.length) {
      if (response) return response;
      throw networkError;
    }
    await wait(delays[attempt]);
  }
}
