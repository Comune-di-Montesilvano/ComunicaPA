// Selettore del tema: pillola con tre icone (Automatico, Chiaro, Scuro), la scelta
// attiva in rilievo. Radiogroup con focus mobile: le frecce sinistra/destra
// spostano scelta e focus. Nella topbar e nella pagina di login.
import React, { useRef } from 'react';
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

  const onKeyDown = (e: React.KeyboardEvent, index: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + OPTIONS.length) % OPTIONS.length;
    setMode(OPTIONS[next].mode);
    refs.current[next]?.focus();
  };

  return (
    <div className="bo-theme-switch" role="radiogroup" aria-label="Tema">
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
