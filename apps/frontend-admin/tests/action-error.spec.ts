import { describe, it, expect } from 'vitest';
import { ActionError, classifyActionError, rethrowAction } from '../src/action-error';
import { ApiAuthError } from '../src/api';

describe('classifyActionError', () => {
  it('sessione scaduta → silenzio (niente avviso né scossa)', () => {
    expect(classifyActionError(new ApiAuthError())).toBe('silent');
  });

  it('altri errori → errore', () => {
    expect(classifyActionError(new Error('boom'))).toBe('error');
    expect(classifyActionError('boom')).toBe('error');
  });
});

describe('rethrowAction', () => {
  it('sessione scaduta → rilanciata così com\'è (il bottone la ignora)', () => {
    expect(() => rethrowAction(new ApiAuthError(), 'generico')).toThrow(ApiAuthError);
  });

  it('ActionError → rilanciato col suo testo', () => {
    expect(() => rethrowAction(new ActionError('dal server'), 'generico')).toThrow('dal server');
  });

  it('errore di rete → testo generico', () => {
    expect(() => rethrowAction(new TypeError('Failed to fetch'), 'generico')).toThrow('generico');
  });
});
