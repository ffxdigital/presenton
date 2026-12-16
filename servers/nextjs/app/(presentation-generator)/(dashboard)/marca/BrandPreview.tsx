"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  PREVIEW_SLIDE_HEIGHT,
  PREVIEW_SLIDE_WIDTH,
  parseTerms,
  pickLogoForBackground,
  previewFooterBox,
  previewLogoBox,
  previewShowsLogo,
  type BrandKitForm,
  type LogoPair,
  type PreviewBox,
  type PreviewSlideKind,
} from "@/lib/brand-kit";
import type { TemplateTheme } from "@/lib/template-theme";
import { applyPresentationThemeToElement } from "../../presentation/utils/applyPresentationThemeDom";

/**
 * Prévia do kit em slides de verdade: capa, slide interno e encerramento,
 * desenhados no canvas 1280x720 dos slides gerados e escalados para caber.
 * Posição e tamanho do logo e do rodapé seguem as mesmas regras do backend
 * (`utils/brand_kit.py`), então o que aparece aqui é onde eles vão cair.
 */

export const PREVIEW_SLIDES: Array<{ kind: PreviewSlideKind; label: string }> = [
  { kind: "cover", label: "Capa" },
  { kind: "content", label: "Slide interno" },
  { kind: "closing", label: "Encerramento" },
];

type SlideProps = {
  kind: PreviewSlideKind;
  form: BrandKitForm;
  theme: TemplateTheme;
  logos: LogoPair;
};

function ScaledSlide({ children, label }: { children: React.ReactNode; label: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setScale(frame.clientWidth / PREVIEW_SLIDE_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frameRef} className="relative aspect-video w-full overflow-hidden" role="img" aria-label={label}>
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: PREVIEW_SLIDE_WIDTH,
          height: PREVIEW_SLIDE_HEIGHT,
          transform: `scale(${scale})`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {children}
      </div>
    </div>
  );
}

function boxStyle(box: PreviewBox): React.CSSProperties {
  return { position: "absolute", left: box.left, top: box.top, width: box.width, height: box.height };
}

function family(font: { name: string } | null | undefined): string | undefined {
  return font?.name ? `"${font.name}", Inter, system-ui, sans-serif` : undefined;
}

function Logo({ src, box, corner }: { src: string; box: PreviewBox; corner: string }) {
  return (
    <img
      src={src}
      alt=""
      data-testid="brand-preview-logo"
      style={{ ...boxStyle(box), objectFit: "contain", objectPosition: corner }}
    />
  );
}

