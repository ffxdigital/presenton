"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import TemplateService, {
  type TemplateListItem,
} from "../../services/api/template";

export default function TemplateReferencePicker({
  selectedIds,
  maxReached,
  onToggle,
}: {
  selectedIds: string[];
  maxReached: boolean;
  onToggle: (templateId: string) => void;
}) {
  const [items, setItems] = useState<TemplateListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    TemplateService.getTemplateSummaries(false)
      .then((response) => {
        if (!cancelled) setItems(response.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loading && !failed && items.length === 0) return null;

  return (
    <section className="w-full font-manrope" data-testid="template-reference-picker">
      <h2 className="text-base font-medium text-[#191919]">
        Meus templates como referência
      </h2>
      <p className="mt-1 text-sm text-[#191919]/60">
        A IA segue a paleta, as fontes e a composição do template, sem copiar o texto.
      </p>
      {loading && <Loader2 className="mt-3 h-4 w-4 animate-spin" aria-label="Carregando templates" />}
      {failed && (
        <p className="mt-3 text-sm text-[#191919]/60">
          Não foi possível carregar seus templates.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => {
          const selected = selectedIds.includes(item.id);
          const disabled = !selected && maxReached;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onToggle(item.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                selected
                  ? "border-[#5146E5] bg-[#5146E5]/10 text-[#5146E5]"
                  : "border-[#EDEEEF] text-[#191919] hover:bg-[#F6F6F9]"
              }`}
            >
              {selected && <Check className="h-4 w-4" />}
              {item.name}
            </button>
          );
        })}
      </div>
    </section>
  );
}
