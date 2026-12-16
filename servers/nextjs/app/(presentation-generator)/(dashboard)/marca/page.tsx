"use client";

import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Globe, ImagePlus, Paperclip, Trash2, Upload } from "lucide-react";
import Link from "next/link";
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
import BrandPreview from "./BrandPreview";
import {
  DEFAULT_OPEN_SECTIONS,
  isBrandFormDirty,
  sectionsWithIssues,
  type BrandSectionId,
} from "./sectionProgress";
import { ensureLocalFontLoaded } from "@/components/slide-editor/text/local-fonts";
import {
  applyBrandImport,
  brandElementColors,
  foundHeadingFont,
  singleFontAfterImport,
  foundFontsGroupLabel,
  mergeBrandImports,
  type BrandImportSource,
  fontSubstitutionNotice,
  rederivePaletteForPrimary,
  withDerivedPalette,
  BRAND_VOICE_OPTIONS,
  brandVoiceOptionFor,
  brandImportLogoFile,
  describeBrandImport,
  type BrandImportSuggestion,
  BRAND_AUDIENCE_MAX_LENGTH,
  BRAND_FOOTER_MAX_LENGTH,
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
  brandKitPlanNotice,
} from "@/lib/brand-kit";

type Notice = { kind: "ok" | "error"; text: string };

const LOGO_ACCEPT = ".png,.jpg,.jpeg,.svg";
const LOGO_EXTENSION_RE = /\.(png|jpe?g|svg)$/i;

const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const errorText = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Não foi possível concluir a ação.";

const COLOR_SUGGESTIONS = [
  "#0078D4", "#0064B0", "#D3423D", "#FDBE4A", "#2E7D32", "#00A3A3",
  "#6A1B9A", "#FF6B00", "#111827", "#475467", "#F3F4F6", "#FFFFFF",
];

/**
 * Cor como bolinha: toca e abre sugestões e o seletor do navegador. O código
 * hexadecimal fica escondido atrás de "Digitar código".
 */
