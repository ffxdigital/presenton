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
export type BrandFontChoice = BrandFont & { group: string; local?: boolean };

export const UPLOADED_FONTS_GROUP = "Suas fontes";
/** Fontes do Office: usadas pelo nome, sem arquivo; não vão embutidas no PowerPoint exportado. */
export const OFFICE_FONTS_GROUP = "Do seu computador";
export const OFFICE_FONT_NAMES = [
  "Aptos", "Arial", "Arial Narrow", "Bahnschrift", "Book Antiqua", "Calibri", "Calibri Light",
  "Candara", "Cambria", "Century Gothic", "Comic Sans MS", "Consolas", "Constantia", "Corbel",
  "Courier New", "Franklin Gothic Medium", "Garamond", "Georgia", "Gill Sans MT", "Impact",
  "Lucida Sans", "Palatino Linotype", "Rockwell", "Segoe UI", "Segoe UI Light", "Tahoma",
  "Times New Roman", "Trebuchet MS", "Verdana",
];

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
  const office = OFFICE_FONT_NAMES.map((name) => ({
    name,
    url: "",
    group: OFFICE_FONTS_GROUP,
    local: true,
  }));
  return [...mine, ...app, ...office];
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
  // O encerramento é sempre incluído (IA-1B): não é mais uma escolha do kit.
  closingSlide: true,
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
    closing_slide: true,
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
    closingSlide: true,
    closingMessage: options.closing_message ?? "",
    closingContact: options.closing_contact ?? "",
  };
}

// --- Prévia dos slides (mesma geometria de `utils/brand_kit.py`) --------------

export const PREVIEW_SLIDE_WIDTH = 1280;
export const PREVIEW_SLIDE_HEIGHT = 720;
const PREVIEW_MARGIN = 32;
const PREVIEW_LOGO_SCALE: Record<LogoSize, number> = { small: 2 / 3, medium: 1, large: 1 };
const PREVIEW_FOOTER_HEIGHT = 20;
const PREVIEW_FOOTER_GAP = 16;

export type PreviewSlideKind = "cover" | "content" | "closing";
export type PreviewBox = { left: number; top: number; width: number; height: number };

/** Se o logo aparece no slide, conforme o escopo (`first` = só a capa). */
export function previewShowsLogo(scope: LogoScope, kind: PreviewSlideKind): boolean {
  if (kind === "closing") return true;
  return scope === "all" || (scope === "first" && kind === "cover");
}

/** Caixa do logo no canvas 1280x720: canto, margem de 32 px e limites da IA-1G. */
export function previewLogoBox(
  position: LogoPosition,
  size: LogoSize,
  kind: PreviewSlideKind = "content",
): PreviewBox {
  const maxHeight = kind === "content" ? BRAND_LOGO_CONTENT_HEIGHT : BRAND_LOGO_MAX_HEIGHT;
  const width = Math.round(BRAND_LOGO_MAX_WIDTH * PREVIEW_LOGO_SCALE[size]);
  const height = Math.round(maxHeight * PREVIEW_LOGO_SCALE[size]);
  const [vertical, horizontal] = (kind === "cover" ? "top_left" : position).split("_");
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
    ? Math.round(BRAND_LOGO_MAX_WIDTH * PREVIEW_LOGO_SCALE[size]) + PREVIEW_FOOTER_GAP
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
/** IA-1G: largura até 25% do slide; altura até 8% na capa e no encerramento e 5% nos internos. */
export const BRAND_LOGO_MAX_WIDTH = 320;
export const BRAND_LOGO_MAX_HEIGHT = 56;
export const BRAND_LOGO_CONTENT_HEIGHT = 36;

/** Fator do tamanho escolhido no kit (mesma escala do servidor e da prévia). */
const OVERLAY_SIZE_SCALE: Record<LogoSize, number> = { small: 2 / 3, medium: 1, large: 1 };

export type BrandLogoPlacement = {
  position: LogoPosition;
  maxWidth: number;
  maxHeight: number;
};

/**
 * Onde e quão grande o logo vai na camada fixa do modo Inteligente, ou null quando não
 * deve aparecer. Respeita `logo_position`, `logo_size` e `logo_scope` do kit; a capa
 * (índice 0) vai no canto superior esquerdo; ela e o último slide saem maiores. Escopo `none` desliga tudo; `first` só a capa.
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
  const scale = OVERLAY_SIZE_SCALE[options.size];
  const height = isCover || isClosing ? BRAND_LOGO_MAX_HEIGHT : BRAND_LOGO_CONTENT_HEIGHT;
  return {
    position: isCover ? "top_left" : options.position,
    maxWidth: Math.round(BRAND_LOGO_MAX_WIDTH * scale),
    maxHeight: Math.round(height * scale),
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
  colors: { primary?: string; background?: string; text?: string; card?: string; stroke?: string };
  /** 4 a 6 cores de gráficos, a primeira é a principal. */
  graph?: string[];
  /** Cores de marca realmente encontradas além da principal, da mais à menos usada (IA-1C, C4). */
  accents?: string[];
  heading_font: BrandFont | null;
  body_font: BrandFont | null;
  unmatched_fonts: string[];
  /** Fonte que o site usa e a mais parecida do app que entrou no lugar dela. */
  font_substitutions?: Array<{ detected: string; used: string }>;
  footer_text?: string | null;
  closing_contact?: string | null;
  logo: BrandImportLogo | null;
  stylesheets_read: number;
  /** Texto do site (descrição, títulos, parágrafos) para a IA escrever a apresentação. */
  site_summary?: string | null;
};

