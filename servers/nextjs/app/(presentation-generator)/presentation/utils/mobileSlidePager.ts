export type MobileSlidePagerState = {
  label: string;
  previousIndex: number | null;
  nextIndex: number | null;
};

// Navegação de slides no celular, onde a coluna de miniaturas fica escondida.
export function getMobileSlidePagerState(
  currentIndex: number,
  totalSlides: number,
): MobileSlidePagerState {
  if (totalSlides <= 0) return { label: "", previousIndex: null, nextIndex: null };
  const current = Math.min(Math.max(currentIndex, 0), totalSlides - 1);
  return {
    label: `${current + 1} / ${totalSlides}`,
    previousIndex: current > 0 ? current - 1 : null,
    nextIndex: current < totalSlides - 1 ? current + 1 : null,
  };
}
