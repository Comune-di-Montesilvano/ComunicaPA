// Regole di chiusura delle finestre (ModalShell), pure e testabili in node.

export type ModalCloseReason = 'escape' | 'backdrop' | 'button';

/**
 * Chiudere la finestra? Bloccata (scrittura OCR, POST della firma remota):
 * mai. Esc già gestito da altri (ConfirmButton armato chiama preventDefault
 * per disarmarsi): il primo Esc disarma soltanto, il secondo chiude.
 */
export function shouldCloseModal(
  reason: ModalCloseReason,
  ctx: { locked: boolean; eventDefaultPrevented: boolean },
): boolean {
  if (ctx.locked) return false;
  if (reason === 'escape' && ctx.eventDefaultPrevented) return false;
  return true;
}

/**
 * Pila delle finestre aperte: con due finestre una sopra l'altra (firma
 * remota sopra la decisione sull'allegato non firmato) Esc chiude solo
 * quella in cima.
 */
export function createModalStack<T = number>() {
  const items: T[] = [];
  const remove = (id: T) => {
    const i = items.lastIndexOf(id);
    if (i >= 0) items.splice(i, 1);
  };
  return {
    push(id: T): void {
      remove(id);
      items.push(id);
    },
    remove,
    isTop(id: T): boolean {
      return items.length > 0 && items[items.length - 1] === id;
    },
    get size(): number {
      return items.length;
    },
  };
}

/** Pila condivisa da tutte le ModalShell della pagina. */
export const modalStack = createModalStack<number>();

/** Un clic più vecchio di così non ha aperto la finestra (apertura da tastiera). */
export const CLICK_ORIGIN_MAX_AGE_MS = 1500;

export type PointerMark = { x: number; y: number; at: number };

/**
 * transform-origin della finestra perché cresca dal punto del clic che l'ha
 * aperta (coordinate relative al riquadro della finestra); null = dal centro.
 */
export function clickOrigin(
  pointer: PointerMark | null,
  rect: { left: number; top: number },
  now: number,
): string | null {
  if (!pointer || now - pointer.at > CLICK_ORIGIN_MAX_AGE_MS) return null;
  return `${Math.round(pointer.x - rect.left)}px ${Math.round(pointer.y - rect.top)}px`;
}