/** Pedido da apresentação de exemplo: a IA fala da empresa com o que o site diz dela. */
export function brandSampleDeckPrompt(suggestion: BrandImportSuggestion): string {
  const company = suggestion.name?.trim() || suggestion.source_url;
  const lines = [
    `Crie uma apresentação institucional de ${company}, apresentando a empresa a um cliente novo.`,
    "Use só o que o site da empresa diz abaixo; não invente números, clientes nem prêmios.",
  ];
  const summary = suggestion.site_summary?.trim();
  if (summary) lines.push("", "Conteúdo do site:", summary);
  return lines.join("\n");
}

/** O que a sugestão traz, em palavras, para o resumo antes de aplicar. */
export function describeBrandImport(suggestion: BrandImportSuggestion): string[] {
  const found: string[] = [];
  if (suggestion.name) found.push("nome");
  if (suggestion.colors.primary) found.push("cor principal");
  if (suggestion.colors.background) found.push("cor de fundo");
  if (suggestion.colors.text) found.push("cor do texto");
  if (suggestion.graph?.length) found.push("cores dos gráficos");
  if (suggestion.heading_font) found.push("fonte dos títulos");
  if (suggestion.body_font) found.push("fonte do texto");
  if (suggestion.logo) found.push("logo");
  return found;
}

const GENERIC_FONTS = new Set(
  ["Calibri", "Calibri Light", "Aptos", "Aptos Display", "Arial", "Times New Roman", "Segoe UI", "Cambria", "Verdana", "Tahoma", "Georgia"].map(
    (name) => name.toLowerCase(),
  ),
);

/** Nome da fonte como a empresa a usa (antes de o app trocar pela mais parecida do catálogo). */
function detectedFontName(suggestion: BrandImportSuggestion, font: BrandFont): string {
  return suggestion.font_substitutions?.find((item) => item.used === font.name)?.detected ?? font.name;
}

export function isGenericBrandFont(suggestion: BrandImportSuggestion, font: BrandFont | null): boolean {
  return Boolean(font) && GENERIC_FONTS.has(detectedFontName(suggestion, font!).toLowerCase());
}

type FontPick = { font: BrandFont | null; from: BrandImportSuggestion | null };

/** Fonte própria da marca ganha de genérica; entre duas próprias diferentes, vale a da apresentação. */
function pickFont(
  siteFont: BrandFont | null,
  site: BrandImportSuggestion,
  deckFont: BrandFont | null,
  deck: BrandImportSuggestion,
): FontPick {
  if (!siteFont) return { font: deckFont, from: deckFont ? deck : null };
  if (!deckFont) return { font: siteFont, from: site };
  const siteGeneric = isGenericBrandFont(site, siteFont);
  const deckGeneric = isGenericBrandFont(deck, deckFont);
  if (siteGeneric && !deckGeneric) return { font: deckFont, from: deck };
  if (deckGeneric && !siteGeneric) return { font: siteFont, from: site };
  return { font: deckFont, from: deck };
}

