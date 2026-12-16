"use client";

// Parte IA-1: o usuário conversa com a Ana Freire, uma pergunta por vez, e cada
// pergunta já traz a resposta sugerida marcada. O estado (UploadPage) continua
// sendo o mesmo de antes; aqui só muda COMO o usuário informa cada parâmetro.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Building2, Palette } from "lucide-react";

import { Textarea } from "@/components/ui/textarea";
import {
  BRIEF_PLACEHOLDERS,
  EMPTY_BRIEF_MESSAGE,
  FLOW_STORAGE_KEY,
  FLOW_TONE_OPTIONS,
  clampSuggestedSlides,
  defaultIncludeIndex,
  detectLanguage,
  parseFlowSnapshot,
  stepsFor,
  suggestSlideCount,
  suggestTone,
  toneLabel,
  type FlowSnapshot,
  type FlowStep,
} from "@/utils/conversationFlow";
import { clampSlideCountValue } from "@/utils/presentationLimits";
import type { VisualChoice } from "@/utils/presentationVisual";
import {
  LanguageType,
  ToneType,
  formatLanguageLabel,
  type PresentationConfig,
} from "../type";
import SupportingDoc from "./SupportingDoc";
import { StyleGrid, type BrandVisualData } from "./PresentationVisualPicker";

const AVATAR_SRC = "/ana-freire-avatar.webp";
const PHOTO_SRC = "/ana-freire-notebook.webp";
/** Kit de marca em tela cheia; ao salvar, a página volta para /upload?visual=empresa. */
export const COMPANY_VISUAL_URL = "/marca?retorno=upload";
const DB_NAME = "rainha-ia-conversa";
const DB_STORE = "arquivos";

// Arquivos não cabem no localStorage: o IndexedDB guarda o objeto File como está.
function openFilesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveFiles(files: File[]): Promise<void> {
  try {
    const db = await openFilesDb();
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(files, "files");
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
    db.close();
  } catch {
    /* Sem IndexedDB a conversa segue; só os anexos não sobrevivem ao recarregar. */
  }
}

async function loadFiles(): Promise<File[]> {
  try {
    const db = await openFilesDb();
    const result = await new Promise<File[]>((resolve) => {
      const request = db.transaction(DB_STORE).objectStore(DB_STORE).get("files");
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => resolve([]);
    });
    db.close();
    return result;
  } catch {
    return [];
  }
}

/** Apaga o que a conversa guardou no navegador (chamado quando a geração começa). */
export async function clearConversationState(): Promise<void> {
  try {
    localStorage.removeItem(FLOW_STORAGE_KEY);
  } catch {
    /* Sem storage não há o que limpar. */
  }
  await saveFiles([]);
}

function AnaAvatar() {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E5F1FB] text-sm font-bold text-[#0064B0]"
      >
        AF
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={AVATAR_SRC}
      alt=""
      width={40}
      height={40}
      onError={() => setFailed(true)}
      className="h-10 w-10 shrink-0 rounded-full object-cover"
    />
  );
}

