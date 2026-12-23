import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfiguration } from '../config/configuration.js';
import { InvalidCredentialsException } from './ldap/invalid-credentials.exception.js';
import { LoginBlockedException, LoginThrottleService } from './login-throttle.service.js';

/** Solo i comandi usati dal servizio, con scadenze su un orologio controllato. */
class MemoryRedis {
  readonly data = new Map<string, { value: number; expiresAt: number | null }>();
  now = 0;
  down = false;
  on(): this { return this; }
  disconnect(): void {}
  private live(key: string) {
    const entry = this.data.get(key);
    if (entry?.expiresAt != null && entry.expiresAt <= this.now) this.data.delete(key);
    return this.data.get(key);
  }
  private assertUp(): void { if (this.down) throw new Error('ECONNREFUSED'); }
  private add(key: string, by: number): number {
    const entry = this.live(key) ?? { value: 0, expiresAt: null };
    entry.value += by;
    this.data.set(key, entry);
    return entry.value;
  }
  multi() {
    const ops: Array<() => unknown> = [];
    const chain = {
      incr: (key: string) => { ops.push(() => this.add(key, 1)); return chain; },
      expire: (key: string, seconds: number, mode: 'NX') => {
        ops.push(() => {
          const entry = this.live(key)!;
          if (mode === 'NX' && entry.expiresAt !== null) return 0;
          entry.expiresAt = this.now + seconds;
          return 1;
        });
        return chain;
      },
      ttl: (key: string) => { ops.push(() => (this.live(key)?.expiresAt ?? this.now - 1) - this.now); return chain; },
      exec: async () => { this.assertUp(); return ops.map((op) => [null, op()]); },
    };
    return chain;
  }
  async decr(key: string): Promise<number> { this.assertUp(); return this.add(key, -1); }
  async del(key: string): Promise<number> { this.assertUp(); return this.data.delete(key) ? 1 : 0; }
}

