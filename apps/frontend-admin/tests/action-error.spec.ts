import { describe, it, expect } from 'vitest';
import { ActionError, rethrowAction } from '../src/action-error';
import { ApiAuthError } from '../src/api';

describe('rethrowAction', () => {
  it('sessione scaduta → nessun rifiuto', () => {
    expect(() => rethrowAction(new ApiAuthError(), 'generico')).not.toThrow();
  });

  it('ActionError → rilanciato col suo testo', () => {
    expect(() => rethrowAction(new ActionError('dal server'), 'generico')).toThrow('dal server');
  });

  it('errore di rete → testo generico', () => {
    expect(() => rethrowAction(new TypeError('Failed to fetch'), 'generico')).toThrow('generico');
  });
});
