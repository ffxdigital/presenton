export const SIDEBAR_COLLAPSED_KEY = "presenton_sidebar_collapsed";

// A barra recolhe sozinha abaixo deste ponto; acima, vale a escolha salva.
export const SIDEBAR_AUTO_COLLAPSE_MAX_WIDTH = 1023;

export function readSidebarCollapsed(stored: string | null | undefined): boolean {
  return stored === "1";
}

export function isSidebarCompact(collapsedByUser: boolean, viewportWidth: number): boolean {
  return collapsedByUser || viewportWidth <= SIDEBAR_AUTO_COLLAPSE_MAX_WIDTH;
}

// Criar apresentação (/upload) é parte do Painel: a barra marca o Painel nessa tela.
const NAV_ITEM_EXTRA_PATHS: Record<string, string[]> = { "/dashboard": ["/upload"] };

export function isNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if ((NAV_ITEM_EXTRA_PATHS[href] ?? []).some((extra) => pathname === extra || pathname.startsWith(`${extra}/`))) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}
