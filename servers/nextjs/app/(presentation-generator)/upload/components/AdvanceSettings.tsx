"use client";

import Image from "next/image";
import ToolTip from '@/components/ToolTip';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { AccentTitle } from '@/components/ui/accent-title';
import { IconChip } from '@/components/ui/icon-chip';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Pencil, SlidersHorizontal, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { PresentationConfig, ToneType, VerbosityType } from '../type';
import { cn } from '@/lib/utils';

interface ConfigurationSelectsProps {
    config: PresentationConfig;
    onConfigChange: (key: keyof PresentationConfig, value: any) => void;
    compact?: boolean;
}

const TONE_LABELS: Record<ToneType, string> = {
    [ToneType.Default]: 'Padrão',
    [ToneType.Casual]: 'Casual',
    [ToneType.Professional]: 'Profissional',
    [ToneType.Funny]: 'Divertido',
    [ToneType.Educational]: 'Educacional',
    [ToneType.Sales_Pitch]: 'Venda',
};

const VERBOSITY_LABELS: Record<VerbosityType, string> = {
    [VerbosityType.Concise]: 'Conciso',
    [VerbosityType.Standard]: 'Padrão',
    [VerbosityType.Text_Heavy]: 'Mais texto',
};

const toggleClassName =
    'h-[24px] w-[42px] border-0 bg-[#D8D8DD] data-[state=checked]:bg-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/40 focus-visible:ring-offset-2';

const selectTriggerClassName =
    'h-10 w-[150px] rounded-full border-[#DBDBE1] bg-white px-4 font-syne text-sm font-medium text-[#2C2B37] shadow-none focus:ring-2 focus:ring-brand-blue/30 focus-visible:ring-2 focus-visible:ring-brand-blue/30';

function SettingRow({ label, hint, htmlFor, children }: { label: string; hint: string; htmlFor: string; children: React.ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
                <label htmlFor={htmlFor} className="block font-syne text-sm font-semibold leading-tight text-[#1F1D2A]">{label}</label>
                <p className="mt-0.5 text-xs leading-snug text-[#6B6B6B]">{hint}</p>
            </div>
            {children}
        </div>
    );
}

