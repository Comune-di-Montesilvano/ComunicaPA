// Selettore del tema: pillola con tre icone (Automatico, Chiaro, Scuro), la scelta
// attiva in rilievo su un pomello che scivola (CSS: .bo-theme-switch-thumb).
// Radiogroup con focus mobile: le frecce sinistra/destra spostano scelta e focus.
// Nella topbar e nella pagina di login.
import React, { useRef, useState } from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useTheme, type ThemeMode } from '../../lib/theme';

const OPTIONS: ReadonlyArray<{ mode: ThemeMode; label: string; Icon: LucideIcon }> = [
  { mode: 'auto', label: 'Automatico (come il computer)', Icon: Monitor },
  { mode: 'light', label: 'Chiaro', Icon: Sun },
  { mode: 'dark', label: 'Scuro', Icon: Moon },
];

export function ThemeSwitch(): React.JSX.Element {
  const { mode, setMode } = useTheme();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  // Lato dell'ultima pressione rispetto alla scelta attiva: il pomello si allunga da
  // quella parte. Resta impostato dopo il rilascio (il perno non salta a metà ritorno).
  const [lean, setLean] = useState<'left' | 'right' | undefined>(undefined);
  const activeIndex = Math.max(0, OPTIONS.findIndex((o) => o.mode === mode));

  const onKeyDown = (e: React.KeyboardEvent, index: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + OPTIONS.length) % OPTIONS.length;
    setMode(OPTIONS[next].mode);
    refs.current[next]?.focus();
  };

  return (
    <div
      className="bo-theme-switch"
      role="radiogroup"
      aria-label="Tema"
      data-lean={lean}
      style={{ '--i': activeIndex } as React.CSSProperties}
    >
      <span className="bo-theme-switch-thumb" aria-hidden="true" />
      {OPTIONS.map(({ mode: m, label, Icon }, i) => {
        const active = m === mode;
        return (
          <button
            key={m}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            tabIndex={active ? 0 : -1}
            className={`bo-theme-switch-option${active ? ' is-active' : ''}`}
            onPointerDown={() => { if (i !== activeIndex) setLean(i > activeIndex ? 'right' : 'left'); }}
            onClick={() => { if (!active) setMode(m); }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