/**
 * Junta a leitura do site com a da apresentação (IA-1C, C1). O que decide cada item:
 * 1. nome: o que a pessoa digitou (tratado em `applyBrandImport`); vazio, o do site e, sem ele, o da apresentação;
 * 2. logo: o do site; sem ele, o da apresentação;
 * 3. cores: a apresentação é a base (principal, fundo, texto, cartão, borda e destaques). Sem cor de marca nela
 *    (tema padrão do Office sem cor nos slides), vale o site. Cores do site fora da apresentação entram como
 *    candidatas a destaque, depois dos destaques dela;
 * 4. fontes: própria da marca ganha de genérica; duas próprias e diferentes, vale a da apresentação;
 * 5. rodapé: nunca vem da importação.
 */
export function mergeBrandImports(
  site: BrandImportSuggestion | null,
  deck: BrandImportSuggestion | null,
): BrandImportSuggestion | null {
  if (!site || !deck) return site ?? deck;
  const deckHasColors = Boolean(deck.colors.primary);
  const base = deckHasColors ? deck : site;
  const known = new Set<string>();
  const accents: string[] = [];
  const addAccent = (color: string | undefined) => {
    const hex = normalizeHexInput(color ?? "");
    if (!hex || known.has(hex)) return;
    known.add(hex);
    accents.push(hex);
  };
  addAccent(base.colors.primary);
  for (const color of base.accents ?? []) addAccent(color);
  if (deckHasColors) {
    addAccent(site.colors.primary);
    for (const color of site.accents ?? []) addAccent(color);
  }
  const primary = normalizeHexInput(base.colors.primary ?? "");
  const heading = pickFont(site.heading_font, site, deck.heading_font, deck);
  const body = pickFont(site.body_font, site, deck.body_font, deck);
  const usedFonts = [heading.font?.name, body.font?.name];
  const substitutions = [...(site.font_substitutions ?? []), ...(deck.font_substitutions ?? [])].filter(
    (item, index, all) => usedFonts.includes(item.used) && all.findIndex((other) => other.detected === item.detected) === index,
  );
  return {
    source_url: site.source_url,
    name: site.name ?? deck.name,
    colors: { ...base.colors },
    graph: base.graph,
    accents: accents.filter((color) => color !== primary),
    heading_font: heading.font,
    body_font: body.font,
    unmatched_fonts: Array.from(new Set([...site.unmatched_fonts, ...deck.unmatched_fonts])),
    font_substitutions: substitutions,
    logo: site.logo ?? deck.logo,
    stylesheets_read: site.stylesheets_read,
    site_summary: site.site_summary,
    // O rodapé e o contato nunca vêm da importação (IA-1C, C7).
  };
}

/** De onde vieram as fontes encontradas: dá o título do grupo no topo da lista de fontes. */
export type BrandImportSource = "site" | "pptx" | "both";

export function foundFontsGroupLabel(source: BrandImportSource): string {
  if (source === "site") return "Fontes encontradas no seu site";
  if (source === "pptx") return "Fontes encontradas na sua apresentação";
  return "Fontes encontradas na sua empresa";
}

function neutralTone(text: string, lightness: number): string {
  const [hue, , saturation] = rgbToHls(...hexToRgb(text));
  return hlsToHex(hue, lightness, Math.min(saturation, 0.1));
}

/**
 * As seis cores dos elementos (gráficos, tabelas, detalhes), na ordem em que a IA as usa (IA-1C, C4):
 * Cor 1 = principal; Cor 2 a 4 = os destaques da marca; faltando destaque, um tom mais escuro e um mais claro
 * da principal; Cor 5 e 6 = cinza claro e cinza escuro derivados da cor do texto.
 */
