"use client";

import Image from "next/image";

import type { ChangeEvent, DragEvent } from "react";
import { File, X } from "lucide-react";

import { notify } from "@/components/ui/sonner";

interface SupportingDocProps {
  files: File[];
  onFilesChange: (files: File[]) => void;
  /** Sem `onSubmit` não há botão Gerar (a conversa tem o próprio botão). */
  onSubmit?: () => void;
  disabled?: boolean;
  submitDisabledReason?: string;
  multiple?: boolean;
}

const MAX_SUPPORTED_FILES = 8;
const ALLOWED_EXTENSIONS = [
  ".pdf", ".txt", ".doc", ".docx", ".docm", ".odt", ".rtf",
  ".ppt", ".pptx", ".pptm", ".odp", ".xls", ".xlsx", ".xlsm",
  ".ods", ".csv", ".tsv", ".jpg", ".jpeg", ".png", ".gif",
  ".bmp", ".tiff", ".webp",
];
const ACCEPT = ALLOWED_EXTENSIONS.join(",");

export default function SupportingDoc({
  files,
  onFilesChange,
  onSubmit,
  disabled = false,
  submitDisabledReason,
  multiple = true,
}: SupportingDocProps) {
  const addFiles = (candidates: File[]) => {
    const allowed = candidates.filter(isAllowedFile);
    const rejected = candidates.length - allowed.length;
    if (rejected > 0) {
      notify.error(
        "Alguns arquivos não são compatíveis",
        "Compatíveis: Word, PowerPoint, planilhas, PDF/TXT e imagens.",
      );
    }

    const next = multiple ? [...files, ...allowed] : allowed.slice(0, 1);
    const limited = next.slice(0, MAX_SUPPORTED_FILES);
    if (next.length > MAX_SUPPORTED_FILES) {
      notify.warning(
        "Limite máximo de arquivos atingido",
        `Você pode enviar no máximo ${MAX_SUPPORTED_FILES} documentos.`,
      );
    }
    if (limited.length > files.length) {
      notify.success(
        "Arquivos selecionados",
        `${limited.length - files.length} arquivo(s) adicionado(s).`,
      );
    }
    onFilesChange(limited);
  };

  const handleFilesSelected = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(event.target.files ?? []));
    event.currentTarget.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) addFiles(Array.from(event.dataTransfer.files ?? []));
  };

  return (
    <div
      className="flex flex-col gap-2.5 rounded-md"
      data-testid="attachments-uploader"
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      {files.length > 0 && (
        <ul
          className="flex flex-wrap items-center gap-2"
          data-testid="file-list"
          aria-label="Arquivos anexados"
        >
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="inline-flex h-[30px] max-w-full items-center gap-2 rounded-md border border-[#EDEEEF] bg-[#F6F6F9] px-2 font-manrope text-[11px] text-[#333333]"
              data-testid="attached-file-item"
            >
              <File className="h-3.5 w-3.5 shrink-0 text-[#0078D4]" />
              <span className="max-w-[180px] truncate" title={file.name}>
                {file.name}
              </span>
              <button
                type="button"
                onClick={() =>
                  onFilesChange(files.filter((_, fileIndex) => fileIndex !== index))
                }
                aria-label={`Remover ${file.name}`}
                data-testid="remove-file-button"
                className="rounded-full text-[#777777] hover:bg-[#E6E6E9] hover:text-[#191919]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-3">
        <label className={`relative inline-flex items-center justify-center gap-2 rounded-full border ${onSubmit ? "h-[34px] w-[42px]" : "min-h-[44px] px-5 text-[15px] font-semibold text-[#0E1116]"} border-[#EDEEEF] bg-white hover:bg-[#F6F6F9] focus-within:ring-2 focus-within:ring-[#0078D4] ${disabled ? "cursor-not-allowed opacity-50" : "motion-press cursor-pointer"}`}>
          <Image src="/generate/paperclip.svg" alt="" width={14} height={14} />
          <span className={onSubmit ? "sr-only" : ""}>{files.length ? `Anexar mais (${files.length})` : "Anexar arquivos"}</span>
          <input
            type="file"
            className="absolute inset-0 w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            accept={ACCEPT}
            multiple={multiple}
            disabled={disabled}
            onChange={handleFilesSelected}
            data-testid="file-upload-input"
          />
        </label>

        {onSubmit && (
          <span title={submitDisabledReason} className="inline-flex">
            <button
              type="button"
              onClick={onSubmit}
              disabled={disabled || Boolean(submitDisabledReason)}
              aria-label="Gerar apresentação"
              className="motion-press group flex h-10 items-center justify-center gap-2 rounded-full bg-[#0078D4] px-5 text-sm font-semibold text-white shadow-sm hover:bg-[#0064B0] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Gerar
              <Image src="/generate/submit-arrow.svg" alt="" width={16} height={16} className="motion-arrow" />
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function isAllowedFile(file: File) {
  const name = (file.name || "").toLowerCase();
  return ALLOWED_EXTENSIONS.some((extension) => name.endsWith(extension));
}
