import {
  DEFAULT_TEMPLATE_THEME,
  contrastRatio,
  extractBrandLogo,
  extractBrandLogoOptions,
  mixColors,
  type BrandLogoUrls,
  type TemplateTheme,
} from "@/lib/template-theme";
import { LOCAL_FONT_OPTIONS } from "@/components/slide-editor/text/local-fonts";

export const BRAND_VOICE_MAX_LENGTH = 2000;
export const BRAND_NAME_MAX_LENGTH = 80;
export const MIN_TEXT_CONTRAST = 4.5;
export const BRAND_MAX_GRAPH_COLORS = 10;
// Limites das diretrizes de conteúdo, espelhando `utils/brand_kit.py`.
export const BRAND_COMPANY_MAX_LENGTH = 600;
export const BRAND_TAGLINE_MAX_LENGTH = 160;
export const BRAND_AUDIENCE_MAX_LENGTH = 600;
export const BRAND_MAX_TERMS = 30;
export const BRAND_TERM_MAX_LENGTH = 80;
// Aplicação nos slides, espelhando `BrandSlideOptions` em `utils/brand_kit.py`.
export const BRAND_FOOTER_MAX_LENGTH = 120;
export const BRAND_CLOSING_MESSAGE_MAX_LENGTH = 80;
export const BRAND_CLOSING_CONTACT_MAX_LENGTH = 200;
export const BRAND_CLOSING_CONTACT_MAX_LINES = 3;

export type LogoPosition = "top_left" | "top_right" | "bottom_left" | "bottom_right";
export type LogoSize = "small" | "medium" | "large";
export type LogoScope = "all" | "first" | "none";

export const LOGO_POSITION_OPTIONS: Array<[LogoPosition, string]> = [
  ["bottom_right", "Inferior direito"],
  ["bottom_left", "Inferior esquerdo"],
  ["top_right", "Superior direito"],
  ["top_left", "Superior esquerdo"],
];
export const LOGO_SIZE_OPTIONS: Array<[LogoSize, string]> = [
  ["small", "Pequeno"],
  ["medium", "Médio"],
  ["large", "Grande"],
];
export const LOGO_SCOPE_OPTIONS: Array<[LogoScope, string]> = [
  ["all", "Em todos os slides"],
  ["first", "Só na capa"],
  ["none", "Em nenhum slide"],
];

export type BrandSlideOptions = {
  logo_position: LogoPosition;
  logo_size: LogoSize;
  logo_scope: LogoScope;
  footer_text: string | null;
  closing_slide: boolean;
  closing_message: string | null;
  closing_contact: string | null;
};

export const DEFAULT_SLIDE_OPTIONS: BrandSlideOptions = {
  logo_position: "bottom_right",
  logo_size: "medium",
  logo_scope: "all",
  footer_text: null,
  closing_slide: false,
  closing_message: null,
  closing_contact: null,
};

export type BrandFont = { name: string; url: string };

/** Opção do seletor de fonte do kit: fonte enviada ou do catálogo do app. */
export type BrandFontChoice = BrandFont & { group: string };

export const UPLOADED_FONTS_GROUP = "Suas fontes";

/**
 * Categorias do catálogo (`/vendor/fonts/<categoria>/...`), na ordem em que
 * aparecem no seletor. O catálogo é o mesmo do editor e do PPTX
 * (`templates/assets/fonts.json`), então a fonte escolhida sai embutida.
 */
export const CATALOG_FONT_GROUPS: Array<[string, string]> = [
  ["sans_serif", "Sem serifa"],
  ["serif", "Com serifa"],
  ["slab_serif", "Serifa grossa"],
  ["display", "Destaque"],
  ["handwritten", "Manuscrita"],
  ["script", "Cursiva"],
  ["monospace", "Monoespaçada"],
];
const OTHER_CATALOG_GROUP = "Outras";

function catalogGroup(url: string): string {
  const category = /^\/vendor\/fonts\/([^/]+)\//.exec(url)?.[1];
  return CATALOG_FONT_GROUPS.find(([key]) => key === category)?.[1] ?? OTHER_CATALOG_GROUP;
}

