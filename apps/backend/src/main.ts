import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, type LogLevel } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { mkdirSync } from 'fs';
import * as Sentry from '@sentry/node';
import { AppModule } from './app.module.js';
import type { AppConfiguration } from './config/configuration.js';
import { assertProductionSecrets } from './config/production-guards.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { AppSetting } from './entities/app-setting.entity.js';
import { installSignalHandlers } from './shutdown/install-signal-handlers.js';
import { enforceAuthModeLock } from './auth/auth-mode-lock.js';

// docker-compose.yml passa già LOG_LEVEL al container (default 'info'), ma
// finora nessun codice lo leggeva: il default NestJS esclude 'debug'/
// 'verbose', quindi i log di dettaglio dei motori di invio (payload/risposte
// PEC/Email/App IO/SEND/Postal) non comparivano mai. Impostare LOG_LEVEL=debug
// in .env e riavviare il container li abilita senza rebuild.
const LOG_LEVELS_BY_NAME: Record<string, LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  log: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
  verbose: ['error', 'warn', 'log', 'debug', 'verbose'],
};

async function bootstrap(): Promise<void> {
  // Attivo SOLO se SENTRY_DSN_BACKEND è valorizzata — nessun invio di
  // default, specialmente in dev locale. Un solo progetto GlitchTip
  // condiviso per il backend, le istanze si distinguono con SENTRY_ENVIRONMENT.
  const sentryDsn = process.env['SENTRY_DSN_BACKEND'];
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: process.env['SENTRY_ENVIRONMENT'] || 'unknown',
      tracesSampleRate: 0,
      // Sentry v8 installa di default onUnhandledRejectionIntegration in
      // mode 'warn' (logga e continua) invece del comportamento Node di
      // default (crash del processo → il container con
      // `restart: unless-stopped` riparte pulito) — senza questo override
      // un'istanza CON DSN configurata avrebbe una semantica di failure
      // diversa da una SENZA, per lo stesso identico codice applicativo.
      integrations: [Sentry.onUnhandledRejectionIntegration({ mode: 'strict' })],
      // Sentry v11 ha sostituito sendDefaultPii (default false) con
      // dataCollection, i cui default sono quasi tutti attivi: body/header
      // HTTP, argomenti dei job BullMQ, variabili locali negli stack frame,
      // dati delle query DB, IP. Qui passano CF, PEC, indirizzi e token —
      // tutto spento, stesso comportamento di v10.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        graphQL: { document: false, variables: false },
        genAI: { inputs: false, outputs: false },
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
      },
    });
  }

  mkdirSync('/tmp/comunicapa-uploads', { recursive: true });

  const logLevelName = (process.env['LOG_LEVEL'] ?? 'info').toLowerCase();
  const logger = LOG_LEVELS_BY_NAME[logLevelName] ?? LOG_LEVELS_BY_NAME['info'];
  // forceCloseConnections: app.close() non aspetta le connessioni keep-alive inattive.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger, forceCloseConnections: true });

  // Blocco modalità mock (vedi auth/auth-mode-lock.ts). Qui e non in un
  // onModuleInit/onApplicationBootstrap: NestFactory.create ha già aperto la
  // connessione DB (provider TypeORM istanziati) ma non ha ancora eseguito gli
  // hook di init (worker BullMQ, cron) né aperto la porta HTTP, che partono
  // solo con app.listen() — nessuna route è servita prima di questo check.
  try {
    await enforceAuthModeLock(
      app.get(ConfigService).get<string>('ldap.host') ?? '',
      app.get<Repository<AppSetting>>(getRepositoryToken(AppSetting)),
    );
  } catch (err) {
    new Logger('AuthModeLock').error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  // Default Nest/Express è 100kb, troppo basso per body legittimi non-file
  // (es. POST recipients/retry-bulk con array di UUID — 3205 destinatari
  // ~130KB, un batch TARI da 20100 ~800KB). Bug reale in produzione:
  // "PayloadTooLargeError: request entity too large" su un retry-bulk con
  // solo qualche migliaio di id, ben sotto il limite ~1MB del reverse proxy
  // esterno (vedi CLAUDE.md) — il collo di bottiglia era tutto interno, mai
  // arrivato al proxy. 2mb resta comunque sotto quel limite, quindi non
  // sposta il vincolo reale (upload file passano da multer/chunked upload,
  // non da questo body parser, e non sono impattati).
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '2mb' });

  // Guardia di sicurezza: rifiuta l'avvio in ambienti non-development con segreti di default.
  const config = app.get<ConfigService<AppConfiguration, true>>(ConfigService);
  assertProductionSecrets(
    config.get('nodeEnv', { infer: true }),
    config.get('downloadLink.secret', { infer: true }),
  );

  // Quanti proxy precedono il backend (nginx del frontend + eventuale reverse proxy
  // dell'ente): serve a ricavare l'IP reale da X-Forwarded-For. Vedi .env.example.
  const trustProxyHops = config.get('login', { infer: true }).trustProxyHops;
  if (trustProxyHops !== null) {
    app.set('trust proxy', trustProxyHops);
    new Logger('Bootstrap').log(`TRUST_PROXY_HOPS=${trustProxyHops}: limite dei login falliti attivo anche per IP`);
  } else {
    new Logger('Bootstrap').warn('TRUST_PROXY_HOPS non impostata: limite dei login falliti solo per utente');
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter(app.getHttpAdapter()));

  app.enableCors({
    origin: [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3001',
      process.env['ADMIN_ORIGIN'] ?? '',
      process.env['CITIZEN_ORIGIN'] ?? '',
    ].filter(Boolean),
    credentials: true,
  });

  // Stop ordinato (docker stop, redeploy): 50 s per finire gli invii in corso + 8 s per
  // chiudere DB e Redis, sotto lo stop_grace_period di 60 s del compose. In dev l'attesa è
  // breve: `nest start --watch` ferma il processo a ogni modifica.
  const isDev = config.get('nodeEnv', { infer: true }) === 'development';
  installSignalHandlers(app, { drainMs: isDev ? 5_000 : 50_000, closeMs: 8_000 });

  const port = Number(process.env['PORT'] ?? 8080);
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://0.0.0.0:${port}`);
}

void bootstrap();
