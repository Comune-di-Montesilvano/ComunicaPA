// Barre flottanti in fondo alla finestra (bottoni del wizard, Salva impostazioni):
// il contenuto ci scorre sotto. Lo scorrimento automatico del browser o
// dell'editor (cursore che scende mentre si scrive) porta la riga al bordo
// della finestra, cioè sotto i bottoni: bug reale, ultima riga del testo
// coperta da "Indietro" al Passo 4. Logica pura, testata in node.

/** Spazio lasciato tra la riga e il bordo superiore della barra. */
export const BOTTOM_BAR_GAP = 16;

/**
 * Pixel di cui scorrere in giù perché una riga che finisce a `lineBottom`
 * (coordinate della finestra) resti sopra la barra alta `barHeight`.
 * 0 se è già visibile o se non c'è barra.
 */
export function scrollToClearBottomBar(lineBottom: number, viewportHeight: number, barHeight: number): number {
  if (barHeight <= 0) return 0;
  const limit = viewportHeight - barHeight - BOTTOM_BAR_GAP;
  return lineBottom > limit ? Math.ceil(lineBottom - limit) : 0;
}

/** Altezza della barra in pagina (--bottom-bar-h, useBottomBarOffset), 0 se assente. */
export function currentBottomBarHeight(): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bottom-bar-h')) || 0;
}
