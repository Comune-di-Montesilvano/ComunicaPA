// Geometria dell'indicatore che scivola sotto la voce attiva (tab delle
// Impostazioni, gruppi di filtri a pillole): vedi use-sliding-indicator.ts.

export interface Box { left: number; top: number; width: number; height: number }

export type IndicatorStyle =
  | { transform: string; width: string; height: string; opacity: '1' }
  | { opacity: '0' };

const half = (n: number) => Math.round(n * 2) / 2;

/**
 * Stile inline dell'indicatore per il riquadro della voce attiva (offset rispetto
 * al contenitore). Si sposta con transform; senza voce attiva (o voce nascosta)
 * sparisce restando dov'era, così alla ricomparsa scivola dall'ultima posizione.
 */
export function indicatorStyle(box: Box | null): IndicatorStyle {
  if (!box || box.width <= 0 || box.height <= 0) return { opacity: '0' };
  return {
    transform: `translate(${half(box.left)}px, ${half(box.top)}px)`,
    width: `${Math.round(box.width)}px`,
    height: `${Math.round(box.height)}px`,
    opacity: '1',
  };
}
