"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { GenerationMode } from "@/utils/presentationGenerationMode";

const GUIDE_KEY = "presenton_generate_guide_v3";

export default function GenerateUserGuide({ mode, communityEnabled }: { mode: GenerationMode; communityEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const steps = [
    { target: "prompt", title: "Converse com a Ana Freire", description: "Conte o que você precisa apresentar, do seu jeito. A Ana faz uma pergunta por vez e já sugere a resposta: se concordar, é só tocar no botão principal. Na pergunta seguinte você pode anexar Word, planilha, PDF ou outra apresentação." },
    { target: "setup", title: "Opções avançadas", description: "No resumo final, o link Opções avançadas guarda o que não aparece na conversa (tom detalhado, nível de detalhe, instruções extras, modo e referências de design). Nada some do produto." },
    ...(mode === "smart" && communityEnabled ? [{ target: "designs", title: "Escolha uma referência de design (opcional)", description: "Em Opções avançadas, busque designs da Comunidade, pré-visualize com o botão de olho e depois escolha Usar." }] : []),
    { target: "prompt", title: "Crie sua apresentação", description: "No resumo, confira as respostas e toque em Criar minha apresentação. Pressione ? nesta página para reabrir este guia." },
  ];
  const current = steps[Math.min(step, steps.length - 1)];

  useEffect(() => {
    try { if (localStorage.getItem(GUIDE_KEY) !== "seen") setOpen(true); } catch { /* The page remains usable without storage. */ }
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "?" || target?.closest("input, textarea, [contenteditable=true], [role=dialog]") || document.querySelector("[role=dialog]")) return;
      event.preventDefault();
      setStep(0);
      setOpen(true);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const target = document.querySelector<HTMLElement>(`[data-generate-guide="${current.target}"]`);
    if (!target) return;
    const previousOutline = target.style.outline;
    const previousOffset = target.style.outlineOffset;
    target.style.outline = "2px solid #0078D4";
    target.style.outlineOffset = "6px";
    // No celular o guia ocupa a parte de baixo da tela: o alvo sobe para o topo.
    const compactViewport = window.matchMedia("(max-width: 639px)").matches;
    target.style.scrollMarginTop = compactViewport ? "16px" : "";
    target.scrollIntoView({ behavior: "smooth", block: compactViewport ? "start" : "center" });
    return () => { target.style.outline = previousOutline; target.style.outlineOffset = previousOffset; };
  }, [open, current.target]);

  const close = () => {
    try { localStorage.setItem(GUIDE_KEY, "seen"); } catch { /* Closing does not depend on storage. */ }
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent overlayClassName="bg-black/15 backdrop-blur-none" className="top-auto bottom-2 max-h-[45dvh] max-w-[440px] translate-y-0 gap-2 overflow-y-auto rounded-xl border-[#EDEEEF] bg-white p-4 font-syne sm:bottom-6 sm:max-h-none sm:gap-4 sm:p-6">
        <p className="text-xs text-[#0078D4]">Guia do usuário · {Math.min(step + 1, steps.length)} de {steps.length}</p>
        <DialogTitle className="pr-4 text-base text-[#191919] sm:text-lg">{current.title}</DialogTitle>
        <DialogDescription className="text-[13px] leading-5 text-[#666666] sm:text-sm sm:leading-6">{current.description}</DialogDescription>
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={close} className="text-xs text-[#808080] hover:text-[#191919]">Pular guia</button>
          <div className="flex gap-2">
            {step > 0 && <Button variant="outline" onClick={() => setStep((value) => value - 1)}>Voltar</Button>}
            <Button className="bg-[#0078D4] text-white hover:bg-[#0064B0]" onClick={() => step >= steps.length - 1 ? close() : setStep((value) => value + 1)}>{step >= steps.length - 1 ? "Começar" : "Avançar"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