function AnaBubble({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="flex items-start gap-3" data-testid={testId ?? "ana-bubble"}>
      <AnaAvatar />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[#0E1116]">
          Ana Freire
          <span className="rounded-full bg-[#E5F1FB] px-2 py-0.5 text-[11px] font-semibold text-[#0064B0]">
            IA da Ana Freire
          </span>
        </p>
        <div className="mt-1 rounded-2xl rounded-tl-sm border border-[#E3E6EB] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#0E1116] shadow-[0_1px_3px_rgba(14,17,22,0.06)]">
          {children}
        </div>
      </div>
    </div>
  );
}

function UserBubble({ children, onEdit, label }: { children: ReactNode; onEdit: () => void; label: string }) {
  return (
    <div className="flex justify-end" data-testid="user-bubble">
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Mudar a resposta: ${label}`}
        className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#0078D4] px-4 py-2.5 text-left text-[15px] leading-snug text-white hover:bg-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0] focus-visible:ring-offset-2"
      >
        {children}
      </button>
    </div>
  );
}

const primaryButton =
  "inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#0078D4] px-6 text-[15px] font-semibold text-white shadow-sm hover:bg-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#E3E6EB] bg-white px-5 text-[15px] font-semibold text-[#0E1116] hover:border-[#0078D4] hover:text-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0]";
const linkButton =
  "inline-flex min-h-[44px] items-center text-sm font-medium text-[#0064B0] underline underline-offset-2 hover:text-[#0078D4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0]";

export type ConversationFlowProps = {
  config: PresentationConfig;
  onConfigChange: (key: keyof PresentationConfig, value: unknown) => void;
  files: File[];
  onFilesChange: (files: File[]) => void;
  visualEnabled: boolean;
  visualChoice: VisualChoice;
  onVisualChange: (choice: VisualChoice) => void;
  visualData: BrandVisualData;
  visualBlock?: string;
  /** Motivo que impede gerar agora (plano, cobrança); aparece como fala da Ana. */
  blockReason?: string;
  /** Há uma referência de design aceita sem briefing (parâmetro da URL). */
  hasDesignReference: boolean;
  generating: boolean;
  onGenerate: () => void;
  /** Tudo o que saiu da frente: modo, referências de design, ajustes avançados.
   *  Aparece só no resumo final, atrás do link "Opções avançadas". */
  moreAdjustments: ReactNode;
};

export default function ConversationFlow(props: ConversationFlowProps) {
  const {
    config,
    onConfigChange,
    files,
    onFilesChange,
    visualEnabled,
    visualChoice,
    onVisualChange,
    visualData,
    visualBlock,
    blockReason,
    hasDesignReference,
    generating,
    onGenerate,
    moreAdjustments,
  } = props;

  const router = useRouter();
  const steps = useMemo(() => stepsFor(visualEnabled), [visualEnabled]);
  const [active, setActive] = useState(0);
  const [reached, setReached] = useState(0);
  const [sizeConfirmed, setSizeConfirmed] = useState(false);
  const [toneConfirmed, setToneConfirmed] = useState(false);
  const [structureConfirmed, setStructureConfirmed] = useState(false);
  const [adjustingSize, setAdjustingSize] = useState(false);
  const [draftSlides, setDraftSlides] = useState("");
  const [draftLanguage, setDraftLanguage] = useState<string>(LanguageType.Portuguese);
  const [briefError, setBriefError] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [showStyles, setShowStyles] = useState(false);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [restored, setRestored] = useState(false);
  const activeRef = useRef<HTMLDivElement>(null);
  // O seletor de visual pode chegar depois da montagem (os passos mudam): o retorno do
  // Kit de marca vai para o resumo pelo NOME do passo, não por um índice fixo.
  const returnToSummary = useRef(false);
  const [returnTick, setReturnTick] = useState(0);

  const stepName: FlowStep = steps[Math.min(active, steps.length - 1)];

  const suggestedSlides = useMemo(
    () => suggestSlideCount(config.prompt, files),
    [config.prompt, files],
  );
  const suggestedLanguage = useMemo(() => detectLanguage(config.prompt), [config.prompt]);
  const suggestedTone = useMemo(() => suggestTone(config.prompt), [config.prompt]);

  const slidesNow = config.slides ? Number(config.slides) : suggestedSlides;
  const languageNow = config.language ?? LanguageType.Portuguese;

  // Restaura a conversa guardada no navegador (recarregar ou trocar de aba não perde nada).
  useEffect(() => {
    let cancelled = false;
    const snapshot = (() => {
      try {
        return parseFlowSnapshot(localStorage.getItem(FLOW_STORAGE_KEY));
      } catch {
        return null;
      }
    })();
    (async () => {
      if (snapshot) {
        onConfigChange("prompt", snapshot.prompt);
        if (snapshot.slides) onConfigChange("slides", snapshot.slides);
        if (snapshot.language) onConfigChange("language", snapshot.language);
        onConfigChange("tone", snapshot.tone as ToneType);
        onConfigChange("includeTableOfContents", snapshot.includeTableOfContents);
        setSizeConfirmed(snapshot.sizeConfirmed);
        setToneConfirmed(snapshot.toneConfirmed);
        setStructureConfirmed(snapshot.structureConfirmed);
        setActive(snapshot.stepIndex);
        setReached(snapshot.stepIndex);
        if (snapshot.visual) onVisualChange(snapshot.visual);
        const saved = await loadFiles();
        if (!cancelled && saved.length > 0) onFilesChange(saved);
      }
      // Volta do Kit de marca (/marca salvou o kit): o visual da empresa já fica escolhido.
      const params = new URLSearchParams(window.location.search);
      if (params.get("visual") === "empresa") {
        onVisualChange({ kind: "company" });
        returnToSummary.current = true;
        setReturnTick((tick) => tick + 1);
        params.delete("visual");
        const query = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
      }
      if (!cancelled) setRestored(true);
    })();
    return () => {
      cancelled = true;
    };
    // Só na montagem: restaurar de novo sobrescreveria o que o usuário digita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!returnToSummary.current) return;
    const target = steps.indexOf("summary");
    if (target < 0) return;
    setActive(target);
    setReached(target);
  }, [steps, returnTick]);

  // Capa e encerramento são obrigatórios: a capa nunca fica desligada.
  useEffect(() => {
    if (!config.includeTitleSlide) onConfigChange("includeTitleSlide", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.includeTitleSlide]);

  // Guarda a conversa a cada mudança.
  useEffect(() => {
    if (!restored) return;
    const snapshot: FlowSnapshot = {
      stepIndex: reached,
      prompt: config.prompt,
      slides: config.slides,
      language: config.language,
      tone: config.tone,
      includeTitleSlide: true,
      includeTableOfContents: config.includeTableOfContents,
      sizeConfirmed,
      toneConfirmed,
      structureConfirmed,
      visual: visualChoice,
    };
    try {
      localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      /* Sem storage a conversa continua, só não sobrevive ao recarregar. */
    }
  }, [
    restored,
    reached,
    config.prompt,
    config.slides,
    config.language,
    config.tone,
    config.includeTableOfContents,
    sizeConfirmed,
    toneConfirmed,
    structureConfirmed,
    visualChoice,
  ]);

  useEffect(() => {
    if (restored) void saveFiles(files);
  }, [files, restored]);

  // O exemplo do campo muda sozinho, sem botões.
  useEffect(() => {
    if (config.prompt.trim()) return;
    const timer = window.setInterval(
      () => setPlaceholderIndex((index) => (index + 1) % BRIEF_PLACEHOLDERS.length),
      4000,
    );
    return () => window.clearInterval(timer);
  }, [config.prompt]);

  // A pergunta atual fica à vista quando o passo muda.
  useEffect(() => {
    if (active === 0 && reached === 0) return;
    activeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [active]);

  const goTo = useCallback(
    (index: number) => {
      returnToSummary.current = false;
      setActive(index);
      setReached((current) => Math.max(current, index));
    },
    [],
  );

  /** Depois de responder: segue para a próxima pergunta, ou volta ao ponto onde estava. */
  const advance = useCallback(() => {
    returnToSummary.current = false;
    setActive(reached > active ? reached : active + 1);
    setReached((current) => Math.max(current, active + 1));
  }, [active, reached]);

  const summaryIndex = steps.indexOf("summary");

  const hasBrief = Boolean(config.prompt.trim()) || files.length > 0 || hasDesignReference;

  const confirmContent = () => {
    if (!hasBrief) {
      setBriefError(EMPTY_BRIEF_MESSAGE);
      return;
    }
    setBriefError("");
    advance();
  };

  const confirmSize = (slides: number, language: string) => {
    onConfigChange("slides", String(slides));
    onConfigChange("language", language);
    onConfigChange("includeTitleSlide", true);
    if (!structureConfirmed) {
      onConfigChange("includeTableOfContents", defaultIncludeIndex(slides));
    }
    setSizeConfirmed(true);
    setAdjustingSize(false);
    advance();
  };

  const chooseVisual = (choice: VisualChoice) => {
    onVisualChange(choice);
    goTo(summaryIndex);
    setShowStyles(false);
  };

  /** "Visual da minha empresa" sem kit: abre o Kit de marca direto, em tela cheia. */
  const openBrandKit = () => {
    onVisualChange({ kind: "company" });
    router.push(COMPANY_VISUAL_URL);
  };

  const visualLabel = (() => {
    if (visualChoice.kind === "company") {
      return visualData.kit ? `Visual da ${visualData.kit.name}` : "Visual da minha empresa";
    }
    if (!visualChoice.styleId) return "Visual pronto (ainda sem escolha)";
    const style = visualData.styles.find((item) => item.id === visualChoice.styleId);
    return `Visual ${style?.name ?? "pronto"}`;
  })();

  const slidesText = `${slidesNow} slides, em ${formatLanguageLabel(languageNow).toLowerCase()}`;
  const briefPreview = config.prompt.trim()
    ? config.prompt.trim().length > 90
      ? `${config.prompt.trim().slice(0, 90)}…`
      : config.prompt.trim()
    : "Só os anexos";
  const attachmentsText =
    files.length > 0 ? `${files.length} ${files.length === 1 ? "anexo" : "anexos"}` : "Sem anexos";

  const renderStep = (name: FlowStep, index: number) => {
    const isActive = index === active;
    const edit = () => {
      returnToSummary.current = false;
      setActive(index);
    };

    switch (name) {
      case "content":
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>
              Oi, eu sou a Ana Freire, da Rainha do PPT. Me conta o que você precisa
              apresentar. Pode escrever do seu jeito, eu organizo.
            </AnaBubble>
            {isActive ? (
              <>
                <div data-generate-guide="prompt" className="ml-0 sm:ml-[52px]">
                  <label htmlFor="presentation-brief" className="sr-only">
                    Briefing da apresentação
                  </label>
                  <Textarea
                    id="presentation-brief"
                    data-testid="prompt-input"
                    rows={4}
                    value={config.prompt}
                    onChange={(event) => {
                      onConfigChange("prompt", event.target.value);
                      if (briefError) setBriefError("");
                    }}
                    placeholder={BRIEF_PLACEHOLDERS[placeholderIndex]}
                    className="min-h-[120px] resize-y rounded-2xl border-[#E3E6EB] bg-white p-4 text-base leading-relaxed text-[#0E1116] shadow-[0_1px_3px_rgba(14,17,22,0.06)] placeholder:text-[#6B7280] focus-visible:ring-2 focus-visible:ring-[#0078D4]"
                  />
                </div>
                {briefError && (
                  <div role="alert">
                    <AnaBubble testId="ana-bubble-error">{briefError}</AnaBubble>
                  </div>
                )}
                <div className="sm:ml-[52px]">
                  <button type="button" className={primaryButton} onClick={confirmContent} data-testid="flow-continue">
                    Continuar
                  </button>
                </div>
              </>
            ) : (
              <UserBubble onEdit={edit} label="conteúdo">
                {briefPreview}
              </UserBubble>
            )}
          </div>
        );

      case "attachments":
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble testId="ana-bubble-attachments">
              Tem algum material que me ajude a criar o conteúdo? Word, planilha, PDF
              ou outra apresentação. Pode anexar aqui.
            </AnaBubble>
            {isActive ? (
              <div className="space-y-3 sm:ml-[52px]">
                <SupportingDoc files={files} onFilesChange={onFilesChange} />
                <div className="flex flex-col gap-1">
                  <button type="button" className={`${primaryButton} self-start`} onClick={advance} data-testid="flow-attachments-continue">
                    Continuar
                  </button>
                  <button
                    type="button"
                    className={`${linkButton} self-start`}
                    data-testid="flow-no-attachment"
                    onClick={() => {
                      if (files.length > 0) onFilesChange([]);
                      advance();
                    }}
                  >
                    Não tenho, seguir sem anexo
                  </button>
                </div>
              </div>
            ) : (
              <UserBubble onEdit={edit} label="anexos">
                {attachmentsText}
              </UserBubble>
            )}
          </div>
        );

      case "size": {
        const languageList = Object.values(LanguageType);
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>
              Pelo que você contou, eu faria{" "}
              {isActive || !sizeConfirmed ? `${suggestedSlides} slides, em ${formatLanguageLabel(suggestedLanguage).toLowerCase()}` : slidesText}
              . Pode ser?
            </AnaBubble>
            {isActive ? (
              <div className="space-y-3 sm:ml-[52px]">
                {adjustingSize ? (
                  <div className="space-y-3 rounded-2xl border border-[#E3E6EB] bg-white p-4" data-testid="flow-size-adjust">
                    <label className="block text-sm font-medium text-[#0E1116]">
                      Quantidade de slides
                      <input
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={draftSlides}
                        onChange={(event) => setDraftSlides(clampSlideCountValue(event.target.value))}
                        data-testid="flow-slides-input"
                        className="mt-1 block min-h-[44px] w-28 rounded-xl border border-[#E3E6EB] px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
                      />
                    </label>
                    <label className="block text-sm font-medium text-[#0E1116]">
                      Idioma
                      <select
                        value={draftLanguage}
                        onChange={(event) => setDraftLanguage(event.target.value)}
                        data-testid="flow-language-select"
                        className="mt-1 block min-h-[44px] w-full rounded-xl border border-[#E3E6EB] bg-white px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]"
                      >
                        {languageList.map((language) => (
                          <option key={language} value={language}>
                            {language === LanguageType.Auto ? "Automático" : language}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={primaryButton}
                      disabled={!Number(draftSlides)}
                      onClick={() => confirmSize(Number(draftSlides), draftLanguage)}
                    >
                      Confirmar
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={primaryButton}
                      data-testid="flow-size-ok"
                      onClick={() => confirmSize(suggestedSlides, suggestedLanguage)}
                    >
                      Pode ser
                    </button>
                    <button
                      type="button"
                      className={secondaryButton}
                      data-testid="flow-size-adjust-open"
                      onClick={() => {
                        setDraftSlides(String(sizeConfirmed ? slidesNow : suggestedSlides));
                        setDraftLanguage(sizeConfirmed ? languageNow : suggestedLanguage);
                        setAdjustingSize(true);
                      }}
                    >
                      Ajustar
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <UserBubble onEdit={edit} label="slides e idioma">
                {slidesText}
              </UserBubble>
            )}
          </div>
        );
      }

      case "tone":
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>Que tom combina mais com essa apresentação?</AnaBubble>
            {isActive ? (
              <div className="space-y-3 sm:ml-[52px]">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Tom da apresentação">
                  {FLOW_TONE_OPTIONS.map((option) => {
                    const current = toneConfirmed ? config.tone : suggestedTone;
                    return (
                      <button
                        key={option.tone}
                        type="button"
                        aria-pressed={current === option.tone}
                        data-testid={`flow-tone-${option.tone}`}
                        onClick={() => {
                          onConfigChange("tone", option.tone);
                          setToneConfirmed(true);
                          advance();
                        }}
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0] ${
                          current === option.tone
                            ? "border-[#0078D4] bg-[#E5F1FB] text-[#0064B0]"
                            : "border-[#E3E6EB] bg-white text-[#0E1116] hover:border-[#0078D4]"
                        }`}
                      >
                        {option.label}
                        {suggestedTone === option.tone && (
                          <span className="rounded-full bg-[#0078D4] px-2 py-0.5 text-[11px] font-semibold text-white">
                            Sugerido
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={primaryButton}
                  data-testid="flow-tone-suggested"
                  onClick={() => {
                    const tone = toneConfirmed ? config.tone : suggestedTone;
                    onConfigChange("tone", tone);
                    setToneConfirmed(true);
                    advance();
                  }}
                >
                  Sugerido, continuar
                </button>
              </div>
            ) : (
              <UserBubble onEdit={edit} label="tom">
                {toneLabel(config.tone)}
              </UserBubble>
            )}
          </div>
        );

      case "structure": {
        const suggestedIndex = defaultIncludeIndex(slidesNow);
        const index_ = structureConfirmed ? config.includeTableOfContents : suggestedIndex;
        const choose = (value: boolean) => {
          onConfigChange("includeTitleSlide", true);
          onConfigChange("includeTableOfContents", value);
          setStructureConfirmed(true);
          advance();
        };
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>
              Quer um índice? A capa e o encerramento entram sempre.
            </AnaBubble>
            {isActive ? (
              <div className="flex flex-wrap gap-2 sm:ml-[52px]" role="group" aria-label="Índice">
                {([true, false] as const).map((value) => (
                  <button
                    key={String(value)}
                    type="button"
                    aria-pressed={index_ === value}
                    data-testid={value ? "flow-toc-yes" : "flow-toc-no"}
                    onClick={() => choose(value)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-5 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0] ${
                      index_ === value
                        ? "border-[#0078D4] bg-[#E5F1FB] text-[#0064B0]"
                        : "border-[#E3E6EB] bg-white text-[#0E1116] hover:border-[#0078D4]"
                    }`}
                  >
                    {value ? "Sim" : "Não"}
                    {suggestedIndex === value && (
                      <span className="rounded-full bg-[#0078D4] px-2 py-0.5 text-[11px] font-semibold text-white">
                        Sugerido
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <UserBubble onEdit={edit} label="índice">
                {config.includeTableOfContents ? "Com índice" : "Sem índice"}
              </UserBubble>
            )}
          </div>
        );
      }

      case "visual": {
        const kit = visualData.kit;
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>Agora o visual. Quer usar o da sua empresa ou escolher um pronto?</AnaBubble>
            {isActive ? (
              <div className="space-y-3 sm:ml-[52px]" data-testid="flow-visual">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div
                    className={`order-1 rounded-2xl border p-4 ${
                      kit && visualChoice.kind === "company"
                        ? "border-[#0078D4] bg-[#E5F1FB]/40 ring-1 ring-[#0078D4]"
                        : "border-[#0078D4]/40 bg-white"
                    }`}
                    data-testid="flow-visual-company"
                  >
                    <p className="mb-2 inline-flex rounded-full bg-[#0078D4] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      Recomendado
                    </p>
                    <button
                      type="button"
                      className="block min-h-[44px] w-full text-left"
                      onClick={() => {
                        if (kit) {
                          chooseVisual({ kind: "company" });
                        } else {
                          openBrandKit();
                        }
                      }}
                    >
                      <span className="flex items-center gap-2 font-semibold text-[#0E1116]">
                        <Building2 className="h-4 w-4 text-[#0078D4]" aria-hidden="true" />
                        {kit ? `Usar o visual da ${kit.name}` : "Visual da minha empresa"}
                      </span>
                      {!kit && (
                        <span className="mt-1 block text-sm text-[#0E1116]/70">
                          Você cadastra uma vez e eu uso em todas as suas apresentações.
                        </span>
                      )}
                    </button>
                    {kit && (
                      <button type="button" className={linkButton} onClick={openBrandKit}>
                        Editar o kit
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="flow-visual-styles"
                    className={`order-2 min-h-[44px] rounded-2xl border p-4 text-left ${
                      showStyles ? "border-[#0078D4] ring-1 ring-[#0078D4]" : "border-[#E3E6EB] hover:border-[#0078D4]"
                    } bg-white`}
                    onClick={() => {
                      setShowStyles((value) => !value);
                    }}
                  >
                    <span className="flex items-center gap-2 font-semibold text-[#0E1116]">
                      <Palette className="h-4 w-4 text-[#0078D4]" aria-hidden="true" />
                      Escolher um visual pronto
                    </span>
                    <span className="mt-1 block text-sm text-[#0E1116]/70">
                      10 estilos da Rainha para quem não tem identidade visual.
                    </span>
                  </button>
                </div>
                {showStyles && (
                  <StyleGrid
                    styles={visualData.styles}
                    styleId={visualChoice.kind === "style" ? visualChoice.styleId : null}
                    onChange={(choice) => {
                      if (choice.kind === "style" && choice.styleId) chooseVisual(choice);
                    }}
                  />
                )}
              </div>
            ) : (
              <UserBubble onEdit={edit} label="visual">
                {visualLabel}
              </UserBubble>
            )}
          </div>
        );
      }

      case "summary": {
        const rows: Array<{ label: string; value: string; step?: FlowStep }> = [
          { label: "Conteúdo", value: briefPreview, step: "content" },
          { label: "Anexos", value: attachmentsText, step: "attachments" },
          { label: "Slides e idioma", value: slidesText, step: "size" },
          { label: "Tom", value: toneLabel(config.tone), step: "tone" },
          { label: "Índice", value: config.includeTableOfContents ? "Com índice" : "Sem índice", step: "structure" },
          { label: "Capa e encerramento", value: "incluídos" },
          ...(visualEnabled
            ? [{ label: "Visual", value: visualLabel, step: "visual" as FlowStep }]
            : []),
        ];
        const reason = visualBlock ?? blockReason;
        return (
          <div className="space-y-4" key={name} ref={isActive ? activeRef : undefined}>
            <AnaBubble>Pronto. Confere se está tudo certo.</AnaBubble>
            {isActive && (
              <div className="space-y-3 sm:ml-[52px]" data-testid="flow-summary">
                <ul className="divide-y divide-[#E3E6EB] rounded-2xl border border-[#E3E6EB] bg-white">
                  {rows.map((row) => (
                    <li key={row.label} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">{row.label}</p>
                        <p className="break-words text-[15px] text-[#0E1116]">{row.value}</p>
                      </div>
                      {row.step ? (
                        <button
                          type="button"
                          className={linkButton}
                          data-testid={`flow-edit-${row.step}`}
                          onClick={() => {
                            returnToSummary.current = false;
                            setActive(steps.indexOf(row.step as FlowStep));
                          }}
                        >
                          Editar
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {reason && (
                  <div role="alert">
                    <AnaBubble testId="ana-bubble-block">{reason}</AnaBubble>
                  </div>
                )}
                <button
                  type="button"
                  className={`${primaryButton} w-full min-h-[56px] text-lg`}
                  disabled={generating || Boolean(reason) || !hasBrief}
                  onClick={onGenerate}
                  data-testid="flow-create"
                >
                  Criar minha apresentação
                </button>
                <div data-testid="flow-more">
                  <button
                    type="button"
                    aria-expanded={showMore}
                    onClick={() => setShowMore((value) => !value)}
                    className="inline-flex min-h-[44px] items-center text-[13px] text-[#6B7280] underline underline-offset-2 hover:text-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0]"
                    data-testid="flow-more-toggle"
                  >
                    Opções avançadas
                  </button>
                  {showMore && <div className="mt-2 space-y-6 pb-4">{moreAdjustments}</div>}
                </div>
              </div>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div className="relative mx-auto w-full max-w-[600px] px-4 font-manrope" data-testid="conversation-flow">
      {stepName === "content" && (
        // Só no desktop: no celular a foto grande empurraria o campo para baixo.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={PHOTO_SRC}
          alt="Ana Freire trabalhando no notebook"
          data-testid="ana-photo"
          loading="lazy"
          width={600}
          height={625}
          style={{ width: "clamp(140px, calc((100vw - 600px) / 2 - 64px), 300px)" }}
          className="absolute left-full top-0 ml-8 hidden h-auto rounded-2xl object-cover shadow-[0_8px_24px_rgba(14,17,22,0.12)] lg:block"
        />
      )}
      <div role="log" aria-live="polite" className="space-y-6">
        {steps.slice(0, reached + 1).map((name, index) => renderStep(name, index))}
        {generating && (
          <AnaBubble testId="ana-bubble-creating">Estou criando. Leva alguns instantes.</AnaBubble>
        )}
      </div>

      <div className="mt-6 flex justify-center gap-1.5" aria-hidden="true">
        {steps.map((name, index) => (
          <span
            key={name}
            className={`h-1.5 rounded-full transition-all ${
              index === active ? "w-5 bg-[#0078D4]" : index <= reached ? "w-1.5 bg-[#0078D4]/50" : "w-1.5 bg-[#E3E6EB]"
            }`}
          />
        ))}
      </div>

    </div>
  );
}
