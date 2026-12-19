// Barra di navigazione di uno step del wizard: una sola per step, fissata in
// fondo alla finestra mentre si scorre (sticky, motion.css .wiz-navbar).
// A sinistra Indietro (se c'è), a destra Salva bozza e le azioni dello step.

import { ArrowLeft, Save } from 'lucide-react';
import type React from 'react';
import { useLayoutEffect, useRef } from 'react';
import { useApp } from '../../app-context';
import { ActionButton } from '../../components/ui/ActionButton';

export function WizardNavBar({ back, children }: {
  back?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { wizard } = useApp();
  const { handleSaveWizardDraft, wizDraftSaving } = wizard;
  const ref = useRef<HTMLDivElement>(null);

  // Altezza reale della barra (anche su più righe, schermi stretti) in
  // --wiz-nav-h: gli avvisi nell'angolo salgono sopra di lei (motion.css).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--wiz-nav-h', `${Math.ceil(el.offsetHeight)}px`);
    set();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--wiz-nav-h');
    };
  }, []);

  return (
    <div ref={ref} className="wiz-navbar" role="group" aria-label="Navigazione della procedura guidata">
      {back}
      <div className="wiz-navbar-group">
        <ActionButton className="btn btn-outline-primary" onAction={handleSaveWizardDraft} disabled={wizDraftSaving}>
          <Save className="me-1" size={16} />{wizDraftSaving ? 'Salvataggio...' : 'Salva bozza'}
        </ActionButton>
        {children}
      </div>
    </div>
  );
}

export function WizardBackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }): React.JSX.Element {
  return (
    <button type="button" className="btn btn-outline-secondary" onClick={onClick} disabled={disabled}>
      <ArrowLeft className="me-1" size={16} /> Indietro
    </button>
  );
}