describe('LoginThrottleService', () => {
  let redis: MemoryRedis;
  const make = (trustProxyHops: number | null = null, maxFailedAttempts = 10) =>
    new LoginThrottleService(
      { get: () => ({ maxFailedAttempts, trustProxyHops }) } as unknown as ConfigService<AppConfiguration, true>,
      redis as unknown as Redis,
    );
  const wrong = vi.fn(async () => { throw new InvalidCredentialsException(); });
  const attempt = (service: LoginThrottleService, username: string, ip?: string, login: () => Promise<unknown> = wrong) =>
    service.run(username, ip, login).then(() => 'ok', (e: unknown) => e);
  const repeat = async (n: number, fn: (i: number) => Promise<unknown>) => {
    for (let i = 0; i < n; i++) await fn(i);
  };

  beforeEach(() => {
    redis = new MemoryRedis();
    wrong.mockClear();
  });

  it('10 errori arrivano a LDAP, l\'undicesimo è bloccato senza chiamarlo', async () => {
    const service = make();
    await repeat(10, async () => expect(await attempt(service, 'mrossi')).toBeInstanceOf(InvalidCredentialsException));
    redis.now = 60;
    const err = await attempt(service, 'mrossi');
    expect(err).toBeInstanceOf(LoginBlockedException);
    expect((err as LoginBlockedException).getStatus()).toBe(429);
    expect((err as LoginBlockedException).getResponse()).toEqual({
      message: 'Troppi tentativi falliti. Riprova tra 14 minuti.',
      retryAfterSeconds: 840,
    });
    expect(wrong).toHaveBeenCalledTimes(10);
  });

  it('ultimo minuto: singolare', async () => {
    const service = make();
    await repeat(10, () => attempt(service, 'mrossi'));
    redis.now = 870;
    expect(((await attempt(service, 'mrossi')) as Error).message).toBe('Troppi tentativi falliti. Riprova tra 1 minuto.');
  });

  it('la soglia vale anche per richieste simultanee', async () => {
    const service = make();
    const results = await Promise.all(Array.from({ length: 11 }, () => attempt(service, 'mrossi')));
    expect(wrong).toHaveBeenCalledTimes(10);
    expect(results.filter((r) => r instanceof LoginBlockedException)).toHaveLength(1);
  });

  it('maiuscole e spazi non aggirano il contatore', async () => {
    const service = make(null, 2);
    await attempt(service, 'mrossi');
    await attempt(service, ' MRossi ');
    expect(await attempt(service, 'MROSSI')).toBeInstanceOf(LoginBlockedException);
    expect(await attempt(service, 'altro')).toBeInstanceOf(InvalidCredentialsException);
  });

  it('la chiave su Redis non contiene lo username', async () => {
    await attempt(make(), 'mrossi');
    expect(redis.data.size).toBe(1);
    expect([...redis.data.keys()].join()).not.toContain('mrossi');
  });

  it('il login riuscito azzera il contatore e restituisce il risultato', async () => {
    const service = make();
    await repeat(9, () => attempt(service, 'mrossi'));
    expect(await service.run('mrossi', undefined, async () => 'token')).toBe('token');
    await repeat(10, async () => expect(await attempt(service, 'mrossi')).toBeInstanceOf(InvalidCredentialsException));
  });

  it('gli errori che non riguardano la password non contano', async () => {
    const service = make(2);
    const noGroup = async () => { throw new UnauthorizedException('Accesso non autorizzato'); };
    await repeat(40, async () => expect(await attempt(service, 'mrossi', '10.0.0.1', noGroup)).toBeInstanceOf(UnauthorizedException));
    expect(await attempt(service, 'mrossi', '10.0.0.1')).toBeInstanceOf(InvalidCredentialsException);
  });

  it('i tentativi durante il blocco non allungano la finestra', async () => {
    const service = make();
    await repeat(10, () => attempt(service, 'mrossi'));
    redis.now = 899;
    expect(await attempt(service, 'mrossi')).toBeInstanceOf(LoginBlockedException);
    redis.now = 900;
    expect(await attempt(service, 'mrossi')).toBeInstanceOf(InvalidCredentialsException);
  });

  it('con il numero di proxy noto: 30 errori dallo stesso IP su utenti diversi, poi blocco', async () => {
    const service = make(2);
    await repeat(30, (i) => attempt(service, `utente${i}`, '10.0.0.1'));
    expect(await attempt(service, 'utente99', '10.0.0.1')).toBeInstanceOf(LoginBlockedException);
    expect(await attempt(service, 'utente99', '10.0.0.2')).toBeInstanceOf(InvalidCredentialsException);
  });

  it('i login riusciti non consumano il limite per IP', async () => {
    const service = make(2);
    await repeat(40, async (i) => expect(await service.run(`utente${i}`, '10.0.0.1', async () => 'ok')).toBe('ok'));
  });

  it('senza TRUST_PROXY_HOPS il limite per IP non esiste', async () => {
    const service = make(null);
    await repeat(40, async (i) => expect(await attempt(service, `utente${i}`, '10.0.0.1')).toBeInstanceOf(InvalidCredentialsException));
  });

  it('un utente già bloccato non consuma il limite per IP', async () => {
    const service = make(2);
    await repeat(60, () => attempt(service, 'mrossi', '10.0.0.1')); // 10 errori + 50 blocchi
    expect(await attempt(service, 'altro', '10.0.0.1')).toBeInstanceOf(InvalidCredentialsException);
  });

  it('Redis giù: il login prosegue senza limite', async () => {
    redis.down = true;
    const service = make(2);
    expect(await service.run('mrossi', '10.0.0.1', async () => 'token')).toBe('token');
    await repeat(15, async () => expect(await attempt(service, 'mrossi', '10.0.0.1')).toBeInstanceOf(InvalidCredentialsException));
  });

  it('Redis cade durante il login: l\'esito del login non cambia', async () => {
    const service = make(2);
    expect(await service.run('mrossi', '10.0.0.1', async () => { redis.down = true; return 'token'; })).toBe('token');
  });
});
