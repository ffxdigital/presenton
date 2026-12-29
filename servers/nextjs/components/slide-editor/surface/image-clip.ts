type ClipContext = {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  closePath(): void;
};

/**
 * Recorte com cantos em arco de círculo (o mesmo do `border-radius` do CSS):
 * com raio igual à metade do lado, o resultado é um círculo.
 */
export function drawRoundedImageClip(
  context: ClipContext,
  width: number,
  height: number,
  [topLeft, topRight, bottomRight, bottomLeft]: [number, number, number, number],
) {
  context.beginPath();
  context.moveTo(topLeft, 0);
  context.arcTo(width, 0, width, height, topRight);
  context.arcTo(width, height, 0, height, bottomRight);
  context.arcTo(0, height, 0, 0, bottomLeft);
  context.arcTo(0, 0, width, 0, topLeft);
  context.closePath();
}
