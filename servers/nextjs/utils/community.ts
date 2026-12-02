export function isCommunityEnabled(value?: string | null): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return false;
  return !["0", "false", "no", "off"].includes(normalized);
}
