import { useRef, type CSSProperties, type ReactNode } from 'react';
import { actionClasses, useActionRunner, type ActionPhase } from './use-action-runner';

/** Spinner e spunta (disegnata con mo-draw) sovrapposti all'etichetta, più l'annuncio dell'esito per gli screen reader. */
export function ActionIndicators({ phase }: { phase: ActionPhase }) {
  return (
    <>
      {phase === 'busy' && <span className="act-spin" aria-hidden="true" />}
      {phase === 'done' && (
        <svg className="act-check" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
      {/* Regione sempre presente (le live region annunciano solo i cambi di testo): l'esito arriva agli screen reader */}
      <span className="visually-hidden" role="status">
        {phase === 'done' ? 'Operazione completata' : ''}
      </span>
    </>
  );
}

export interface ActionButtonProps {
  onAction: () => Promise<unknown>;
  className?: string;
  disabled?: boolean;
  title?: string;
  style?: CSSProperties;
  successToast?: string;
  errorToast?: (err: unknown) => string;
  children: ReactNode;
}

export function ActionButton({ onAction, className, disabled, title, style, successToast, errorToast, children }: ActionButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { phase, minWidth, run } = useActionRunner(ref, { successToast, errorToast });
  return (
    <button
      ref={ref}
      type="button"
      className={actionClasses(className, phase)}
      style={minWidth ? { ...style, minWidth } : style}
      disabled={disabled}
      title={title}
      aria-busy={phase === 'busy' || undefined}
      onClick={() => {
        if (phase !== 'idle') return;
        void run(onAction);
      }}
    >
      <span className="act-lbl">{children}</span>
      <ActionIndicators phase={phase} />
    </button>
  );
}
