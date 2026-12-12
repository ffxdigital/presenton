import React from "react";

import UploadPage from "./components/UploadPage";
import GenerateHeader from "./components/GenerateHeader";
import { Metadata } from "next";
import { normalizePresentationGenerationMode } from "@/utils/presentationGenerationMode";
import { AccentTitle } from "@/components/ui/accent-title";
import { isCommunityEnabled } from "@/utils/community";

export const metadata: Metadata = {
  title: "Rainha do PPT | Gerador de apresentações com IA de código aberto",
  description:
    "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
  alternates: {
    canonical: "https://presenton.ai/create",
  },
  keywords: [
    "presentation generator",
    "AI presentations",
    "data visualization",
    "automatic presentation maker",
    "professional slides",
    "data-driven presentations",
    "document to presentation",
    "presentation automation",
    "smart presentation tool",
    "business presentations",
  ],
  openGraph: {
    title: "Criar apresentação de dados | PresentOn",
    description:
      "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
    type: "website",
    url: "https://presenton.ai/create",
    siteName: "PresentOn",
  },
  twitter: {
    card: "summary_large_image",
    title: "Criar apresentação de dados | PresentOn",
    description:
      "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
    site: "@presenton_ai",
    creator: "@presenton_ai",
  },
};

const page = () => {
  const presentationGenerationMode = normalizePresentationGenerationMode(
    process.env.PRESENTATION_GENERATION_MODE,
  );

  return (
    <div className="relative flex min-h-dvh flex-col">
      <GenerateHeader />
      <main className="flex flex-1 flex-col pb-10 pt-[46px]">
        <div className="motion-enter mb-7 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
          <h1 className="font-syne text-[36px] font-bold leading-normal tracking-[-0.58px] text-[#101323] sm:text-[48px] lg:text-[58px] lg:leading-[70px]">
            <AccentTitle accent="slides">Transforme ideias em</AccentTitle>
          </h1>
          <p className="max-w-[609px] font-syne text-base leading-[1.4] tracking-[0.2px] text-[#101323CC] sm:text-xl">Descreva sua ideia ou anexe um documento. A IA monta os slides para você.</p>
        </div>

        <UploadPage
          communityEnabled={isCommunityEnabled(process.env.PRESENTON_COMMUNITY_ENABLED)}
          presentationGenerationMode={presentationGenerationMode}
        />
      </main>
    </div>
  );
};

export default page;
