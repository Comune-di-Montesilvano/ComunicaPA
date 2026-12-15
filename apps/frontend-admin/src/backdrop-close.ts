import { useRef } from 'react';

// Chiusura di una modale con un click sullo sfondo, solo se il click è nato sullo sfondo.
// Il browser manda `click` all'antenato comune di mousedown e mouseup: se l'operatore
// seleziona del testo nella scheda e rilascia il tasto sullo sfondo, `click.target` è lo
// sfondo e un controllo solo su `target === currentTarget` chiuderebbe la modale.

type BackdropEvent = { target: unknown; currentTarget: unknown };

export function createBackdropCloser() {
  let downOnBackdrop = false;
  return {
    mouseDown(e: BackdropEvent) {
      downOnBackdrop = e.target === e.currentTarget;
    },
    /** true se il click va trattato come chiusura (premuto e rilasciato sullo sfondo). */
    click(e: BackdropEvent): boolean {
      const close = downOnBackdrop && e.target === e.currentTarget;
      downOnBackdrop = false;
      return close;
    },
  };
}

/** Props per il div di sfondo: `<div className="modal …" {...useBackdropClose(onClose)}>`. */
export function useBackdropClose(onClose: () => void) {
  const closer = useRef(createBackdropCloser());
  return {
    onMouseDown: (e: BackdropEvent) => closer.current.mouseDown(e),
    onClick: (e: BackdropEvent) => {
      if (closer.current.click(e)) onClose();
    },
  };
}
