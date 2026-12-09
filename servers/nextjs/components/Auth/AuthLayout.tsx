import { ReactNode } from "react";

// Imagem do painel das telas de login e cadastro. Fica em public/; enquanto o
// arquivo não existir, o painel mostra o fundo escuro de reserva.
export const AUTH_COVER_IMAGE = "/auth-cover.jpg";

export const AUTH_INPUT_CLASS =
  "h-12 w-full rounded-xl border border-[#D4D7E3] bg-[#F7FBFF] px-4 text-sm text-[#0C1421] outline-none transition placeholder:text-[#8897AD] focus:border-[#162D3A] focus:ring-2 focus:ring-[#162D3A]/15 disabled:opacity-60";

export const AUTH_LABEL_CLASS = "block text-sm text-[#0C1421]";

export const AUTH_PRIMARY_BUTTON_CLASS =
  "h-12 w-full rounded-xl bg-[#162D3A] px-5 text-base text-white transition hover:bg-[#0F212B] disabled:cursor-not-allowed disabled:opacity-60";

export const AUTH_LINK_CLASS =
  "text-[#1E4AE9] hover:underline disabled:opacity-60";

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
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-[#0C1421] sm:text-[32px] sm:leading-tight">
            {title}
          </h1>
          {description ? (
            <div className="mt-3 text-sm leading-relaxed text-[#313957] sm:mt-6 sm:text-base">
              {description}
            </div>
          ) : null}
          <div className="mt-7 sm:mt-10">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs uppercase tracking-wide text-[#959CB6] lg:mt-0">
          © {new Date().getFullYear()} Rainha do PPT. Todos os direitos reservados
        </p>
      </div>
    </main>
  );
}
