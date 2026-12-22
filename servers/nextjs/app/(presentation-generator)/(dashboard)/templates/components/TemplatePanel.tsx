"use client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CirclePlus } from "lucide-react";
import { toast } from "sonner";
import CreateCustomTemplate from "./CreateCustomTemplate";
import Link from "next/link";
import { trackEvent, MixpanelEvent } from "@/utils/mixpanel";
import { ensureTailwindBrowserScript } from "@/lib/tailwind-browser";
import { useTemplateSummaries, TemplateTab } from "../../../hooks/useTemplateSummaries";
import {
  ProcessingTemplateListCard,
  TemplateListLoadingState,
  TemplateListEmptyState,
} from "../../../components/TemplateListUi";
import {
  compareTemplateLibraryItems,
  TemplateLibraryCard,
  TemplateLibraryControls,
  type TemplateLibrarySort,
} from "./TemplateLibraryUi";
import { templateLibrarySubtitle } from "../utils/templateLibraryCopy";
import { brandFirst } from "../utils/templateCardInfo";

const LayoutPreview = () => {
  const [tab, setTab] = useState<TemplateTab>("default");
  const router = useRouter();
  const {
    defaultTemplates,
    customTemplates,
    processingTemplateTasks,
    retryTemplateTask,
    loading,
    error,
  } = useTemplateSummaries({ includeProcessingTemplateTasks: true });
  const [retryingTaskId, setRetryingTaskId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TemplateLibrarySort>("name-asc");

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get("tab");
    if (requestedTab === "custom" || requestedTab === "default") {
      setTab(requestedTab);
    }

    trackEvent(MixpanelEvent.Templates_Page_Viewed);
    ensureTailwindBrowserScript();
  }, []);

  const handleOpenTemplate = useCallback(
    (templateId: string, templateName: string, isDefault: boolean) => {
      trackEvent(
        isDefault
          ? MixpanelEvent.Templates_Inbuilt_Opened
          : MixpanelEvent.Templates_Custom_Opened,
        {
          template_id: templateId,
          template_name: templateName,
        }
      );
      router.push(`/template-preview?templateV2Id=${templateId}`);
    },
    [router]
  );

  const handleTabChange = useCallback((nextTab: TemplateTab) => {
    trackEvent(MixpanelEvent.Templates_Tab_Switched, { tab: nextTab });
    setTab(nextTab);
  }, []);

  const handleRetryTemplate = useCallback(
    async (taskId: string) => {
      setRetryingTaskId(taskId);
      try {
        await retryTemplateTask(taskId);
        toast.success("Geração do template reiniciada");
      } catch (error) {
        toast.error("Não foi possível tentar gerar o template novamente", {
          description:
            error instanceof Error ? error.message : "Ocorreu um erro inesperado",
        });
      } finally {
        setRetryingTaskId(null);
      }
    },
    [retryTemplateTask]
  );

  const activeTemplates = tab === "default" ? defaultTemplates : customTemplates;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleTemplates = useMemo(
    () => {
      const sorted = activeTemplates
        .filter((template) => [template.name, template.description]
          .some((value) => value?.toLowerCase().includes(normalizedQuery)))
        .sort((left, right) => compareTemplateLibraryItems(left, right, sort));
      return tab === "default" ? brandFirst(sorted) : sorted;
    },
    [activeTemplates, normalizedQuery, sort, tab],
  );
  const visibleTasks = useMemo(
    () => processingTemplateTasks
      .filter((task) => [task.data?.name || "Novo template", task.message]
        .some((value) => value?.toLowerCase().includes(normalizedQuery)))
      .sort((left, right) => compareTemplateLibraryItems(
        { name: left.data?.name, created_at: left.created_at },
        { name: right.data?.name, created_at: right.created_at },
        sort,
      )),
    [processingTemplateTasks, normalizedQuery, sort],
  );

  return (
    <div className="relative min-h-screen min-w-0 font-syne">
      <div className="sticky top-0 right-0 z-50 border-b border-[#EDEEEF] bg-white/80 px-4 py-5 backdrop-blur sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 data-testid="templates-title" className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0E1116]">
              Templates
            </h1>
            <p className="mt-1 font-manrope text-sm text-[#667085]">
              {templateLibrarySubtitle(tab, activeTemplates.length)}
            </p>
          </div>
          <Link
            href="/custom-template"
            data-testid="new-template-cta"
            onClick={() => trackEvent(MixpanelEvent.Templates_New_Template_Clicked)}
            className="motion-press inline-flex h-10 shrink-0 items-center gap-2 rounded-[8px] bg-[#0078D4] px-4 font-manrope text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(0,120,212,0.45)] transition-colors hover:bg-[#0064B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]/40 focus-visible:ring-offset-2"
            aria-label="Criar novo template"
          >
            <CirclePlus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
            <span className="hidden sm:inline">Novo template</span>
            <span className="sm:hidden">Novo</span>
          </Link>
        </div>
      </div>

      <section aria-label="Biblioteca de templates" className="motion-fade mx-auto flex min-w-0 flex-col gap-5 px-4 pb-8 pt-5 sm:px-6">
        <TemplateLibraryControls tab={tab} onTabChange={handleTabChange} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />

        <div aria-live="polite" aria-busy={loading}>
          {loading ? (
            <TemplateListLoadingState />
          ) : error ? (
            <TemplateListEmptyState message={`Não foi possível carregar os templates: ${error}`} />
          ) : tab === "custom" ? (
            <>
              <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-4">
                <CreateCustomTemplate libraryPage />
                {visibleTasks.map((task) => (
                  <ProcessingTemplateListCard
                    key={task.id}
                    task={task}
                    retrying={retryingTaskId === task.id}
                    onRetry={() => void handleRetryTemplate(task.id)}
                  />
                ))}
                {visibleTemplates.map((template) => (
                  <TemplateLibraryCard
                    key={template.id}
                    template={template}
                    onOpen={() => handleOpenTemplate(template.id, template.name, false)}
                  />
                ))}
              </div>
              {normalizedQuery && visibleTemplates.length === 0 && visibleTasks.length === 0 && <TemplateListEmptyState message="Nenhum template corresponde à sua busca." />}
            </>
          ) : visibleTemplates.length === 0 ? (
            <TemplateListEmptyState message={normalizedQuery ? "Nenhum template corresponde à sua busca." : "Nenhum template integrado disponível."} />
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
              {visibleTemplates.map((template) => (
                <TemplateLibraryCard
                  key={template.id}
                  template={template}
                  onOpen={() => handleOpenTemplate(template.id, template.name, true)}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default LayoutPreview;