export function brandElementColors(primaryInput: string, accents: string[] = [], textInput = ""): string[] {
  const primary = normalizeHexInput(primaryInput) ?? "#0078D4";
  const colors = [primary];
  for (const accent of accents) {
    const hex = normalizeHexInput(accent);
    if (hex && !colors.includes(hex) && colors.length < 4) colors.push(hex);
  }
  const [hue, lightness, saturation] = rgbToHls(...hexToRgb(primary));
  const tones = [
    hlsToHex(hue, Math.max(0.12, lightness - 0.15), saturation),
    hlsToHex(hue, Math.min(0.9, lightness + 0.2), saturation),
    hlsToHex(hue, Math.max(0.08, lightness - 0.28), saturation),
    hlsToHex(hue, Math.min(0.94, lightness + 0.32), saturation),
  ];
  for (const tone of tones) {
    if (colors.length < 4 && !colors.includes(tone)) colors.push(tone);
  }
  const text = normalizeHexInput(textInput) ?? "#111827";
  colors.push(neutralTone(text, 0.82), neutralTone(text, 0.35));
  return colors.slice(0, 6);
}

/** Campos do formulário que a pessoa já mexeu à mão: a importação não os sobrescreve. */
export type BrandProtectedFields = ReadonlySet<keyof BrandKitForm>;

/**
 * Aplica o que a sugestão encontrou e completa o resto da paleta (IA-1C, A5): sem pedir confirmação.
 * O nome digitado nunca é trocado; campos editados à mão (`protect`) ficam como estão.
 * Rodapé e contato não vêm da importação.
 */
export function applyBrandImport(
  form: BrandKitForm,
  suggestion: BrandImportSuggestion,
  protect: BrandProtectedFields = new Set(),
): BrandKitForm {
  const next: BrandKitForm = { ...form };
  const free = (key: keyof BrandKitForm) => !protect.has(key);
  if (suggestion.name && !form.name.trim()) next.name = suggestion.name.slice(0, 80);
  for (const key of ["primary", "background", "text", "card", "stroke"] as const) {
    const color = normalizeHexInput(suggestion.colors[key] ?? "");
    if (color && free(key)) next[key] = color;
  }
  if (free("graph") && (suggestion.colors.primary || (suggestion.graph ?? []).length)) {
    const accents = suggestion.accents ?? (suggestion.graph ?? []).slice(1);
    const settled = withDerivedPalette({ ...next, graph: [] });
    next.graph = brandElementColors(next.primary, accents, settled.text);
  }
  if (suggestion.heading_font && free("headingFont")) next.headingFont = { ...suggestion.heading_font };
  if (suggestion.body_font && free("bodyFont")) next.bodyFont = { ...suggestion.body_font };
  return withDerivedPalette(next);
}

/** Depois de importar, o kit fica com UMA fonte (IA-1D, item 5): a do texto, ou a única achada.
 *  A fonte dos títulos só entra quando a pessoa liga "Fontes diferentes para título e texto". */
export function singleFontAfterImport(
  applied: BrandKitForm,
  suggestion: Pick<BrandImportSuggestion, "heading_font" | "body_font">,
  protect: BrandProtectedFields = new Set(),
): BrandKitForm {
  const next: BrandKitForm = { ...applied };
  if (!protect.has("headingFont")) next.headingFont = null;
  if (!protect.has("bodyFont") && !suggestion.body_font && suggestion.heading_font) {
    next.bodyFont = { ...suggestion.heading_font };
  }
  return next;
}

/** A outra fonte encontrada (diferente da do texto), para os títulos ao ligar o interruptor. */
export function foundHeadingFont(found: readonly BrandFont[], body: BrandFont | null): BrandFont | null {
  return found.find((font) => font.name !== body?.name) ?? null;
}

