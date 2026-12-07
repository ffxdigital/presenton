import { getFastApiAuthHeaders, getFastApiBaseUrl } from "@/lib/fastapi-internal";

const POSTPROCESS_TIMEOUT_MS = 120_000;

export type PptxPostprocessParams = {
  path: string;
  /** Resposta `native_charts` do runner (só existe com PRESENTON_NATIVE_CHARTS=1). */
  nativeCharts: unknown;
  cookieHeader?: string;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
};

function hasChartsToConvert(nativeCharts: unknown): boolean {
  if (!nativeCharts || typeof nativeCharts !== "object") return false;
  const payload = nativeCharts as { status?: unknown; charts?: unknown };
  return (
    payload.status === "ok" &&
    Array.isArray(payload.charts) &&
    payload.charts.length > 0
  );
}

/**
 * Pós-processa o PPTX exportado pelo runner chamando o FastAPI, onde vivem a troca
 * de imagens por gráficos nativos e a incorporação de fontes (python-pptx/fontTools).
 * Só chama quando há algo a fazer e nunca derruba o export: em qualquer falha o
 * arquivo original segue como está e o motivo vai para o log.
 */
export async function postprocessPptxExport(
  params: PptxPostprocessParams
): Promise<{ called: boolean; ok: boolean }> {
  const env = params.env ?? process.env;
  const wantsFonts = env.PRESENTON_EMBED_FONTS?.trim() === "1";
  const wantsCharts = hasChartsToConvert(params.nativeCharts);
  if (!wantsCharts && !wantsFonts) {
    return { called: false, ok: true };
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const cookie = params.cookieHeader?.trim();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(cookie ? { Cookie: cookie } : getFastApiAuthHeaders()),
  };

  try {
    const response = await fetchImpl(
      `${getFastApiBaseUrl()}/api/v1/ppt/export/postprocess-pptx`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          path: params.path,
          native_charts: wantsCharts ? params.nativeCharts : null,
        }),
        signal: AbortSignal.timeout(POSTPROCESS_TIMEOUT_MS),
      }
    );
    if (!response.ok) {
      console.warn("[bundled-export] pptx postprocess recusado", {
        status: response.status,
      });
      return { called: true, ok: false };
    }
    const summary = (await response.json().catch(() => null)) as {
      native_charts?: { replaced?: number; skipped?: unknown[] } | null;
      embedded_fonts?: { embedded?: Record<string, unknown> } | null;
    } | null;
    console.info("[bundled-export] pptx postprocess", {
      chartsReplaced: summary?.native_charts?.replaced ?? 0,
      chartsSkipped: summary?.native_charts?.skipped?.length ?? 0,
      fontsEmbedded: Object.keys(summary?.embedded_fonts?.embedded ?? {}),
    });
    return { called: true, ok: true };
  } catch (error) {
    console.warn("[bundled-export] pptx postprocess falhou", {
      error: error instanceof Error ? error.name : "unknown",
    });
    return { called: true, ok: false };
  }
}
