/**
 * UploadPage Component
 * 
 * This component handles the presentation generation upload process, allowing users to:
 * - Configure presentation settings (slides, language)
 * - Input prompts
 * - Upload supporting documents
 * 
 * @component
 */

"use client";
import { isGPTImage25Provider } from "@/utils/providerConstants";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import { clearOutlines, setPresentationId } from "@/store/slices/presentationGeneration";
import { PromptInput } from "./PromptInput";
import { LanguageType, PresentationConfig, ToneType, VerbosityType } from "../type";
import SupportingDoc from "./SupportingDoc";
import { notify } from "@/components/ui/sonner";
import { PresentationGenerationApi } from "../../services/api/presentation-generation";
import { OverlayLoader } from "@/components/ui/overlay-loader";
import Wrapper from "@/components/Wrapper";
import { setPptGenUploadState } from "@/store/slices/presentationGenUpload";
import { trackEvent, MixpanelEvent } from "@/utils/mixpanel";
import { sanitizeAnalyticsError } from "@/utils/analytics";
import { ConfigurationSelects } from "./ConfigurationSelects";
import { RootState } from "@/store/store";
import { ImagesApi } from "../../services/api/images";
import GenerationModeDialog from "./GenerationModeDialog";
import GenerateUserGuide from "./GenerateUserGuide";
import Image from "next/image";
import { LLMConfig } from "@/types/llm_config";
import {
  clampSlideCountValue,
  parseLimitedSlideCount,
} from "@/utils/presentationLimits";
import {
  type GenerationMode,
  type PresentationGenerationMode,
  getInitialGenerationMode,
  isGenerationModeAvailable,
} from "@/utils/presentationGenerationMode";
import CommunityReferencePicker from "./CommunityReferencePicker";
import TemplateReferencePicker from "./TemplateReferencePicker";
import PresentationVisualPicker, { useBrandVisualData } from "./PresentationVisualPicker";
import { buildBrandStyleId } from "@/utils/brandStyles";
import {
  appendTemplateParam,
  defaultVisualChoice,
  resolveVisualRoute,
  smartAllowedByPlan,
  visualBlockReason,
  type VisualChoice,
} from "@/utils/presentationVisual";
import {
  buildReferenceTemplateIds,
  MAX_DESIGN_REFERENCES,
  toggleTemplateReference,
} from "@/utils/templateReferences";
import { useBilling } from "@/hooks/useBilling";
import { getGenerationBlockReason } from "@/lib/billing";
import {
  CommunityPresentationApi,
  type CommunityPresentation,
} from "../../services/api/community";

const STOCK_IMAGE_PROVIDERS = new Set(["pexels", "pixabay"]);
const FILE_TYPE_WORD = new Set([".doc", ".docx", ".docm", ".odt", ".rtf"]);
const FILE_TYPE_PRESENTATION = new Set([".ppt", ".pptx", ".pptm", ".odp"]);
const FILE_TYPE_SPREADSHEET = new Set([".xls", ".xlsx", ".xlsm", ".ods", ".csv", ".tsv"]);
const FILE_TYPE_IMAGE = new Set([".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tiff", ".webp"]);
const FILE_MIME_IMAGE = new Set(["image/jpeg", "image/png", "image/gif", "image/bmp", "image/tiff", "image/webp"]);
const FILE_TYPE_PDF = new Set([".pdf"]);
const FILE_TYPE_TEXT = new Set([".txt"]);
// Types for loading state
interface LoadingState {
  isLoading: boolean;
  message: string;
  duration?: number;
  showProgress?: boolean;
  extra_info?: string;
}

const getFileExtension = (fileName: string): string => {
  const index = fileName.lastIndexOf(".");
  if (index < 0) return "";
  return fileName.slice(index).toLowerCase();
};

const getFileCategory = (file: File): string => {
  const extension = getFileExtension(file.name || "");
  if (FILE_TYPE_WORD.has(extension)) return "word";
  if (FILE_TYPE_PRESENTATION.has(extension)) return "presentation";
  if (FILE_TYPE_SPREADSHEET.has(extension)) return "spreadsheet";
  if (FILE_TYPE_IMAGE.has(extension) || FILE_MIME_IMAGE.has((file.type || "").toLowerCase())) return "image";
  if (FILE_TYPE_PDF.has(extension) || file.type === "application/pdf") return "pdf";
  if (FILE_TYPE_TEXT.has(extension) || file.type === "text/plain") return "text";
  return "other";
};

