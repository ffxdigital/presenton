"use client";

import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Globe, ImagePlus, Paperclip, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  BrandKitApi,
  type BrandKitRecord,
  type LogoVariant,
  type UploadedFont,
} from "../../services/api/brand-kit";
import { PresentationGenerationApi } from "../../services/api/presentation-generation";
import BrandPreview from "./BrandPreview";
import {
  BRAND_SECTIONS,
  DEFAULT_OPEN_SECTIONS,
  brandProgressLabel,
  brandSectionProgress,
  isBrandFormDirty,
  sectionsWithIssues,
  type BrandSectionId,
} from "./sectionProgress";
import { ensureLocalFontLoaded } from "@/components/slide-editor/text/local-fonts";
import {
  applyBrandImport,
  brandSampleDeckPrompt,
  brandImportLogoDataUrl,
  brandImportLogoFile,
  describeBrandImport,
  type BrandImportSuggestion,
  BRAND_AUDIENCE_MAX_LENGTH,
  BRAND_CLOSING_CONTACT_MAX_LENGTH,
  BRAND_CLOSING_MESSAGE_MAX_LENGTH,
  BRAND_FOOTER_MAX_LENGTH,
  BRAND_MAX_GRAPH_COLORS,
  LOGO_POSITION_OPTIONS,
  LOGO_SCOPE_OPTIONS,
  LOGO_SIZE_OPTIONS,
  BRAND_COMPANY_MAX_LENGTH,
  BRAND_MAX_TERMS,
  BRAND_TAGLINE_MAX_LENGTH,
  BRAND_VOICE_MAX_LENGTH,
  EMPTY_BRAND_FORM,
  brandFontChoices,
  brandFormFromKit,
  buildPreviewTheme,
  filterBrandFontChoices,
  normalizeHexInput,
  parseTerms,
  toBrandKitPayload,
  hasBlockingIssues,
  validateBrandForm,
  type BrandFont,
  type BrandFontChoice,
  type BrandKitForm,
  type LogoPosition,
  type LogoScope,
  type LogoSize,
  brandKitPlanNotice,
} from "@/lib/brand-kit";

type Notice = { kind: "ok" | "error"; text: string };

const LOGO_SLOTS: { variant: LogoVariant; title: string; hint: string; previewBg: string }[] = [
  { variant: "light", title: "Logo para fundo claro", hint: "Versão escura do logo", previewBg: "#ffffff" },
  { variant: "dark", title: "Logo para fundo escuro", hint: "Versão clara do logo", previewBg: "#101418" },
];

const errorText = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Não foi possível concluir a ação.";

