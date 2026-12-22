import Link from "next/link";

import {
  LEGAL_COMPANY_ID,
  LEGAL_COMPANY_NAME,
  LEGAL_VERSION,
  formatLegalVersion,
  type LegalDocument,
} from "@/lib/legal";

export default function LegalPage({
  document,
  other,
}: {
  document: LegalDocument;
  other: { href: string; label: string };
}) {
  return (
    <main className="min-h-screen bg-white px-6 py-10 font-manrope text-[#313957]">
      <article className="mx-auto w-full max-w-[760px]" data-testid="legal-document">
        <Link href="/" className="text-sm font-semibold text-[#162D3A] hover:underline">
          ← Voltar para o Presentor
        </Link>
        <h1 className="mt-6 font-display text-3xl font-bold tracking-[-0.02em] text-[#0E1116] sm:text-4xl">
          {document.title}
        </h1>
        <p className="mt-2 text-sm text-[#8897AD]" data-testid="legal-version">
          Versão de {formatLegalVersion()} ({LEGAL_VERSION}) · {LEGAL_COMPANY_NAME}
          {LEGAL_COMPANY_ID ? ` · CNPJ ${LEGAL_COMPANY_ID}` : ""}
        </p>
        <p className="mt-6 text-base leading-relaxed">{document.intro}</p>

        <nav aria-label="Seções" className="mt-8 rounded-2xl bg-[#F5F9FD] p-5">
          <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
            {document.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="hover:text-[#0C1421] hover:underline">
                  {section.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {document.sections.map((section) => (
          <section key={section.id} id={section.id} className="mt-10 scroll-mt-6">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0E1116]">{section.title}</h2>
            {section.paragraphs?.map((text) => (
              <p key={text} className="mt-3 text-base leading-relaxed">
                {text}
              </p>
            ))}
            {section.items ? (
              <ul className="mt-3 list-disc space-y-2 pl-6 text-base leading-relaxed">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}

        <p className="mt-12 border-t border-[#E3E6EB] pt-6 text-sm">
          Veja também:{" "}
          <Link href={other.href} className="font-semibold text-[#162D3A] hover:underline">
            {other.label}
          </Link>
        </p>
      </article>
    </main>
  );
}