const getSelectedTextModel = (config?: LLMConfig): string => {
  if (!config) return "";
  switch (config.LLM) {
    case "openai":
      return config.OPENAI_MODEL || "";
    case "deepseek":
      return config.DEEPSEEK_MODEL || "";
    case "google":
      return config.GOOGLE_MODEL || "";
    case "vertex":
      return config.VERTEX_MODEL || "";
    case "azure":
      return config.AZURE_OPENAI_MODEL || "";
    case "bedrock":
      return config.BEDROCK_MODEL || "";
    case "openrouter":
      return config.OPENROUTER_MODEL || "";
    case "fireworks":
      return config.FIREWORKS_MODEL || "";
    case "together":
      return config.TOGETHER_MODEL || "";
    case "cerebras":
      return config.CEREBRAS_MODEL || "";
    case "litellm":
      return config.LITELLM_MODEL || "";
    case "lmstudio":
      return config.LMSTUDIO_MODEL || "";
    case "anthropic":
      return config.ANTHROPIC_MODEL || "";
    case "ollama":
      return config.OLLAMA_MODEL || "";
    case "custom":
      return config.CUSTOM_MODEL || "";
    case "codex":
      return config.CODEX_MODEL || "";
    default:
      return "";
  }
};

const getSelectedImageQuality = (config?: LLMConfig): string => {
  if (!config) return "";
  if (config.IMAGE_PROVIDER === "gpt-image-2") return config.GPT_IMAGE_2_QUALITY || "";
  if (isGPTImage25Provider(config.IMAGE_PROVIDER)) return config.GPT_IMAGE_2_5_QUALITY || "medium";
  return "";
};

const getDocumentPaths = (files: unknown): string[] => {
  if (!Array.isArray(files)) {
    return [];
  }

  return files
    .flat()
    .map((file) =>
      file && typeof file === "object" && "file_path" in file
        ? (file as { file_path?: unknown }).file_path
        : null
    )
    .filter((filePath): filePath is string => typeof filePath === "string");
};

type UploadPageProps = {
  communityEnabled: boolean;
  presentationGenerationMode: PresentationGenerationMode;
};

