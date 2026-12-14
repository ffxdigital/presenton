"use client";

import { dashboardSubtitle, filterPresentationsByQuery } from "../utils/presentationMeta";
import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";

import {
  DashboardApi,
  type PresentationResponse,
} from "@/app/(presentation-generator)/services/api/dashboard";
import { PresentationGrid } from "@/app/(presentation-generator)/(dashboard)/dashboard/components/PresentationGrid";
import { LegacyPresentationsTable } from "@/app/(presentation-generator)/(dashboard)/dashboard/components/LegacyPresentationsTable";
import { PresentationGenerationApi } from "@/app/(presentation-generator)/services/api/presentation-generation";
import Link from "next/link";
import Image from "next/image";
import { FilePlus2, Loader2, Plus, Search } from "lucide-react";
import { trackEvent, MixpanelEvent } from "@/utils/mixpanel";
import { usePathname, useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { notify } from "@/components/ui/sonner";
import { sanitizeAnalyticsError } from "@/utils/analytics";
import { IMAGE_PROVIDERS, LLM_PROVIDERS } from "@/utils/providerConstants";
import { BlankPresentationDialog } from "./BlankPresentationDialog";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const APP_UPDATE_URL = "https://presenton.ai/download";

const dashboardHeaderPill =
  "inline-flex shrink-0 items-center justify-center rounded-full text-[#191919] transition-colors hover:bg-[#F8F8FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] focus-visible:ring-offset-2";

const dashboardHeaderAsset = (name: string) => `/dashboard-header/${name}`;
const dashboardBodyAsset = (name: string) => `/dashboard-body/${name}`;

const DashboardHeaderDivider = () => (
  <span className="relative h-5 w-px shrink-0" aria-hidden="true">
    <Image
      src={dashboardHeaderAsset("divider.svg")}
      alt=""
      width={20}
      height={1}
      className="absolute left-1/2 top-1/2 h-px w-5 max-w-none -translate-x-1/2 -translate-y-1/2 rotate-90"
    />
  </span>
);

const GridViewIcon = () => (
  <Image
    src={dashboardBodyAsset("grid.svg")}
    alt=""
    width={16}
    height={16}
    className="h-4 w-4 shrink-0"
    aria-hidden="true"
  />
);

const ListViewIcon = () => (
  <Image
    src={dashboardBodyAsset("list.svg")}
    alt=""
    width={16}
    height={16}
    className="h-4 w-4 shrink-0"
    aria-hidden="true"
  />
);

const sortPresentationsNewestFirst = (presentations: PresentationResponse[]) =>
  [...presentations].sort((a, b) => {
    
    const createdAtA = Date.parse(a.created_at);
    const createdAtB = Date.parse(b.created_at);

    return (
      (Number.isNaN(createdAtB) ? 0 : createdAtB) -
      (Number.isNaN(createdAtA) ? 0 : createdAtA)
    );
  });

function DashboardHeader({ count }: { count: number | null }) {
  const pathname = usePathname();
  const isAdmin = useIsAdmin();
  const llmConfig = useSelector(
    (state: RootState) => state.userConfig.llm_config,
  );
  const [isElectronApp, setIsElectronApp] = useState(false);

  const textProvider = LLM_PROVIDERS[llmConfig.LLM || "openai"];
  const imageProvider = llmConfig.DISABLE_IMAGE_GENERATION
    ? undefined
    : IMAGE_PROVIDERS[llmConfig.IMAGE_PROVIDER || ""];
  const configuredProviders = [textProvider, imageProvider].filter(
    (provider): provider is NonNullable<typeof provider> =>
      Boolean(provider?.icon),
  );

  useEffect(() => {
    setIsElectronApp(Boolean(window.electron));

    let isMounted = true;

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <header className="sticky top-0 z-50 ml-7 mr-[9px] flex min-h-[88px] items-center justify-between gap-4 border-b border-[#EDEEEF] bg-white px-1 py-5 max-lg:flex-col max-lg:items-start">
      <div className="flex w-[504.392px] max-w-full shrink-0 items-center gap-3.5 max-xl:w-auto">
        <div>
          <h1 data-testid="dashboard-title" className="whitespace-nowrap font-syne text-2xl font-semibold tracking-[-0.6px] text-[#101828]">
            Painel
          </h1>
          <p className="mt-1 font-manrope text-sm text-[#667085]">{dashboardSubtitle(count)}</p>
        </div>
      </div>

      <div className="flex max-w-full items-center gap-3 max-lg:w-full max-lg:flex-wrap">
      {isAdmin || isElectronApp ? (
      <div className="max-w-full overflow-x-auto hide-scrollbar lg:overflow-visible">
        <div className="flex h-[42.24px] w-max max-w-none items-center gap-3 rounded-full pl-3">
          {isAdmin ? (
          <div className="flex h-[42.24px] items-center gap-[18px] rounded-[32px] border border-[#EDEEEF] bg-white px-3 py-1">
            <Link
              href="/settings"
              className={`${dashboardHeaderPill} h-[26.1px] gap-1.5 p-1.5`}
              onClick={() =>
                trackEvent(MixpanelEvent.Navigation, {
                  from: pathname,
                  to: "/settings",
                  source: "dashboard_header_settings",
                })
              }
            >
              <span
                className="flex h-[34.1px] shrink-0 items-center"
                title={configuredProviders
                  .map((provider) => provider.label)
                  .join(" + ")}
              >
                {configuredProviders.map((provider, index) => (
                  <span
                    key={`${provider.value}-${index}`}
                    className={`relative h-[22px] w-[22px] shrink-0 overflow-hidden rounded-full border-[1.238px] border-[#EDEEEF] bg-white ${
                      index > 0 ? "-ml-[4.4px]" : "z-10"
                    }`}
                  >
                    <Image
                      src={provider.icon!}
                      alt=""
                      aria-hidden="true"
                      width={224}
                      height={224}
                      className="h-full w-full rounded-full object-cover"
                    />
                  </span>
                ))}
              </span>
              <span className="font-syne text-sm font-medium leading-[17.6px] tracking-[0.56px]">
                Configurações
              </span>
            </Link>

          </div>
          ) : null}

          {isElectronApp && (
            <Link
              href={APP_UPDATE_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="Atualizar a Rainha do PPT"
              title="Atualizar a Rainha do PPT"
              className="relative flex h-[42.24px] w-[42.24px] shrink-0 items-center justify-center rounded-full border-[1.32px] border-[#D6EDFE] bg-[#FAFDFF] transition-colors hover:bg-[#F0F8FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] focus-visible:ring-offset-2"
              onClick={() =>
                trackEvent(MixpanelEvent.Navigation, {
                  from: pathname,
                  to: APP_UPDATE_URL,
                  source: "dashboard_header_update_app",
                  app_version: window.env?.APP_VERSION,
                })
              }
            >
              <Image
                src={dashboardHeaderAsset("update-arrow.svg")}
                alt=""
                aria-hidden="true"
                width={16}
                height={16}
                className="h-4 w-4 -rotate-90"
              />
              <Image
                src={dashboardHeaderAsset("update-badge.svg")}
                alt=""
                aria-hidden="true"
                width={14}
                height={14}
                className="absolute left-[26.44px] top-[-2.32px] h-[13.2px] w-[13.2px]"
              />
            </Link>
          )}
        </div>
      </div>
      ) : null}
      <Link
        href="/upload"
        prefetch={false}
        data-testid="dashboard-new-presentation"
        className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0078D4] px-5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(0,120,212,0.28)] transition-colors hover:bg-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] focus-visible:ring-offset-2"
      >
        <Plus aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
        Nova apresentação
      </Link>
      </div>
    </header>
  );
}

