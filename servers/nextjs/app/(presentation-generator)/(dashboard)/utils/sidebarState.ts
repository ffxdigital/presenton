export const SIDEBAR_COLLAPSED_KEY = "presenton_sidebar_collapsed";

// A barra recolhe sozinha abaixo deste ponto; acima, vale a escolha salva.
export const SIDEBAR_AUTO_COLLAPSE_MAX_WIDTH = 1023;

export function readSidebarCollapsed(stored: string | null | undefined): boolean {
  return stored === "1";
}

export function isSidebarCompact(collapsedByUser: boolean, viewportWidth: number): boolean {
  return collapsedByUser || viewportWidth <= SIDEBAR_AUTO_COLLAPSE_MAX_WIDTH;
}

export function isNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
