import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Página não encontrada | Presenton",
};

/**
 * Unknown routes only. Keep the 404.svg inside a fixed max height + object-contain
 * so the illustration never scales to full-viewport (the old w-3/4-only layout could).
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gray-100 p-6 text-center">
      <div className="mx-auto w-full max-w-lg rounded-lg bg-white p-8 shadow-md">
        <div className="mx-auto mb-6 flex h-48 w-full max-w-[300px] items-center justify-center overflow-hidden sm:h-56 sm:max-w-sm">
          <img
            src="/404.svg"
            alt="Página não encontrada"
            width={500}
            height={500}
            className="h-full w-full object-contain object-center"
            loading="eager"
            decoding="async"
          />
        </div>
        <h1 className="mb-4 font-syne text-2xl font-bold text-gray-800 sm:text-3xl">
          Ops! Página não encontrada
        </h1>
        <p className="mb-4 text-base text-gray-600 sm:text-lg">
          Parece que você encontrou uma página que não existe. Mas não se preocupe: toda
          ótima apresentação começa com um slide em branco!
        </p>

        <div className="mb-8 flex flex-col justify-center gap-3 sm:flex-row sm:space-x-4">
          <Link href="/dashboard" className="inline-flex sm:flex-1 sm:justify-center">
            <Button className="w-full rounded-md bg-indigo-600 px-6 py-2 text-white hover:bg-indigo-700 sm:w-auto">
              Ir para o início
            </Button>
          </Link>
          <Link href="/" className="inline-flex sm:flex-1 sm:justify-center">
            <Button className="w-full rounded-md bg-gray-600 px-6 py-2 text-white hover:bg-gray-700 sm:w-auto">
              Voltar ao começo
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
