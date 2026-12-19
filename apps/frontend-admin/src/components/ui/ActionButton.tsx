import { useRef, type ReactNode } from 'react';
import { actionClasses, useActionRunner, type ActionPhase } from './use-action-runner';

/** Spinner e spunta (disegnata con mo-draw) sovrapposti all'etichetta. */
export function ActionIndicators({ phase }: { phase: ActionPhase }) {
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
  type?: 'button' | 'submit';
  successToast?: string;
  errorToast?: (err: unknown) => string;
  children: ReactNode;
}

export function ActionButton({ onAction, className, disabled, title, type = 'button', successToast, errorToast, children }: ActionButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { phase, minWidth, run } = useActionRunner(ref, { successToast, errorToast });
  return (
    <button
      ref={ref}
      type={type}
      className={actionClasses(className, phase)}
      style={minWidth ? { minWidth } : undefined}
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
