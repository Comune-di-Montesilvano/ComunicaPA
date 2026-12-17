import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface Props {
  label: React.ReactNode;
  /** Voci del menu: bottoni (classe `cd-menu-item`). Clic su una voce chiude il menu. */
  children: React.ReactNode;
  title?: string;
}

/**
 * Menu a tendina della toolbar del dettaglio campagna (Azioni, Esporta).
 * Niente JS di Bootstrap nell'admin: apertura a stato, chiusura con clic
 * fuori, Esc (fuoco torna al bottone) o scelta di una voce.
 */
export function ToolbarMenu({ label, children, title }: Props): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="cd-menu" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${open ? 'btn-secondary' : 'btn-outline-secondary'}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        title={title}
        onClick={() => setOpen((o) => !o)}
      >
        {label}<ChevronDown size={14} className="ms-1" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={menuId}
          className="cd-menu-list"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button:not(:disabled)')) setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
