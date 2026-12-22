import { ReactNode } from "react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

// Imagem do painel das telas de login e cadastro. Fica em public/; enquanto o
// arquivo não existir, o painel mostra o fundo escuro de reserva.
export const AUTH_COVER_IMAGE = "/auth-cover.jpg";

export const AUTH_INPUT_CLASS =
  "h-12 w-full rounded-[8px] border border-[#CCD1D9] bg-white px-4 text-sm text-[#0E1116] outline-none transition placeholder:text-[#6B7480] focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/20 disabled:opacity-60";

export const AUTH_LABEL_CLASS = "block text-sm text-[#0E1116]";

export const AUTH_PRIMARY_BUTTON_CLASS = buttonVariants({ size: "lg", className: "w-full" });

export const AUTH_LINK_CLASS = buttonVariants({ variant: "link" });

export default function AuthLayout({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-col bg-white font-manrope lg:flex-row lg:gap-8 lg:p-8">
      {/* No celular a imagem vem primeiro, no topo; no desktop, à direita. */}
      <div className="px-6 pt-6 lg:order-2 lg:w-1/2 lg:p-0">
        <div
          data-testid="auth-cover"
          aria-hidden="true"
          className="h-[180px] w-full rounded-3xl bg-[#1C1A14] bg-cover bg-center sm:h-[240px] lg:h-full lg:min-h-[calc(100vh-4rem)]"
          style={{ backgroundImage: `url(${AUTH_COVER_IMAGE})` }}
        />
      </div>

      <div className="flex flex-1 flex-col px-6 pb-8 lg:order-1 lg:w-1/2 lg:px-8 lg:pb-0">
        <div className="mx-auto flex w-full max-w-[390px] flex-1 flex-col justify-center py-6 lg:py-10">
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0E1116] sm:text-[32px] sm:leading-tight">
            {title}
          </h1>
          {description ? (
            <div className="mt-3 text-sm leading-relaxed text-[#353B46] sm:mt-6 sm:text-base">
              {description}
            </div>
          ) : null}
          <div className="mt-7 sm:mt-10">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs uppercase tracking-wide text-[#56606E] lg:mt-0">
          © {new Date().getFullYear()} Rainha do PPT. Todos os direitos reservados
        </p>
        <p
          data-testid="auth-legal-links"
          className="mt-2 text-center text-xs text-[#56606E] lg:mt-2"
        >
          <Link href="/termos" className="underline hover:text-[#353B46]">
            Termos de Uso
          </Link>
          {" · "}
          <Link href="/privacidade" className="underline hover:text-[#353B46]">
            Política de Privacidade
          </Link>
        </p>
      </div>
    </main>
  );
}
