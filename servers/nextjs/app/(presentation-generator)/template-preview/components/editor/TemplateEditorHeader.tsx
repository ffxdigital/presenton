"use client";

import React, { useRef } from "react";
import {
  ArrowRight,
  Copy,
  Edit3,
  Loader2,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
function GradientActionButton({
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button type="button" size="sm" {...props}>
      {children}
    </Button>
  );
}

type TemplateEditorHeaderProps = {
  activeLayoutToken: string;
  canEdit: boolean;
  canRedo: boolean;
  canUndo: boolean;
  canDelete: boolean;
  hasUnsavedChanges: boolean;
  isCloning: boolean;
  isSaving: boolean;
  templateName: string;
  onBack: () => void;
  onCopy: () => void;
  onClone: () => void;
  onDelete: () => void;
  onTemplateNameCancel: () => void;
  onTemplateNameChange: (name: string) => void;
  onTemplateNameCommit: () => Promise<void>;
  onRedo: () => void;
  onSave: () => void;
  onUndo: () => void;
};

export function TemplateEditorHeader({
  activeLayoutToken,
  canEdit,
  canRedo,
  canUndo,
  canDelete,
  hasUnsavedChanges,
  isCloning,
  isSaving,
  templateName,
  onBack,
  onCopy,
  onClone,
  onDelete,
  onTemplateNameCancel,
  onTemplateNameChange,
  onTemplateNameCommit,
  onRedo,
  onSave,
  onUndo,
}: TemplateEditorHeaderProps) {
  const skipNameCommitRef = useRef(false);

  return (
    <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-[#EDEEEF] bg-white">
      <div className="flex h-full min-w-0 flex-1 items-center gap-[12px] px-5 text-left sm:w-[347px] sm:flex-none sm:px-[24px]">
        <button onClick={onBack} aria-label="Painel" type="button">
          <img
            src="/logo-with-bg.png"
            alt="Rainha do PPT"
            className="h-10 w-10 cursor-pointer object-contain"
          />
        </button>
        <label
          className={cn(
            "group flex h-[38px] min-w-0 flex-1 items-center gap-[8px] rounded-[10px] border border-transparent px-[9px] transition-colors sm:max-w-[255px]",
            canEdit
              ? "cursor-text hover:border-[#EDEEEF] hover:bg-[#FAFAFB] focus-within:border-[#9CD4FF] focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(0, 120, 212,0.10)]"
              : "cursor-default",
          )}
          title={canEdit ? "Editar nome do template" : "Template padrão"}
        >
          <input
            aria-label="Nome do template"
            className="h-[24px] min-w-0 flex-1 truncate bg-transparent p-0 text-[16px] font-semibold leading-normal tracking-[0.16px] text-[#101323] outline-none placeholder:text-[#9B9B9B] disabled:opacity-60"
            aria-readonly={!canEdit}
            onBlur={() => {
              if (!canEdit) return;
              if (skipNameCommitRef.current) {
                skipNameCommitRef.current = false;
                return;
              }
              void onTemplateNameCommit();
            }}
            onChange={(event) => {
              if (canEdit) {
                onTemplateNameChange(event.target.value);
              }
            }}
            onKeyDown={(event) => {
              if (!canEdit) return;
              if (event.key === "Enter") {
                event.currentTarget.blur();
              }
              if (event.key === "Escape") {
                skipNameCommitRef.current = true;
                onTemplateNameCancel();
                event.currentTarget.blur();
              }
            }}
            placeholder="Template sem título"
            readOnly={!canEdit}
            spellCheck={false}
            tabIndex={canEdit ? 0 : -1}
            value={templateName}
          />
          {canEdit ? (
            <Edit3
              aria-hidden="true"
              className="h-[15px] w-[15px] shrink-0 text-[#9B9B9B] transition-colors group-hover:text-[#0078D4] group-focus-within:text-[#0078D4]"
            />
          ) : null}
        </label>
      </div>

      <div className="flex h-full min-w-0 flex-1 items-center justify-end gap-[11px] px-4 sm:px-[24px]">
        <Button variant="ghost" size="sm" className="hidden sm:flex"
          onClick={onCopy}
          title={activeLayoutToken}
          type="button"
        >
          Copiar ID
          <Copy className="h-4 w-4" />
        </Button>
        <div className="hidden h-[16.5px] w-px bg-[#EDEEEF] sm:block" />
        {canEdit ? (
          <>
            <div className="flex h-[34px] w-[80px] items-center justify-center gap-[10px]">
              <button
                className="flex h-[34px] w-[24px] items-center justify-center rounded-full text-[#101323] transition-colors hover:bg-[#F7F6F9] disabled:text-[#B9B9B9]"
                disabled={!canUndo}
                onClick={onUndo}
                title="Desfazer"
                type="button"
              >
                <Undo2 className="h-[14px] w-[14px]" />
              </button>
              <button
                className="flex h-[34px] w-[24px] items-center justify-center rounded-full text-[#101323] transition-colors hover:bg-[#F7F6F9] disabled:text-[#B9B9B9]"
                disabled={!canRedo}
                onClick={onRedo}
                title="Refazer"
                type="button"
              >
                <Redo2 className="h-[14px] w-[14px]" />
              </button>
            </div>
            <div className="hidden h-[16.5px] w-px bg-[#EDEEEF] sm:block" />
          </>
        ) : null}
        {canDelete ? (
          <>
            <Button variant="ghost" size="sm" className="hidden md:flex text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={onDelete}
              title="Excluir template"
              type="button"
            >
              <Trash2 className="h-4 w-4" />
              <span className="hidden xl:inline">Excluir template</span>
            </Button>
            <div className="hidden h-[16.5px] w-px bg-[#EDEEEF] md:block" />
          </>
        ) : null}
        {!canEdit ? (
          <GradientActionButton
            onClick={onClone}
            disabled={isCloning}
            aria-busy={isCloning}
            className="shrink-0 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0078D4]"
          >
            {isCloning ? "Copiando…" : "Copiar para personalizado"}
            {isCloning ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Copy aria-hidden="true" className="h-4 w-4" />
            )}
          </GradientActionButton>
        ) : null}
        {canEdit ? (
          <GradientActionButton
            onClick={onSave}
            disabled={isSaving}
            title={hasUnsavedChanges ? "Salvar alterações" : "Salvar template"}
          >
            {isSaving ? "Salvando" : "Salvar"}
            {isSaving ? (
              <Loader2 className="h-[15.4px] w-[15.4px] animate-spin" />
            ) : (
              <ArrowRight className="h-[15.4px] w-[15.4px]" />
            )}
          </GradientActionButton>
        ) : null}
      </div>
    </header>
  );
}
