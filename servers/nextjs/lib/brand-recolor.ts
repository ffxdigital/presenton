/**
 * Troca as cores fixas dos layouts de template pelas do Kit de Marca.
 *
 * Os layouts guardam cores em hex dentro do JSON de cada slide (`ui`); o tema da
 * apresentação (variáveis CSS) não as alcança. Esta função usa duas paletas: a do
 * template (gravada pelo servidor em `theme.template_colors`) e a do kit (o
 * tema `source: "brand_kit"`), e reescreve só as cores cromáticas do template:
 *
 * 1. cor que é exatamente a `primary` ou uma `graph_N` do template vira a
 *    mesma função do kit;
 * 2. cor da mesma família de matiz da `primary` do template (tons mais claros e
 *    escuros, como o `#0037C2` ao lado de um `#213EBB`) vira o matiz do kit,
 *    mantendo a distância de luminosidade em relação à `primary`.
 *
 * Preto, branco e cinzas não mudam. Imagens (PNG/JPG) não são recoloridas.
 */

import {
  TEMPLATE_THEME_COLOR_KEYS,
  extractBrandTemplateColors,
  normalizeTemplateTheme,
} from "@/lib/template-theme";

export const TEMPLATE_PALETTE_KEY = "template_colors";

/** Cor com croma abaixo disso é neutra (branco, preto, cinza, quase-branco). */
const CHROMA_MIN = 0.12;
/** Distância máxima de matiz (graus) para contar como a mesma família. */
const HUE_FAMILY_DEGREES = 28;

type Hsl = { h: number; s: number; l: number };

export type BrandRecolor = {
  exact: Map<string, string>;
  family: { from: Hsl; to: Hsl } | null;
};

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX_TOKEN = /#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?(?![0-9a-fA-F])/g;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function hexOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim();
  return HEX6.test(color) ? color.toLowerCase() : null;
}

function rgbOf(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function chromaOf(hex: string): number {
  const channels = rgbOf(hex);
  return (Math.max(...channels) - Math.min(...channels)) / 255;
}

function hslOf(hex: string): Hsl {
  const [r, g, b] = rgbOf(hex).map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const delta = max - min;
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / delta) % 6;
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hexFromHsl({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0]
    : h < 120 ? [x, c, 0]
    : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c]
    : h < 300 ? [x, 0, c]
    : [c, 0, x];
  return `#${[r, g, b]
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel + m)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function hueDistance(first: number, second: number): number {
  const delta = Math.abs(first - second) % 360;
  return delta > 180 ? 360 - delta : delta;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Monta a regra de troca a partir do tema da apresentação. Devolve `null` quando
 * o tema não é do kit, quando o servidor não guardou a paleta do template (decks
 * anteriores a esta função) ou quando as paletas não trocam nenhuma cor.
 */
export function buildBrandRecolor(theme: unknown): BrandRecolor | null {
  // Tema cru da API (`source: "brand_kit"`) ou tema normalizado do store.
  const templateColors = extractBrandTemplateColors(theme);
  const kit = normalizeTemplateTheme(theme);
  if (!templateColors || !kit) return null;

  const exact = new Map<string, string>();
  const keys = ["primary", ...TEMPLATE_THEME_COLOR_KEYS.filter((key) => key.startsWith("graph_"))];
  for (const key of keys) {
    const from = hexOf(templateColors[key]);
    const to = hexOf(kit[key as keyof typeof kit]);
    if (!from || !to || from === to || exact.has(from)) continue;
    if (chromaOf(from) < CHROMA_MIN) continue;
    exact.set(from, to);
  }

  const fromPrimary = hexOf(templateColors.primary);
  const toPrimary = hexOf(kit.primary);
  const family =
    fromPrimary && toPrimary && fromPrimary !== toPrimary && chromaOf(fromPrimary) >= CHROMA_MIN
      ? { from: hslOf(fromPrimary), to: hslOf(toPrimary) }
      : null;

  if (!exact.size && !family) return null;
  return { exact, family };
}

export function recolorHex(hex: string, recolor: BrandRecolor): string {
  const color = hex.toLowerCase();
  const mapped = recolor.exact.get(color);
  if (mapped) return mapped;
  const { family } = recolor;
  if (!family || chromaOf(color) < CHROMA_MIN) return color;
  const current = hslOf(color);
  if (hueDistance(current.h, family.from.h) > HUE_FAMILY_DEGREES) return color;
  const saturationRatio = family.from.s > 0 ? family.to.s / family.from.s : 1;
  return hexFromHsl({
    h: family.to.h,
    s: clamp(current.s * saturationRatio, 0, 1),
    l: clamp(family.to.l + (current.l - family.from.l), 0.04, 0.96),
  });
}

function recolorString(value: string, recolor: BrandRecolor): string {
  // URLs e dados embutidos podem ter `#` + 6 hex que não são cor.
  if (/^(https?:|data:|\/|file:)/i.test(value)) return value;
  return value.replace(HEX_TOKEN, (_match, rgb: string, alpha?: string) =>
    `${recolorHex(`#${rgb}`, recolor)}${alpha ?? ""}`,
  );
}

/** Copia o JSON do slide com as cores trocadas; o original não é alterado. */
export function recolorUi<T>(value: T, recolor: BrandRecolor): T {
  if (typeof value === "string") return recolorString(value, recolor) as T;
  if (Array.isArray(value)) {
    return value.map((item) => recolorUi(item, recolor)) as T;
  }
  const record = asRecord(value);
  if (!record) return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    result[key] = recolorUi(entry, recolor);
  }
  return result as T;
}

/** Marca gravada no layout já recolorido, para não aplicar a troca duas vezes. */
export const RECOLORED_MARK = "brandRecolored";

/**
 * Recolore o layout de um slide uma única vez: se ele já leva a marca (por
 * exemplo, depois de uma edição salva no editor), devolve o mesmo objeto.
 */
export function recolorLayout<T>(layout: T, recolor: BrandRecolor | null): T {
  const record = asRecord(layout);
  if (!recolor || !record || record[RECOLORED_MARK] === true) return layout;
  return { ...(recolorUi(record, recolor) as Record<string, unknown>), [RECOLORED_MARK]: true } as T;
}
