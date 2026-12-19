// Barra di navigazione di uno step del wizard: una sola per step, fissata in
// fondo alla finestra mentre si scorre (sticky, motion.css .wiz-navbar).
// A sinistra Indietro (se c'è), a destra le azioni dello step.

import { ArrowLeft } from 'lucide-react';
import type React from 'react';

export function WizardNavBar({ back, children }: {
  back?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="wiz-navbar" role="group" aria-label="Navigazione della procedura guidata">
      {back}
      <div className="wiz-navbar-group">{children}</div>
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
