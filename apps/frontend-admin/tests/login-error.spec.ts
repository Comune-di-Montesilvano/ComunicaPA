import { describe, expect, it } from 'vitest';
import { loginErrorMessage } from '../src/login-error';

describe('loginErrorMessage', () => {
  it('troppi tentativi: minuti arrotondati per eccesso', () => {
    expect(loginErrorMessage(429, { retryAfterSeconds: 840 })).toBe('Troppi tentativi falliti. Riprova tra 14 minuti.');
    expect(loginErrorMessage(429, { retryAfterSeconds: 841 })).toBe('Troppi tentativi falliti. Riprova tra 15 minuti.');
    expect(loginErrorMessage(429, { retryAfterSeconds: 20 })).toBe('Troppi tentativi falliti. Riprova tra 1 minuto.');
  });
  it('429 senza tempo di attesa (es. dal proxy dell\'ente)', () => {
    expect(loginErrorMessage(429, {})).toBe('Troppi tentativi falliti. Riprova più tardi.');
  });
  it('altri errori: messaggio del server, altrimenti testo generico', () => {
    expect(loginErrorMessage(401, { message: 'Credenziali non valide' })).toBe('Credenziali non valide');
    expect(loginErrorMessage(500, {})).toBe('Credenziali non valide o servizio LDAP non disponibile.');
  });
});
