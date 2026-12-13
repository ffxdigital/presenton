"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef } from "react";
import { ArrowDownUp, Command, Search } from "lucide-react";
import { Card, accentFromKey } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TemplateTabSwitcher,
  TemplateThumbnailPreview,
} from "../../../components/TemplateListUi";
import type { TemplateTab } from "../../../hooks/useTemplateSummaries";
import type { TemplateListItem } from "../../../services/api/template";
import { isBrandTemplate, templateDisplayName, templateLayoutsLabel, templateUseCase } from "../utils/templateCardInfo";

export type TemplateLibrarySort = "name-asc" | "name-desc" | "newest" | "oldest";

const sortOptions: { value: TemplateLibrarySort; label: string }[] = [
  { value: "name-asc", label: "A a Z" },
  { value: "name-desc", label: "Z a A" },
  { value: "newest", label: "Mais recentes primeiro" },
  { value: "oldest", label: "Mais antigos primeiro" },
];

export function compareTemplateLibraryItems(
  left: { name?: string; created_at?: string },
  right: { name?: string; created_at?: string },
  sort: TemplateLibrarySort,
) {
  const byName = (left.name ?? "").localeCompare(right.name ?? "", "en", {
    numeric: true,
    sensitivity: "base",
  });
  if (sort === "name-asc") return byName;
  if (sort === "name-desc") return -byName;
  const leftDate = Date.parse(left.created_at ?? "") || 0;
  const rightDate = Date.parse(right.created_at ?? "") || 0;
  return (sort === "newest" ? rightDate - leftDate : leftDate - rightDate) || byName;
}

export function TemplateLibraryPattern() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute -left-[600px] top-0 h-[1440px] w-[1920px] overflow-hidden">
      <div
        className="h-[1440px] w-[1920px]"
        style={{
          maskImage: "radial-gradient(ellipse 751.588px 1440px at 50% 0%, #000 0%, transparent 95.3125%)",
          maskPosition: "240px 0",
          maskSize: "1440px 1440px",
          maskRepeat: "no-repeat",
        }}
      >
        <img src="/template-library/pattern.svg" alt="" className="block max-w-none" />
      </div>
    </div>
  );
}

export function TemplateLibraryControls({
  tab, onTabChange, query, onQueryChange, sort, onSortChange,
}: {
  tab: TemplateTab;
  onTabChange: (tab: TemplateTab) => void;
  query: string;
  onQueryChange: (query: string) => void;
  sort: TemplateLibrarySort;
  onSortChange: (sort: TemplateLibrarySort) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" &&
        !document.querySelector('[role="dialog"], [role="alertdialog"]')
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-5">
      <TemplateTabSwitcher tab={tab} onTabChange={onTabChange} libraryPage />
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-[17px] gap-y-3 sm:flex-nowrap">
        <label className="flex h-[38px] w-full min-w-0 flex-none items-center gap-2.5 rounded-md border border-[#EDEEEF] bg-[#F9FAFB] px-2.5 focus-within:ring-2 focus-within:ring-[#0078D4]/30 sm:w-[298px]">
          <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#808080]" strokeWidth={1.5} />
          <Input
            ref={searchRef}
            type="search"
            aria-label="Buscar templates"
            aria-keyshortcuts="Meta+K Control+K"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") onQueryChange(""); }}
            placeholder="Buscar por título ou palavra-chave"
            className="h-full min-w-0 rounded-none border-0 bg-transparent p-0 font-syne text-sm font-normal text-[#191919] shadow-none placeholder:text-[#808080] focus-visible:ring-0 sm:text-base"
          />
          <kbd aria-hidden="true" className="hidden shrink-0 items-center gap-px font-syne text-[14.316px] text-[#CCCCCC] sm:flex">
            <Command className="h-[11px] w-[11px]" strokeWidth={1.5} />K
          </kbd>
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Ordenar templates" className="flex h-[38px] shrink-0 items-center gap-1.5 rounded-md font-manrope text-[13px] font-medium tracking-[-0.39px] text-[#191919] outline-none focus-visible:ring-2 focus-visible:ring-[#0078D4]/30">
              {sortOptions.find((option) => option.value === sort)?.label}
              <ArrowDownUp aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="font-manrope">
            <DropdownMenuRadioGroup value={sort} onValueChange={(value) => onSortChange(value as TemplateLibrarySort)}>
              {sortOptions.map((option) => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export function TemplateLibraryCard({ template, onOpen }: {
  template: TemplateListItem;
  onOpen: () => void;
}) {
  const displayName = templateDisplayName(template.name);
  const useCase = templateUseCase(template.description);
  const brand = isBrandTemplate(template);

  return (
    <Card accent={accentFromKey(template.id ?? template.name)} className="motion-card relative min-w-0 overflow-hidden rounded-xl border-0 bg-white font-manrope shadow-none transition-shadow after:pointer-events-none after:absolute after:inset-0 after:rounded-xl after:border after:border-[#EDEEEF] hover:shadow-md hover:after:border-[#B8DAF5]">
      <button type="button" onClick={onOpen} data-testid="template-card" aria-label={`Abrir template ${displayName}`} className="group block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0078D4]">
        <div className="relative aspect-video w-full overflow-hidden bg-[#F8FBFB]">
          <TemplateLibraryPattern />
          <TemplateThumbnailPreview thumbnail={template.thumbnail} templateName={displayName} selectionPage flush />
          {brand && (
            <span data-testid="brand-template-badge" className="absolute left-2 top-2 z-20 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-[#0078D4] shadow-sm">
              Rainha do PPT
            </span>
          )}
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100 group-focus-visible:bg-black/25 group-focus-visible:opacity-100">
            <span className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0078D4] shadow">Ver template</span>
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-1 border-t border-[#EDEEEF] px-3 py-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h3 title={template.name} className="truncate text-sm font-semibold leading-[19px] text-[#191919]">{displayName}</h3>
            <span className="shrink-0 rounded-full bg-[#F4F4F4] px-2 py-0.5 text-[10px] font-medium leading-[14px] text-[#475467]">
              {templateLayoutsLabel(template.layout_count)}
            </span>
          </div>
          <p title={useCase || undefined} className="truncate text-xs leading-4 text-[#667085]">{useCase || "\u00a0"}</p>
        </div>
      </button>
    </Card>
  );
}
