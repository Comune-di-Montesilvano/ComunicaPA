// Direzione di un cambio pagina nelle liste (da pagina → a pagina). Logica pura, testata in node.

export type PageDirection = 'next' | 'prev';

/** `null` se la pagina non cambia o i numeri non sono pagine valide (>= 1). */
export function pageDirection(prev: number, next: number): PageDirection | null {
  if (!Number.isFinite(prev) || !Number.isFinite(next) || prev < 1 || next < 1) return null;
  if (next > prev) return 'next';
  if (next < prev) return 'prev';
  return null;
}
