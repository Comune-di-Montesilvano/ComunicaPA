import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { notify, type Toast } from '../../notify';

const LEAVE_MS = 220;

interface Shown extends Toast {
  leaving?: boolean;
}

const ICONS = { error: AlertTriangle, success: CheckCircle2, info: Info } as const;

/**
 * Pila di avvisi in basso a destra. Lo store rimuove subito; qui si tiene una copia "in uscita"
 * per ~220 ms così l'avviso scivola via invece di sparire di colpo. Con il puntatore o il
 * focus sopra un avviso il suo conto alla chiusura si ferma e riprende dal residuo.
 */
export function ToastHost(): React.JSX.Element {
  const [shown, setShown] = useState<Shown[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    const off = notify.subscribe((list) => {
      setShown((prev) => {
        const alive = new Set(list.map((t) => t.id));
        const merged: Shown[] = [];
        for (const p of prev) {
          if (alive.has(p.id)) merged.push(list.find((t) => t.id === p.id)!);
          else merged.push({ ...p, leaving: true });
        }
        for (const t of list) if (!prev.some((p) => p.id === t.id)) merged.push(t);
        if (merged.some((m) => m.leaving && !prev.find((p) => p.id === m.id)?.leaving)) {
          const h = setTimeout(() => {
            pending.delete(h);
            setShown((cur) => cur.filter((c) => !c.leaving));
          }, LEAVE_MS);
          pending.add(h);
        }
        return merged;
      });
    });
    return () => {
      off();
      for (const h of pending) clearTimeout(h);
      pending.clear();
    };
  }, []);

  return (
    <div className="toast-stack" aria-live="polite">
      {shown.map((t) => {
        const Icon = ICONS[t.kind];
        return (
          <div
            key={t.id}
            className={`toast-item toast-${t.kind}${t.leaving ? ' is-leaving' : ''}`}
            role={t.kind === 'error' ? 'alert' : 'status'}
            // Pausa al primo movimento sopra l'avviso, non all'ingresso: un avviso comparso sotto
            // un puntatore fermo non deve restare in pausa senza che l'operatore lo sappia
            onPointerMove={() => notify.pause(t.id)}
            onPointerLeave={(e) => {
              if (!e.currentTarget.contains(document.activeElement)) notify.resume(t.id);
            }}
            onFocus={() => notify.pause(t.id)}
            onBlur={(e) => {
              const el = e.currentTarget;
              if (!el.contains(e.relatedTarget as Node | null) && !el.matches(':hover')) notify.resume(t.id);
            }}
          >
            <Icon size={18} className="toast-icon" aria-hidden="true" />
            <span className="toast-text">{t.message}</span>
            <button type="button" className="toast-close" aria-label="Chiudi" onClick={() => notify.dismiss(t.id)}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