const DashboardPage: React.FC = () => {
  const pathname = usePathname();
  const router = useRouter();
  const [presentations, setPresentations] = useState<PresentationResponse[]>(
    [],
  );
  const [legacyPresentations, setLegacyPresentations] = useState<
    PresentationResponse[]
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreatingBlankPresentation, setIsCreatingBlankPresentation] =
    useState(false);
  const [isBlankPresentationDialogOpen, setIsBlankPresentationDialogOpen] =
    useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deckViewMode, setDeckViewMode] = useState<"grid" | "list">("grid");
  const blankPresentationRequestInFlight = useRef(false);

  const sortedPresentations = useMemo(
    () => sortPresentationsNewestFirst(presentations),
    [presentations],
  );
  const normalizedSearch = searchQuery.trim();
  const filteredPresentations = useMemo(
    () => filterPresentationsByQuery(sortedPresentations, normalizedSearch),
    [sortedPresentations, normalizedSearch],
  );

  const sortedLegacyPresentations = useMemo(
    () => sortPresentationsNewestFirst(legacyPresentations),
    [legacyPresentations],
  );

  const fetchPresentations = useCallback(async () => {
    let fetchedCount = 0;
    let hasError = false;
    try {
      setIsLoading(true);
      setError(null);
      const [supported, legacy] = await Promise.all([
        DashboardApi.getPresentations("v2-standard"),
        DashboardApi.getPresentations("v1-standard", { includeSlides: false }),
      ]);
      fetchedCount = supported.length + legacy.length;
      setPresentations(supported);
      setLegacyPresentations(legacy);
    } catch {
      hasError = true;
      setError(null);
      setPresentations([]);
      setLegacyPresentations([]);
    } finally {
      trackEvent(MixpanelEvent.Dashboard_Page_Viewed, {
        pathname,
        presentation_count: fetchedCount,
        load_failed: hasError,
      });
      setIsLoading(false);
    }
  }, [pathname]);

  useEffect(() => {
    void fetchPresentations();
  }, [fetchPresentations]);

  const createBlankPresentation = useCallback(async (templateId?: string) => {
    if (blankPresentationRequestInFlight.current) return;

    blankPresentationRequestInFlight.current = true;
    setIsCreatingBlankPresentation(true);
    trackEvent(MixpanelEvent.Dashboard_New_Presentation_Clicked, {
      pathname,
      source: "dashboard_blank_presentation_card",
      template_id: templateId,
      creation_type: templateId ? "with_template" : "without_template",
    });

    try {
      const presentation =
        await PresentationGenerationApi.createBlankPresentation(templateId);
      trackEvent(MixpanelEvent.Dashboard_Blank_Presentation_Created, {
        pathname,
        presentation_id: presentation.id,
        slide_count: presentation.n_slides,
        template_id: templateId,
      });
      router.push(
        `/presentation?id=${encodeURIComponent(presentation.id)}&type=standard`,
      );
    } catch (creationError) {
      const message =
        creationError instanceof Error
          ? creationError.message
          : "Ocorreu um erro ao criar a apresentação.";
      trackEvent(MixpanelEvent.Dashboard_Blank_Presentation_Create_Failed, {
        pathname,
        error_message: sanitizeAnalyticsError(creationError),
      });
      notify.error("Não foi possível criar a apresentação em branco", message);
    } finally {
      blankPresentationRequestInFlight.current = false;
      setIsCreatingBlankPresentation(false);
    }
  }, [pathname, router]);

  const removePresentation = (presentationId: string) => {
    setPresentations((prev) => prev.filter((p) => p.id !== presentationId));
    setLegacyPresentations((prev) =>
      prev.filter((p) => p.id !== presentationId),
    );
  };

  const removeLegacyPresentations = (presentationIds: string[]) => {
    const deletedIds = new Set(presentationIds);
    setLegacyPresentations((prev) =>
      prev.filter((presentation) => !deletedIds.has(presentation.id)),
    );
  };

  return (
    <div className="relative min-h-screen w-full pb-10">
      {isBlankPresentationDialogOpen && (
        <BlankPresentationDialog
          open
          isCreating={isCreatingBlankPresentation}
          onOpenChange={setIsBlankPresentationDialogOpen}
          onContinueWithoutTemplate={() => void createBlankPresentation()}
          onContinueWithTemplate={(template) =>
            void createBlankPresentation(template.id)
          }
        />
      )}
      <DashboardHeader count={isLoading ? null : presentations?.length ?? 0} />
      <section className="motion-fade relative z-10 mt-6 pl-3 pr-3 sm:pl-6 sm:pr-[9px]">
        <h2 className="sr-only">Apresentações</h2>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <label className="flex h-10 min-w-0 flex-1 basis-full items-center gap-2.5 rounded-lg border border-[#E6E6EB] bg-white px-3 focus-within:ring-2 focus-within:ring-[#0078D4]/30 sm:max-w-[420px] sm:basis-auto">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#808080]" strokeWidth={1.5} />
            <input
              type="search"
              data-testid="dashboard-search"
              aria-label="Buscar apresentações"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") setSearchQuery(""); }}
              placeholder="Buscar apresentações pelo título"
              className="h-full min-w-0 flex-1 bg-transparent font-manrope text-sm text-[#191919] outline-none placeholder:text-[#808080]"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid="blank-presentation-button"
              onClick={() => setIsBlankPresentationDialogOpen(true)}
              disabled={isCreatingBlankPresentation}
              aria-busy={isCreatingBlankPresentation}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#E6E6EB] bg-white px-3 font-manrope text-sm font-medium text-[#191919] transition-colors hover:border-[#B8DAF5] hover:bg-[#F5FAFE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]/30 disabled:opacity-60"
            >
              {isCreatingBlankPresentation ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <FilePlus2 aria-hidden="true" className="h-4 w-4 text-[#0078D4]" />}
              {isCreatingBlankPresentation ? "Criando..." : "Em branco"}
            </button>
            <div className="flex items-center rounded-[4px] border border-[#EDEEEF] p-1">
              <button
                type="button"
                onClick={() => setDeckViewMode("grid")}
                aria-label="Visualização em grade"
                aria-pressed={deckViewMode === "grid"}
                className={`flex items-center rounded px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] ${deckViewMode === "grid" ? "bg-[#F6F6F9]" : "hover:bg-[#FAFBFC]"}`}
              >
                <GridViewIcon />
              </button>
              <button
                type="button"
                onClick={() => setDeckViewMode("list")}
                aria-label="Visualização em lista"
                aria-pressed={deckViewMode === "list"}
                className={`flex items-center rounded px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4] ${deckViewMode === "list" ? "bg-[#F6F6F9]" : "hover:bg-[#FAFBFC]"}`}
              >
                <ListViewIcon />
              </button>
            </div>
          </div>
        </div>
        {normalizedSearch && filteredPresentations.length === 0 && !isLoading ? (
          <p role="status" className="rounded-lg border border-dashed border-[#E6E6EB] px-4 py-10 text-center font-manrope text-sm text-[#667085]">
            Nenhuma apresentação com “{searchQuery.trim()}”.{" "}
            <button type="button" onClick={() => setSearchQuery("")} className="font-semibold text-[#0078D4] hover:underline">Limpar busca</button>
          </p>
        ) : (
        <PresentationGrid
          presentations={filteredPresentations}
          viewMode={deckViewMode}
          isLoading={isLoading}
          error={error}
          onPresentationDeleted={removePresentation}
          onPresentationDuplicated={(presentation) =>
            setPresentations((prev) => [presentation, ...prev])
          }
        />
        )}
      </section>
      {!isLoading && sortedLegacyPresentations.length > 0 && (
        <div className="relative z-10 mt-[46px] px-3 sm:px-6">
          <LegacyPresentationsTable
            presentations={sortedLegacyPresentations}
            onPresentationsDeleted={removeLegacyPresentations}
          />
        </div>
      )}
    </div>
  );
};

export default DashboardPage;
