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
    <div className="relative flex min-h-dvh flex-col bg-[#FBFCFD]">
      <GenerateHeader />
      <main className="flex flex-1 flex-col pb-10 pt-[46px]">
        <div className="motion-enter mb-6 flex flex-col items-center justify-center px-4 text-center">
          <h1 className="font-syne text-[28px] font-bold leading-tight tracking-[-0.3px] text-[#0E1116] sm:text-[36px]">
            <AccentTitle accent="slides">Transforme ideias em</AccentTitle>
          </h1>
        </div>

        <UploadPage
          communityEnabled={isCommunityEnabled(process.env.PRESENTON_COMMUNITY_ENABLED)}
          presentationGenerationMode={presentationGenerationMode}
        />
      </main>
      <footer className="border-t border-[#E3E6EB] bg-[#FBFCFD] px-4 py-6 text-center text-sm text-[#0E1116]/70">
        <a href="https://rainhadoppt.com.br" className="font-semibold text-[#0064B0] underline underline-offset-2">Rainha do PPT</a>
        {" · "}IA da Ana Freire
      </footer>
    </div>
  );
};

export default page;
