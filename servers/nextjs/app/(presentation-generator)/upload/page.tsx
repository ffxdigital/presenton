import React from "react";

import UploadPage from "./components/UploadPage";
import GenerateHeader from "./components/GenerateHeader";
import { Metadata } from "next";
import { normalizePresentationGenerationMode } from "@/utils/presentationGenerationMode";
import { AccentTitle } from "@/components/ui/accent-title";
import { isCommunityEnabled } from "@/utils/community";
import SidebarSwitch from "../(dashboard)/Components/SidebarSwitch";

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
    // Mesma moldura do painel: barra lateral à esquerda, conversa num painel claro ao centro.
    <div className="flex bg-white pr-4">
      <SidebarSwitch
        showCommunity={isCommunityEnabled(process.env.PRESENTON_COMMUNITY_ENABLED)}
        showTemplates={presentationGenerationMode !== "smart"}
      />
      <div className="relative flex min-h-dvh w-full min-w-0 flex-col bg-white">
        <GenerateHeader showLogo={false} />
        <main className="flex flex-1 flex-col justify-center px-4 py-6 sm:pb-[106px] sm:pt-10">
          <section
            data-testid="upload-panel"
            className="mx-auto w-full max-w-[688px] rounded-2xl bg-[#FBFCFD] pb-8 pt-6 sm:rounded-none sm:pt-2"
          >
            <div className="motion-enter mb-6 flex flex-col items-center justify-center px-4 text-center">
              <h1 className="font-syne text-[28px] font-bold leading-tight tracking-[-0.3px] text-[#0E1116] sm:text-[36px]">
                <AccentTitle accent="slides">Transforme ideias em</AccentTitle>
              </h1>
            </div>

            <UploadPage
              communityEnabled={isCommunityEnabled(process.env.PRESENTON_COMMUNITY_ENABLED)}
              presentationGenerationMode={presentationGenerationMode}
            />
          </section>
        </main>
      </div>
    </div>
  );
};

export default page;