/** Fontes enviadas primeiro; depois o catálogo do app, por categoria e nome. */
export function brandFontChoices(
  uploaded: Array<{ font_name?: string | null; font_url?: string | null }>,
  catalog: Array<{ family: string; sourceUrl: string }> = LOCAL_FONT_OPTIONS,
): BrandFontChoice[] {
  const mine = uploaded
    .filter((font) => font.font_name && font.font_url)
    .map((font) => ({ name: font.font_name!, url: font.font_url!, group: UPLOADED_FONTS_GROUP }));
  const order = [...CATALOG_FONT_GROUPS.map(([, label]) => label), OTHER_CATALOG_GROUP];
  const app = catalog
    .map((font) => ({ name: font.family, url: font.sourceUrl, group: catalogGroup(font.sourceUrl) }))
    .sort(
      (a, b) =>
        order.indexOf(a.group) - order.indexOf(b.group) || a.name.localeCompare(b.name, "pt-BR"),
    );
  return [...mine, ...app];
}

function searchKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Filtra por nome ou categoria, sem diferenciar maiúsculas nem acentos. */
export function filterBrandFontChoices(choices: BrandFontChoice[], query: string): BrandFontChoice[] {
  const key = searchKey(query);
  if (!key) return choices;
  return choices.filter(
    (choice) => searchKey(choice.name).includes(key) || searchKey(choice.group).includes(key),
  );
}

/** Estado do formulário; cores vazias significam "deixar o sistema escolher". */
export type BrandKitForm = {
  name: string;
  enabled: boolean;
  primary: string;
  background: string;
  text: string;
  /** Cor dos cartões e da borda; vazio = derivada do fundo. */
  card: string;
  stroke: string;
  /** Cores dos gráficos, na ordem; as que faltarem o sistema completa. */
  graph: string[];
  headingFont: BrandFont | null;
  bodyFont: BrandFont | null;
  voice: string;
  /** Diretrizes de conteúdo: textos livres e termos separados por vírgula ou linha. */
  company: string;
  tagline: string;
  audience: string;
  preferredTerms: string;
  bannedTerms: string;
  logoPosition: LogoPosition;
  logoSize: LogoSize;
  logoScope: LogoScope;
  footerText: string;
  closingSlide: boolean;
  closingMessage: string;
  closingContact: string;
};

export type BrandGuidelines = {
  company?: string | null;
  tagline?: string | null;
  audience?: string | null;
  preferred_terms?: string[];
  banned_terms?: string[];
};

export type BrandKitPayload = {
  name: string;
  enabled: boolean;
  colors: {
    primary: string;
    background?: string;
    text?: string;
    card?: string;
    stroke?: string;
    graph?: string[];
  };
  heading_font?: BrandFont;
  body_font?: BrandFont;
  voice?: string;
  guidelines?: BrandGuidelines;
  slide_options?: BrandSlideOptions;
};

export const EMPTY_BRAND_FORM: BrandKitForm = {
  name: "",
  enabled: true,
  primary: "#0078D4",
  background: "",
  text: "",
  card: "",
  stroke: "",
  graph: [],
  headingFont: null,
  bodyFont: null,
  voice: "",
  company: "",
  tagline: "",
  audience: "",
  preferredTerms: "",
  bannedTerms: "",
  logoPosition: "bottom_right",
  logoSize: "medium",
  logoScope: "all",
  footerText: "",
  closingSlide: false,
  closingMessage: "",
  closingContact: "",
};

function contactLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Opções do formulário no formato da API (textos aparados, vazios = null). */
export function slideOptionsFromForm(form: BrandKitForm): BrandSlideOptions {
  const contact = contactLines(form.closingContact).join("\n");
  return {
    logo_position: form.logoPosition,
    logo_size: form.logoSize,
    logo_scope: form.logoScope,
    footer_text: form.footerText.trim() || null,
    closing_slide: form.closingSlide,
    closing_message: form.closingMessage.trim() || null,
    closing_contact: contact || null,
  };
}

/** Separa termos por vírgula, ponto e vírgula ou linha; apara e tira repetidos. */
export function parseTerms(value: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of value.split(/[,;\n\r]+/)) {
    const term = raw.trim();
    const key = term.toLocaleLowerCase("pt-BR");
    if (!term || seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
  }
  return terms;
}

