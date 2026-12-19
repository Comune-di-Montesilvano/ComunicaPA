import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { classifyActionError } from '../../action-error';
import { errorMessage } from '../../error-message';
import { notify } from '../../notify';

export type ActionPhase = 'idle' | 'busy' | 'done' | 'error';

export const DONE_MS = 1400;
export const ERROR_MS = 400;

export interface ActionRunnerOptions {
  successToast?: string;
  errorToast?: (err: unknown) => string;
}

/**
 * Stato di un'azione asincrona su un pulsante: idle -> busy -> done (spunta ~1,4 s) oppure
 * error (scossa ~400 ms + avviso). Se il componente si smonta prima di mostrare `done`
 * (es. riga rimossa, modale chiusa) e c'è `successToast`, l'esito va comunque in un avviso.
 */
export function useActionRunner(
  buttonRef: RefObject<HTMLButtonElement | null>,
  { successToast, errorToast }: ActionRunnerOptions,
) {
  const [phase, setPhase] = useState<ActionPhase>('idle');
  const [minWidth, setMinWidth] = useState<number | undefined>(undefined);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const optsRef = useRef({ successToast, errorToast });
  useEffect(() => {
    optsRef.current = { successToast, errorToast };
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== undefined) clearTimeout(timer.current);
    };
  }, []);

  const run = useCallback(async (fn: () => Promise<unknown> | void) => {
    // Larghezza bloccata mentre occupato/fatto, così il pulsante non "salta"
    setMinWidth(buttonRef.current?.offsetWidth);
    setPhase('busy');
    try {
      await fn();
    } catch (err) {
      // Sessione scaduta: api.ts porta già al login, il bottone torna fermo senza esito
      if (classifyActionError(err) === 'silent') {
        if (mounted.current) {
          setPhase('idle');
          setMinWidth(undefined);
        }
        return;
      }
      notify.error(optsRef.current.errorToast ? optsRef.current.errorToast(err) : errorMessage(err, 'Operazione non riuscita'));
      if (mounted.current) {
        setPhase('error');
        timer.current = setTimeout(() => {
          setPhase('idle');
          setMinWidth(undefined);
        }, ERROR_MS);
      }
      return;
    }
    if (!mounted.current) {
      if (optsRef.current.successToast) notify.success(optsRef.current.successToast);
      return;
    }
    setPhase('done');
    timer.current = setTimeout(() => {
      setPhase('idle');
      setMinWidth(undefined);
    }, DONE_MS);
  }, [buttonRef]);

  return { phase, minWidth, run };
}

export function actionClasses(base: string | undefined, phase: ActionPhase, extra = ''): string {
  return [base, 'act-btn', phase === 'busy' && 'is-busy', phase === 'done' && 'is-done', phase === 'error' && 'is-error', extra]
    .filter(Boolean)
    .join(' ');
}