/** "Sua fonte é X. Usei Y, a mais parecida. Se você tiver o arquivo, envie." */
export function fontSubstitutionNotice(suggestion: Pick<BrandImportSuggestion, "font_substitutions">): string[] {
  return (suggestion.font_substitutions ?? []).map(
    ({ detected, used }) =>
      `Sua fonte é ${detected}. Usei ${used}, a mais parecida. Se você tiver o arquivo, envie.`,
  );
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

// --- Paleta derivada -------------------------------------------------------------
// Espelha `complete_colors` de `utils/brand_import.py`: quem informa só a cor
// principal recebe o resto (fundo, texto, cartão, borda e gráficos) já pronto.

function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHexInput(hex) ?? "#000000";
  return [1, 3, 5].map((index) => parseInt(normalized.slice(index, index + 2), 16)) as [number, number, number];
}

function rgbToHls(red: number, green: number, blue: number): [number, number, number] {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return [0, lightness, 0];
  const delta = max - min;
  const saturation = lightness <= 0.5 ? delta / (max + min) : delta / (2 - max - min);
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return [(((hue / 6) % 1) + 1) % 1, lightness, saturation];
}

function hlsToHex(hue: number, lightness: number, saturation: number): string {
  const l = Math.min(1, Math.max(0, lightness));
  const s = Math.min(1, Math.max(0, saturation));
  const h = ((hue % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const value = (t: number) => Math.round(channel(t) * 255).toString(16).padStart(2, "0");
  return `#${value(h + 1 / 3)}${value(h)}${value(h - 1 / 3)}`;
}

function surfaceVariant(color: string, distance: number): string {
  const [hue, lightness, saturation] = rgbToHls(...hexToRgb(color));
  return hlsToHex(hue, lightness > 0.55 ? Math.max(0, lightness - distance) : Math.min(1, lightness + distance), saturation);
}

function readableText(background: string, wanted: string | null, primary: string): string {
  if (wanted && contrastRatio(wanted, background) >= MIN_TEXT_CONTRAST) return wanted;
  const [hue, , saturation] = rgbToHls(...hexToRgb(primary));
  const darkBackground = rgbToHls(...hexToRgb(background))[1] < 0.5;
  for (let step = 0; step <= 10; step += 1) {
    const lightness = darkBackground ? 0.92 + step * 0.008 : 0.1 - step * 0.008;
    const candidate = hlsToHex(hue, lightness, Math.min(saturation, 0.25));
    if (contrastRatio(candidate, background) >= MIN_TEXT_CONTRAST) return candidate;
  }
  return darkBackground ? "#ffffff" : "#000000";
}

function completeGraph(selected: string[], primary: string): string[] {
  const colors: string[] = [];
  for (const color of [...selected, primary]) {
    const normalized = normalizeHexInput(color);
    if (normalized && !colors.includes(normalized)) colors.push(normalized);
  }
  const [hue, lightness, saturation] = rgbToHls(...hexToRgb(primary));
  for (let index = 1; index < 25 && colors.length < 10; index += 1) {
    const generated = hlsToHex(
      hue + index * 0.137,
      Math.max(0.25, Math.min(0.78, lightness + (index % 2 ? 0.1 : -0.08))),
      Math.max(0.45, saturation),
    );
    if (!colors.includes(generated)) colors.push(generated);
  }
  return colors.slice(0, 10);
}

export const BRAND_DERIVED_GRAPH_COLORS = 6;

export type DerivedPalette = Pick<BrandKitForm, "background" | "text" | "card" | "stroke" | "graph">;

/** Paleta completa a partir da cor principal e do que a pessoa já fixou. */
export function deriveBrandPalette(
  primaryInput: string,
  known: Partial<Pick<BrandKitForm, "background" | "text" | "card" | "stroke">> = {},
  accents: string[] = [],
): DerivedPalette {
  const primary = normalizeHexInput(primaryInput) ?? "#0078d4";
  const [hue, , saturation] = rgbToHls(...hexToRgb(primary));
  const background = normalizeHexInput(known.background ?? "") ?? hlsToHex(hue, 0.985, Math.min(saturation, 0.5));
  const text = readableText(background, normalizeHexInput(known.text ?? ""), primary);
  let card = normalizeHexInput(known.card ?? "");
  if (!card || card === background) {
    card = rgbToHls(...hexToRgb(background))[1] >= 0.9 && background !== "#ffffff" ? "#ffffff" : surfaceVariant(background, 0.05);
  }
  const stroke = normalizeHexInput(known.stroke ?? "") ?? surfaceVariant(background, 0.1);
  return {
    background,
    text,
    card,
    stroke,
    graph: completeGraph([primary, ...accents], primary).slice(0, BRAND_DERIVED_GRAPH_COLORS),
  };
}

/** Preenche o que estiver vazio; nunca mexe no que a pessoa já definiu. */
export function withDerivedPalette(form: BrandKitForm): BrandKitForm {
  const known = {
    background: form.background,
    text: form.text,
    card: form.card,
    stroke: form.stroke,
  };
  const derived = deriveBrandPalette(form.primary, known);
  const graph = form.graph.filter((color) => normalizeHexInput(color));
  return {
    ...form,
    background: normalizeHexInput(form.background) ? form.background : derived.background,
    text: normalizeHexInput(form.text) ? form.text : derived.text,
    card: normalizeHexInput(form.card) ? form.card : derived.card,
    stroke: normalizeHexInput(form.stroke) ? form.stroke : derived.stroke,
    graph: graph.length ? form.graph : derived.graph,
  };
}

/**
 * Ao trocar a cor principal à mão, refaz só o que veio da derivação anterior;
 * o que a pessoa mexeu (ou importou) fica como está.
 */
export function rederivePaletteForPrimary(form: BrandKitForm, nextPrimary: string): BrandKitForm {
  const next = { ...form, primary: nextPrimary };
  if (!normalizeHexInput(nextPrimary)) return next;
  const before = deriveBrandPalette(form.primary);
  const same = (a: string, b: string) => (normalizeHexInput(a) ?? "") === (normalizeHexInput(b) ?? "");
  const known: Partial<Record<"background" | "text" | "card" | "stroke", string>> = {};
  for (const key of ["background", "text", "card", "stroke"] as const) {
    if (form[key].trim() && !same(form[key], before[key])) known[key] = form[key];
  }
  const derived = deriveBrandPalette(nextPrimary, known);
  for (const key of ["background", "text", "card", "stroke"] as const) {
    if (!known[key]) next[key] = derived[key];
  }
  const graph = form.graph.filter((color) => normalizeHexInput(color));
  const untouchedGraph =
    graph.length === 0 || (graph.length === before.graph.length && graph.every((color, index) => same(color, before.graph[index])));
  if (untouchedGraph) next.graph = derived.graph;
  return next;
}

// --- Tom de voz: opções prontas ----------------------------------------------------

export type BrandVoiceOption = { id: string; label: string; example: string; text: string };

/**
 * Os mesmos quatro tons do passo 4 da conversa (IA-1C, C8), com as mesmas descrições. O `id` é o valor do
 * tom do app, então a escolha vira o tom sugerido na conversa. O escolhido preenche "Escrever o meu".
 */
export const BRAND_VOICE_OPTIONS: BrandVoiceOption[] = [
  {
    id: "professional",
    label: "Profissional",
    example: "Sério e confiável, para clientes, diretoria e reuniões.",
    text: "Tom profissional. Sério e confiável, para clientes, diretoria e reuniões.",
  },
  {
    id: "educational",
    label: "Educacional",
    example: "Explica passo a passo, para aulas, treinamentos e tutoriais.",
    text: "Tom educacional. Explica passo a passo, para aulas, treinamentos e tutoriais.",
  },
  {
    id: "sales_pitch",
    label: "Venda",
    example: "Persuasivo, destaca benefícios e chama para a ação, para propostas e pitch.",
    text: "Tom de venda. Persuasivo, destaca benefícios e chama para a ação, para propostas e pitch.",
  },
  {
    id: "funny",
    label: "Divertido",
    example: "Leve e bem-humorado, para eventos, redes sociais e equipes.",
    text: "Tom divertido. Leve e bem-humorado, para eventos, redes sociais e equipes.",
  },
];

/** Opção cujo texto é exatamente o que está no campo, ou null (texto livre). */
export function brandVoiceOptionFor(voice: string): BrandVoiceOption | null {
  const value = voice.trim();
  return BRAND_VOICE_OPTIONS.find((option) => option.text === value) ?? null;
}
