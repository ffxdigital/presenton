import type { Metadata } from "next";
import "./globals.css";
import "./motion.css";
import "katex/dist/katex.min.css";
import { Providers } from "./providers";
import MixpanelInitializer from "./MixpanelInitializer";
import { Toaster } from "@/components/ui/sonner";
import TailwindBrowserRuntime from "@/components/runtime/TailwindBrowserRuntime";
export const metadata: Metadata = {
  metadataBase: new URL("https://presenton.ai"),
  title: "Rainha do PPT - Gerador de apresentações com IA de código aberto",
  description:
    "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
  keywords: [
    "AI presentation generator",
    "data storytelling",
    "data visualization tool",
    "AI data presentation",
    "presentation generator",
    "data to presentation",
    "interactive presentations",
    "professional slides",
  ],
  openGraph: {
    title: "Rainha do PPT - Gerador de apresentações com IA de código aberto",
    description:
      "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
    url: "https://presenton.ai",
    siteName: "Rainha do PPT",
    images: [
      {
        url: "https://presenton.ai/presenton-feature-graphics.png",
        width: 1200,
        height: 630,
        alt: "Logo da Rainha do PPT",
      },
    ],
    type: "website",
    locale: "pt_BR",
  },
  alternates: {
    canonical: "https://presenton.ai",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rainha do PPT - Gerador de apresentações com IA de código aberto",
    description:
      "Gerador de apresentações com IA de código aberto, com layouts personalizados, suporte a vários modelos (OpenAI, Gemini, Ollama) e exportação para PDF/PPTX. Uma alternativa gratuita ao Gamma.",
    images: ["https://presenton.ai/presenton-feature-graphics.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {

  return (
    <html lang="pt-BR">
      <head>
        <link
          rel="preload"
          href="/vendor/fonts/sans_serif/manrope/Manrope[wght].ttf"
          as="font"
          type="font/ttf"
          crossOrigin="anonymous"
        />
      </head>
      <body className="antialiased">
        <Providers>
          <MixpanelInitializer>

            {children}

          </MixpanelInitializer>
        </Providers>
        <TailwindBrowserRuntime />
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
