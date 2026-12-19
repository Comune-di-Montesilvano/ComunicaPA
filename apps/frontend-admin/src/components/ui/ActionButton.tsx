import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { announce } from '../../lib/announce';
import { actionClasses, useActionRunner, type ActionPhase } from './use-action-runner';

/**
 * Spinner e spunta (disegnata con mo-draw) sovrapposti all'etichetta. L'esito positivo
 * va agli screen reader con announce() (regione unica fuori dal bottone), salvo quando
 * c'è già un avviso di successo (`quiet`), che si annuncia da sé.
 */
export function ActionIndicators({ phase, quiet = false }: { phase: ActionPhase; quiet?: boolean }) {
  useEffect(() => {
    if (phase === 'done' && !quiet) announce('Operazione completata');
  }, [phase, quiet]);
  return (
    <>
      {phase === 'busy' && <span className="act-spin" aria-hidden="true" />}
      {phase === 'done' && (
        <svg className="act-check" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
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
      <ActionIndicators phase={phase} quiet={!!successToast} />
    </button>
  );
}
