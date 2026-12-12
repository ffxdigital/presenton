import { getFastApiAuthHeaders, getFastApiBaseUrl } from "@/lib/fastapi-internal";

export type MissingFont = { family: string; install_url: string | null };

const TIMEOUT_MS = 15_000;

/**
 * Fontes do PPTX que o PowerPoint não acha sozinho (usadas e não embutidas), para o aviso
 * "instale a fonte X". Só leitura; qualquer falha devolve lista vazia e não derruba o export.
 */
export async function fetchMissingFonts(params: {
  path: string;
  cookieHeader?: string;
  fetchImpl?: typeof fetch;
}): Promise<MissingFont[]> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const cookie = params.cookieHeader?.trim();
  try {
    const response = await fetchImpl(
      `${getFastApiBaseUrl()}/api/v1/ppt/export/pptx-fonts`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { Cookie: cookie } : getFastApiAuthHeaders()),
        },
        body: JSON.stringify({ path: params.path }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );
    if (!response.ok) return [];
    const data = (await response.json().catch(() => null)) as {
      missing?: unknown;
    } | null;
    if (!Array.isArray(data?.missing)) return [];
    return data.missing
      .filter(
        (item): item is { family: string; install_url?: unknown } =>
          Boolean(item) && typeof (item as { family?: unknown }).family === "string"
      )
      .map((item) => ({
        family: item.family,
        install_url:
          typeof item.install_url === "string" &&
          item.install_url.startsWith("https://fonts.google.com/")
            ? item.install_url
            : null,
      }));
  } catch {
    return [];
  }
}
