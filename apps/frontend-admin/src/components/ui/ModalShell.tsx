import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropClose } from '../../backdrop-close';
import { clickOrigin, modalStack, shouldCloseModal, type PointerMark } from '../../modal-close';
import { createPresence, type Presence } from '../../presence';

// Cornice comune delle finestre: sfondo sfocato, entrata a molla dal punto del
// clic che l'ha aperta (dal centro se aperta da tastiera), uscita verso lo
// stesso punto (resta montata --motion-base dopo open=false, 120 ms con riduci
// movimento), Esc e click sullo sfondo, focus dentro all'apertura e di ritorno
// all'elemento di partenza alla chiusura. In un portal su body: sopra a tutto
// tranne avvisi (10000) e avvertimento del bottone armato (10001).

const EXIT_MS = 220;
const EXIT_MS_REDUCED = 120;

function exitMs(): number {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? EXIT_MS_REDUCED : EXIT_MS;
  } catch {
    return EXIT_MS;
  }
}

// Ultimo punto premuto nella pagina (cattura: lo registra anche se un handler
// ferma l'evento). Letto all'apertura per far crescere la finestra da lì.
let lastPointer: PointerMark | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    lastPointer = { x: e.clientX, y: e.clientY, at: Date.now() };
  }, true);
}

let nextShellId = 0;
// Ordine di apertura: l'ultima finestra aperta sta sopra (z-index), anche se
// montata prima (es. dettaglio notifica aperto dal pannello esiti legali).
// Ripartito da zero quando non resta aperta nessuna finestra.
let openSeq = 0;

interface Props {
  open: boolean;
  onClose(): void;
  /** Mentre è vero Esc e sfondo non chiudono (la × la disabilita chi la disegna). */
  locked?: boolean;
  /** Larghezza: md 640px, lg 960px (predefinita), xl 1140px. */
  size?: 'md' | 'lg' | 'xl';
  labelledBy?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

export function ModalShell({
  open, onClose, locked = false, size = 'lg', labelledBy, ariaLabel, className, children,
}: Props): React.JSX.Element | null {
  const [presence, setPresence] = useState<Presence>(open ? 'open' : 'closed');
  const presenceRef = useRef<ReturnType<typeof createPresence> | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<Element | null>(null);
  const [id] = useState(() => ++nextShellId);
  const onCloseRef = useRef(onClose);
  const lockedRef = useRef(locked);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    lockedRef.current = locked;
  });

  useEffect(() => {
    const p = createPresence({ exitMs: exitMs(), initial: open, onChange: setPresence });
    presenceRef.current = p;
    return () => { p.dispose(); presenceRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una presenza per montaggio; open la segue l'effetto sotto
  }, []);
  useEffect(() => { presenceRef.current?.setOpen(open); }, [open]);

  const mounted = open || presence !== 'closed';

  // Prima del paint: z-index nell'ordine di apertura e punto da cui crescere
  // (resta lo stesso anche per l'uscita).
  useLayoutEffect(() => {
    if (!open) return;
    if (overlayRef.current) overlayRef.current.style.zIndex = String(2000 + ++openSeq);
    const dialog = dialogRef.current;
    const overlay = overlayRef.current;
    if (dialog && overlay) {
      // Riquadro senza trasformazioni (getBoundingClientRect vedrebbe già la
      // scala iniziale dell'animazione): offset rispetto allo sfondo fisso in 0,0.
      const rect = { left: dialog.offsetLeft, top: dialog.offsetTop - overlay.scrollTop };
      dialog.style.transformOrigin = clickOrigin(lastPointer, rect, Date.now()) ?? '';
    }
  }, [open]);

  // Pila (Esc solo alla finestra in cima), blocco dello scroll della pagina, focus.
  useEffect(() => {
    if (!open) return;
    modalStack.push(id);
    document.body.classList.add('modal-open');
    returnFocusRef.current = document.activeElement;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    return () => {
      modalStack.remove(id);
      if (modalStack.size === 0) {
        document.body.classList.remove('modal-open');
        openSeq = 0;
      }
      // Focus di ritorno solo se è ancora dentro la finestra (o perso): se la
      // chiusura l'ha già portato altrove (navigazione), non lo si sposta.
      const prev = returnFocusRef.current;
      returnFocusRef.current = null;
      const active = document.activeElement;
      const lost = !active || active === document.body || (dialog?.contains(active) ?? false);
      if (lost && prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, [open, id]);

  // Esc in bubbling su window, l'ultimo a riceverlo: chi lo gestisce prima lo
  // ferma o chiama preventDefault e la finestra resta aperta. Bottone armato
  // (cattura su window): il primo Esc disarma. Popover delle date (bubbling su
  // document, stopPropagation): il primo Esc chiude il popover.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !modalStack.isTop(id)) return;
      if (!shouldCloseModal('escape', { locked: lockedRef.current, eventDefaultPrevented: e.defaultPrevented })) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, id]);

  const backdrop = useBackdropClose(() => {
    if (open && shouldCloseModal('backdrop', { locked: lockedRef.current, eventDefaultPrevented: false })) onCloseRef.current();
  });

  if (!mounted) return null;

  return createPortal(
    <div
      className={`mshell${open ? '' : ' is-closing'}${className ? ` ${className}` : ''}`}
      ref={overlayRef}
      {...backdrop}
    >
      <div
        ref={dialogRef}
        className={`modal-dialog mshell-dialog mshell-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={ariaLabel}
        tabIndex={-1}
      >
        <div className="modal-content">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
