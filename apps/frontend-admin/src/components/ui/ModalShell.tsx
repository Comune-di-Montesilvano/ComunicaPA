import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropClose } from '../../backdrop-close';
import { modalStack, shouldCloseModal } from '../../modal-close';
import { createPresence, type Presence } from '../../presence';

// Cornice comune delle finestre: sfondo sfocato, entrata a molla, uscita
// animata (resta montata --motion-base dopo open=false, 120 ms con riduci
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

let nextShellId = 0;
// Ordine di apertura: l'ultima finestra aperta sta sopra (z-index), anche se
// montata prima (es. dettaglio notifica aperto dal pannello esiti legali).
// Ripartito da zero quando non resta aperta nessuna finestra.
let openSeq = 0;

interface Props {
  open: boolean;
  onClose(): void;
  /** center = finestra centrata; side = pannello da destra (dettaglio notifica). */
  variant?: 'center' | 'side';
  /** Mentre è vero Esc e sfondo non chiudono (la × la disabilita chi la disegna). */
  locked?: boolean;
  /** Larghezza della finestra centrata: md 640px, lg 960px (predefinita), xl 1140px. */
  size?: 'md' | 'lg' | 'xl';
  labelledBy?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

export function ModalShell({
  open, onClose, variant = 'center', locked = false, size = 'lg', labelledBy, ariaLabel, className, children,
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

  useLayoutEffect(() => {
    if (open && overlayRef.current) overlayRef.current.style.zIndex = String(2000 + ++openSeq);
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

  const closing = !open;
  const dialogProps = {
    ref: dialogRef,
    role: 'dialog',
    'aria-modal': true,
    'aria-labelledby': labelledBy,
    'aria-label': ariaLabel,
    tabIndex: -1,
  } as const;

  return createPortal(
    <div
      className={`mshell mshell-${variant}${closing ? ' is-closing' : ''}${className ? ` ${className}` : ''}`}
      ref={overlayRef}
      {...backdrop}
    >
      {variant === 'side' ? (
        <div className="mshell-panel modal-content" {...dialogProps}>{children}</div>
      ) : (
        <div className={`modal-dialog mshell-dialog mshell-${size}`} {...dialogProps}>
          <div className="modal-content">{children}</div>
        </div>
      )}
    </div>,
    document.body,
  );
}
