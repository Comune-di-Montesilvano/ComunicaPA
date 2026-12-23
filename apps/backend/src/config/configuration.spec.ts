import { afterEach, describe, expect, it, vi } from 'vitest';
import configuration from './configuration.js';

describe('configuration: login', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([undefined, '', ' '])('variabili assenti o vuote (%o) → 10 tentativi, limite per IP spento', (value) => {
    vi.stubEnv('LOGIN_MAX_FAILED_ATTEMPTS', value);
    vi.stubEnv('TRUST_PROXY_HOPS', value);
    expect(configuration().login).toEqual({ maxFailedAttempts: 10, trustProxyHops: null });
  });

  it('valori impostati', () => {
    vi.stubEnv('LOGIN_MAX_FAILED_ATTEMPTS', '4');
    vi.stubEnv('TRUST_PROXY_HOPS', '2');
    expect(configuration().login).toEqual({ maxFailedAttempts: 4, trustProxyHops: 2 });
  });

  it.each(['LOGIN_MAX_FAILED_ATTEMPTS', 'TRUST_PROXY_HOPS'])('%s non valida → errore che la nomina', (name) => {
    for (const value of ['abc', '-1', '0', '1.5', '2x']) {
      vi.stubEnv(name, value);
      expect(() => configuration(), value).toThrow(name);
    }
  });
});