function SlideCanvas({ kind, form, theme, logos }: SlideProps) {
  const headingFamily = family(form.headingFont ?? form.bodyFont);
  const bodyFamily = family(form.bodyFont) ?? "Inter, system-ui, sans-serif";
  const title = form.name.trim() || "Sua marca";
  const footer = form.footerText.trim();
  // Na capa o logo é sempre obrigatório (IA-1B); nos demais, a regra do kit.
  const showLogo = kind === "cover" ? false : kind !== "closing" && previewShowsLogo(form.logoScope, kind);
  const logoSrc = pickLogoForBackground(theme.background, logos);
  const logoBox = previewLogoBox(form.logoPosition, form.logoSize);
  const [vertical, horizontal] = form.logoPosition.split("_");
  const logoAtTop = showLogo && Boolean(logoSrc) && vertical === "top";
  const top = logoAtTop ? logoBox.top + logoBox.height + 32 : 64;

  if (kind === "closing") {
    const closingLogo = pickLogoForBackground(theme.primary, logos);
    const message = form.closingMessage.trim() || "Obrigado!";
    const contact = form.closingContact
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const textTop = closingLogo ? 300 : 250;
    return (
      <div
        className="absolute inset-0"
        style={{ background: "var(--primary-color)", color: "var(--primary-text)", fontFamily: bodyFamily }}
      >
        {closingLogo ? (
          <img
            src={closingLogo}
            alt=""
            style={{ position: "absolute", left: 460, top: 144, width: 360, height: 112, objectFit: "contain" }}
          />
        ) : null}
        <p
          style={{
            position: "absolute",
            left: 120,
            top: textTop,
            width: 1040,
            textAlign: "center",
            fontSize: 56,
            fontWeight: 700,
            lineHeight: 1.2,
            fontFamily: headingFamily,
          }}
        >
          {message}
        </p>
        {contact.length ? (
          <p
            style={{
              position: "absolute",
              left: 120,
              top: textTop + 110,
              width: 1040,
              textAlign: "center",
              fontSize: 22,
              lineHeight: 1.5,
              whiteSpace: "pre-line",
            }}
          >
            {contact.join("\n")}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className="absolute inset-0"
      style={{ background: "var(--background-color)", color: "var(--background-text)", fontFamily: bodyFamily }}
    >
      {kind === "cover" ? (
        <>
          <div style={{ position: "absolute", right: 0, top: 0, width: 440, height: PREVIEW_SLIDE_HEIGHT, background: "var(--primary-color)" }} />
          <div
            style={{ position: "absolute", right: 120, top: 360, width: 420, height: 420, borderRadius: 999, background: "var(--graph-1, var(--primary-color))", opacity: 0.35 }}
          />
          <div
            style={{ position: "absolute", right: 40, top: -80, width: 260, height: 260, borderRadius: 999, background: "var(--graph-2, var(--primary-color))", opacity: 0.45 }}
          />
          {logoSrc ? (
            <img
              src={logoSrc}
              alt=""
              data-testid="brand-preview-logo"
              style={{ position: "absolute", left: 96, top: 64, width: 260, height: 80, objectFit: "contain", objectPosition: "left center" }}
            />
          ) : null}
          <p
            style={{
              position: "absolute",
              left: 96,
              top: 200,
              fontSize: 20,
              fontWeight: 700,
              letterSpacing: 4,
              textTransform: "uppercase",
              color: "var(--primary-color)",
            }}
          >
            {title}
          </p>
          <h3
            data-testid="brand-preview-heading"
            style={{
              position: "absolute",
              left: 96,
              top: 248,
              width: 700,
              fontSize: 76,
              fontWeight: 800,
              lineHeight: 1.05,
              fontFamily: headingFamily,
            }}
          >
            {form.tagline.trim() || "Título da apresentação"}
          </h3>
          <p style={{ position: "absolute", left: 96, top: 470, width: 640, fontSize: 26, opacity: 0.8 }}>
            {form.audience.trim() ? `Para ${form.audience.trim()}` : "Subtítulo com o contexto da apresentação"}
          </p>
        </>
      ) : (
        <ContentSlide form={form} top={top} headingFamily={headingFamily} />
      )}
      {showLogo && logoSrc ? (
        <Logo src={logoSrc} box={logoBox} corner={`${horizontal} ${vertical}`} />
      ) : null}
      {footer ? <Footer form={form} text={footer} /> : null}
    </div>
  );
}

function Footer({ form, text }: { form: BrandKitForm; text: string }) {
  const box = previewFooterBox(form.logoPosition, form.logoSize, form.logoScope);
  return (
    <p
      data-testid="brand-preview-footer"
      style={{
        ...boxStyle(box),
        fontSize: 12,
        lineHeight: `${box.height}px`,
        textAlign: box.align,
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
      }}
    >
      {text}
    </p>
  );
}

function ContentSlide({
  form,
  top,
  headingFamily,
}: {
  form: BrandKitForm;
  top: number;
  headingFamily?: string;
}) {
  const preferred = parseTerms(form.preferredTerms);
  const bullets = [
    preferred[0] ? `Destaque para ${preferred[0]}` : "Crescimento acima da meta em três regiões",
    preferred[1] ? `Foco em ${preferred[1]}` : "Custos operacionais estáveis no período",
    "Próximos passos definidos com as áreas",
  ];
  const chosen = form.graph.filter((color) => color.trim()).length;
  const bars = Math.min(Math.max(chosen, 4), 6);
  return (
    <>
      <h3
        data-testid="brand-preview-heading"
        style={{ position: "absolute", left: 64, top, width: 1100, fontSize: 48, fontWeight: 800, lineHeight: 1.1, fontFamily: headingFamily }}
      >
        Visão geral dos resultados
      </h3>
      <ul style={{ position: "absolute", left: 64, top: top + 110, width: 540, fontSize: 22, lineHeight: 1.45 }}>
        {bullets.map((bullet) => (
          <li key={bullet} style={{ display: "flex", gap: 14, marginBottom: 18 }}>
            <span style={{ marginTop: 12, width: 10, height: 10, flex: "none", borderRadius: 999, background: "var(--primary-color)" }} />
            <span>{bullet}</span>
          </li>
        ))}
      </ul>
      <span
        style={{
          position: "absolute",
          left: 64,
          top: top + 400,
          padding: "10px 20px",
          borderRadius: 8,
          fontSize: 20,
          fontWeight: 700,
          background: "var(--primary-color)",
          color: "var(--primary-text)",
        }}
      >
        +18% no trimestre
      </span>
      <div
        style={{
          position: "absolute",
          left: 680,
          top: top + 100,
          width: 536,
          height: 360,
          borderRadius: 16,
          background: "var(--card-color)",
          border: "2px solid var(--stroke)",
          padding: 28,
        }}
      >
        <p style={{ fontSize: 18, fontWeight: 700 }}>Receita por região</p>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 16, height: 240, marginTop: 24 }}>
          {Array.from({ length: bars }, (_, index) => (
            <div
              key={index}
              data-testid="brand-preview-bar"
              style={{
                flex: 1,
                height: `${45 + ((index * 37) % 55)}%`,
                borderRadius: 6,
                background: `var(--graph-${index})`,
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

export default function BrandPreview({
  form,
  theme,
  logos,
}: {
  form: BrandKitForm;
  theme: TemplateTheme;
  logos: LogoPair;
}) {
  const [active, setActive] = useState<PreviewSlideKind>("cover");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    applyPresentationThemeToElement(rootRef.current, theme);
  }, [theme]);

  const activeLabel = PREVIEW_SLIDES.find((slide) => slide.kind === active)?.label ?? "";

  return (
    <div ref={rootRef} data-testid="brand-preview">
      <div role="tablist" aria-label="Slides da prévia" className="mb-3 flex gap-1 rounded-lg bg-[#F4F4F6] p-1">
        {PREVIEW_SLIDES.map((slide) => (
          <button
            key={slide.kind}
            type="button"
            role="tab"
            id={`brand-preview-tab-${slide.kind}`}
            aria-selected={active === slide.kind}
            aria-controls="brand-preview-panel"
            onClick={() => setActive(slide.kind)}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              active === slide.kind ? "bg-white text-[#0064B0] shadow-sm" : "text-[#6B6B6B] hover:text-[#1F1D2A]"
            }`}
          >
            {slide.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="brand-preview-panel"
        aria-labelledby={`brand-preview-tab-${active}`}
        className="overflow-hidden rounded-xl border border-[#E1E1E5] shadow-md"
      >
        <ScaledSlide label={`Prévia: ${activeLabel}`}>
          <SlideCanvas kind={active} form={form} theme={theme} logos={logos} />
        </ScaledSlide>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {PREVIEW_SLIDES.map((slide) => (
          <button
            key={slide.kind}
            type="button"
            onClick={() => setActive(slide.kind)}
            aria-label={`Ver ${slide.label}`}
            className={`overflow-hidden rounded-lg border-2 text-left transition ${
              active === slide.kind ? "border-[#0064B0]" : "border-transparent opacity-80 hover:opacity-100"
            }`}
          >
            <ScaledSlide label={slide.label}>
              <SlideCanvas kind={slide.kind} form={form} theme={theme} logos={logos} />
            </ScaledSlide>
            <span className="block bg-white px-2 py-1 text-[11px] text-[#6B6B6B]">{slide.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