function ColorField({
  label,
  value,
  onChange,
  error,
  suggestions = [],
  compact,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Cores já usadas no kit, oferecidas primeiro. */
  suggestions?: string[];
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const normalized = normalizeHexInput(value);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const offered = Array.from(
    new Set([...suggestions, ...COLOR_SUGGESTIONS].map((color) => normalizeHexInput(color)).filter((color): color is string => Boolean(color))),
  ).slice(0, 12);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="brand-color-dot"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${normalized ?? "sem cor"}. Editar a cor`}
        onClick={() => setOpen((current) => !current)}
        className={`flex w-full items-center gap-3 rounded-lg border border-[#E1E1E5] bg-white px-3 text-left hover:border-[#B8DAF5] ${compact ? "min-h-11" : "min-h-12"}`}
      >
        <span
          aria-hidden="true"
          className="h-8 w-8 shrink-0 rounded-full border border-black/10 shadow-inner"
          style={{ background: normalized ?? "repeating-conic-gradient(#e5e7eb 0 25%, #fff 0 50%) 50% / 12px 12px" }}
        />
        <span className="text-sm font-semibold text-[#1F1D2A]">{label}</span>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={`Escolher ${label}`}
          className="absolute left-0 z-30 mt-2 w-[min(18rem,calc(100vw-3rem))] space-y-3 rounded-xl border border-[#E1E1E5] bg-white p-3 shadow-lg"
        >
          <div className="grid grid-cols-6 gap-2">
            {offered.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Usar ${color}`}
                aria-pressed={normalized === color}
                onClick={() => onChange(color)}
                className={`h-9 w-9 rounded-full border ${normalized === color ? "border-2 border-[#0064B0]" : "border-black/10"}`}
                style={{ background: color }}
              />
            ))}
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[#0064B0]">
            <input
              type="color"
              aria-label={`Mais cores: ${label}`}
              value={normalized ?? "#ffffff"}
              onChange={(event) => onChange(event.target.value)}
              className="h-9 w-12 cursor-pointer rounded border border-[#E1E1E5] bg-white p-0.5"
            />
            Mais cores
          </label>
          <button
            type="button"
            onClick={() => setTyping((current) => !current)}
            className="min-h-11 text-sm text-[#0064B0] underline underline-offset-2"
          >
            Digitar código
          </button>
          {typing ? (
            <Input
              aria-label={`Código da cor: ${label}`}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              placeholder="#0078D4"
              className="font-mono"
            />
          ) : null}
        </div>
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

/** Carrega a fonte só quando o item entra na área visível da lista. */
function useVisibleOnce(ref: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, seen]);
  return seen;
}

function FontOption({
  choice,
  selected,
  onSelect,
}: {
  choice: BrandFontChoice;
  selected: boolean;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const visible = useVisibleOnce(ref);
  const [ready, setReady] = useState(Boolean(choice.local));
  useEffect(() => {
    if (!visible || choice.local) return;
    const load = ensureLocalFontLoaded(choice.name);
    if (load) void load.then(() => setReady(true));
  }, [visible, choice.local, choice.name]);
  return (
    <button
      ref={ref}
      type="button"
      role="option"
      aria-selected={selected}
      data-testid="brand-font-option"
      onClick={onSelect}
      className={`flex min-h-11 w-full items-center justify-between rounded px-2 py-1.5 text-left text-base ${
        selected ? "bg-[#E8F1FA] text-[#0064B0]" : "text-[#1F1D2A] hover:bg-[#F4F4F6]"
      }`}
      style={ready ? { fontFamily: `"${choice.name}", sans-serif` } : undefined}
    >
      <span className="truncate">{choice.name}</span>
      <span className="ml-2 flex shrink-0 items-center gap-2 font-sans text-xs">
        {choice.local ? <span className="rounded-full bg-[#F4F4F6] px-2 py-0.5 text-[#6B6B6B]">Do seu computador</span> : null}
        {selected ? <span>Selecionada</span> : null}
      </span>
    </button>
  );
}

/**
 * Lista pesquisável das fontes do kit: as encontradas na importação (no topo, já selecionadas), "Deixar a IA
 * escolher", as fontes enviadas, o catálogo do app e as fontes do Office. Cada nome é desenhado na própria
 * fonte; o arquivo só é carregado quando o item aparece na rolagem.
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
  const visible = filterBrandFontChoices(choices, query);
  const sameFont = (a: BrandFont | null, b: BrandFont) => Boolean(a) && a!.name === b.name && a!.url === b.url;
  const selectedIsListed = !value || choices.some((choice) => sameFont(value, choice));
  const hasFound = visible.length > 0 && visible[0].group.startsWith(FOUND_FONTS_PREFIX);
  let lastGroup = "";
  const emptyOption = query.trim() ? null : (
    <button
      type="button"
      role="option"
      aria-selected={!value}
      onClick={() => onChange(null)}
      className={`flex min-h-11 w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm ${
        !value ? "bg-[#E8F1FA] text-[#0064B0]" : "text-[#1F1D2A] hover:bg-[#F4F4F6]"
      }`}
    >
      <span className="truncate">{emptyLabel}</span>
      {!value ? <span className="ml-2 text-xs">Selecionada</span> : null}
    </button>
  );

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
        className="max-h-64 overflow-y-auto rounded-md border border-[#E1E1E5] bg-white p-1 [contain:inline-size]"
      >
        {hasFound ? null : emptyOption}
        {!selectedIsListed && value ? (
          <FontOption choice={{ ...value, group: "Atual" }} selected onSelect={() => onChange(value)} />
        ) : null}
        {visible.map((choice, position) => {
          const heading =
            choice.group !== lastGroup ? (
              <p key={`group-${choice.group}`} className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
                {choice.group}
              </p>
            ) : null;
          lastGroup = choice.group;
          const endOfFound =
            hasFound && choice.group.startsWith(FOUND_FONTS_PREFIX) && !visible[position + 1]?.group.startsWith(FOUND_FONTS_PREFIX);
          return (
            <React.Fragment key={`${choice.group}-${choice.name}-${choice.url}`}>
              {heading}
              <FontOption
                choice={choice}
                selected={sameFont(value, choice)}
                onSelect={() => onChange({ name: choice.name, url: choice.url })}
              />
              {endOfFound ? emptyOption : null}
            </React.Fragment>
          );
        })}
        {visible.length === 0 ? (
          <p className="px-2 py-3 text-sm text-[#6B6B6B]">Nenhuma fonte encontrada.</p>
        ) : null}
      </div>
    </div>
  );
}

const FOUND_FONTS_PREFIX = "Fontes encontradas";

/** Mensagem única, só quando a fonte escolhida é do Office. */
const OFFICE_FONT_NOTE = "Essa fonte precisa estar instalada no computador de quem abrir o PowerPoint.";

const ELEMENT_COLOR_COUNT = 6;

/** Seis cores fixas, só editáveis (IA-1C, A9): a IA as usa na ordem Cor 1 a Cor 6. */
function ElementColors({
  colors,
  onChange,
  error,
  suggestions,
}: {
  colors: string[];
  onChange: (colors: string[]) => void;
  error?: string;
  suggestions: string[];
}) {
  const set = (index: number, value: string) =>
    onChange(colors.map((color, position) => (position === index ? value : color)));
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-[#1F1D2A]">Cores dos elementos</p>
      <p className="mb-2 text-xs text-[#6B6B6B]">Usadas em gráficos, tabelas e outros detalhes dos slides.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {colors.map((color, index) => (
          <ColorField
            key={index}
            compact
            label={`Cor ${index + 1}`}
            value={color}
            suggestions={suggestions}
            onChange={(value) => set(index, value)}
          />
        ))}
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

function FontUploadButton({ disabled, onFile }: { disabled: boolean; onFile: (file: File | undefined) => void }) {
  return (
    <div className="space-y-1">
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[#0064B0]">
        <Upload className="h-4 w-4" aria-hidden="true" />
        Enviar as fontes da minha empresa
        <input
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          className="sr-only"
          disabled={disabled}
          onChange={(event) => {
            onFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </label>
      <p className="text-xs text-[#6B6B6B]">
        Envie apenas fontes que a sua empresa tem licença para usar e incorporar em documentos.
      </p>
      <p className="text-[11px] text-[#9A9AA5]">.ttf, .otf, .woff, .woff2</p>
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
          className="bg-white"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-describedby={hint ? hintId : undefined}
          aria-invalid={Boolean(error)}
        />
      ) : (
        <Input
          id={id}
          className="bg-white"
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

/**
 * Campo de logo: o quadro inteiro é clicável e aceita arrastar, com o botão "Enviar logo" sempre visível.
 * Funciona antes de o kit existir (o envio fica de rascunho e segue ao salvar).
 */
function LogoDropzone({
  title,
  hint,
  url,
  previewBg,
  disabled,
  onFile,
  onRemove,
  testId,
}: {
  title: string;
  hint?: string;
  url: string | null;
  previewBg: string;
  disabled: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  testId: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const pick = (file: File | undefined) => {
    if (file) onFile(file);
  };
  return (
    <div className="rounded-lg border border-[#E1E1E5] p-3" data-testid={testId}>
      <p className="text-xs font-semibold text-[#1F1D2A]">{title}</p>
      {hint ? <p className="mb-2 text-xs text-[#6B6B6B]">{hint}</p> : null}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${title}: ${url ? "trocar" : "enviar"} logo`}
        aria-disabled={disabled}
        data-testid={`${testId}-box`}
        onClick={() => !disabled && input.current?.click()}
        onKeyDown={(event) => {
          if (!disabled && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!disabled) pick(event.dataTransfer.files?.[0]);
        }}
        className={`mb-2 flex h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded border-2 border-dashed text-center ${
          dragging ? "border-[#0064B0]" : "border-[#E1E1E5] hover:border-[#B8DAF5]"
        } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
        style={{ background: previewBg }}
      >
        {url ? (
          <img src={url} alt={title} className="max-h-16 max-w-full object-contain" />
        ) : (
          <>
            <ImagePlus className="h-5 w-5 text-[#9A9AA5]" aria-hidden="true" />
            <span className="text-xs text-[#6B6B6B]">Clique ou arraste o logo até aqui</span>
          </>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={LOGO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={disabled} onClick={() => input.current?.click()}>
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          {url ? "Trocar logo" : "Enviar logo"}
        </Button>
        <span className="text-xs text-[#6B6B6B]">PNG, JPG ou SVG</span>
        {url ? (
          <button type="button" className="ml-auto min-h-11 text-xs text-red-600" disabled={disabled} onClick={onRemove}>
            Remover
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Linha de status de cada bloco de importação (IA-1D, item 3). */
function ImportStatusLine({ status, kind, testId }: { status: "idle" | "reading" | "done" | "error"; kind: "site" | "deck"; testId: string }) {
  if (status === "idle") return null;
  const text =
    status === "reading"
      ? kind === "site"
        ? "Estou lendo o site da sua empresa…"
        : "Estou lendo a sua apresentação…"
      : status === "done"
        ? "Pronto! Preenchi o seu kit com o que encontrei. Confira e edite o que quiser."
        : kind === "site"
          ? "Não consegui ler esse site. Tente outro endereço ou preencha abaixo."
          : "Não consegui ler essa apresentação. Tente outro arquivo ou preencha abaixo.";
  return (
    <p
      role={status === "error" ? "alert" : "status"}
      data-testid={testId}
      className={`text-sm ${status === "error" ? "text-red-700" : "text-[#0064B0]"}`}
    >
      {text}
    </p>
  );
}

export default function MarcaPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [kit, setKit] = useState<BrandKitRecord | null>(null);
  const [form, setForm] = useState<BrandKitForm>(() => withDerivedPalette(EMPTY_BRAND_FORM));
  const [fonts, setFonts] = useState<UploadedFont[]>([]);
  const [generationEnabled, setGenerationEnabled] = useState<boolean | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [importUrl, setImportUrl] = useState("");
  const [importDeckFile, setImportDeckFile] = useState<File | null>(null);
  const importUrlInput = useRef<HTMLInputElement>(null);
  const importDeckInput = useRef<HTMLInputElement>(null);
  const colorsCard = useRef<HTMLDivElement>(null);
  // Estado da importação (IA-1C, A5): uma linha de status no lugar do cartão "Encontrei isto".
  // IA-1D, item 3: dois blocos, cada um com a sua linha de status; os resultados se somam.
  type ImportStatus = "idle" | "reading" | "done" | "error";
  const [siteStatus, setSiteStatus] = useState<ImportStatus>("idle");
  const [deckStatus, setDeckStatus] = useState<ImportStatus>("idle");
  const importStatus: ImportStatus = siteStatus !== "idle" ? siteStatus : deckStatus;
  const siteImport = useRef<BrandImportSuggestion | null>(null);
  const deckImport = useRef<BrandImportSuggestion | null>(null);
  // Depois de importar, mudar uma cor muda só aquela cor (C2).
  const [imported, setImported] = useState(false);
  const [foundFonts, setFoundFonts] = useState<{ source: BrandImportSource; fonts: BrandFont[] } | null>(null);
  // O que a pessoa mexeu à mão: a importação não sobrescreve (A5).
  const touched = useRef<Set<keyof BrandKitForm>>(new Set());
  // No celular a prévia começa fechada para o formulário aparecer primeiro.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [fontNotices, setFontNotices] = useState<string[]>([]);
  const [splitFontsChoice, setSplitFontsChoice] = useState(false);
  const [writeOwnVoice, setWriteOwnVoice] = useState(false);
  // Logos enviados antes de o kit existir (C5b): ficam de rascunho e seguem ao salvar o kit.
  type PendingLogo = { file: File; dataUrl: string };
  const [pendingLogos, setPendingLogos] = useState<{ main?: PendingLogo; dark?: PendingLogo }>({});
  const [showDarkLogo, setShowDarkLogo] = useState(false);

  const flash = (kind: Notice["kind"], text: string) => setNotice({ kind, text });

  const load = useCallback(async () => {
    try {
      const [record, status, fontList] = await Promise.all([
        BrandKitApi.get(),
        BrandKitApi.status().catch(() => ({ generation_enabled: false })),
        BrandKitApi.listFonts().catch(() => []),
      ]);
      setKit(record);
      if (record) setForm(withDerivedPalette(brandFormFromKit(record)));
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
        toBrandKitPayload(withDerivedPalette(kit ? brandFormFromKit(kit) : EMPTY_BRAND_FORM)),
        Boolean(pendingLogos.main || pendingLogos.dark),
      ),
    [form, kit, pendingLogos],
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

  const update = (patch: Partial<BrandKitForm>) => {
    for (const key of Object.keys(patch) as Array<keyof BrandKitForm>) touched.current.add(key);
    setForm((current) => ({ ...current, ...patch }));
  };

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
      setForm(withDerivedPalette(brandFormFromKit(saved)));
      if (pendingLogos.main) {
        setKit(await BrandKitApi.uploadLogo("auto", pendingLogos.main.file));
      }
      if (pendingLogos.dark) {
        setKit(await BrandKitApi.uploadLogo("dark", pendingLogos.dark.file));
      }
      setPendingLogos({});
      touched.current.clear();
      flash("ok", "Kit de marca salvo.");
      // Veio da conversa de criação: volta para ela com o visual da empresa escolhido.
      if (new URLSearchParams(window.location.search).get("retorno") === "upload") {
        router.push("/upload?visual=empresa");
      }
    });

  const remove = () =>
    run(async () => {
      if (!window.confirm("Apagar o kit de marca e os logos enviados? Esta ação não pode ser desfeita.")) return;
      await BrandKitApi.remove();
      setKit(null);
      setPendingLogos({});
      setImported(false);
      setSiteStatus("idle");
      setDeckStatus("idle");
      siteImport.current = null;
      deckImport.current = null;
      setFoundFonts(null);
      setForm(withDerivedPalette(EMPTY_BRAND_FORM));
      flash("ok", "Kit de marca apagado.");
    });

  const sendLogo = (variant: LogoVariant | "auto", file: File) =>
    run(async () => {
      if (!LOGO_EXTENSION_RE.test(file.name)) {
        flash("error", "Envie o logo em PNG, JPG ou SVG.");
        return;
      }
      if (kit) {
        setKit(await BrandKitApi.uploadLogo(variant, file));
        flash("ok", "Logo enviado.");
        return;
      }
      // Sem kit ainda: guarda de rascunho e anexa ao salvar.
      const pending = { file, dataUrl: await fileToDataUrl(file) };
      setPendingLogos((current) => (variant === "dark" ? { ...current, dark: pending } : { ...current, main: pending }));
    });

  /** Soma o que o site e a apresentação trouxeram e aplica nos campos abaixo (IA-1C, C1; IA-1D, item 3). */
  const applyImports = (): boolean => {
    const site = siteImport.current;
    const deck = deckImport.current;
    const result = mergeBrandImports(site, deck);
    if (!result || !describeBrandImport(result).length) return false;
    // A importação sempre deixa uma fonte só (IA-1D, item 5); a outra entra nos títulos ao ligar o interruptor.
    setForm((current) =>
      singleFontAfterImport(applyBrandImport(current, result, touched.current), result, touched.current),
    );
    setSplitFontsChoice(false);
    setImported(true);
    const sources = [site?.heading_font || site?.body_font ? "site" : null, deck?.heading_font || deck?.body_font ? "pptx" : null].filter(Boolean);
    const found = [result.heading_font, result.body_font].filter((font): font is BrandFont => Boolean(font));
    setFoundFonts(found.length ? { source: sources.length > 1 ? "both" : ((sources[0] ?? "site") as BrandImportSource), fonts: found } : null);
    if (result.logo) {
      // O logo importado fica de rascunho e só grava ao salvar o kit, como o resto da importação.
      const file = brandImportLogoFile(result.logo);
      setPendingLogos((current) => ({ ...current, main: { file, dataUrl: `data:${file.type};base64,${result.logo!.data_base64}` } }));
    }
    setFontNotices(fontSubstitutionNotice(result));
    window.setTimeout(() => colorsCard.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    return true;
  };

  /** Bloco 1: pelo site da empresa. */
  const importFromSite = () =>
    run(async () => {
      const url = importUrl.trim();
      if (!url) return;
      setSiteStatus("reading");
      siteImport.current = await BrandKitApi.importFromSite(url).catch(() => null);
      setSiteStatus(siteImport.current && applyImports() ? "done" : "error");
    });

  /** Bloco 2: por uma apresentação; a leitura começa sozinha ao anexar o arquivo. */
  const importFromDeck = (file: File) =>
    run(async () => {
      setImportDeckFile(file);
      setDeckStatus("reading");
      deckImport.current = await BrandKitApi.importFromPptx(file).catch(() => null);
      if (importDeckInput.current) importDeckInput.current.value = "";
      setDeckStatus(deckImport.current && applyImports() ? "done" : "error");
    });

  const removeLogo = (which: "main" | "dark") =>
    run(async () => {
      if (!kit || pendingLogos[which]) {
        setPendingLogos((current) => ({ ...current, [which]: undefined }));
        return;
      }
      const variant = which === "main" ? mainVariant : altVariant;
      if (variant) setKit(await BrandKitApi.removeLogo(variant));
    });

  const uploadFont = (file: File | undefined, target: "heading" | "body" = "body") =>
    run(async () => {
      if (!file) return;
      const uploaded = await BrandKitApi.uploadFont(file);
      setFonts(await BrandKitApi.listFonts());
      const font = { name: uploaded.font_name, url: uploaded.font_url };
      // Uma fonte só: o arquivo vale para títulos e texto, a não ser que as fontes estejam separadas.
      update(target === "heading" ? { headingFont: font } : splitFonts ? { bodyFont: font } : { bodyFont: font, headingFont: null });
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

  const changePrimary = (primary: string) => {
    touched.current.add("primary");
    setForm((current) => {
      // Importado, mudar uma cor muda só aquela cor; a Cor 1 acompanha a principal (C2).
      if (imported) {
        const same = (a: string, b: string) => (normalizeHexInput(a) ?? "") === (normalizeHexInput(b) ?? "");
        const graph = current.graph.map((color, index) => (index === 0 && same(color, current.primary) ? primary : color));
        return { ...current, primary, graph };
      }
      return rederivePaletteForPrimary(current, primary);
    });
  };
  const paletteSuggestions = Array.from(
    new Set([form.primary, form.background, form.text, ...form.graph].map((color) => normalizeHexInput(color)).filter((color): color is string => Boolean(color))),
  );
  const splitFonts = splitFontsChoice || Boolean(form.headingFont && form.headingFont.name !== form.bodyFont?.name);
  const voiceChoice = brandVoiceOptionFor(form.voice);
  const showOwnVoice = writeOwnVoice || (form.voice.trim() !== "" && !voiceChoice);
  const elementFallback = brandElementColors(form.primary, form.graph.slice(1), form.text);
  const elementColors = Array.from({ length: ELEMENT_COLOR_COUNT }, (_, index) => form.graph[index] ?? elementFallback[index]);
  const selectedFonts = [form.bodyFont, form.headingFont].filter((font): font is BrandFont => Boolean(font));
  const usesOfficeFont = selectedFonts.some(
    (font) => !font.url && fontChoices.some((choice) => choice.local && choice.name === font.name),
  );
  const foundChoices: BrandFontChoice[] = foundFonts
    ? foundFonts.fonts.map((font) => ({ ...font, group: foundFontsGroupLabel(foundFonts.source) }))
    : [];
  const choicesWithFound = foundChoices.length
    ? [
        ...foundChoices,
        ...fontChoices.filter((choice) => !foundChoices.some((found) => found.name === choice.name && found.url === choice.url)),
      ]
    : fontChoices;
  const nameMissing = !form.name.trim();
  const returningToConversation =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("retorno") === "upload";

  // Um campo só de logo (C5c): o do kit que a pessoa enviou; o outro lado, se existir, foi gerado pelo app.
  const mainVariant: LogoVariant | null =
    kit?.logo_light_url && !kit.logo_light_auto ? "light" : kit?.logo_dark_url && !kit.logo_dark_auto ? "dark" : null;
  const altVariant: LogoVariant | null = mainVariant === "light" ? "dark" : mainVariant === "dark" ? "light" : null;
  const variantUrl = (variant: LogoVariant | null) =>
    variant === "light" ? kit?.logo_light_url ?? null : variant === "dark" ? kit?.logo_dark_url ?? null : null;
  const altIsUploaded = Boolean(altVariant && variantUrl(altVariant) && !(altVariant === "light" ? kit?.logo_light_auto : kit?.logo_dark_auto));
  const mainLogoUrl = pendingLogos.main?.dataUrl ?? variantUrl(mainVariant);
  const darkLogoUrl = pendingLogos.dark?.dataUrl ?? (altIsUploaded ? variantUrl(altVariant) : null);
  const previewLogos = {
    forLight: pendingLogos.main?.dataUrl ?? kit?.logo_light_url ?? null,
    forDark: pendingLogos.dark?.dataUrl ?? pendingLogos.main?.dataUrl ?? kit?.logo_dark_url ?? null,
  };
  const importExpanded = importOpen ?? (!kit || importStatus !== "idle");
  const warnings = [...(issues.textContrast ? [issues.textContrast] : []), ...(kit?.warnings ?? [])];

  return (
    <>
    <div className="sticky top-0 right-0 z-50 border-b border-[#EDEEEF] bg-white/80 px-4 py-5 backdrop-blur sm:px-6">
      <div className="min-w-0">
        {returningToConversation ? (
          <Link
            href="/upload?retomar=1"
            data-testid="brand-back-to-conversation"
            className="mb-2 inline-flex min-h-11 items-center gap-1.5 font-manrope text-sm font-semibold text-[#0064B0] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para a conversa
          </Link>
        ) : null}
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
      {returningToConversation ? (
        <p role="status" data-testid="brand-return-note" className="mb-4 rounded-lg border border-[#B8DAF5] bg-[#F5F9FD] p-3 text-sm text-[#0064B0]">
          Monte o visual da sua empresa e salve o kit: você volta para a conversa com ele já escolhido.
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
          <p data-testid="brand-intro" className="font-manrope text-sm text-[#475467]">
            Coloque o que você tiver. Quanto mais você colocar, melhor fica o visual da sua marca. Se não
            tiver tudo, sem problema.
          </p>

          <Card className="bg-[#F5F9FD] space-y-2 p-5">
            <label htmlFor="brand-name" className="block text-sm font-semibold text-[#1F1D2A]">
              Nome da marca <span className="font-normal text-[#6B6B6B]">(obrigatório)</span>
            </label>
            <p className="text-xs text-[#6B6B6B]">Esse é o nome com o qual o seu visual fica salvo</p>
            <Input
              id="brand-name"
              value={form.name}
              placeholder="Minha Empresa"
              onChange={(event) => update({ name: event.target.value })}
              className="min-h-11 bg-white"
            />
            {issues.name ? <p className="mt-1 text-xs text-red-600">{issues.name}</p> : null}
          </Card>

          {!importExpanded ? (
            <button
              type="button"
              data-testid="brand-import-collapsed"
              onClick={() => setImportOpen(true)}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-dashed border-[#0064B0]/40 bg-[#F5F9FD] px-4 py-3 text-left font-manrope text-sm font-semibold text-[#0064B0] hover:bg-[#EBF3FB]"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              Atualizar a partir de um site ou apresentação
            </button>
          ) : (
            <>
              <Card data-testid="brand-import-site" className="bg-[#F5F9FD] space-y-3 p-5">
                <div className="flex items-start gap-3">
                  <Globe className="mt-0.5 h-5 w-5 text-[#0064B0]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-[#1F1D2A]">Pelo site da empresa</p>
                    <p className="text-xs text-[#6B6B6B]">Eu leio nome, cores, fontes e logo do site.</p>
                  </div>
                </div>
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void importFromSite();
                  }}
                >
                  <Input
                    ref={importUrlInput}
                    aria-label="Endereço do site"
                    placeholder="www.suaempresa.com.br"
                    inputMode="url"
                    value={importUrl}
                    onChange={(event) => setImportUrl(event.target.value)}
                    className="min-h-11 bg-white"
                  />
                  <Button
                    type="submit"
                    data-testid="brand-import-submit"
                    className="min-h-11"
                    disabled={busy || !importUrl.trim() || Boolean(planNotice)}
                  >
                    {siteStatus === "reading" ? "Importando…" : "Importar"}
                  </Button>
                </form>
                <ImportStatusLine testId="brand-import-site-status" status={siteStatus} kind="site" />
              </Card>
              <Card data-testid="brand-import-deck" className="bg-[#F5F9FD] space-y-3 p-5">
                <div className="flex items-start gap-3">
                  <Paperclip className="mt-0.5 h-5 w-5 text-[#0064B0]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-[#1F1D2A]">Por uma apresentação da empresa</p>
                    <p className="text-xs text-[#6B6B6B]">Anexe um arquivo .pptx e eu começo a ler na hora.</p>
                  </div>
                </div>
                <input
                  ref={importDeckInput}
                  type="file"
                  accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  className="sr-only"
                  aria-label="Anexar apresentação da empresa"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void importFromDeck(file);
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="brand-import-pptx"
                    className="min-h-11 border-[#0064B0] bg-white text-[#0064B0]"
                    disabled={busy || Boolean(planNotice)}
                    onClick={() => importDeckInput.current?.click()}
                  >
                    <Paperclip className="mr-2 h-4 w-4" aria-hidden="true" />
                    Anexar .pptx
                  </Button>
                  {importDeckFile ? (
                    <span data-testid="brand-import-deck-name" className="min-w-0 truncate text-xs text-[#475467]">
                      {importDeckFile.name}
                    </span>
                  ) : null}
                </div>
                <ImportStatusLine testId="brand-import-deck-status" status={deckStatus} kind="deck" />
              </Card>
            </>
          )}

          <Card id="cores" ref={colorsCard} className="bg-[#F5F9FD] scroll-mt-40 space-y-4 p-5">
            <p className="text-sm font-semibold text-[#1F1D2A]">Cores</p>
            <p className="text-xs text-[#6B6B6B]">Caso queira alterar as cores, toque na bolinha para editar.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <ColorField label="Cor principal" value={form.primary} suggestions={paletteSuggestions} onChange={changePrimary} error={issues.primary} />
              <ColorField label="Fundo" value={form.background} suggestions={paletteSuggestions} onChange={(background) => update({ background })} error={issues.background} />
              <ColorField label="Texto" value={form.text} suggestions={paletteSuggestions} onChange={(text) => update({ text })} error={issues.text} />
              <ColorField label="Cartões" value={form.card} suggestions={paletteSuggestions} onChange={(card) => update({ card })} error={issues.card} />
              <ColorField label="Bordas" value={form.stroke} suggestions={paletteSuggestions} onChange={(stroke) => update({ stroke })} error={issues.stroke} />
            </div>
            <ElementColors colors={elementColors} suggestions={paletteSuggestions} onChange={(graph) => update({ graph })} error={issues.graph} />
            {warnings.map((warning) => (
              <p key={warning} role="status" className="text-xs text-amber-800">
                {warning}
              </p>
            ))}
          </Card>

          <Card className="bg-[#F5F9FD] space-y-3 p-5">
            <p className="text-sm font-semibold text-[#1F1D2A]">Logo</p>
            <LogoDropzone
              testId="brand-logo-main"
              title="Logo da empresa"
              url={mainLogoUrl}
              previewBg="#ffffff"
              disabled={busy || Boolean(planNotice)}
              onFile={(file) => void sendLogo("auto", file)}
              onRemove={() => void removeLogo("main")}
            />
            {showDarkLogo || darkLogoUrl ? (
              <LogoDropzone
                testId="brand-logo-dark"
                title="Logo para fundo escuro"
                hint="Versão clara do logo, usada em slides escuros."
                url={darkLogoUrl}
                previewBg="#101418"
                disabled={busy || Boolean(planNotice)}
                onFile={(file) => void sendLogo("dark", file)}
                onRemove={() => void removeLogo("dark")}
              />
            ) : (
              <button
                type="button"
                data-testid="brand-logo-dark-link"
                onClick={() => setShowDarkLogo(true)}
                className="min-h-11 text-sm text-[#0064B0] underline underline-offset-2"
              >
                Tenho uma versão para fundo escuro
              </button>
            )}
          </Card>

          <Card className="bg-[#F5F9FD] space-y-4 p-5">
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
                <span className="block text-xs text-[#9A9AA5]">A fonte da apresentação.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("tipografia") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="tipografia-body" hidden={!sectionOpen("tipografia")} className="space-y-4">
          {fontNotices.map((line) => (
            <p key={line} role="status" data-testid="brand-font-notice" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {line}
            </p>
          ))}
          <Card className="bg-[#F5F9FD] space-y-3 p-5">
            <p id="brand-font-title" className="text-sm font-semibold text-[#1F1D2A]">
              {splitFonts ? "Fonte do texto" : "Fonte da apresentação"}
            </p>
            <FontPicker
              labelId="brand-font-title"
              emptyLabel="Deixar a IA escolher"
              choices={choicesWithFound}
              value={form.bodyFont}
              onChange={(bodyFont) => update(splitFonts ? { bodyFont } : { bodyFont, headingFont: null })}
            />
            <FontUploadButton disabled={busy} onFile={(file) => uploadFont(file, "body")} />
            {/* IA-1D, item 5: primeiro escolhe, depois envia as da empresa, e só então separa título e texto. */}
            <div className="flex items-center justify-between gap-4 border-t border-[#E6E6EB] pt-3">
              <label htmlFor="brand-split-fonts" className="text-sm text-[#1F1D2A]">
                Fontes diferentes para título e texto
              </label>
              <Switch
                id="brand-split-fonts"
                data-testid="brand-split-fonts"
                checked={splitFonts}
                onCheckedChange={(on) => {
                  if (on) {
                    setSplitFontsChoice(true);
                    // A outra fonte encontrada no site ou na apresentação já vem escolhida para os títulos.
                    if (!form.headingFont) {
                      const other = foundHeadingFont(foundFonts?.fonts ?? [], form.bodyFont);
                      if (other) update({ headingFont: { ...other } });
                    }
                  } else {
                    update({ headingFont: null });
                    setSplitFontsChoice(false);
                  }
                }}
              />
            </div>
            {splitFonts ? (
              <div className="space-y-2">
                <p id="brand-heading-font-title" className="text-sm font-semibold text-[#1F1D2A]">Fonte dos títulos</p>
                <p className="text-xs text-[#6B6B6B]">Vale para títulos, destaques e números grandes.</p>
                <FontPicker
                  labelId="brand-heading-font-title"
                  emptyLabel="Mesma fonte do texto"
                  choices={choicesWithFound}
                  value={form.headingFont}
                  onChange={(headingFont) => update({ headingFont })}
                />
                <FontUploadButton disabled={busy} onFile={(file) => uploadFont(file, "heading")} />
              </div>
            ) : null}
            {usesOfficeFont ? (
              <p role="status" data-testid="brand-office-font-note" className="text-xs text-amber-800">
                {OFFICE_FONT_NOTE}
              </p>
            ) : null}
          </Card>

            </div>
          </section>

          <section id="rodape" className="scroll-mt-40 space-y-4">
            <button
              type="button"
              aria-expanded={sectionOpen("rodape")}
              aria-controls="rodape-body"
              onClick={() => toggleSection("rodape")}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span>
                <span className="block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Rodapé</span>
                <span className="block text-xs text-[#9A9AA5]">Uma mensagem no rodapé de todos os slides, se quiser.</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-[#6B6B6B] transition-transform ${sectionOpen("rodape") ? "rotate-180" : ""}`}
              />
            </button>
            <div id="rodape-body" hidden={!sectionOpen("rodape")} className="space-y-4">
          <Card className="bg-[#F5F9FD] space-y-4 p-5">
            <GuidelineField
              id="brand-footer"
              label="Quer uma mensagem no rodapé de todos os slides?"
              hint="Pode deixar vazio."
              value={form.footerText}
              max={BRAND_FOOTER_MAX_LENGTH}
              error={issues.footerText}
              onChange={(footerText) => update({ footerText })}
              placeholder="Ex.: acme.com.br · contato@acme.com.br"
            />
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
          <Card className="bg-[#F5F9FD] space-y-3 p-5" aria-labelledby="brand-voice-title">
            <div>
              <p id="brand-voice-title" className="text-sm font-semibold text-[#1F1D2A]">
                Tom de voz <span className="font-normal text-[#6B6B6B]">(opcional)</span>
              </p>
              <p className="text-xs text-[#6B6B6B]">
                Escolha o jeito de escrever que mais combina com a sua marca. Ele vira o tom sugerido na conversa.
              </p>
            </div>
            <div role="radiogroup" aria-labelledby="brand-voice-title" className="grid gap-2">
              {BRAND_VOICE_OPTIONS.map((option) => {
                const selected = voiceChoice?.id === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid="brand-voice-option"
                    onClick={() => {
                      setWriteOwnVoice(false);
                      update({ voice: selected ? "" : option.text });
                    }}
                    className={`min-h-11 rounded-lg border px-3 py-2 text-left ${
                      selected ? "border-[#0064B0] bg-[#E8F1FA]" : "border-[#E1E1E5] bg-white hover:border-[#B8DAF5]"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-[#1F1D2A]">{option.label}</span>
                    <span className="block text-xs text-[#475467]">{option.example}</span>
                  </button>
                );
              })}
            </div>
            {!showOwnVoice ? (
              <button
                type="button"
                data-testid="brand-voice-own"
                onClick={() => setWriteOwnVoice(true)}
                className="min-h-11 text-sm text-[#0064B0] underline underline-offset-2"
              >
                Escrever o meu
              </button>
            ) : (
              <div className="space-y-2">
                <label htmlFor="brand-voice" className="text-sm font-semibold text-[#1F1D2A]">
                  Tom de voz e regras de redação
                </label>
                <Textarea
                  id="brand-voice"
                  rows={5}
                  className="bg-white"
                  value={form.voice}
                  onChange={(event) => update({ voice: event.target.value })}
                  placeholder="Ex.: tom direto e próximo; frases curtas; nunca usar jargão técnico."
                />
                <p className={`text-right text-xs ${issues.voice ? "text-red-600" : "text-[#6B6B6B]"}`}>
                  {form.voice.length}/{BRAND_VOICE_MAX_LENGTH}
                </p>
              </div>
            )}
          </Card>

          <Card className="bg-[#F5F9FD] space-y-4 p-5" aria-labelledby="brand-guidelines-title">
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
              disabled={busy || Boolean(planNotice) || hasBlockingIssues(issues) || nameMissing}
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
            ) : nameMissing ? (
              <span role="status" data-testid="brand-name-required" className="text-xs text-amber-800">
                Dê um nome à marca para salvar.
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
            <p className="mb-1 text-sm font-semibold text-[#1F1D2A]">Prévia dos slides</p>
            <p data-testid="brand-preview-caption" className="mb-3 text-xs text-[#6B6B6B]">
              É só uma prévia. Sua apresentação sai com o desenho completo do estilo.
            </p>
            <BrandPreview form={form} theme={previewTheme} logos={previewLogos} />
          </div>
        </aside>
      </div>
    </div>
    </>
  );
}
