// Quando mostrare l'errore sotto un campo obbligatorio: dopo che l'operatore ci è
// passato (blur) o dopo il primo tentativo di proseguire/salvare. Prima, il modulo
// appena aperto resta pulito.

import { useCallback, useState } from 'react';

export interface FieldErrors<F extends string> {
  /** true se l'errore del campo va mostrato (campo toccato o tentativo fatto). */
  shown: (field: F) => boolean;
  /** Da collegare a onBlur del campo. */
  touch: (field: F) => void;
  /** Tentativo di proseguire/salvare: da qui in poi tutti gli errori sono visibili. */
  attempt: () => void;
  /** Modulo chiuso/riaperto: si riparte puliti. */
  reset: () => void;
}

export function useFieldErrors<F extends string>(): FieldErrors<F> {
  const [touched, setTouched] = useState<ReadonlySet<F>>(() => new Set());
  const [attempted, setAttempted] = useState(false);
  const shown = useCallback((field: F) => attempted || touched.has(field), [attempted, touched]);
  const touch = useCallback((field: F) => {
    setTouched(prev => (prev.has(field) ? prev : new Set(prev).add(field)));
  }, []);
  const attempt = useCallback(() => setAttempted(true), []);
  const reset = useCallback(() => { setTouched(new Set()); setAttempted(false); }, []);
  return { shown, touch, attempt, reset };
}

/** Classe del campo con is-invalid quando ha un messaggio. */
export function invalidClass(base: string, message?: string): string {
  return message ? `${base} is-invalid` : base;
}

export interface FieldA11yProps {
  className: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

/**
 * Props del campo: classe (come invalidClass) più aria-invalid e aria-describedby
 * verso il messaggio (FieldFeedback con lo stesso `errorId`), solo quando è mostrato.
 */
export function fieldA11y(base: string, errorId: string, message?: string): FieldA11yProps {
  return {
    className: invalidClass(base, message),
    'aria-invalid': message ? true : undefined,
    'aria-describedby': message ? errorId : undefined,
  };
}