function ColorField({
  label,
  value,
  onChange,
  error,
  optional,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  optional?: boolean;
}) {
  const normalized = normalizeHexInput(value);
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-[#1F1D2A]">
        {label}
        {optional ? <span className="font-normal text-[#6B6B6B]"> (opcional)</span> : null}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`Seletor de cor: ${label}`}
          value={normalized ?? "#ffffff"}
          onChange={(event) => onChange(event.target.value)}
          className="h-9 w-12 cursor-pointer rounded border border-[#E1E1E5] bg-white p-0.5"
        />
        <Input
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={optional ? "Automático" : "#0078D4"}
          className="font-mono"
        />
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

/**
 * Lista pesquisável das fontes do kit: "Padrão do template", as fontes enviadas
 * e o catálogo do app. Cada nome é desenhado na própria fonte, carregada só ao
 * passar o mouse ou focar (o catálogo inteiro tem dezenas de MB).
 */
function FontPicker({
  labelId,
  emptyLabel,
  choices,
  value,
  onChange,
}: {
  labelId: string;
  emptyLabel: string;
  choices: BrandFontChoice[];
  value: BrandFont | null;
  onChange: (font: BrandFont | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const visible = filterBrandFontChoices(choices, query);
  const preview = useCallback((name: string) => {
    const load = ensureLocalFontLoaded(name);
    if (!load) return;
    void load.then(() => setLoaded((current) => (current.has(name) ? current : new Set(current).add(name))));
  }, []);
  useEffect(() => {
    if (value?.name) preview(value.name);
  }, [value?.name, preview]);
  const selectedIsListed = !value || choices.some((choice) => choice.url === value.url);
  let lastGroup = "";

  const option = (key: string, label: string, font: BrandFont | null, fontFamily?: string) => {
    const selected = font ? value?.url === font.url : !value;
    return (
      <button
        key={key}
        type="button"
        role="option"
        aria-selected={selected}
        onClick={() => onChange(font)}
        onMouseEnter={() => font && preview(font.name)}
        onFocus={() => font && preview(font.name)}
        className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm ${
          selected ? "bg-[#E8F1FA] text-[#0064B0]" : "text-[#1F1D2A] hover:bg-[#F4F4F6]"
        }`}
        style={fontFamily ? { fontFamily } : undefined}
      >
        <span className="truncate">{label}</span>
        {selected ? <span className="ml-2 text-xs font-sans">Selecionada</span> : null}
      </button>
    );
  };

  return (
    <div className="space-y-2">
      <Input
        type="search"
        aria-label={`Buscar fonte: ${emptyLabel}`}
        placeholder="Buscar entre as fontes (ex.: Montserrat, serifa)"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div
        role="listbox"
        aria-labelledby={labelId}
        className="max-h-64 overflow-y-auto rounded-md border border-[#E1E1E5] bg-white p-1"
      >
        {query.trim() ? null : option("default", emptyLabel, null)}
        {!selectedIsListed && value ? option("current", `${value.name} (atual)`, value) : null}
        {visible.map((choice) => {
          const heading =
            choice.group !== lastGroup ? (
              <p key={`group-${choice.group}`} className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
                {choice.group}
              </p>
            ) : null;
          lastGroup = choice.group;
          return (
            <React.Fragment key={`${choice.group}-${choice.url}`}>
              {heading}
              {option(choice.url, choice.name, { name: choice.name, url: choice.url },
                loaded.has(choice.name) ? `"${choice.name}"` : undefined)}
            </React.Fragment>
          );
        })}
        {visible.length === 0 ? (
          <p className="px-2 py-3 text-sm text-[#6B6B6B]">Nenhuma fonte encontrada.</p>
        ) : null}
      </div>
      <p className="text-xs text-[#6B6B6B]">
        {choices.length} fontes disponíveis. As do catálogo do app são do Google Fonts, com licença
        aberta, e vão embutidas no PowerPoint exportado.
      </p>
    </div>
  );
}

function GraphColors({
  colors,
  onChange,
  error,
}: {
  colors: string[];
  onChange: (colors: string[]) => void;
  error?: string;
}) {
  const set = (index: number, value: string) =>
    onChange(colors.map((color, position) => (position === index ? value : color)));
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-[#1F1D2A]">
        Cores dos gráficos <span className="font-normal text-[#6B6B6B]">(opcional)</span>
      </p>
      <p className="mb-2 text-xs text-[#6B6B6B]">
        Na ordem em que as séries aparecem. As que faltarem são derivadas da cor principal.
      </p>
      <div className="space-y-2">
        {colors.map((color, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              type="color"
              aria-label={`Seletor da cor ${index + 1} dos gráficos`}
              value={normalizeHexInput(color) ?? "#ffffff"}
              onChange={(event) => set(index, event.target.value)}
              className="h-9 w-12 cursor-pointer rounded border border-[#E1E1E5] bg-white p-0.5"
            />
            <Input
              aria-label={`Cor ${index + 1} dos gráficos`}
              value={color}
              onChange={(event) => set(index, event.target.value)}
              className="font-mono"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remover a cor ${index + 1} dos gráficos`}
              onClick={() => onChange(colors.filter((_, position) => position !== index))}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
      {colors.length < BRAND_MAX_GRAPH_COLORS ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => onChange([...colors, ""])}
        >
          Adicionar cor de gráfico
        </Button>
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

function OptionSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[#1F1D2A]">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm"
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  );
}

function GuidelineField({
  id,
  label,
  hint,
  value,
  onChange,
  placeholder,
  error,
  max,
  multiline,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  max?: number;
  multiline?: boolean;
}) {
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[#1F1D2A]">
        {label}
      </label>
      {multiline ? (
        <Textarea
          id={id}
          rows={3}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-describedby={hint ? hintId : undefined}
          aria-invalid={Boolean(error)}
        />
      ) : (
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-describedby={hint ? hintId : undefined}
          aria-invalid={Boolean(error)}
        />
      )}
      <div className="mt-1 flex justify-between gap-2 text-xs">
        <span id={hintId} className="text-[#6B6B6B]">{hint}</span>
        {max ? (
          <span className={error ? "text-red-600" : "text-[#6B6B6B]"}>
            {value.trim().length}/{max}
          </span>
        ) : null}
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

const SAMPLE_DECK_SLIDES = 6;

export default function MarcaPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [kit, setKit] = useState<BrandKitRecord | null>(null);
  const [form, setForm] = useState<BrandKitForm>(EMPTY_BRAND_FORM);
  const [fonts, setFonts] = useState<UploadedFont[]>([]);
  const [generationEnabled, setGenerationEnabled] = useState<boolean | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [importUrl, setImportUrl] = useState("");
  const importUrlInput = useRef<HTMLInputElement>(null);
  const importDeckInput = useRef<HTMLInputElement>(null);
  // No celular a prévia começa fechada para o formulário aparecer primeiro.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<BrandImportSuggestion | null>(null);
  // Logo importado antes de o kit existir: vai junto no primeiro "Salvar kit".
  const [pendingLogo, setPendingLogo] = useState<{ variant: LogoVariant; file: File; dataUrl: string } | null>(null);

  const flash = (kind: Notice["kind"], text: string) => setNotice({ kind, text });

  const load = useCallback(async () => {
    try {
      const [record, status, fontList] = await Promise.all([
        BrandKitApi.get(),
        BrandKitApi.status().catch(() => ({ generation_enabled: false })),
        BrandKitApi.listFonts().catch(() => []),
      ]);
      setKit(record);
      if (record) setForm(brandFormFromKit(record));
      setGenerationEnabled(status.generation_enabled);
      setPlanNotice(brandKitPlanNotice(status));
      setFonts(fontList);
    } catch (error) {
      flash("error", errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const issues = useMemo(() => validateBrandForm(form), [form]);
  // O que está salvo, no mesmo formato do envio, para saber se há alteração pendente.
  const dirty = useMemo(
    () =>
      isBrandFormDirty(
        toBrandKitPayload(form),
        toBrandKitPayload(kit ? brandFormFromKit(kit) : EMPTY_BRAND_FORM),
        Boolean(pendingLogo),
      ),
    [form, kit, pendingLogo],
  );
  const [openSections, setOpenSections] = useState<Set<BrandSectionId>>(() => new Set(DEFAULT_OPEN_SECTIONS));
  const [importOpen, setImportOpen] = useState<boolean | null>(null);
  const sectionOpen = (id: BrandSectionId) => openSections.has(id) || sectionsWithIssues(issues).has(id);
  const toggleSection = (id: BrandSectionId) =>
    setOpenSections((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const openSection = (id: BrandSectionId) => setOpenSections((current) => new Set(current).add(id));
  // Sair com alteração pendente pede confirmação do navegador.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const previewTheme = useMemo(() => buildPreviewTheme(form), [form]);
  // Antes de qualquer retorno antecipado: hooks precisam rodar sempre na mesma ordem.
  const fontChoices = useMemo(() => brandFontChoices(fonts), [fonts]);

  const update = (patch: Partial<BrandKitForm>) => setForm((current) => ({ ...current, ...patch }));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      flash("error", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const saved = await BrandKitApi.save(toBrandKitPayload(form));
      setKit(saved);
      setForm(brandFormFromKit(saved));
      if (pendingLogo) {
        setKit(await BrandKitApi.uploadLogo(pendingLogo.variant, pendingLogo.file));
        setPendingLogo(null);
      }
      flash("ok", "Kit de marca salvo.");
    });

  const remove = () =>
    run(async () => {
      if (!window.confirm("Apagar o kit de marca e os logos enviados? Esta ação não pode ser desfeita.")) return;
      await BrandKitApi.remove();
      setKit(null);
      setPendingLogo(null);
      setForm(EMPTY_BRAND_FORM);
      flash("ok", "Kit de marca apagado.");
    });

  const uploadLogo = (variant: LogoVariant, file: File | undefined) =>
    run(async () => {
      if (!file) return;
      setKit(await BrandKitApi.uploadLogo(variant, file));
      flash("ok", "Logo enviado.");
    });

  const importSite = () =>
    run(async () => {
      setSuggestion(null);
      const result = await BrandKitApi.importFromSite(importUrl.trim());
      if (!describeBrandImport(result).length) {
        flash("error", "Não encontramos nome, cores, fontes nem logo nesse site. Preencha o kit à mão.");
        return;
      }
      setSuggestion(result);
    });

  // Aplica a sugestão, salva o kit e abre uma apresentação de exemplo com a identidade do site.
  const generateSampleDeck = (result: BrandImportSuggestion) =>
    run(async () => {
      const next = applyBrandImport(form, result);
      if (hasBlockingIssues(validateBrandForm(next))) {
        flash("error", "Revise os campos do kit antes de gerar a apresentação de exemplo.");
        return;
      }
      let saved = await BrandKitApi.save(toBrandKitPayload({ ...next, enabled: true }));
      if (result.logo) {
        saved = await BrandKitApi.uploadLogo(result.logo.variant, brandImportLogoFile(result.logo));
      }
      setKit(saved);
      setForm(brandFormFromKit(saved));
      setPendingLogo(null);
      setSuggestion(null);
      const created = await PresentationGenerationApi.createPresentation({
        content: brandSampleDeckPrompt(result),
        n_slides: SAMPLE_DECK_SLIDES,
        language: "Portuguese",
        generation_mode: "smart",
        use_brand_kit: true,
      });
      router.push(`/presentation?id=${created.id}&stream=true&type=smart`);
    });

  const importDeck = (file: File | undefined) =>
    run(async () => {
      if (!file) return;
      setSuggestion(null);
      try {
        const result = await BrandKitApi.importFromPptx(file);
        if (!describeBrandImport(result).length) {
          flash("error", "Não encontramos cores, fontes nem logo nessa apresentação. Preencha o kit à mão.");
          return;
        }
        setSuggestion(result);
      } finally {
        if (importDeckInput.current) importDeckInput.current.value = "";
      }
    });

  const applySuggestion = (result: BrandImportSuggestion) =>
    run(async () => {
      setForm((current) => applyBrandImport(current, result));
      if (result.logo) {
        const file = brandImportLogoFile(result.logo);
        if (kit) {
          setKit(await BrandKitApi.uploadLogo(result.logo.variant, file));
        } else {
          setPendingLogo({ variant: result.logo.variant, file, dataUrl: brandImportLogoDataUrl(result.logo) });
        }
      }
      setSuggestion(null);
      flash("ok", kit ? "Sugestão aplicada. Revise e salve o kit." : "Sugestão aplicada. Revise e salve o kit; o logo vai junto.");
    });

  const removeLogo = (variant: LogoVariant) =>
    run(async () => {
      setKit(await BrandKitApi.removeLogo(variant));
    });

  const uploadFont = (file: File | undefined) =>
    run(async () => {
      if (!file) return;
      const uploaded = await BrandKitApi.uploadFont(file);
      setFonts(await BrandKitApi.listFonts());
      update({ bodyFont: { name: uploaded.font_name, url: uploaded.font_url } });
      flash("ok", `Fonte "${uploaded.font_name}" enviada. Salve o kit para usá-la.`);
    });

  // Atalho da tela "Visual da apresentação": /marca?importar=site foca o endereço do site.
  useEffect(() => {
    if (loading) return;
    const target = new URLSearchParams(window.location.search).get("importar");
    if (target === "site" || target === "pptx") {
      setImportOpen(true);
      window.setTimeout(() => (target === "site" ? importUrlInput : importDeckInput).current?.focus(), 0);
    }
  }, [loading]);

  if (loading) {
    return <div className="p-10 font-syne text-sm text-[#6B6B6B]">Carregando…</div>;
  }

  const logoUrl = (variant: LogoVariant) =>
    (pendingLogo?.variant === variant ? pendingLogo.dataUrl : null) ??
    (variant === "light" ? kit?.logo_light_url : kit?.logo_dark_url) ??
    null;
  const previewLogos = { forLight: logoUrl("light"), forDark: logoUrl("dark") };
  const progress = brandSectionProgress(form, Boolean(previewLogos.forLight || previewLogos.forDark));
  const importExpanded = importOpen ?? (!kit || Boolean(suggestion));
  const warnings = [...(issues.textContrast ? [issues.textContrast] : []), ...(kit?.warnings ?? [])];

  return (
    <>
    <div className="sticky top-0 right-0 z-50 border-b border-[#EDEEEF] bg-white/80 px-4 py-5 backdrop-blur sm:px-6">
      <div className="min-w-0">
        <h1 data-testid="brand-kit-title" className="font-syne text-2xl font-semibold tracking-[-0.6px] text-[#101828]">
          Kit de marca
        </h1>
        <p className="mt-1 font-manrope text-sm text-[#667085]">
          Cores, fonte, logo e tom de voz da sua empresa para as novas apresentações.
        </p>
      </div>
    </div>
    <div className="mx-auto max-w-[1480px] p-6 font-syne sm:p-10">

      {planNotice ? (
        <p role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {planNotice}{" "}
          <a href="/plano" className="font-medium underline underline-offset-2">
            Ver planos
          </a>
        </p>
      ) : null}
      {generationEnabled === false ? (
        <p role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Você pode salvar o kit, mas este servidor ainda não o aplica ao gerar apresentações
          (recurso desligado por <code>PRESENTON_BRAND_KIT</code>).
        </p>
      ) : null}
      {notice ? (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`mb-4 rounded-lg border p-3 text-sm ${notice.kind === "error" ? "border-red-300 bg-red-50 text-red-800" : "border-green-300 bg-green-50 text-green-800"}`}
        >
          {notice.text}
        </p>
      ) : null}

      <nav
        aria-label="Seções do kit de marca"
        data-testid="brand-section-nav"
        className="sticky top-[117px] z-20 -mx-2 mb-6 flex sm:top-[97px] items-center gap-2 overflow-x-auto bg-white/90 px-2 py-2 backdrop-blur"
      >
        {BRAND_SECTIONS.map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            onClick={() => openSection(section.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-manrope text-xs font-semibold transition-colors ${progress[section.id] ? "border-[#B8DAF5] bg-[#E5F1FB] text-[#0064B0]" : "border-[#E6E6EB] bg-white text-[#475467] hover:border-[#B8DAF5]"}`}
          >
            {progress[section.id] ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : null}
            {section.label}
            <span className="sr-only">{progress[section.id] ? " (pronta)" : " (pendente)"}</span>
          </a>
        ))}
        <span className="ml-auto hidden shrink-0 font-manrope text-xs text-[#6B6B6B] sm:inline">{brandProgressLabel(progress)}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <div className="space-y-8">
          <section id="identidade" className="scroll-mt-40 space-y-4">
            <button
              type="button"
              aria-expanded={sectionOpen("identidade")}
              aria-controls="identidade-body"
              onClick={() => toggleSection("identidade")}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span>
                <span className="block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Identidade</span>
                <span className="block text-xs text-[#9A9AA5]">Nome, cores e logos da marca.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("identidade") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="identidade-body" hidden={!sectionOpen("identidade")} className="space-y-4">
          {!importExpanded ? (
            <button
              type="button"
              data-testid="brand-import-collapsed"
              onClick={() => setImportOpen(true)}
              className="flex w-full items-center gap-3 rounded-xl border border-dashed border-[#0064B0]/40 bg-[#F5F9FD] px-4 py-3 text-left font-manrope text-sm font-semibold text-[#0064B0] hover:bg-[#EBF3FB]"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              Atualizar a partir de um site ou apresentação
            </button>
          ) : (
          <Card
            data-testid="brand-import-card"
            className={`space-y-3 border-[#0064B0]/30 bg-[#F5F9FD] p-5 ${kit ? "" : "ring-2 ring-[#0064B0]/20"}`}
            aria-labelledby="brand-import-title"
          >
            <div className="flex items-start gap-3">
              <Globe className="mt-0.5 h-5 w-5 text-[#0064B0]" aria-hidden="true" />
              <div>
                <p id="brand-import-title" className="text-sm font-semibold text-[#1F1D2A]">Importar de um site</p>
                <p className="text-xs text-[#6B6B6B]">
                  {kit
                    ? "Informe o site da empresa e sugerimos nome, cores, fontes e logo. Você revisa antes de aplicar."
                    : "O jeito mais rápido de começar: informe o site da empresa e sugerimos nome, cores, fontes e logo; depois a IA monta uma apresentação de exemplo no mesmo padrão."}
                </p>
              </div>
            </div>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (importUrl.trim()) void importSite();
              }}
            >
              <Input
                ref={importUrlInput}
                aria-label="Endereço do site"
                placeholder="www.suaempresa.com.br"
                inputMode="url"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
                className="bg-white"
              />
              <Button type="submit" disabled={busy || !importUrl.trim() || Boolean(planNotice)}>
                {busy && !suggestion ? "Lendo o site…" : "Importar"}
              </Button>
            </form>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B6B6B]">
              <span>Ou use uma apresentação da empresa (só cores, fontes e logo):</span>
              <input
                ref={importDeckInput}
                type="file"
                accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                className="sr-only"
                aria-label="Anexar apresentação da empresa"
                onChange={(event) => void importDeck(event.target.files?.[0])}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || Boolean(planNotice)}
                onClick={() => importDeckInput.current?.click()}
              >
                <Paperclip className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Anexar .pptx
              </Button>
            </div>
            {suggestion ? (
              <div data-testid="brand-import-suggestion" className="space-y-3 rounded-lg border border-[#E1E1E5] bg-white p-3">
                <p className="text-xs text-[#6B6B6B]">
                  Encontrado em <span className="font-medium text-[#1F1D2A]">{suggestion.source_url}</span>:{" "}
                  {describeBrandImport(suggestion).join(", ")}.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {suggestion.logo ? (
                    <img
                      src={brandImportLogoDataUrl(suggestion.logo)}
                      alt="Logo encontrado"
                      className="h-10 max-w-[120px] rounded border border-[#E1E1E5] object-contain p-1"
                      style={{ background: suggestion.logo.variant === "dark" ? "#101418" : "#ffffff" }}
                    />
                  ) : null}
                  {suggestion.name ? <span className="text-sm font-semibold text-[#1F1D2A]">{suggestion.name}</span> : null}
                  {(["primary", "background", "text"] as const).map((key) =>
                    suggestion.colors[key] ? (
                      <span key={key} className="inline-flex items-center gap-1 text-xs text-[#6B6B6B]">
                        <span
                          className="h-4 w-4 rounded border border-[#E1E1E5]"
                          style={{ background: suggestion.colors[key] }}
                          aria-hidden="true"
                        />
                        {suggestion.colors[key]}
                      </span>
                    ) : null,
                  )}
                </div>
                {suggestion.heading_font || suggestion.body_font ? (
                  <p className="text-xs text-[#6B6B6B]">
                    {suggestion.heading_font ? `Títulos: ${suggestion.heading_font.name}. ` : ""}
                    {suggestion.body_font ? `Texto: ${suggestion.body_font.name}.` : ""}
                  </p>
                ) : null}
                {suggestion.unmatched_fonts.length ? (
                  <p className="text-xs text-amber-800">
                    Fontes do site fora do catálogo: {suggestion.unmatched_fonts.join(", ")}. Envie o arquivo em
                    “Fonte do texto” se tiver a licença.
                  </p>
                ) : null}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={suggestion.site_summary ? "outline" : "default"}
                    onClick={() => void applySuggestion(suggestion)}
                    disabled={busy}
                  >
                    Aplicar ao kit
                  </Button>
                  {generationEnabled !== false && suggestion.site_summary ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="brand-import-sample-deck"
                      onClick={() => void generateSampleDeck(suggestion)}
                      disabled={busy}
                    >
                      {busy ? "Gerando…" : "Aplicar e gerar apresentação de exemplo"}
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setSuggestion(null)} disabled={busy}>
                    Descartar
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>
          )}

          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#1F1D2A]">Usar nas novas apresentações</p>
                <p className="text-xs text-[#6B6B6B]">Desligado, o kit fica salvo mas não é aplicado.</p>
              </div>
              <Switch
                aria-label="Usar o kit de marca nas novas apresentações"
                checked={form.enabled}
                onCheckedChange={(enabled) => update({ enabled })}
              />
            </div>
            <div>
              <label htmlFor="brand-name" className="mb-1 block text-xs font-semibold text-[#1F1D2A]">
                Nome da marca
              </label>
              <Input id="brand-name" value={form.name} onChange={(event) => update({ name: event.target.value })} />
              {issues.name ? <p className="mt-1 text-xs text-red-600">{issues.name}</p> : null}
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <p className="text-sm font-semibold text-[#1F1D2A]">Cores</p>
            <ColorField label="Cor principal" value={form.primary} onChange={(primary) => update({ primary })} error={issues.primary} />
            <ColorField label="Cor de fundo" optional value={form.background} onChange={(background) => update({ background })} error={issues.background} />
            <ColorField label="Cor do texto" optional value={form.text} onChange={(text) => update({ text })} error={issues.text} />
            <ColorField label="Cor dos cartões" optional value={form.card} onChange={(card) => update({ card })} error={issues.card} />
            <ColorField label="Cor da borda" optional value={form.stroke} onChange={(stroke) => update({ stroke })} error={issues.stroke} />
            <GraphColors colors={form.graph} onChange={(graph) => update({ graph })} error={issues.graph} />
            {warnings.map((warning) => (
              <p key={warning} role="status" className="text-xs text-amber-800">
                {warning}
              </p>
            ))}
          </Card>

          <Card className="space-y-3 p-5">
            <p className="text-sm font-semibold text-[#1F1D2A]">Logos</p>
            {!kit ? (
              <p className="text-xs text-[#6B6B6B]">
                {pendingLogo
                  ? "O logo importado será enviado quando você salvar o kit."
                  : "Salve o kit primeiro para enviar os logos."}
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {LOGO_SLOTS.map((slot) => {
                const url = logoUrl(slot.variant);
                return (
                  <div key={slot.variant} className="rounded-lg border border-[#E1E1E5] p-3">
                    <p className="text-xs font-semibold text-[#1F1D2A]">{slot.title}</p>
                    <p className="mb-2 text-xs text-[#6B6B6B]">{slot.hint}</p>
                    <div
                      className="mb-2 flex h-20 items-center justify-center rounded"
                      style={{ background: slot.previewBg }}
                    >
                      {url ? (
                        <img src={url} alt={slot.title} className="max-h-16 max-w-full object-contain" />
                      ) : (
                        <ImagePlus className="h-5 w-5 text-[#9A9AA5]" aria-hidden="true" />
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <label
                        className={`inline-flex items-center gap-1 text-xs ${kit && !busy && !planNotice ? "cursor-pointer text-[#0064B0]" : "cursor-not-allowed text-[#9A9AA5]"}`}
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {url ? "Trocar" : "Enviar"} (PNG, JPG ou SVG)
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.svg"
                          className="sr-only"
                          disabled={!kit || busy || Boolean(planNotice)}
                          onChange={(event) => {
                            void uploadLogo(slot.variant, event.target.files?.[0]);
                            event.target.value = "";
                          }}
                        />
                      </label>
                      {url ? (
                        <button
                          type="button"
                          className="ml-auto text-xs text-red-600"
                          disabled={busy}
                          onClick={() => void removeLogo(slot.variant)}
                        >
                          Remover
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

            </div>
          </section>

          <section id="tipografia" className="scroll-mt-40 space-y-4">
            <button
              type="button"
              aria-expanded={sectionOpen("tipografia")}
              aria-controls="tipografia-body"
              onClick={() => toggleSection("tipografia")}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span>
                <span className="block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Tipografia</span>
                <span className="block text-xs text-[#9A9AA5]">Fontes dos títulos e do texto dos slides.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("tipografia") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="tipografia-body" hidden={!sectionOpen("tipografia")} className="space-y-4">
          <Card className="space-y-3 p-5">
            <p id="brand-heading-font-title" className="text-sm font-semibold text-[#1F1D2A]">Fonte dos títulos</p>
            <p className="text-xs text-[#6B6B6B]">
              Vale para títulos, destaques e números grandes. Sem escolha, os títulos usam a fonte do texto.
            </p>
            <FontPicker
              labelId="brand-heading-font-title"
              emptyLabel="Mesma fonte do texto"
              choices={fontChoices}
              value={form.headingFont}
              onChange={(headingFont) => update({ headingFont })}
            />
          </Card>

          <Card className="space-y-3 p-5">
            <p id="brand-font-title" className="text-sm font-semibold text-[#1F1D2A]">Fonte do texto</p>
            <p className="text-xs text-[#6B6B6B]">
              Substitui as fontes do template no texto dos slides gerados. Sem escolha, ficam as do template.
            </p>
            <FontPicker
              labelId="brand-font-title"
              emptyLabel="Padrão do template"
              choices={fontChoices}
              value={form.bodyFont}
              onChange={(bodyFont) => update({ bodyFont })}
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#0064B0]">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Enviar arquivo de fonte (.ttf, .otf, .woff, .woff2)
              <input
                type="file"
                accept=".ttf,.otf,.woff,.woff2"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  void uploadFont(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            <p className="text-xs text-[#6B6B6B]">
              Envie apenas fontes que a sua empresa tem licença para usar e incorporar em documentos.
            </p>
          </Card>

            </div>
          </section>

          <section id="slides" className="scroll-mt-40 space-y-4">
            <button
              type="button"
              aria-expanded={sectionOpen("slides")}
              aria-controls="slides-body"
              onClick={() => toggleSection("slides")}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span>
                <span className="block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Slides</span>
                <span className="block text-xs text-[#9A9AA5]">Onde entram o logo, o rodapé e o encerramento.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("slides") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="slides-body" hidden={!sectionOpen("slides")} className="space-y-4">
          <Card className="space-y-4 p-5" aria-labelledby="brand-slides-title">
            <div>
              <p id="brand-slides-title" className="text-sm font-semibold text-[#1F1D2A]">
                Aplicação nos slides
              </p>
              <p className="text-xs text-[#6B6B6B]">
                Vale para as próximas apresentações geradas. Tudo continua editável no editor.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <OptionSelect<LogoPosition>
                id="brand-logo-position"
                label="Canto do logo"
                value={form.logoPosition}
                options={LOGO_POSITION_OPTIONS}
                onChange={(logoPosition) => update({ logoPosition })}
              />
              <OptionSelect<LogoSize>
                id="brand-logo-size"
                label="Tamanho do logo"
                value={form.logoSize}
                options={LOGO_SIZE_OPTIONS}
                onChange={(logoSize) => update({ logoSize })}
              />
              <OptionSelect<LogoScope>
                id="brand-logo-scope"
                label="Onde aparece o logo"
                value={form.logoScope}
                options={LOGO_SCOPE_OPTIONS}
                onChange={(logoScope) => update({ logoScope })}
              />
            </div>
            <GuidelineField
              id="brand-footer"
              label="Rodapé em todos os slides"
              hint="Site, contato ou aviso legal, em uma linha. Vazio, sem rodapé."
              value={form.footerText}
              max={BRAND_FOOTER_MAX_LENGTH}
              error={issues.footerText}
              onChange={(footerText) => update({ footerText })}
              placeholder="Ex.: acme.com.br · contato@acme.com.br"
            />
            <div className="flex items-center justify-between gap-4 border-t border-[#E1E1E5] pt-4">
              <div>
                <p className="text-sm font-semibold text-[#1F1D2A]">Slide de encerramento</p>
                <p className="text-xs text-[#6B6B6B]">
                  Acrescenta ao fim um slide na cor principal, com o logo, a mensagem e o contato.
                </p>
              </div>
              <Switch
                aria-label="Acrescentar slide de encerramento da marca"
                checked={form.closingSlide}
                onCheckedChange={(closingSlide) => update({ closingSlide })}
              />
            </div>
            {form.closingSlide ? (
              <div className="space-y-3">
                <GuidelineField
                  id="brand-closing-message"
                  label="Mensagem"
                  hint="Vazio, usa “Obrigado!”."
                  value={form.closingMessage}
                  max={BRAND_CLOSING_MESSAGE_MAX_LENGTH}
                  error={issues.closingMessage}
                  onChange={(closingMessage) => update({ closingMessage })}
                  placeholder="Ex.: Vamos conversar?"
                />
                <GuidelineField
                  id="brand-closing-contact"
                  label="Contato"
                  hint="Até 3 linhas."
                  value={form.closingContact}
                  max={BRAND_CLOSING_CONTACT_MAX_LENGTH}
                  multiline
                  error={issues.closingContact}
                  onChange={(closingContact) => update({ closingContact })}
                  placeholder={"contato@acme.com.br\nacme.com.br"}
                />
              </div>
            ) : null}
          </Card>

            </div>
          </section>

          <section id="conteudo" className="scroll-mt-40 space-y-4">
            <button
              type="button"
              aria-expanded={sectionOpen("conteudo")}
              aria-controls="conteudo-body"
              onClick={() => toggleSection("conteudo")}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span>
                <span className="block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Conteúdo</span>
                <span className="block text-xs text-[#9A9AA5]">Como a IA escreve com a sua marca.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("conteudo") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="conteudo-body" hidden={!sectionOpen("conteudo")} className="space-y-4">
          <Card className="space-y-2 p-5">
            <label htmlFor="brand-voice" className="text-sm font-semibold text-[#1F1D2A]">
              Tom de voz e regras de redação
            </label>
            <Textarea
              id="brand-voice"
              rows={5}
              value={form.voice}
              onChange={(event) => update({ voice: event.target.value })}
              placeholder="Ex.: tom direto e próximo; frases curtas; nunca usar jargão técnico."
            />
            <p className={`text-right text-xs ${issues.voice ? "text-red-600" : "text-[#6B6B6B]"}`}>
              {form.voice.length}/{BRAND_VOICE_MAX_LENGTH}
            </p>
          </Card>

          <Card className="space-y-4 p-5" aria-labelledby="brand-guidelines-title">
            <div>
              <p id="brand-guidelines-title" className="text-sm font-semibold text-[#1F1D2A]">
                Diretrizes de conteúdo
              </p>
              <p className="text-xs text-[#6B6B6B]">
                A IA usa estas informações ao escrever cada apresentação. Todos os campos são opcionais.
              </p>
            </div>
            <GuidelineField
              id="brand-company"
              label="Sobre a empresa"
              hint="O que a empresa faz e para quem, em poucas frases."
              value={form.company}
              max={BRAND_COMPANY_MAX_LENGTH}
              multiline
              error={issues.company}
              onChange={(company) => update({ company })}
              placeholder="Ex.: consultoria de energia solar para indústrias de médio porte."
            />
            <GuidelineField
              id="brand-tagline"
              label="Slogan"
              hint="Usado exatamente como escrito, só quando fizer sentido."
              value={form.tagline}
              max={BRAND_TAGLINE_MAX_LENGTH}
              error={issues.tagline}
              onChange={(tagline) => update({ tagline })}
              placeholder="Ex.: Energia que rende."
            />
            <GuidelineField
              id="brand-audience"
              label="Público-alvo"
              value={form.audience}
              max={BRAND_AUDIENCE_MAX_LENGTH}
              multiline
              error={issues.audience}
              onChange={(audience) => update({ audience })}
              placeholder="Ex.: diretores financeiros que avaliam investimento em energia."
            />
            <GuidelineField
              id="brand-preferred-terms"
              label="Termos preferidos"
              hint={`Separe por vírgula. Até ${BRAND_MAX_TERMS} termos (${parseTerms(form.preferredTerms).length} agora).`}
              value={form.preferredTerms}
              error={issues.preferredTerms}
              onChange={(preferredTerms) => update({ preferredTerms })}
              placeholder="Ex.: energia limpa, economia, retorno do investimento"
            />
            <GuidelineField
              id="brand-banned-terms"
              label="Termos proibidos"
              hint={`A IA não usa estes termos. Separe por vírgula. Até ${BRAND_MAX_TERMS} termos (${parseTerms(form.bannedTerms).length} agora).`}
              value={form.bannedTerms}
              error={issues.bannedTerms}
              onChange={(bannedTerms) => update({ bannedTerms })}
              placeholder="Ex.: sinergia, disruptivo, barato"
            />
          </Card>

            </div>
          </section>

          <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 border-t border-[#E1E1E5] bg-white/95 px-1 py-3 backdrop-blur">
            <Button
              onClick={() => void save()}
              disabled={busy || Boolean(planNotice) || hasBlockingIssues(issues)}
            >
              {busy ? "Salvando…" : "Salvar kit"}
            </Button>
            {kit ? (
              <Button variant="outline" onClick={() => void remove()} disabled={busy}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Apagar kit
              </Button>
            ) : null}
            {hasBlockingIssues(issues) ? (
              <span role="status" className="text-xs text-red-600">
                Corrija os campos marcados para salvar.
              </span>
            ) : (
              <span
                role="status"
                data-testid="brand-save-state"
                className={`inline-flex items-center gap-1.5 font-manrope text-xs ${dirty ? "text-amber-800" : "text-[#6B6B6B]"}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${dirty ? "bg-amber-500" : "bg-green-500"}`}
                />
                {dirty ? "Alterações não salvas" : kit ? "Tudo salvo" : "Kit ainda não criado"}
              </span>
            )}
          </div>
        </div>

        <aside aria-label="Prévia" className="order-first lg:order-last lg:sticky lg:top-[9.5rem] lg:self-start">
          <button
            type="button"
            data-testid="brand-preview-toggle"
            aria-expanded={previewOpen}
            aria-controls="brand-preview-panel"
            onClick={() => setPreviewOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#E6E6EB] bg-white px-4 py-3 text-left font-manrope text-sm font-semibold text-[#1F1D2A] lg:hidden"
          >
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="h-4 w-4 rounded-sm" style={{ background: form.primary || "#0078D4" }} />
              {previewOpen ? "Ocultar prévia dos slides" : "Ver prévia dos slides"}
            </span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${previewOpen ? "rotate-180" : ""}`} />
          </button>
          <div id="brand-preview-panel" className={`${previewOpen ? "mt-3 block" : "hidden"} lg:mt-0 lg:block`}>
            <div className="mb-2 hidden items-baseline justify-between gap-3 lg:flex">
              <p className="text-sm font-semibold text-[#1F1D2A]">Prévia dos slides</p>
              <p className="text-xs text-[#6B6B6B]">Atualiza enquanto você edita</p>
            </div>
            <BrandPreview form={form} theme={previewTheme} logos={previewLogos} />
            <p className="mt-3 text-xs text-[#6B6B6B]">
              Prévia aproximada: cada template tem o próprio desenho. Cores, fontes, logo, rodapé e
              encerramento seguem as regras usadas na geração e continuam editáveis no editor.
            </p>
          </div>
        </aside>
      </div>
    </div>
    </>
  );
}