const UploadPage = ({
  communityEnabled,
  presentationGenerationMode,
}: UploadPageProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useDispatch();
  const llmConfig = useSelector((state: RootState) => state.userConfig.llm_config);

  const { billing } = useBilling();
  const [modeDialogOpen, setModeDialogOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [communityReference, setCommunityReference] =
    useState<CommunityPresentation | null>(null);
  const [templateReferenceIds, setTemplateReferenceIds] = useState<string[]>([]);
  const visualData = useBrandVisualData();
  const visualEnabled = visualData.loaded && visualData.enabled;
  const [visualChoice, setVisualChoice] = useState<VisualChoice>(defaultVisualChoice(false));
  const visualTouched = useRef(false);
  const [generationMode, setGenerationMode] = useState<GenerationMode>(() =>
    getInitialGenerationMode(presentationGenerationMode),
  );
  const visualRoute = useMemo(
    () =>
      resolveVisualRoute({
        choice: visualChoice,
        standardAvailable: isGenerationModeAvailable(presentationGenerationMode, "standard"),
        smartAvailable: isGenerationModeAvailable(presentationGenerationMode, "smart"),
        smartAllowedByPlan: smartAllowedByPlan(billing),
        styleTemplateId:
          visualChoice.kind === "style"
            ? visualData.styles.find((style) => style.id === visualChoice.styleId)?.template_id
            : null,
      }),
    [visualChoice, presentationGenerationMode, billing, visualData.styles],
  );
  const brandStyleId = visualEnabled ? visualRoute.brandStyleId ?? null : null;
  const visualBlock = visualEnabled
    ? visualBlockReason(visualChoice, Boolean(visualData.kit))
    : undefined;

  // Com o kit salvo, "meu visual" já vem marcado, até o usuário escolher outra coisa.
  useEffect(() => {
    if (!visualEnabled || visualTouched.current) return;
    setVisualChoice(defaultVisualChoice(Boolean(visualData.kit)));
  }, [visualEnabled, visualData.kit]);

  // O modo interno acompanha o visual escolhido; o usuário não o vê.
  useEffect(() => {
    if (visualEnabled) setGenerationMode(visualRoute.generationMode);
  }, [visualEnabled, visualRoute.generationMode]);

  const handleVisualChange = (choice: VisualChoice) => {
    visualTouched.current = true;
    setVisualChoice(choice);
  };

  const [config, setConfig] = useState<PresentationConfig>({
    slides: null,
    language: LanguageType.Portuguese,
    prompt: "",
    tone: ToneType.Default,
    verbosity: VerbosityType.Standard,
    instructions: "",
    includeTableOfContents: false,
    includeTitleSlide: false,
    webSearch: false,
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedPrompt = params.get("prompt")?.trim();
    const requestedCommunityId = Number(params.get("communityId"));
    let active = true;

    const requestedMode = params.get("mode");
    if (
      (requestedMode === "standard" || requestedMode === "smart") &&
      isGenerationModeAvailable(presentationGenerationMode, requestedMode)
    ) {
      setGenerationMode(requestedMode);
      if (requestedMode === "smart") {
        visualTouched.current = true;
        setVisualChoice({ kind: "company" });
      }
    } else {
      setGenerationMode(getInitialGenerationMode(presentationGenerationMode));
    }
    if (requestedPrompt) {
      setConfig((current) => ({ ...current, prompt: requestedPrompt }));
    }
    if (
      communityEnabled &&
      isGenerationModeAvailable(presentationGenerationMode, "smart") &&
      Number.isSafeInteger(requestedCommunityId) &&
      requestedCommunityId > 0
    ) {
      CommunityPresentationApi.getById(requestedCommunityId)
        .then((presentation) => {
          if (!active) return;
          setCommunityReference(presentation);
          trackEvent(MixpanelEvent.Smart_Mode_Reference_Selected, {
            pathname,
            reference_id: presentation.id,
            source: "url_parameter",
          });
        })
        .catch((loadError) => {
          if (!active) return;
          notify.error(
            "Não foi possível selecionar o design da comunidade",
            loadError instanceof Error ? loadError.message : undefined
          );
        });
    }

    return () => {
      active = false;
    };
  }, [communityEnabled, pathname, presentationGenerationMode]);

  useEffect(() => {
    if (llmConfig?.WEB_GROUNDING !== undefined) {
      setConfig((current) => ({
        ...current,
        webSearch: !!llmConfig.WEB_GROUNDING,
      }));
    }
  }, [llmConfig?.WEB_GROUNDING]);

  const [loadingState, setLoadingState] = useState<LoadingState>({
    isLoading: false,
    message: "",
    duration: 4,
    showProgress: false,
    extra_info: "",
  });

  const getUploadSnapshotProps = () => {
    const trimmedPrompt = config.prompt.trim();
    const trimmedInstructions = (config.instructions || "").trim();
    const attachmentCategories = Array.from(new Set(files.map(getFileCategory))).sort();
    const imageGenerationEnabled = !llmConfig?.DISABLE_IMAGE_GENERATION;
    const parsedSlides = parseLimitedSlideCount(config.slides);

    return {
      pathname,
      generation_path: files.length > 0 ? "documents" : "prompt_only",
      slides_selected: parsedSlides,
      slides_mode: config.slides ? "selected" : "auto",
      language: config.language || "",
      tone: config.tone,
      verbosity: config.verbosity,
      include_table_of_contents: !!config.includeTableOfContents,
      include_title_slide: !!config.includeTitleSlide,
      web_search: !!config.webSearch,
      generation_mode: generationMode,
      community_reference_id: communityReference?.id ?? null,
      has_prompt: Boolean(trimmedPrompt),
      prompt_char_count: trimmedPrompt.length,
      prompt_word_count: trimmedPrompt ? trimmedPrompt.split(/\s+/).filter(Boolean).length : 0,
      has_instructions: Boolean(trimmedInstructions),
      instructions_char_count: trimmedInstructions.length,
      has_attachments: files.length > 0,
      attachments_count: files.length,
      attachment_categories: attachmentCategories.join(","),
      text_provider: llmConfig?.LLM || "",
      text_model: getSelectedTextModel(llmConfig),
      image_generation_enabled: imageGenerationEnabled,
      image_provider: imageGenerationEnabled ? (llmConfig?.IMAGE_PROVIDER || "") : "disabled",
      image_quality: imageGenerationEnabled ? getSelectedImageQuality(llmConfig) : "",
    };
  };

  const trackUploadValidationFailure = (reason: string) => {
    trackEvent(MixpanelEvent.Upload_Configuration_Invalid, {
      ...getUploadSnapshotProps(),
      reason,
    });
  };

  const handleConfigChange = (key: keyof PresentationConfig, value: unknown) => {
    const nextValue =
      key === "slides" && typeof value === "string"
        ? clampSlideCountValue(value)
        : value;
    setConfig((prev) => ({ ...prev, [key]: nextValue } as PresentationConfig));
  };

  const handleGenerationModeChange = (mode: GenerationMode) => {
    if (!isGenerationModeAvailable(presentationGenerationMode, mode)) return;
    if (mode === generationMode) return;
    const previousMode = generationMode;
    setGenerationMode(mode);
    if (mode === "smart") {
      trackEvent(MixpanelEvent.Smart_Mode_Selected, {
        pathname,
        source: "upload_mode_selector",
        previous_generation_mode: previousMode,
      });
    }
  };

  const getGenerationDestination = (presentationId: string) => {
    if (generationMode === "smart") {
      return `/presentation?id=${presentationId}&stream=true&type=smart`;
    }

    const params = new URLSearchParams({ id: presentationId });
    return appendTemplateParam(
      `/outline?${params.toString()}`,
      visualEnabled ? visualRoute.templateId : undefined,
    );
  };

  const handleCommunityReferenceChange = (
    presentation: CommunityPresentation | null,
    source: "community_picker" | "prompt_reference"
  ) => {
    const previousReferenceId = communityReference?.id ?? null;
    setCommunityReference(presentation);
    if (presentation) {
      trackEvent(MixpanelEvent.Smart_Mode_Reference_Selected, {
        pathname,
        reference_id: presentation.id,
        previous_reference_id: previousReferenceId,
        source,
      });
      return;
    }
    if (previousReferenceId !== null) {
      trackEvent(MixpanelEvent.Smart_Mode_Reference_Removed, {
        pathname,
        reference_id: previousReferenceId,
        source,
      });
    }
  };

  const ensureStockImageProviderReady = async (): Promise<boolean> => {
    if (llmConfig?.DISABLE_IMAGE_GENERATION) {
      return true;
    }

    const selectedProvider = (llmConfig?.IMAGE_PROVIDER || "").toLowerCase();
    if (!STOCK_IMAGE_PROVIDERS.has(selectedProvider)) {
      return true;
    }

    try {
      const providerApiKey =
        selectedProvider === "pexels"
          ? llmConfig?.PEXELS_API_KEY
          : llmConfig?.PIXABAY_API_KEY;
      await ImagesApi.searchStockImages("business", 1, {
        provider: selectedProvider,
        apiKey: providerApiKey,
        strictApiKey: true,
      });
      return true;
    } catch (error: any) {
      notify.error(
        "Provedor de imagens indisponível",
        error?.message ||
        `Não foi possível acessar ${selectedProvider} agora. Verifique sua chave de API e as configurações e tente novamente.`
      );
      return false;
    }
  };

  /**
   * Validates the current configuration and files
   * @returns boolean indicating if the configuration is valid
   */
  const validateConfiguration = (): boolean => {
    if (visualBlock) {
      trackUploadValidationFailure("visual_missing");
      notify.warning("Escolha o visual", visualBlock);
      return false;
    }
    if (!config.language) {
      trackUploadValidationFailure("language_missing");
      notify.warning("Idioma obrigatório", "Selecione um idioma.");
      return false;
    }

    if (files.length > 0 && config.language === LanguageType.Auto) {
      trackUploadValidationFailure("language_auto_with_documents");
      notify.warning("Idioma obrigatório", "Escolha um idioma antes de processar os documentos enviados.");
      return false;
    }

    if (
      !config.prompt.trim() &&
      files.length === 0 &&
      !(communityEnabled && generationMode === "smart" && communityReference) &&
      !(generationMode === "smart" && templateReferenceIds.length > 0)
    ) {
      trackUploadValidationFailure("prompt_or_document_missing");
      notify.warning(
        "Entrada obrigatória",
        communityEnabled || generationMode === "smart"
          ? "Informe um prompt, envie um documento ou selecione uma referência de design."
          : "Informe um prompt ou envie um documento."
      );
      return false;
    }
    return true;
  };

  /**
   * Handles the presentation generation process
   */
  const handleGeneratePresentation = async () => {
    if (!validateConfiguration()) return;
    const snapshot = getUploadSnapshotProps();
    trackEvent(MixpanelEvent.Upload_Generation_Started, snapshot);
    if (generationMode === "smart") {
      trackEvent(MixpanelEvent.Smart_Mode_Generation_Started, {
        ...snapshot,
        source: "upload",
      });
    }

    try {
      const isStockProviderReady =
        generationMode === "smart" || (await ensureStockImageProviderReady());
      if (!isStockProviderReady) {
        trackUploadValidationFailure("stock_image_provider_unreachable");
        return;
      }

      const hasUploadedAssets = files.length > 0;

      if (hasUploadedAssets) {
        await handleDocumentProcessing();
      } else {
        await handleDirectPresentationGeneration();
      }
    } catch (error) {
      handleGenerationError(error);
    }
  };

  /**
   * Handles document processing
   */
  const handleDocumentProcessing = async () => {
    setLoadingState({
      isLoading: true,
      message: "Processando documentos...",
      showProgress: true,
      duration: 90,
      extra_info: files.length > 0 ? "Documentos grandes podem levar alguns minutos." : "",
    });

    let documents = [];

    if (files.length > 0) {
      const uploadResponse = await PresentationGenerationApi.uploadDoc(files);
      documents = uploadResponse;
    }

    const selectedLanguage = config?.language ?? "";

    const promises: Promise<any>[] = [];

    if (documents.length > 0) {
      promises.push(
        PresentationGenerationApi.decomposeDocuments(
          documents,
          selectedLanguage
        )
      );
    }
    const responses = await Promise.all(promises);
    const documentPaths = getDocumentPaths(responses);

    setLoadingState({
      isLoading: true,
      message:
        generationMode === "smart"
          ? "Iniciando apresentação Inteligente..."
          : "Gerando a estrutura da apresentação...",
      showProgress: true,
      duration: 40,
      extra_info: "",
    });

    const createResponse = await PresentationGenerationApi.createPresentation({
      content: config?.prompt ?? "",
      version: "v2-standard",
      n_slides: parseLimitedSlideCount(config?.slides),
      file_paths: documentPaths,
      language: selectedLanguage,
      tone: config?.tone,
      verbosity: config?.verbosity,
      instructions: config?.instructions || null,
      include_table_of_contents: !!config?.includeTableOfContents,
      include_title_slide: !!config?.includeTitleSlide,
      web_search: !!config?.webSearch,
      generation_mode: generationMode,
      community_design_ids:
        communityEnabled && generationMode === "smart" && communityReference
          ? [communityReference.id]
          : undefined,
      reference_template_ids: buildReferenceTemplateIds(
        generationMode,
        templateReferenceIds,
      ),
      brand_style_id: buildBrandStyleId(brandStyleId),
      use_brand_kit: visualEnabled ? visualRoute.useBrandKit : undefined,
    });

    dispatch(setPptGenUploadState({
      config,
      files: responses,
    }));
    dispatch(clearOutlines());
    dispatch(setPresentationId(createResponse.id));
    trackEvent(MixpanelEvent.Upload_Documents_Processed, {
      ...getUploadSnapshotProps(),
      uploaded_documents_count: documents.length,
      decompose_job_count: responses.length,
      extracted_document_count: documentPaths.length,
      destination:
        generationMode === "smart" ? "/presentation" : "/outline",
    });
    trackEvent(MixpanelEvent.Upload_Outline_Generation_Requested, {
      ...getUploadSnapshotProps(),
      presentation_id: createResponse.id,
      uploaded_documents_count: documents.length,
      extracted_document_count: documentPaths.length,
      destination:
        generationMode === "smart" ? "/presentation" : "/outline",
    });
    const destination = getGenerationDestination(createResponse.id);
    trackEvent(MixpanelEvent.Navigation, { from: pathname, to: destination });
    router.push(destination);
  };

  /**
   * Handles direct presentation generation without documents
   */
  const handleDirectPresentationGeneration = async () => {
    setLoadingState({
      isLoading: true,
      message:
        generationMode === "smart"
          ? "Iniciando apresentação Inteligente..."
          : "Preparando a geração da estrutura...",
      showProgress: true,
      duration: 30,
    });

    const selectedLanguage = config?.language ?? "";

    // Standard mode continues to outline review; Smart mode streams the deck directly.
    const createResponse = await PresentationGenerationApi.createPresentation({
      content: config?.prompt ?? "",

      n_slides: parseLimitedSlideCount(config?.slides),
      file_paths: [],
      language: selectedLanguage,
      tone: config?.tone,
      verbosity: config?.verbosity,
      instructions: config?.instructions || null,
      include_table_of_contents: !!config?.includeTableOfContents,
      include_title_slide: !!config?.includeTitleSlide,
      web_search: !!config?.webSearch,
      generation_mode: generationMode,
      community_design_ids:
        communityEnabled && generationMode === "smart" && communityReference
          ? [communityReference.id]
          : undefined,
      reference_template_ids: buildReferenceTemplateIds(
        generationMode,
        templateReferenceIds,
      ),
      brand_style_id: buildBrandStyleId(brandStyleId),
      use_brand_kit: visualEnabled ? visualRoute.useBrandKit : undefined,
    });

    dispatch(setPptGenUploadState({
      config,
      files: [],
    }));
    dispatch(clearOutlines());
    dispatch(setPresentationId(createResponse.id));
    trackEvent(MixpanelEvent.Upload_Outline_Generation_Requested, {
      ...getUploadSnapshotProps(),
      presentation_id: createResponse.id,
      destination:
        generationMode === "smart" ? "/presentation" : "/outline",
    });
    const destination = getGenerationDestination(createResponse.id);
    trackEvent(MixpanelEvent.Navigation, { from: pathname, to: destination });
    router.push(destination);
  };

  /**
   * Handles errors during presentation generation
   */
  const handleGenerationError = (error: any) => {
    console.error("Error in upload page", error);
    if (generationMode === "smart") {
      trackEvent(MixpanelEvent.Smart_Mode_Generation_Failed, {
        ...getUploadSnapshotProps(),
        stage: "presentation_setup",
        error_message: sanitizeAnalyticsError(error, "Generation setup failed"),
      });
    }
    setLoadingState({
      isLoading: false,
      message: "",
      duration: 0,
      showProgress: false,
    });
    notify.error(
      "Falha na geração",
      error.message || "Algo deu errado ao iniciar sua apresentação."
    );
  };

  return (
    <Wrapper className="w-full pb-10">
      <GenerateUserGuide mode={generationMode} communityEnabled={communityEnabled} />
      <OverlayLoader
        show={loadingState.isLoading}
        text={loadingState.message}
        showProgress={loadingState.showProgress}
        duration={loadingState.duration}
        extra_info={loadingState.extra_info}
      />
      {!visualEnabled && <GenerationModeDialog
        open={modeDialogOpen}
        onOpenChange={setModeDialogOpen}
        onSelect={handleGenerationModeChange}
        availableMode={presentationGenerationMode}
      />}
      <div className="mx-auto max-w-[742px] space-y-[14px] px-4">
        <div data-generate-guide="prompt" className="motion-enter motion-delay-1">
        <PromptInput
          value={config.prompt}
          variant={generationMode}
          references={
            communityEnabled && generationMode === "smart" && communityReference
              ? [{ id: String(communityReference.id), label: communityReference.title || "Design da comunidade" }]
              : []
          }
          onRemoveReference={() =>
            handleCommunityReferenceChange(null, "prompt_reference")
          }
          onChange={(value) => handleConfigChange("prompt", value)}
          onSubmit={handleGeneratePresentation}
          hasAttachments={files.length > 0}
          footer={
            <SupportingDoc
              files={files}
              onFilesChange={setFiles}
              onSubmit={handleGeneratePresentation}
              disabled={loadingState.isLoading}
              submitDisabledReason={
                getGenerationBlockReason(billing, generationMode) ??
                visualBlock ??
                (!config.prompt?.trim() && files.length === 0 ? "Descreva o tema ou anexe um documento para gerar" : undefined)
              }
            />
          }
        />
        </div>
        <div data-generate-guide="setup" className="motion-enter motion-delay-2 flex min-h-[62px] w-full flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          {!visualEnabled ? (
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setModeDialogOpen(true)} className="inline-flex items-center gap-1.5 self-start font-syne text-[13px] leading-[18px] text-[#4C4C4C] hover:text-[#0078D4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]">
              <Image src="/generate/mode-info.svg" alt="" width={16} height={16} />
              Modo de apresentação
              <Image src="/generate/mode-arrow.svg" alt="" width={14} height={14} />
            </button>
            <div role="group" aria-label="Modo de apresentação" data-selection={generationMode === "standard" ? "1" : "0"} className="motion-segments inline-flex h-9 w-[188px] items-center rounded-xl border border-[#EDEEEF] bg-white p-1 font-manrope text-[13px] font-medium text-[#191919] [--motion-segment-inset:4px]">
              <span aria-hidden="true" className="motion-segment-indicator rounded-lg bg-[#E5F1FB]" />
              {(["smart", "standard"] as const).map((mode) => (
                <button key={mode} type="button" aria-pressed={generationMode === mode} disabled={!isGenerationModeAvailable(presentationGenerationMode, mode)} onClick={() => handleGenerationModeChange(mode)} className={`h-7 flex-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] disabled:cursor-not-allowed disabled:opacity-40 ${generationMode === mode ? "font-semibold text-[#0064B0]" : "hover:bg-[#FAFBFC]"}`}>
                  {mode === "smart" ? "Inteligente" : "Padrão"}
                </button>
              ))}
            </div>
            <p aria-live="polite" className="max-w-[280px] font-manrope text-xs leading-[16px] text-[#6B6B6B]">
              {generationMode === "smart" ? "A IA cria o layout de cada slide a partir do seu conteúdo." : "Seu conteúdo é aplicado no template que você escolher."}
            </p>
          </div>
          ) : <div />}
          <ConfigurationSelects
            compact
            config={config}
            onConfigChange={handleConfigChange}
          />
        </div>

      </div>

      {visualEnabled && (
        <div className="mt-10 px-4 sm:px-6 lg:px-[81px]">
          <PresentationVisualPicker
            choice={visualChoice}
            onChange={handleVisualChange}
            data={visualData}
          />
        </div>
      )}

      {generationMode === "smart" && (
        <div className="mt-10 px-4 sm:px-6 lg:px-[81px]">
          <TemplateReferencePicker
            selectedIds={templateReferenceIds}
            maxReached={
              templateReferenceIds.length + (communityReference ? 1 : 0) >=
              MAX_DESIGN_REFERENCES
            }
            onToggle={(templateId) =>
              setTemplateReferenceIds((current) =>
                toggleTemplateReference(
                  current,
                  templateId,
                  communityReference ? 1 : 0,
                ),
              )
            }
          />
        </div>
      )}

      {communityEnabled && generationMode === "smart" && (
        <div data-generate-guide="designs" className="motion-fade motion-delay-3 mt-[92px] px-4 sm:px-6 lg:px-[81px]">
          <CommunityReferencePicker
            selectedId={communityReference?.id ?? null}
            onUsePrompt={(prompt) => handleConfigChange("prompt", prompt)}
            onSelect={(presentation) =>
              handleCommunityReferenceChange(presentation, "community_picker")
            }
          />
        </div>
      )}
    </Wrapper>
  );
};

export default UploadPage;
