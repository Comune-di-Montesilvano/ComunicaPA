import { describe, it, expect, vi, afterEach } from 'vitest';
import { ADMIN_API_BASE, ApiAuthError, createApiFetch } from '../src/api';

const realFetch = globalThis.fetch;

function stubFetch(status: number) {
  const fake = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status }));
  globalThis.fetch = fake as unknown as typeof fetch;
  return fake;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('createApiFetch', () => {
  it('aggiunge Authorization: Bearer e il prefisso ADMIN_API_BASE', async () => {
    const fake = stubFetch(200);
    const apiFetch = createApiFetch(() => 't1', vi.fn());
    await apiFetch('/campaigns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(fake).toHaveBeenCalledTimes(1);
    const [url, init] = fake.mock.calls[0];
    expect(url).toBe(`${ADMIN_API_BASE}/campaigns`);
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer t1');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{}');
  });

  it('senza token: nessun header Authorization', async () => {
    const fake = stubFetch(200);
    await createApiFetch(() => null, vi.fn())('/x');
    expect(new Headers(fake.mock.calls[0][1]?.headers).has('Authorization')).toBe(false);
  });

  it('body FormData passato invariato, senza Content-Type forzato', async () => {
    const fake = stubFetch(200);
    const form = new FormData();
    form.append('file', 'a');
    await createApiFetch(() => 't1', vi.fn())('/upload', { method: 'POST', body: form });
    const init = fake.mock.calls[0][1];
    expect(init?.body).toBe(form);
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
  });

  it('401: chiama onUnauthorized una volta e rigetta con ApiAuthError', async () => {
    stubFetch(401);
    const onUnauthorized = vi.fn();
    const apiFetch = createApiFetch(() => 't1', onUnauthorized);
    const err = await apiFetch('/settings').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiAuthError);
    expect((err as Error).message).toBe('Sessione scaduta. Effettua nuovamente il login.');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('200: restituisce la Response senza chiamare onUnauthorized', async () => {
    stubFetch(200);
    const onUnauthorized = vi.fn();
    const res = await createApiFetch(() => 't1', onUnauthorized)('/settings');
    expect(res.status).toBe(200);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('token letto a ogni chiamata (getToken)', async () => {
    const fake = stubFetch(200);
    let token = 'a';
    const apiFetch = createApiFetch(() => token, vi.fn());
    await apiFetch('/x');
    token = 'b';
    await apiFetch('/x');
    expect(new Headers(fake.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer b');
  });
});
