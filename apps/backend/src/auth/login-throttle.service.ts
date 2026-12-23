import { createHash } from 'crypto';
import { HttpException, HttpStatus, Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { errorMessage } from '../common/error-message.js';
import type { AppConfiguration } from '../config/configuration.js';
import { InvalidCredentialsException } from './ldap/invalid-credentials.exception.js';

export const LOGIN_REDIS = 'LOGIN_REDIS';
export const LOGIN_WINDOW_SECONDS = 900;
/** Chi prova poche password su tanti utenti. Vale solo con TRUST_PROXY_HOPS impostata. */
export const LOGIN_MAX_FAILURES_PER_IP = 30;

export class LoginBlockedException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    super(
      {
        message: `Troppi tentativi falliti. Riprova tra ${minutes} ${minutes === 1 ? 'minuto' : 'minuti'}.`,
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');

/**
 * Limite ai login operatore falliti, su finestra fissa di 15 minuti. Oltre la
 * soglia LDAP non viene chiamato: tentativi ripetuti non arrivano ad Active
 * Directory e non fanno scattare il blocco dell'account.
 *
 * Il tentativo si conta PRIMA di chiamare LDAP e si restituisce se non era una
 * password errata: contandolo dopo, richieste simultanee passerebbero tutte.
 */
@Injectable()
export class LoginThrottleService implements OnModuleDestroy {
  private readonly logger = new Logger(LoginThrottleService.name);
  private readonly maxPerUser: number;
  private readonly ipLimitEnabled: boolean;

  constructor(
    config: ConfigService<AppConfiguration, true>,
    @Inject(LOGIN_REDIS) private readonly redis: Redis,
  ) {
    const login = config.get('login', { infer: true });
    this.maxPerUser = login.maxFailedAttempts;
    // Senza il numero di proxy l'IP visto è quello del proxy, uguale per tutto
    // l'ente: 30 errori bloccherebbero tutti gli operatori.
    this.ipLimitEnabled = login.trustProxyHops !== null;
    this.redis.on('error', (err: Error) => this.logger.debug(`Redis: ${err.message}`));
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  async run<T>(username: string, ip: string | undefined, login: () => Promise<T>): Promise<T> {
    const userKey = `comunicapa:login:user:${hash(username.trim().toLowerCase())}`;
    const ipKey = this.ipLimitEnabled && ip ? `comunicapa:login:ip:${hash(ip)}` : null;

    await this.reserve(userKey, this.maxPerUser);
    if (ipKey) {
      try {
        await this.reserve(ipKey, LOGIN_MAX_FAILURES_PER_IP);
      } catch (err) {
        await this.release(userKey);
        throw err;
      }
    }

    try {
      const result = await login();
      await Promise.all([this.clear(userKey), ipKey && this.release(ipKey)]);
      return result;
    } catch (err) {
      if (!(err instanceof InvalidCredentialsException)) {
        await Promise.all([this.release(userKey), ipKey && this.release(ipKey)]);
      }
      throw err;
    }
  }

  private async reserve(key: string, max: number): Promise<void> {
    let count: number;
    let ttl: number;
    try {
      // NX: i tentativi successivi, anche durante il blocco, non allungano la finestra.
      const replies = await this.redis.multi().incr(key).expire(key, LOGIN_WINDOW_SECONDS, 'NX').ttl(key).exec();
      const failed = replies?.find(([err]) => err)?.[0];
      if (!replies || failed) throw failed ?? new Error('transazione Redis annullata');
      count = Number(replies[0]![1]);
      ttl = Number(replies[2]![1]);
    } catch (err) {
      // Meglio un login senza limite che tutti gli operatori fuori: AD ha comunque la sua politica.
      this.logger.warn(`Limite dei tentativi di login non applicato, Redis non risponde: ${errorMessage(err)}`);
      return;
    }
    if (count > max) {
      this.logger.warn(`Login bloccato per troppi tentativi falliti (${key.split(':')[2]})`);
      throw new LoginBlockedException(ttl > 0 ? ttl : LOGIN_WINDOW_SECONDS);
    }
  }

  private release(key: string): Promise<void> {
    return this.quietly(async () => {
      // <= 0 anche quando la finestra è scaduta nel frattempo: una chiave senza scadenza non deve restare.
      if ((await this.redis.decr(key)) <= 0) await this.redis.del(key);
    });
  }

  private clear(key: string): Promise<void> {
    return this.quietly(() => this.redis.del(key));
  }

  private async quietly(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.logger.warn(`Contatore dei tentativi di login non aggiornato: ${errorMessage(err)}`);
    }
  }
}