const AdvanceSettings = ({
    config,
    onConfigChange,
    compact = false,
}: ConfigurationSelectsProps) => {
    const [openAdvanced, setOpenAdvanced] = useState(false);
    const [openSelect, setOpenSelect] = useState<'tone' | 'verbosity' | null>(null);
    const instructionsRef = useRef<HTMLTextAreaElement>(null);

    const [advancedDraft, setAdvancedDraft] = useState({
        tone: config.tone,
        verbosity: config.verbosity,
        instructions: config.instructions,
        includeTableOfContents: config.includeTableOfContents,
        includeTitleSlide: config.includeTitleSlide,
    });

    const syncDraftFromConfig = () => {
        setAdvancedDraft({
            tone: config.tone,
            verbosity: config.verbosity,
            instructions: config.instructions,
            includeTableOfContents: config.includeTableOfContents,
            includeTitleSlide: config.includeTitleSlide,
        });
    };

    const handleOpenAdvanced = () => {
        syncDraftFromConfig();
        setOpenSelect(null);
        setOpenAdvanced(true);
    };

    const handleSaveAdvanced = () => {
        onConfigChange('tone', advancedDraft.tone);
        onConfigChange('verbosity', advancedDraft.verbosity);
        onConfigChange('instructions', advancedDraft.instructions);
        onConfigChange('includeTableOfContents', advancedDraft.includeTableOfContents);
        onConfigChange('includeTitleSlide', advancedDraft.includeTitleSlide);
        setOpenSelect(null);
        setOpenAdvanced(false);
    };

    return (
        <Dialog open={openAdvanced} onOpenChange={(open) => {
            setOpenAdvanced(open);
            if (!open) setOpenSelect(null);
        }}>
            <div className={cn(!compact && "ml-auto")}>
                <ToolTip content="Configurações avançadas">
                    <DialogTrigger asChild>
                        <button
                            aria-label="Configurações avançadas"
                            title="Configurações avançadas"
                            type="button"
                            onClick={handleOpenAdvanced}
                            className={cn(
                                "flex items-center justify-center rounded-full border bg-white text-[#1C1C27] transition hover:bg-[#F7F7FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064B0]/25",
                                compact
                                    ? "h-[34px] w-[42px] border-[#EDEEEF] shadow-none"
                                    : "h-10 w-10 border-[#E4E5E8] shadow-sm min-[1800px]:h-11 min-[1800px]:w-11 min-[2200px]:h-12 min-[2200px]:w-12"
                            )}
                            data-testid="advanced-settings-button"
                        >
                            {compact ? <Image src="/generate/settings.svg" alt="" width={14} height={14} /> : <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />}
                        </button>
                    </DialogTrigger>
                </ToolTip>
            </div>

            <DialogContent
                hideDefaultClose
                overlayClassName="z-[70] bg-black/35 backdrop-blur-none"
                className="z-[71] mt-[54px] block w-[calc(100vw-2rem)] max-w-[640px] overflow-visible border-0 bg-transparent p-0 shadow-none min-[1800px]:max-w-[720px] min-[2200px]:max-w-[800px]"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    instructionsRef.current?.focus({ preventScroll: true });
                }}
                onEscapeKeyDown={(event) => {
                    if (openSelect !== null) {
                        event.preventDefault();
                        setOpenSelect(null);
                    }
                }}
            >
                <DialogClose
                    type="button"
                    aria-label="Fechar configurações avançadas"
                    className="absolute -top-[62px] right-2 flex h-[50px] w-[50px] items-center justify-center rounded-full border border-[#E7E7EC] bg-white text-[#2C2B35] shadow-sm transition hover:bg-[#F8FAFB] min-[1800px]:h-[56px] min-[1800px]:w-[56px]"
                >
                    <X className="h-3.5 w-3.5 min-[1800px]:h-4 min-[1800px]:w-4" />
                </DialogClose>

                <Card accent="blue" className="overflow-hidden rounded-[20px] border-[#E7E9F2] bg-white shadow-[0_24px_80px_rgba(15,23,42,0.20)]">
                    <div className="flex items-center gap-3.5 px-6 pb-4 pt-6">
                        <IconChip tone="blue"><SlidersHorizontal /></IconChip>
                        <div className="min-w-0">
                            <DialogTitle className="font-syne text-xl font-bold leading-tight tracking-[-0.2px] text-[#101323]">
                                <AccentTitle accent="avançadas">Configurações</AccentTitle>
                            </DialogTitle>
                            <DialogDescription className="mt-0.5 text-sm text-[#6B6B6B]">Ajuste o comportamento da apresentação</DialogDescription>
                        </div>
                    </div>

                    <div className="space-y-4 px-6 pb-2">
                        <div className="rounded-2xl border border-[#E4E7EE] bg-white p-4 transition focus-within:border-brand-blue focus-within:ring-2 focus-within:ring-brand-blue/20">
                            <label htmlFor="advanced-instructions" className="flex items-center gap-2 font-syne text-sm font-semibold leading-none text-[#1F1D2A]">
                                <Pencil aria-hidden="true" className="h-3.5 w-3.5 text-brand-blue" />
                                Instruções para a IA
                            </label>
                            <Textarea
                                id="advanced-instructions"
                                ref={instructionsRef}
                                value={advancedDraft.instructions}
                                rows={3}
                                onChange={(event) =>
                                    setAdvancedDraft((prev) => ({ ...prev, instructions: event.target.value }))
                                }
                                placeholder="Defina público, tom, pontos principais ou restrições."
                                className="mt-2 min-h-[72px] resize-none border-0 bg-transparent p-0 text-sm leading-[1.4] text-[#242430] shadow-none placeholder:text-[#8A8A94] focus-visible:ring-0 focus-visible:ring-offset-0"
                            />
                        </div>

                        <div className="divide-y divide-[#EDEEF2] overflow-hidden rounded-2xl border border-[#E4E7EE] bg-white">
                            <SettingRow label="Tom" hint="Estilo da escrita dos slides" htmlFor="advanced-tone">
                                <Select
                                    open={openSelect === 'tone'}
                                    onOpenChange={(open) => setOpenSelect(open ? 'tone' : null)}
                                    value={advancedDraft.tone}
                                    onValueChange={(value) =>
                                        setAdvancedDraft((prev) => ({ ...prev, tone: value as ToneType }))
                                    }
                                >
                                    <SelectTrigger id="advanced-tone" className={selectTriggerClassName}>
                                        <SelectValue placeholder="Selecionar tom" />
                                    </SelectTrigger>
                                    <SelectContent className="z-[120] font-syne">
                                        {Object.values(ToneType).map((tone) => (
                                            <SelectItem key={tone} value={tone} className="text-sm font-medium">
                                                {TONE_LABELS[tone]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </SettingRow>

                            <SettingRow label="Nível de detalhe" hint="Quanto texto vai em cada slide" htmlFor="advanced-verbosity">
                                <Select
                                    open={openSelect === 'verbosity'}
                                    onOpenChange={(open) => setOpenSelect(open ? 'verbosity' : null)}
                                    value={advancedDraft.verbosity}
                                    onValueChange={(value) =>
                                        setAdvancedDraft((prev) => ({ ...prev, verbosity: value as VerbosityType }))
                                    }
                                >
                                    <SelectTrigger id="advanced-verbosity" className={selectTriggerClassName}>
                                        <SelectValue placeholder="Selecionar nível de detalhe" />
                                    </SelectTrigger>
                                    <SelectContent className="z-[120] font-syne">
                                        {Object.values(VerbosityType).map((verbosity) => (
                                            <SelectItem key={verbosity} value={verbosity} className="text-sm font-medium">
                                                {VERBOSITY_LABELS[verbosity]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </SettingRow>

                            <SettingRow label="Incluir sumário" hint="Adiciona um slide de índice" htmlFor="advanced-toc">
                                <Switch
                                    id="advanced-toc"
                                    checked={advancedDraft.includeTableOfContents}
                                    onCheckedChange={(checked) =>
                                        setAdvancedDraft((prev) => ({ ...prev, includeTableOfContents: checked }))
                                    }
                                    className={toggleClassName}
                                />
                            </SettingRow>

                            <SettingRow label="Slide de título" hint="Começa a apresentação com uma capa" htmlFor="advanced-title-slide">
                                <Switch
                                    id="advanced-title-slide"
                                    checked={advancedDraft.includeTitleSlide}
                                    onCheckedChange={(checked) =>
                                        setAdvancedDraft((prev) => ({ ...prev, includeTitleSlide: checked }))
                                    }
                                    className={toggleClassName}
                                />
                            </SettingRow>
                        </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 px-6 pb-6 pt-4">
                        <DialogClose asChild>
                            <Button type="button" variant="outline" className="h-10 px-6 font-syne">Cancelar</Button>
                        </DialogClose>
                        <Button type="button" onClick={handleSaveAdvanced} className="h-10 px-7 font-syne">Salvar</Button>
                    </div>
                </Card>
            </DialogContent>
        </Dialog>
    );
};

export default AdvanceSettings;
