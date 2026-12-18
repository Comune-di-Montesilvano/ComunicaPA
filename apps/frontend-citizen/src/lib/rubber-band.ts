/**
 * Resistenza elastica oltre il bordo dello scroll (formula "rubber band" classica):
 * lo spostamento cresce con la distanza trascinata ma resta sempre minore di essa
 * e della dimensione del contenitore. Il segno segue `distance`.
 */
export function rubberBand(distance: number, dimension: number, c = 0.55): number {
  if (dimension <= 0 || distance === 0) return 0;
  const d = Math.abs(distance);
  const out = (1 - 1 / ((d * c) / dimension + 1)) * dimension;
  return Math.sign(distance) * out;
}