function termsIssue(value: string): string | undefined {
  const terms = parseTerms(value);
  if (terms.length > BRAND_MAX_TERMS) return `Use no máximo ${BRAND_MAX_TERMS} termos.`;
  if (terms.some((term) => term.length > BRAND_TERM_MAX_LENGTH)) {
    return `Cada termo aceita até ${BRAND_TERM_MAX_LENGTH} caracteres.`;
  }
  return undefined;
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Normaliza "#0a5", "0A5" ou "#00aa55" para "#00aa55"; null se inválido. */
export function normalizeHexInput(value: string): string | null {
  const trimmed = value.trim();
  const match = HEX.exec(trimmed);
  if (!match) return null;
  let digits = match[1].toLowerCase();
  if (digits.length === 3) digits = [...digits].map((c) => c + c).join("");
  return `#${digits}`;
}

export function bestTextOn(surface: string): string {
  return contrastRatio("#000000", surface) >= contrastRatio("#ffffff", surface)
    ? "#000000"
    : "#ffffff";
}

export type BrandFormIssues = {
  primary?: string;
  background?: string;
  text?: string;
  card?: string;
  stroke?: string;
  graph?: string;
  name?: string;
  voice?: string;
  company?: string;
  tagline?: string;
  audience?: string;
  preferredTerms?: string;
  bannedTerms?: string;
  footerText?: string;
  closingMessage?: string;
  closingContact?: string;
  textContrast?: string;
};

/** Validação do formulário, espelhando as regras do backend. */
export function validateBrandForm(form: BrandKitForm): BrandFormIssues {
  const issues: BrandFormIssues = {};
  if (!normalizeHexInput(form.primary)) issues.primary = "Informe uma cor hexadecimal, como #0078D4.";
  if (form.background.trim() && !normalizeHexInput(form.background)) {
    issues.background = "Cor de fundo inválida.";
  }
  if (form.text.trim() && !normalizeHexInput(form.text)) issues.text = "Cor de texto inválida.";
  if (form.card.trim() && !normalizeHexInput(form.card)) issues.card = "Cor dos cartões inválida.";
  if (form.stroke.trim() && !normalizeHexInput(form.stroke)) issues.stroke = "Cor da borda inválida.";
  const graph = form.graph.filter((color) => color.trim());
  if (graph.length > BRAND_MAX_GRAPH_COLORS) {
    issues.graph = `Use no máximo ${BRAND_MAX_GRAPH_COLORS} cores de gráfico.`;
  } else if (graph.some((color) => !normalizeHexInput(color))) {
    issues.graph = "Há uma cor de gráfico inválida.";
  }
  if (form.name.length > BRAND_NAME_MAX_LENGTH) {
    issues.name = `O nome aceita até ${BRAND_NAME_MAX_LENGTH} caracteres.`;
  }
  if (form.voice.length > BRAND_VOICE_MAX_LENGTH) {
    issues.voice = `O tom de voz aceita até ${BRAND_VOICE_MAX_LENGTH} caracteres.`;
  }
  if (form.company.trim().length > BRAND_COMPANY_MAX_LENGTH) {
    issues.company = `A descrição aceita até ${BRAND_COMPANY_MAX_LENGTH} caracteres.`;
  }
  if (/[\n\r]/.test(form.tagline.trim())) {
    issues.tagline = "O slogan precisa caber em uma linha.";
  } else if (form.tagline.trim().length > BRAND_TAGLINE_MAX_LENGTH) {
    issues.tagline = `O slogan aceita até ${BRAND_TAGLINE_MAX_LENGTH} caracteres.`;
  }
  if (form.audience.trim().length > BRAND_AUDIENCE_MAX_LENGTH) {
    issues.audience = `O público-alvo aceita até ${BRAND_AUDIENCE_MAX_LENGTH} caracteres.`;
  }
  const preferredIssue = termsIssue(form.preferredTerms);
  if (preferredIssue) issues.preferredTerms = preferredIssue;
  const bannedIssue = termsIssue(form.bannedTerms);
  if (bannedIssue) issues.bannedTerms = bannedIssue;
  const footer = form.footerText.trim();
  if (/[\n\r]/.test(footer)) issues.footerText = "O rodapé precisa caber em uma linha.";
  else if (footer.length > BRAND_FOOTER_MAX_LENGTH) {
    issues.footerText = `O rodapé aceita até ${BRAND_FOOTER_MAX_LENGTH} caracteres.`;
  }
  const closingMessage = form.closingMessage.trim();
  if (/[\n\r]/.test(closingMessage)) issues.closingMessage = "A mensagem precisa caber em uma linha.";
  else if (closingMessage.length > BRAND_CLOSING_MESSAGE_MAX_LENGTH) {
    issues.closingMessage = `A mensagem aceita até ${BRAND_CLOSING_MESSAGE_MAX_LENGTH} caracteres.`;
  }
  const contact = contactLines(form.closingContact);
  if (contact.length > BRAND_CLOSING_CONTACT_MAX_LINES) {
    issues.closingContact = `Use no máximo ${BRAND_CLOSING_CONTACT_MAX_LINES} linhas.`;
  } else if (contact.join("\n").length > BRAND_CLOSING_CONTACT_MAX_LENGTH) {
    issues.closingContact = `O contato aceita até ${BRAND_CLOSING_CONTACT_MAX_LENGTH} caracteres.`;
  }
  const background = normalizeHexInput(form.background) ?? "#ffffff";
  const text = normalizeHexInput(form.text);
  if (text && contrastRatio(text, background) < MIN_TEXT_CONTRAST) {
    issues.textContrast =
      "Contraste do texto abaixo de 4,5:1 sobre o fundo: o sistema vai trocar por preto ou branco.";
  }
  return issues;
}

export function hasBlockingIssues(issues: BrandFormIssues): boolean {
  return Boolean(
    issues.primary ||
      issues.background ||
      issues.text ||
      issues.card ||
      issues.stroke ||
      issues.graph ||
      issues.name ||
      issues.voice ||
      issues.company ||
      issues.tagline ||
      issues.audience ||
      issues.preferredTerms ||
      issues.bannedTerms ||
      issues.footerText ||
      issues.closingMessage ||
      issues.closingContact,
  );
}

export function toBrandKitPayload(form: BrandKitForm): BrandKitPayload {
  const colors: BrandKitPayload["colors"] = {
    primary: normalizeHexInput(form.primary) ?? form.primary,
  };
  const background = normalizeHexInput(form.background);
  const text = normalizeHexInput(form.text);
  if (background) colors.background = background;
  if (text) colors.text = text;
  const card = normalizeHexInput(form.card);
  const stroke = normalizeHexInput(form.stroke);
  const graph = form.graph
    .map((color) => normalizeHexInput(color))
    .filter((color): color is string => Boolean(color));
  if (card) colors.card = card;
  if (stroke) colors.stroke = stroke;
  if (graph.length) colors.graph = graph;
  const payload: BrandKitPayload = {
    name: form.name.trim(),
    enabled: form.enabled,
    colors,
  };
  if (form.headingFont) payload.heading_font = form.headingFont;
  if (form.bodyFont) payload.body_font = form.bodyFont;
  const voice = form.voice.trim();
  if (voice) payload.voice = voice;
  const guidelines: BrandGuidelines = {};
  const company = form.company.trim();
  const tagline = form.tagline.trim();
  const audience = form.audience.trim();
  const preferred = parseTerms(form.preferredTerms);
  const banned = parseTerms(form.bannedTerms);
  if (company) guidelines.company = company;
  if (tagline) guidelines.tagline = tagline;
  if (audience) guidelines.audience = audience;
  if (preferred.length) guidelines.preferred_terms = preferred;
  if (banned.length) guidelines.banned_terms = banned;
  if (Object.keys(guidelines).length) payload.guidelines = guidelines;
  const slideOptions = slideOptionsFromForm(form);
  // Só envia quando difere do padrão; o backend trata ausência como padrão.
  if (JSON.stringify(slideOptions) !== JSON.stringify(DEFAULT_SLIDE_OPTIONS)) {
    payload.slide_options = slideOptions;
  }
  return payload;
}

type KitLike = {
  name: string;
  enabled: boolean;
  colors: Record<string, unknown>;
  heading_font?: { name?: string; url?: string } | null;
  body_font?: { name?: string; url?: string } | null;
  voice?: string | null;
  guidelines?: BrandGuidelines | null;
  slide_options?: Partial<BrandSlideOptions> | null;
};

export function brandFormFromKit(kit: KitLike): BrandKitForm {
  const color = (key: string) => (typeof kit.colors[key] === "string" ? (kit.colors[key] as string) : "");
  return {
    name: kit.name ?? "",
    enabled: kit.enabled,
    primary: color("primary") || EMPTY_BRAND_FORM.primary,
    background: color("background"),
    text: color("text"),
    card: color("card"),
    stroke: color("stroke"),
    graph: Array.isArray(kit.colors.graph)
      ? (kit.colors.graph as unknown[]).filter((value): value is string => typeof value === "string")
      : [],
    headingFont: kit.heading_font?.name
      ? { name: kit.heading_font.name, url: kit.heading_font.url ?? "" }
      : null,
    bodyFont: kit.body_font?.name
      ? { name: kit.body_font.name, url: kit.body_font.url ?? "" }
      : null,
    voice: kit.voice ?? "",
    company: kit.guidelines?.company ?? "",
    tagline: kit.guidelines?.tagline ?? "",
    audience: kit.guidelines?.audience ?? "",
    preferredTerms: (kit.guidelines?.preferred_terms ?? []).join(", "),
    bannedTerms: (kit.guidelines?.banned_terms ?? []).join(", "),
    ...slideOptionsToForm({ ...DEFAULT_SLIDE_OPTIONS, ...(kit.slide_options ?? {}) }),
  };
}

function slideOptionsToForm(options: BrandSlideOptions) {
  return {
    logoPosition: options.logo_position,
    logoSize: options.logo_size,
    logoScope: options.logo_scope,
    footerText: options.footer_text ?? "",
    closingSlide: options.closing_slide,
    closingMessage: options.closing_message ?? "",
    closingContact: options.closing_contact ?? "",
  };
}

// --- Prévia dos slides (mesma geometria de `utils/brand_kit.py`) --------------

export const PREVIEW_SLIDE_WIDTH = 1280;
export const PREVIEW_SLIDE_HEIGHT = 720;
const PREVIEW_MARGIN = 32;
const PREVIEW_LOGO_BOX = { width: 180, height: 56 };
const PREVIEW_LOGO_SCALE: Record<LogoSize, number> = { small: 2 / 3, medium: 1, large: 4 / 3 };
const PREVIEW_FOOTER_HEIGHT = 20;
const PREVIEW_FOOTER_GAP = 16;

export type PreviewSlideKind = "cover" | "content" | "closing";
export type PreviewBox = { left: number; top: number; width: number; height: number };

/** Se o logo aparece no slide, conforme o escopo (`first` = só a capa). */
export function previewShowsLogo(scope: LogoScope, kind: PreviewSlideKind): boolean {
  if (kind === "closing") return true;
  return scope === "all" || (scope === "first" && kind === "cover");
}

/** Caixa do logo no canvas 1280x720: canto, margem de 32 px e escala do tamanho. */
export function previewLogoBox(position: LogoPosition, size: LogoSize): PreviewBox {
  const width = Math.round(PREVIEW_LOGO_BOX.width * PREVIEW_LOGO_SCALE[size]);
  const height = Math.round(PREVIEW_LOGO_BOX.height * PREVIEW_LOGO_SCALE[size]);
  const [vertical, horizontal] = position.split("_");
  return {
    left: horizontal === "left" ? PREVIEW_MARGIN : PREVIEW_SLIDE_WIDTH - PREVIEW_MARGIN - width,
    top: vertical === "top" ? PREVIEW_MARGIN : PREVIEW_SLIDE_HEIGHT - PREVIEW_MARGIN - height,
    width,
    height,
  };
}

/** Caixa do rodapé: no pé, do lado oposto ao logo quando ele está embaixo. */
export function previewFooterBox(
  position: LogoPosition,
  size: LogoSize,
  scope: LogoScope,
): PreviewBox & { align: "left" | "right" } {
  const logoAtBottom = scope !== "none" && position.startsWith("bottom");
  const logoSpace = logoAtBottom
    ? Math.round(PREVIEW_LOGO_BOX.width * PREVIEW_LOGO_SCALE[size]) + PREVIEW_FOOTER_GAP
    : 0;
  const logoLeft = logoAtBottom && position === "bottom_left";
  return {
    left: PREVIEW_MARGIN + (logoLeft ? logoSpace : 0),
    top: PREVIEW_SLIDE_HEIGHT - PREVIEW_MARGIN - PREVIEW_FOOTER_HEIGHT,
    width: PREVIEW_SLIDE_WIDTH - 2 * PREVIEW_MARGIN - logoSpace,
    height: PREVIEW_FOOTER_HEIGHT,
    align: logoLeft ? "right" : "left",
  };
}

/** Tema de prévia aproximado do que o backend deriva; válido mesmo com campos vazios. */
export function buildPreviewTheme(form: BrandKitForm): TemplateTheme {
  const primary = normalizeHexInput(form.primary) ?? DEFAULT_TEMPLATE_THEME.primary;
  const background = normalizeHexInput(form.background) ?? "#ffffff";
  const wantedText = normalizeHexInput(form.text);
  const backgroundText =
    wantedText && contrastRatio(wantedText, background) >= MIN_TEXT_CONTRAST
      ? wantedText
      : bestTextOn(background);
  const theme: TemplateTheme = {
    ...DEFAULT_TEMPLATE_THEME,
    primary,
    background,
    card: normalizeHexInput(form.card) ?? mixColors(background, backgroundText, 0.06),
    stroke: normalizeHexInput(form.stroke) ?? mixColors(background, backgroundText, 0.16),
    primary_text: bestTextOn(primary),
    background_text: backgroundText,
  };
  const chosen = form.graph
    .map((color) => normalizeHexInput(color))
    .filter((color): color is string => Boolean(color));
  const automatic = [primary, mixColors(primary, "#ffffff", 0.25), mixColors(primary, "#000000", 0.25), mixColors(primary, "#ffffff", 0.5)];
  const graph = [...chosen, ...automatic.slice(chosen.length)].slice(0, 4);
  graph.forEach((color, index) => {
    theme[`graph_${index}` as "graph_0"] = color;
  });
  if (form.bodyFont?.name && form.bodyFont.url) {
    theme.fonts = { textFont: { name: form.bodyFont.name, url: form.bodyFont.url } };
  }
  return theme;
}

export type LogoPair = { forLight: string | null; forDark: string | null };

/**
 * Escolhe o logo pela luminância do fundo. `forLight` é o logo para fundo claro
 * (API: variant=light); `forDark`, para fundo escuro (variant=dark). Sem o
 * logo ideal, usa o outro.
 */
export function pickLogoForBackground(background: string, logos: LogoPair): string | null {
  const hex = normalizeHexInput(background) ?? "#ffffff";
  const isLightBackground = contrastRatio(hex, "#000000") > contrastRatio(hex, "#ffffff");
  return isLightBackground
    ? logos.forLight ?? logos.forDark
    : logos.forDark ?? logos.forLight;
}

/** Margem (px do canvas 1280x720) entre o logo e a borda do slide. */
export const BRAND_LOGO_MARGIN = 32;
/** Caixa máxima do logo no canvas 1280x720. */
export const BRAND_LOGO_MAX_WIDTH = 180;
export const BRAND_LOGO_MAX_HEIGHT = 56;

/** Fator do tamanho escolhido no kit (mesma escala do servidor e da prévia). */
const OVERLAY_SIZE_SCALE: Record<LogoSize, number> = { small: 2 / 3, medium: 1, large: 4 / 3 };
/** A capa e o encerramento mostram o logo maior (o slide de encerramento do kit usa 2x). */
export const BRAND_LOGO_HIGHLIGHT_SCALE = 1.5;

export type BrandLogoPlacement = {
  position: LogoPosition;
  maxWidth: number;
  maxHeight: number;
};

/**
 * Onde e quão grande o logo vai na camada fixa do modo Inteligente, ou null quando não
 * deve aparecer. Respeita `logo_position`, `logo_size` e `logo_scope` do kit; a capa
 * (índice 0) e o último slide saem maiores. Escopo `none` desliga tudo; `first` só a capa.
 * Sem opções no tema (deck antigo), vale o padrão: canto inferior direito, médio, todos.
 */
export function brandLogoPlacement(
  theme: unknown,
  slideIndex: number | null | undefined,
  slideCount: number | null | undefined,
): BrandLogoPlacement | null {
  const options = extractBrandLogoOptions(theme) ?? {
    position: "bottom_right" as LogoPosition,
    size: "medium" as LogoSize,
    scope: "all" as LogoScope,
  };
  const index = typeof slideIndex === "number" ? slideIndex : null;
  const isCover = index === 0;
  const isClosing =
    index !== null && typeof slideCount === "number" && slideCount > 1 && index === slideCount - 1;
  if (options.scope === "none") return null;
  if (options.scope === "first" && !isCover) return null;
  const scale =
    OVERLAY_SIZE_SCALE[options.size] * (isCover || isClosing ? BRAND_LOGO_HIGHLIGHT_SCALE : 1);
  return {
    position: options.position,
    maxWidth: Math.round(BRAND_LOGO_MAX_WIDTH * scale),
    maxHeight: Math.round(BRAND_LOGO_MAX_HEIGHT * scale),
  };
}

/**
 * Escolhe o logo a desenhar sobre os slides de uma apresentação, a partir do
 * tema bruto da API ou do normalizado que o Redux guarda (os dois carregam o
 * logo, ver `extractBrandLogo`). O fundo vem das cores do próprio tema.
 * Devolve null quando não há o que desenhar.
 */
export function pickBrandLogoSrc(theme: unknown): string | null {
  const logo = extractBrandLogo(theme);
  if (!logo) return null;
  const record = theme as Record<string, any>;
  const background = record.data?.colors?.background ?? record.background;
  const variant = pickBrandLogoVariant(background, logo);
  return variant ? logo[variant] : null;
}

/**
 * `light` (logo para fundo claro) ou `dark`, pela luminância do fundo, com o
 * outro como reserva. Mesma regra de `pick_logo_variant` no servidor.
 */
export function pickBrandLogoVariant(
  background: unknown,
  logo: Pick<BrandLogoUrls, "light" | "dark"> | null | undefined,
): "light" | "dark" | null {
  if (!logo) return null;
  const hex = normalizeHexInput(typeof background === "string" ? background : "") ?? "#ffffff";
  const isLight = contrastRatio(hex, "#000000") > contrastRatio(hex, "#ffffff");
  const order: Array<"light" | "dark"> = isLight ? ["light", "dark"] : ["dark", "light"];
  return order.find((variant) => !!logo[variant]) ?? null;
}

/**
 * A camada fixa do logo (`BrandLogoOverlay`) só vale onde o logo não é um
 * elemento do slide: apresentações antigas (sem `mode: "element"`) e slides em
 * HTML do modo Inteligente. Nos demais, o logo está no `ui` do slide e quem
 * decide onde ele fica (ou se existe) é o usuário.
 */
export function shouldDrawBrandLogoOverlay(theme: unknown, slide?: unknown): boolean {
  const logo = extractBrandLogo(theme);
  if (!logo) return false;
  if (logo.mode !== "element") return true;
  const record = slide && typeof slide === "object" ? (slide as Record<string, any>) : null;
  const html = record?.html_content;
  const ui = record?.ui;
  const hasEditableUi =
    !!ui && typeof ui === "object" && (Array.isArray(ui.components) || Array.isArray(ui.elements));
  return (typeof html === "string" && html.trim() !== "") || !hasEditableUi;
}

/** Status do kit no servidor (`GET /api/v1/ppt/brand-kit/status`). */
export type BrandKitStatus = { generation_enabled: boolean; plan_allowed?: boolean };

/**
 * Aviso quando o plano da conta não inclui o Kit de Marca, ou null.
 * Servidor antigo (sem `plan_allowed`) não bloqueia.
 */
export function brandKitPlanNotice(status: BrandKitStatus | null): string | null {
  if (!status || status.plan_allowed !== false) return null;
  return "O Kit de Marca está disponível nos planos pagos. Assine um plano para criar ou alterar o kit e aplicá-lo às novas apresentações.";
}

// --- Importar de um site ------------------------------------------------------

export type BrandImportLogo = {
  format: "png" | "jpeg" | "svg";
  data_base64: string;
  /** Slot sugerido pelo brilho do logo: `dark` = logo claro, para fundo escuro. */
  variant: "light" | "dark";
  source_url: string;
};

export type BrandImportSuggestion = {
  source_url: string;
  name: string | null;
  colors: { primary?: string; background?: string; text?: string; graph?: string[] };
  heading_font: BrandFont | null;
  body_font: BrandFont | null;
  unmatched_fonts: string[];
  logo: BrandImportLogo | null;
  stylesheets_read: number;
  /** Só na importação de PowerPoint: sugeridos pela IA a partir do texto dos slides. */
  voice?: string | null;
  guidelines?: BrandGuidelines | null;
};

/** Resposta de `POST /brand-kit/import-pptx`. */
export type BrandPptxImportResult = {
  source_name: string;
  name: string | null;
  theme_name: string | null;
  colors: { primary?: string; background?: string; text?: string; graph?: string[] };
  heading_font: BrandFont | null;
  body_font: BrandFont | null;
  unmatched_fonts: string[];
  logo: BrandImportLogo | null;
  voice: string | null;
  guidelines: BrandGuidelines | null;
  ai_used: boolean;
  slides_read: number;
};

/** A importação de PowerPoint usa a mesma revisão e o mesmo "Aplicar ao kit" do site. */
export function brandImportFromPptx(result: BrandPptxImportResult): BrandImportSuggestion {
  return {
    source_url: result.source_name,
    name: result.name,
    colors: result.colors,
    heading_font: result.heading_font,
    body_font: result.body_font,
    unmatched_fonts: result.unmatched_fonts,
    logo: result.logo,
    stylesheets_read: 0,
    voice: result.voice,
    guidelines: result.guidelines,
  };
}

/** Aceita só arquivos .pptx (o PowerPoint antigo, .ppt, não é um pacote legível). */
export function isPptxFileName(name: string): boolean {
  return /\.pptx$/i.test(name.trim());
}

/** O que a sugestão traz, em palavras, para o resumo antes de aplicar. */
export function describeBrandImport(suggestion: BrandImportSuggestion): string[] {
  const found: string[] = [];
  if (suggestion.name) found.push("nome");
  if (suggestion.colors.primary) found.push("cor principal");
  if (suggestion.colors.background) found.push("cor de fundo");
  if (suggestion.colors.text) found.push("cor do texto");
  if (suggestion.heading_font) found.push("fonte dos títulos");
  if (suggestion.body_font) found.push("fonte do texto");
  if ((suggestion.colors.graph ?? []).length > 1) found.push("cores dos gráficos");
  if (suggestion.logo) found.push("logo");
  if (suggestion.voice) found.push("tom de voz");
  const guidelines = suggestion.guidelines;
  if (guidelines && (guidelines.company || guidelines.tagline || guidelines.audience || guidelines.preferred_terms?.length)) {
    found.push("diretrizes de conteúdo");
  }
  return found;
}

/** Aplica só o que a sugestão encontrou; o resto do formulário continua. */
export function applyBrandImport(form: BrandKitForm, suggestion: BrandImportSuggestion): BrandKitForm {
  const next: BrandKitForm = { ...form };
  if (suggestion.name) next.name = suggestion.name.slice(0, 80);
  for (const key of ["primary", "background", "text"] as const) {
    const color = normalizeHexInput(suggestion.colors[key] ?? "");
    if (color) next[key] = color;
  }
  if (suggestion.heading_font) next.headingFont = { ...suggestion.heading_font };
  if (suggestion.body_font) next.bodyFont = { ...suggestion.body_font };
  const graph = (suggestion.colors.graph ?? [])
    .map((color) => normalizeHexInput(color))
    .filter((color): color is string => Boolean(color))
    .slice(0, 10);
  if (graph.length > 1) next.graph = graph;
  // Texto que a pessoa já escreveu não é trocado pela sugestão da IA: só campos vazios.
  if (suggestion.voice && !form.voice.trim()) next.voice = suggestion.voice;
  const guidelines = suggestion.guidelines;
  if (guidelines) {
    if (guidelines.company && !form.company.trim()) next.company = guidelines.company;
    if (guidelines.tagline && !form.tagline.trim()) next.tagline = guidelines.tagline;
    if (guidelines.audience && !form.audience.trim()) next.audience = guidelines.audience;
    if (guidelines.preferred_terms?.length && !form.preferredTerms.trim()) {
      next.preferredTerms = guidelines.preferred_terms.join(", ");
    }
  }
  return next;
}

const LOGO_MIME: Record<BrandImportLogo["format"], string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
};

/** Endereço `data:` para mostrar o logo importado antes de enviá-lo. */
export function brandImportLogoDataUrl(logo: BrandImportLogo): string {
  return `data:${LOGO_MIME[logo.format]};base64,${logo.data_base64}`;
}

/** Arquivo pronto para o envio de logo de sempre (mesma validação do backend). */
export function brandImportLogoFile(logo: BrandImportLogo): File {
  const binary = atob(logo.data_base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const extension = logo.format === "jpeg" ? "jpg" : logo.format;
  return new File([bytes], `logo-importado.${extension}`, { type: LOGO_MIME[logo.format] });
}
