// Selettore del tema: pillola con tre icone (Automatico, Chiaro, Scuro), la scelta
// attiva in rilievo su un pomello che scivola (CSS: .bo-theme-switch-thumb).
// Radiogroup con focus mobile: frecce (anche su/giù), Home ed End spostano scelta e focus.
// Nella topbar e nella pagina di login.
import React, { useRef, useState } from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { themeKeyTarget, useTheme, type InkOrigin, type ThemeMode } from '../../lib/theme';

/** Centro dell'elemento: origine del cambio tema da tastiera. */
function centerOf(el: Element | null | undefined): InkOrigin | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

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
    const next = themeKeyTarget(e.key, index, OPTIONS.length);
    if (next === null) return;
    e.preventDefault();
    if (next !== index) {
      setLean(next > index ? 'right' : 'left');
      setMode(OPTIONS[next].mode, centerOf(refs.current[next]));
    }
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
            onPointerDown={(e) => { if (e.button === 0 && i !== activeIndex) setLean(i > activeIndex ? 'right' : 'left'); }}
            onClick={(e) => {
              if (active) return;
              // Clic col puntatore: dal punto premuto; clic da tastiera (detail 0): dal centro dell'icona
              setMode(m, e.detail > 0 ? { x: e.clientX, y: e.clientY } : centerOf(e.currentTarget));
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
