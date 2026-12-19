/**
 * Testo per confronti che ignorano accenti e maiuscole ("Città" = "citta"),
 * come la ricerca lato server con `unaccent(lower(...))`.
 */
export function foldText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
