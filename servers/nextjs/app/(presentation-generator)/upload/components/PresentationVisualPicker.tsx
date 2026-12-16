"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, Check, Palette, Paperclip } from "lucide-react";

import { notify } from "@/components/ui/sonner";
import {
  EMPTY_BRAND_FORM,
  applyBrandImport,
  brandImportLogoDataUrl,
  brandImportLogoFile,
  brandKitPlanNotice,
  describeBrandImport,
  toBrandKitPayload,
  type BrandImportSuggestion,
} from "@/lib/brand-kit";
import type { VisualChoice } from "@/utils/presentationVisual";
import {
  BrandKitApi,
  type BrandKitRecord,
  type BrandStyleSummary,
} from "../../services/api/brand-kit";

export type BrandVisualData = {
  /** Estilos prontos e kit foram consultados. */
  loaded: boolean;
  /** Kit de Marca ligado no servidor; desligado, a tela antiga de modo continua. */
  enabled: boolean;
  kit: BrandKitRecord | null;
  styles: BrandStyleSummary[];
  /** Aviso quando o plano não inclui o Kit (só os visuais prontos ficam). */
  planNotice: string | null;
  setKit: (kit: BrandKitRecord | null) => void;
};

/** Carrega o que a tela "Visual da apresentação" precisa: estilos prontos e o kit salvo. */
export function useBrandVisualData(): BrandVisualData {
  const [state, setState] = useState<Omit<BrandVisualData, "setKit">>({
    loaded: false,
    enabled: false,
    kit: null,
    styles: [],
    planNotice: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [styles, status] = await Promise.all([
        BrandKitApi.styles().catch(() => ({ enabled: false, styles: [] as BrandStyleSummary[] })),
        BrandKitApi.status().catch(() => null),
      ]);
      const planNotice = brandKitPlanNotice(status);
      const kit = styles.enabled && !planNotice ? await BrandKitApi.get().catch(() => null) : null;
      if (cancelled) return;
      setState({
        loaded: true,
        enabled: styles.enabled,
        kit: kit && kit.enabled ? kit : null,
        styles: styles.styles ?? [],
        planNotice,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setKit = useCallback(
    (kit: BrandKitRecord | null) => setState((current) => ({ ...current, kit })),
    [],
  );
  return { ...state, setKit };
}

const card = (selected: boolean) =>
  `rounded-xl border p-4 text-left text-sm transition-colors ${
    selected
      ? "border-[#0078D4] bg-[#E5F1FB] ring-1 ring-[#0078D4]"
      : "border-[#E4E6E8] bg-white"
  }`;

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="flex gap-1.5" aria-hidden="true">
      {colors.filter(Boolean).map((color) => (
        <span
          key={color}
          className="h-4 w-4 rounded-full border border-black/10"
          style={{ backgroundColor: color }}
        />
      ))}
    </span>
  );
}

export function CompanyVisual({
  data,
  selected,
  onSelect,
  intro,
}: {
  data: BrandVisualData;
  selected: boolean;
  onSelect: () => void;
  /** Texto de entrada quando ainda não há visual salvo (usado na conversa). */
  intro?: string;
}) {
  const { kit, planNotice, setKit } = data;
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<BrandImportSuggestion | null>(null);

  const readDeck = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const result = await BrandKitApi.importFromPptx(file);
      if (!describeBrandImport(result).length) {
        notify.error(
          "Não encontramos o visual nessa apresentação",
          "Informe cores, logo e fontes à mão.",
        );
        return;
      }
      setSuggestion(result);
    } catch (error) {
      notify.error(
        "Não foi possível ler a apresentação",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const saveSuggestion = async () => {
    if (!suggestion) return;
    setBusy(true);
    try {
      const form = applyBrandImport(
        { ...EMPTY_BRAND_FORM, name: kit?.name || "Minha empresa" },
        suggestion,
      );
      let saved = await BrandKitApi.save(toBrandKitPayload(form));
      if (suggestion.logo) {
        saved = await BrandKitApi.uploadLogo(suggestion.logo.variant, brandImportLogoFile(suggestion.logo));
      }
      setKit(saved);
      setSuggestion(null);
      onSelect();
      notify.success("Visual da empresa salvo");
    } catch (error) {
      notify.error(
        "Não foi possível salvar o visual",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
    }
  };

  const kitColors = kit
    ? ["primary", "background", "text"].map((key) =>
        typeof kit.colors[key] === "string" ? (kit.colors[key] as string) : "",
      )
    : [];

  return (
    <div className={card(selected)} data-testid="visual-company">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="block w-full text-left"
      >
        <span className="flex items-center gap-2 font-semibold text-[#191919]">
          <Building2 className="h-4 w-4 text-[#0078D4]" aria-hidden="true" />
          Usar o visual da minha empresa
          {selected && <Check className="ml-auto h-4 w-4 text-[#0078D4]" />}
        </span>
        {kit ? (
          <span className="mt-2 flex items-center gap-3 pl-6">
            <Swatches colors={kitColors} />
            <span className="text-[#191919]/70">{kit.name}</span>
          </span>
        ) : (
          <span className="mt-1 block pl-6 text-[#191919]/60">
            {intro ?? "Ainda não há um visual salvo. Cadastre abaixo e ele fica pronto para as próximas vezes."}
          </span>
        )}
      </button>

      {planNotice ? (
        <p role="status" className="mt-3 text-xs text-amber-800">
          {planNotice}
        </p>
      ) : (
        <div className="mt-3 space-y-2 border-t border-[#0078D4]/15 pt-3 pl-6">
          <div>
            <p className="font-medium text-[#191919]">Você já tem uma apresentação da empresa? Anexe aqui.</p>
            <p className="mt-0.5 text-xs text-[#191919]/60">
              Usamos só cores, fontes e logo, e você confere antes de salvar.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              className="sr-only"
              aria-label="Anexar apresentação da empresa"
              data-testid="company-deck-input"
              onChange={(event) => void readDeck(event.target.files?.[0])}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#C9CDD2] bg-white px-3 py-1.5 text-[13px] font-medium text-[#191919] hover:bg-[#F6F6F9] disabled:opacity-50"
            >
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {busy && !suggestion ? "Lendo a apresentação…" : "Anexar apresentação (.pptx)"}
            </button>
          </div>

          {suggestion && (
            <div data-testid="company-deck-review" className="space-y-2 rounded-lg border border-[#EDEEEF] bg-[#F6F6F9] p-3">
              <p className="text-xs text-[#191919]/70">
                Encontrado em <span className="font-medium">{suggestion.source_url}</span>:{" "}
                {describeBrandImport(suggestion).join(", ")}.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {suggestion.logo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={brandImportLogoDataUrl(suggestion.logo)}
                    alt="Logo encontrado"
                    className="h-10 max-w-[120px] rounded border border-[#EDEEEF] object-contain p-1"
                    style={{ background: suggestion.logo.variant === "dark" ? "#101418" : "#ffffff" }}
                  />
                )}
                <Swatches
                  colors={[suggestion.colors.primary, suggestion.colors.background, suggestion.colors.text].filter(
                    (c): c is string => Boolean(c),
                  )}
                />
                <span className="text-xs text-[#191919]/70">
                  {[suggestion.heading_font?.name, suggestion.body_font?.name].filter(Boolean).join(" + ")}
                </span>
              </div>
              {suggestion.unmatched_fonts.length > 0 && (
                <p className="text-xs text-amber-800">
                  Fontes fora do nosso catálogo: {suggestion.unmatched_fonts.join(", ")}. Você pode enviá-las depois em Marca.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveSuggestion()}
                  className="rounded-lg bg-[#0078D4] px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50"
                >
                  {kit ? "Substituir meu visual" : "Salvar como visual da empresa"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSuggestion(null)}
                  className="rounded-lg px-3 py-1.5 text-[13px] text-[#191919]/70 hover:bg-white"
                >
                  Descartar
                </button>
              </div>
            </div>
          )}

          <p className="text-[13px] text-[#191919]/70">
            Prefere informar cores, logo e fontes?{" "}
            <Link href="/marca" className="font-medium text-[#0064B0] underline">
              Clique aqui
            </Link>
            . Ou{" "}
            <Link href="/marca?importar=site" className="font-medium text-[#0064B0] underline">
              importe do site da empresa
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}

export function StyleGrid({
  styles,
  styleId,
  onChange,
}: {
  styles: BrandStyleSummary[];
  styleId: string | null;
  onChange: (choice: VisualChoice) => void;
}) {
  return (
  <div className="mt-3 grid grid-cols-2 gap-2.5">
    {styles.map((style) => {
      const selected = styleId === style.id;
      return (
        <button
          key={style.id}
          type="button"
          aria-pressed={selected}
          onClick={() => onChange({ kind: "style", styleId: selected ? null : style.id })}
          title={`${style.heading_font}${style.body_font !== style.heading_font ? ` + ${style.body_font}` : ""}`}
          className={`${card(selected)} px-3.5 py-3 ${selected ? "" : "hover:border-[#9FC9EC] hover:bg-[#F7FAFD]"}`}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#191919]">{style.name}</span>
            {selected && <Check className="h-4 w-4 shrink-0 text-[#0078D4]" />}
          </span>
          {style.use_for.length > 0 && (
            <span className="mt-0.5 block text-xs text-[#191919]/55">{style.use_for[0]}</span>
          )}
          <span className="mt-2 block">
            <Swatches colors={style.colors} />
          </span>
        </button>
      );
    })}
  </div>
  );
}

export default function PresentationVisualPicker({
  choice,
  onChange,
  data,
}: {
  choice: VisualChoice;
  onChange: (choice: VisualChoice) => void;
  data: BrandVisualData;
}) {
  const styleId = choice.kind === "style" ? choice.styleId : null;
  return (
    <section className="w-full font-manrope" data-testid="presentation-visual-picker">
      <h2 className="text-lg font-semibold text-[#191919]">Visual da apresentação</h2>
      <p className="mt-1 text-sm text-[#191919]/60">
        Escolha como os slides vão parecer. O visual vale só para esta apresentação.
      </p>

      <div className="mt-3">
        <CompanyVisual
          data={data}
          selected={choice.kind === "company"}
          onSelect={() => onChange({ kind: "company" })}
        />
      </div>

      <h3 className="mt-5 flex items-center gap-2 text-sm font-semibold text-[#191919]">
        <Palette className="h-4 w-4 text-[#0078D4]" aria-hidden="true" />
        Ou escolha um visual pronto
      </h3>
      <StyleGrid styles={data.styles} styleId={styleId} onChange={onChange} />
    </section>
  );
}
