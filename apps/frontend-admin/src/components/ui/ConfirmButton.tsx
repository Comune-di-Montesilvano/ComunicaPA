import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ARM_DELAY_MS,
  ARM_TIMEOUT_MS,
  createConfirmArming,
  isStrayClick,
  type ArmState,
  type ConfirmArming,
} from '../../confirm-arming';
import { ActionIndicators } from './ActionButton';
import { actionClasses, useActionRunner } from './use-action-runner';

export interface ConfirmButtonProps {
  confirmLabel: string;
  warning: ReactNode | (() => ReactNode);
  onConfirm: () => Promise<unknown> | void;
  /** Disarmato senza conferma (Esc, clic fuori, scadenza, smontaggio): per ripulire lo stato preso all'armo. */
  onDisarm?: () => void;
  /** Se restituisce false l'azione parte subito, senza armare. */
  when?: () => boolean;
  className?: string;
  disabled?: boolean;
  title?: string;
  /** Per i bottoni solo icona; da armato vale l'etichetta di conferma. */
  'aria-label'?: string;
  successToast?: string;
  errorToast?: (err: unknown) => string;
  children: ReactNode;
}

/**
 * Conferma a due clic con pausa (vedi confirm-arming.ts): 1° clic arma e mostra
 * l'avvertimento, per 600 ms i clic sono ignorati, poi 5 s per confermare.
 * Esc, clic fuori o perdita del focus disarmano. Con il puntatore sopra o il focus da
 * tastiera sul bottone armato il conto dei 5 s si ferma e riprende dal residuo.
 */
export function ConfirmButton({
  confirmLabel,
  warning,
  onConfirm,
  onDisarm,
  when,
  className,
  disabled,
  title,
  'aria-label': ariaLabel,
  successToast,
  errorToast,
  children,
}: ConfirmButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { phase, minWidth, run } = useActionRunner(ref, { successToast, errorToast });
  const [arm, setArm] = useState<ArmState>('idle');
  const armingRef = useRef<ConfirmArming | null>(null);
  // Avviso valutato una volta sola, al momento dell'armo (decisione 1 della spec)
  const [snapshot, setSnapshot] = useState<ReactNode>(null);
  // Larghezza del bottone a riposo: da armato resta quella (gli altri bottoni non si
  // spostano) e la scritta di conferma si allarga sopra, centrata e dentro lo schermo.
  const [rest, setRest] = useState<{ w: number; h: number } | null>(null);
  const lblRef = useRef<HTMLSpanElement>(null);
  const latest = useRef({ onConfirm, onDisarm, run });
  useEffect(() => {
    latest.current = { onConfirm, onDisarm, run };
  });
  // Il passaggio a idle per conferma non è un disarmo (onDisarm solo senza conferma)
  const confirmedRef = useRef(false);

  useEffect(() => {
    const a = createConfirmArming({
      armDelayMs: ARM_DELAY_MS,
      timeoutMs: ARM_TIMEOUT_MS,
      onChange: setArm,
      onConfirm: () => {
        confirmedRef.current = true;
        void latest.current.run(latest.current.onConfirm);
      },
    });
    armingRef.current = a;
    return () => {
      const wasArmed = a.state !== 'idle';
      a.dispose();
      if (wasArmed) latest.current.onDisarm?.();
    };
  }, []);

  const prevArm = useRef<ArmState>('idle');
  useEffect(() => {
    const was = prevArm.current;
    prevArm.current = arm;
    if (arm !== 'idle' || was === 'idle') return;
    if (!confirmedRef.current) latest.current.onDisarm?.();
    confirmedRef.current = false;
  }, [arm]);

  // Puntatore sopra o focus da tastiera: la finestra di conferma è in pausa (WCAG 2.2.1).
  // Il focus dato dal clic del mouse non conta, altrimenti il conto non scadrebbe mai.
  const holdRef = useRef({ hover: false, focus: false });
  const syncHold = () => {
    const a = armingRef.current;
    if (!a) return;
    if (holdRef.current.hover || holdRef.current.focus) a.pause();
    else a.resume();
  };
  // Diventato 'ready' con il puntatore già sopra (il caso del primo clic): parte in pausa
  useEffect(() => {
    // Tornato a riposo: il prossimo armo non eredita un puntatore ormai altrove
    if (arm === 'idle') holdRef.current.hover = false;
    if (arm !== 'ready') return;
    const { hover, focus } = holdRef.current;
    if (hover || focus) armingRef.current?.pause();
  }, [arm]);

  // Disabilitato mentre è armato: disarma
  useEffect(() => {
    if (!disabled) return;
    // Un bottone spento non riceve pointerleave: il passaggio del puntatore va dimenticato
    holdRef.current.hover = false;
    armingRef.current?.cancel();
  }, [disabled]);

  // Esc e clic fuori attivi solo mentre è armato
  useEffect(() => {
    if (arm === 'idle') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Il primo Esc disarma soltanto: una modale che lo ascolta vede defaultPrevented
      e.preventDefault();
      e.stopPropagation();
      armingRef.current?.cancel();
    };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) armingRef.current?.cancel();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [arm]);

  const armed = arm !== 'idle' && phase === 'idle';

  // Avviso in un portale su body, position: fixed: niente ritagli da contenitori
  // scorrevoli (.table-responsive) o overflow:hidden, e sempre dentro il viewport.
  const warnRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!armed) return;
    const place = () => {
      const btn = ref.current;
      const el = warnRef.current;
      if (!btn || !el) return;
      const m = 8;
      const gap = 6;
      const r = btn.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const left = Math.max(m, Math.min(r.left, vw - w - m));
      let top = r.bottom + gap;
      if (top + h > vh - m && r.top - gap - h >= m) top = r.top - gap - h;
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    // L'avviso può cambiare misura dopo l'armo (es. conteggio asincrono) e il
    // bottone può spostarsi: si riposiziona, sempre dentro il viewport.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (ro) {
      if (warnRef.current) ro.observe(warnRef.current);
      if (ref.current) ro.observe(ref.current);
    }
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      ro?.disconnect();
    };
  }, [armed]);
  const classes = actionClasses(className, phase, armed ? (arm === 'ready' ? 'is-armed is-ready' : 'is-armed') : '');

  useLayoutEffect(() => {
    const lbl = lblRef.current;
    if (!armed || !lbl) return;
    lbl.style.marginLeft = '';
    const r = lbl.getBoundingClientRect();
    const pad = 8;
    // Limiti: la finestra, ristretta al primo contenitore che taglia (es. .table-responsive)
    let minX = pad;
    let maxX = window.innerWidth - pad;
    for (let p = lbl.parentElement?.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const c = p.getBoundingClientRect();
        minX = Math.max(minX, c.left + 2);
        maxX = Math.min(maxX, c.right - 2);
        break;
      }
    }
    const shift = r.left < minX ? minX - r.left : r.right > maxX ? maxX - r.right : 0;
    if (shift) lbl.style.marginLeft = `${Math.round(shift)}px`;
  }, [armed, confirmLabel]);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (phase !== 'idle') return;
    // Armato, clic sulla parte della scritta rossa che sporge sopra i bottoni vicini:
    // l'operatore mirava a un altro bottone, quindi si annulla e non si conferma.
    if (arm !== 'idle' && isStrayClick(e, e.currentTarget.getBoundingClientRect())) {
      armingRef.current?.cancel();
      return;
    }
    if (arm === 'idle' && when && !when()) {
      void run(onConfirm);
      return;
    }
    if (arm === 'idle') {
      setSnapshot(typeof warning === 'function' ? (warning as () => ReactNode)() : warning);
      setRest(ref.current ? { w: ref.current.offsetWidth, h: ref.current.offsetHeight } : null);
    }
    armingRef.current?.click();
  };

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={classes}
        style={armed && rest ? { width: rest.w, minWidth: rest.w, height: rest.h } : minWidth ? { minWidth } : undefined}
        disabled={disabled}
        title={title}
        aria-label={armed ? confirmLabel : ariaLabel}
        aria-busy={phase === 'busy' || undefined}
        onClick={handleClick}
        onKeyDown={(e) => {
          // Invio tenuto: Chrome genera un clic a ogni ripetizione e confermerebbe dopo la pausa
          if (e.key === 'Enter' && e.repeat) e.preventDefault();
        }}
        onPointerEnter={() => {
          holdRef.current.hover = true;
          syncHold();
        }}
        onPointerLeave={() => {
          holdRef.current.hover = false;
          syncHold();
        }}
        onFocus={(e) => {
          holdRef.current.focus = e.currentTarget.matches(':focus-visible');
          syncHold();
        }}
        onBlur={() => {
          holdRef.current.focus = false;
          armingRef.current?.cancel();
        }}
      >
        <span className="act-lbl" key={armed ? 'confirm' : 'label'} ref={armed ? lblRef : undefined}>
          {armed ? confirmLabel : children}
        </span>
        <ActionIndicators phase={phase} quiet={!!successToast} />
      </button>
      {armed &&
        createPortal(
          <div ref={warnRef} className="confirm-warning" role="alert">
            {snapshot}
          </div>,
          document.body,
        )}
    </>
  );
}
