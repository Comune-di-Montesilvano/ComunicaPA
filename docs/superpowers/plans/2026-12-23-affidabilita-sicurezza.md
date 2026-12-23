# Affidabilità e sicurezza operativa (punti 1-4) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy senza invii interrotti a metà, date del DB corrette, login protetto dai tentativi ripetuti, header di sicurezza sui portali e stato dei servizi visibile in Portainer.

**Architecture:** Cinque PR indipendenti, una per task o coppia di task. Un modulo globale `ShutdownModule` coordina lo stop (cron, invii in corso, worker) prima di `app.close()`. Login e header sono protetti dentro ComunicaPA, mai dal proxy dell'ente.

**Tech Stack:** NestJS 12 (ESM), BullMQ 6, ioredis, TypeORM, Postgres 18, React 19 + Vite 8, nginx-unprivileged, Vitest, Playwright, Docker Compose / podman rootless.

**Spec:** `docs/superpowers/specs/2026-12-22-affidabilita-sicurezza-design.md`

## Global Constraints

- Nessuna modifica a velocità, concorrenza o limiti degli invii a regime.
- `docker-compose.yml` va in produzione su podman rootless con filesystem in sola lettura.
- Env nuova del backend = `configuration.ts` + `.env.example` + blocco `environment:` di `backend` in `docker-compose.yml`.
- Import relativi del backend con estensione `.js`.
- Test con date o orari: verdi con `TZ=UTC` e con `TZ=Europe/Rome`.
- Baseline backend: un solo fallimento noto in dev (`app.controller.spec.ts`, `isLdapMock`). Qualunque altro è una regressione.
- Nessun dato personale reale in codice, test, commit.
- Modifica visibile all'operatore = `apps/frontend-admin/public/guida/guida.md` nella stessa PR, con la data in testa.
- Ogni PR: branch da `main` aggiornato, `softwareVersion` in `publiccode.yml` e `docs/releases/<versione>.md` (formato di `v1.40.3.md`). Versioni previste: PR 1 `v1.40.4`, PR 2 `v1.40.5`, PR 3 `v1.40.6`, PR 4 `v1.40.7`, PR 5 `v1.41.0`.
- Merge solo dalla merge queue (`gh pr merge --auto`).
- Mai `docker compose` da un worktree: `name: comunicapa` è fisso e ricrea i container dev.

## Review Focus

1. **Due deploy ravvicinati, o un secondo `SIGTERM` durante lo stop:** lo stop già in corso prosegue, nessun secondo giro né errore. → test in Task 3.
2. **Riconsegna di una posta già sostituita da App IO esclusiva:** resta `AppIoSostituito`, non diventa "In corso" per sempre. → test in Task 2.
3. **Più tentativi di login in parallelo sullo stesso utente:** la soglia vale anche per richieste simultanee, non solo in sequenza. → test in Task 5.
4. **Operatore senza il gruppo AD richiesto, o AD che non risponde:** non consuma tentativi e non finisce bloccato. → test in Task 5.
5. **`SENTRY_DSN` con chiave nell'URL (`https://chiave@host/1`):** nella CSP finisce solo l'origine, mai la chiave. → test in Task 6.

## Comandi ricorrenti

```bash
# Test backend focalizzati, nei due fusi in parallelo (stack dev acceso)
for tz in UTC Europe/Rome; do docker compose exec -T -e TZ=$tz backend node_modules/.bin/vitest run <pattern> & done; wait

# Type-check backend: sorgenti e spec in parallelo
docker compose exec -T backend node_modules/.bin/tsc --noEmit & docker compose exec -T backend node_modules/.bin/tsc -p tsconfig.spec.json --noEmit & wait

# Immagini di produzione locali per smoke ed E2E (una build alla volta: RAM)
R=ghcr.io/comune-di-montesilvano/comunicapa
for s in backend frontend-admin frontend-citizen; do docker build -f apps/$s/Dockerfile -t $R-$s:e2e-local . || break; done
IMAGE_TAG=e2e-local bash e2e/run.sh
```

I test frontend si lanciano con `docker run` come in `CLAUDE.md`, sezione Test (montare anche `nginx/` nel Task 6).

## File Structure

| File | Responsabilità |
|---|---|
| `apps/backend/src/health/health.controller.ts`, `health.service.ts`, `health.module.ts` | `GET /health`: controlli DB e Redis |
| `apps/backend/src/shutdown/shutdown.service.ts`, `shutdown.module.ts` | Stato di stop, invii tracciati, chiusura di cron e worker |
| `apps/backend/src/shutdown/install-signal-handlers.ts` | Segnale → drain → `app.close()` → uscita |
| `apps/backend/src/auth/login-throttle.service.ts` | Contatori dei tentativi di login su Redis |
| `apps/backend/src/auth/ldap/invalid-credentials.exception.ts` | Distingue la password errata dagli altri 401 |
| `apps/frontend-*/nginx/20-runtime-config.sh` | Genera anche `security-headers.conf` |
| `apps/frontend-*/src/assets/css/fonts.css` | Font in locale |
| `e2e/fixtures/test.ts` | `test` Playwright che fallisce su violazioni CSP e richieste a terzi |
| `apps/backend/src/database/migrations/1792100000000-ConvertDateColumnsToTimestamptz.ts` | Conversione delle 24 colonne |

---

## PR 1 — Healthcheck (`feat/healthcheck`)

### Task 1: `/health`, `/healthz` e healthcheck nel compose

**Files:**
- Create: `apps/backend/src/health/health.{service,controller,module}.ts`, `health.service.spec.ts`, `health.controller.spec.ts`
- Modify: `apps/backend/src/app.module.ts`, `apps/backend/src/auth/route-security.inventory.spec.ts` (allowlist e snapshot), `apps/frontend-{admin,citizen}/nginx/default.conf`, `docker-compose.yml`, `docker-compose.override.yml`, `scripts/smoke-stack.sh`

**Interfaces:**
- Produces: `HealthService.check(): Promise<{ status: 'ok' | 'error'; checks: { db: 'ok' | 'error'; redis: 'ok' | 'error' } }>`; costante `HEALTH_REDIS`; `HEALTH_CHECK_TIMEOUT_MS = 2000`.

- [ ] **Step 1: Test che falliscono.** `HealthService` riceve `DataSource` e un client Redis finti:

```ts
it('DB e Redis rispondono → ok', async () =>
  expect(await service.check()).toEqual({ status: 'ok', checks: { db: 'ok', redis: 'ok' } }));
it('DB in errore → error solo su db', async () => {
  dataSource.query.mockRejectedValue(new Error('password authentication failed'));
  expect(await service.check()).toEqual({ status: 'error', checks: { db: 'error', redis: 'ok' } });
});
it('Redis in errore → error solo su redis', async () => { /* ping rifiutata: { db: 'ok', redis: 'error' } */ });
it('DB appeso → error dopo 2 s', async () => {
  vi.useFakeTimers();
  dataSource.query.mockReturnValue(new Promise(() => {}));
  const p = service.check();
  await vi.advanceTimersByTimeAsync(2000);
  expect((await p).checks.db).toBe('error');
});
```

Controller: con esito ok il corpo è esattamente `{ status: 'ok' }`; con errore lancia `ServiceUnavailableException` (503) con corpo esattamente `{ status: 'error', checks }`, senza messaggi d'errore.

- [ ] **Step 2:** `vitest run health` → FAIL (moduli assenti).
- [ ] **Step 3: Implementare.** `SELECT 1` e `PING` in parallelo, ognuno in `Promise.race` con il timeout (timer sempre ripulito). Redis dedicato come in `external-api.module.ts` (`lazyConnect: true, maxRetriesPerRequest: 2`), con un listener `error` che logga in `debug`. `@Public() @Get('health')`.
- [ ] **Step 4:** aggiungere `'GET /health'` a `PUBLIC_ALLOWLIST` e la riga allo snapshot. `vitest run health route-security` → PASS.
- [ ] **Step 5: nginx dei due frontend**, prima di `location /api/`:

```nginx
    # Healthcheck del container: solo nginx, senza passare dal backend.
    location = /healthz {
        access_log off;
        default_type text/plain;
        return 200 "ok\n";
    }
```

- [ ] **Step 6: Compose.** `docker-compose.yml`:

```yaml
# backend
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 120s
# frontend-admin e frontend-citizen
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
```

`wget` di busybox c'è in entrambe le immagini Alpine e costa meno di un processo Node ogni 30 s (lo spec diceva `node -e`). `depends_on` invariati. In `docker-compose.override.yml`: `healthcheck: { disable: true }` sui due frontend.

- [ ] **Step 7: `scripts/smoke-stack.sh`.** Dopo "servizi in esecuzione": attendere fino a `TIMEOUT` che `backend`, `frontend-admin` e `frontend-citizen` abbiano `{{.Health}}` = `healthy`, altrimenti `fail`. Aggiungere `curl -fsS "$ADMIN/api/health"` = `{"status":"ok"}`.
- [ ] **Step 8: Verifica sullo stack di prova** (immagini `e2e-local`, progetto `-p smoke`, porte libere): `scripts/smoke-stack.sh` termina con tutti `OK`; `stop redis` → backend `unhealthy` entro ~2 minuti; `start redis` → torna `healthy`. Poi `down -v` del solo progetto `smoke`. Stack dev: `docker compose ps` senza `unhealthy`.
- [ ] **Step 9:** `docs/ci-cd-security-baseline.md` §8 (Runtime): aggiungere gli healthcheck. Commit `feat: healthcheck di backend e frontend` e PR.

---

## PR 2 — Stop pulito (`fix/stop-pulito`)

### Task 2: Guardia di riconsegna estesa a `messageId`

**Files:**
- Modify: `apps/backend/src/queue/notification.processor.ts` (~101-132, ~226, ~283)
- Test: `apps/backend/src/queue/notification.processor.spec.ts` (`describe('redelivery…')`)

**Interfaces:** nessuna nuova; `process()` e `completeSuccess()` mantengono la firma.

- [ ] **Step 1: Test che falliscono**, nello stile dei test esistenti del `describe`:

```ts
it.each(['EMAIL', 'PEC', 'APP_IO', 'POSTAL'])('%s: messageId già salvato → nessun reinvio, coda completata una volta', async (channel) => {
  mockAttemptRepo.findOne.mockResolvedValueOnce({ id: 'att-1', status: AttemptStatus.PROCESSING, responsePayload: { messageId: 'msg-1' } });
  await processor.process(mockJob({ ...baseData, channel }));
  expect(mockStrategy.send).not.toHaveBeenCalled();
  expect(mockAttemptRepo.update).toHaveBeenCalledWith('att-1', expect.objectContaining({ status: AttemptStatus.SUCCESS }));
  expect(mockCampaignRepo.increment).toHaveBeenCalledTimes(1);
});
it('tentativo FAILED senza messageId → reinvio', async () => { /* status FAILED, responsePayload { appIo: { success: false } } → send chiamato */ });
it('POSTAL sostituita da App IO esclusiva: la riconsegna mantiene AppIoSostituito', async () => {
  /* responsePayload { messageId: 'io-1', deliveredVia: 'APP_IO' } → send mai chiamato, update con postalStatus: 'AppIoSostituito' */
});
it('App IO esclusiva riuscita: responsePayload salvato prima di completare', async () => {
  /* update('att-1', { responsePayload: objectContaining({ messageId, deliveredVia: 'APP_IO' }) }) senza status */
});
```

- [ ] **Step 2:** `vitest run notification.processor` → i nuovi falliscono.
- [ ] **Step 3: Implementare.** Condizione: `notificationRequestId || messageId`. Nel ramo guardia passare `channel === 'POSTAL' && existingResponsePayload['deliveredVia'] === 'APP_IO'` come ultimo argomento di `completeSuccess`. Salvare `responsePayload` appena l'App IO esclusiva riesce, prima dell'update di `lastContentResendSignature`. Se la guardia scatta e la co-consegna App IO parallela non risulta nel payload (`appIo` assente), scriverlo in `jobLog`: non viene ritentata. Correggere i commenti che attribuiscono la protezione a `notificationRequestId`.
- [ ] **Step 4:** stesso comando → PASS. Commit `fix: nessun reinvio se il provider aveva già accettato`.

### Task 3: `ShutdownService` e gestione del segnale

**Correzione allo spec, verificata sulle versioni installate.** `@nestjs/bullmq` 12.0.2 chiude i worker in `onModuleDestroy`, senza limite di tempo e prima di `beforeApplicationShutdown`; `@nestjs/schedule` ferma i cron ancora dopo; Nest, finito lo stop, rimanda il segnale a se stesso, e un processo con PID 1 lo ignora. Quindi niente `enableShutdownHooks()`: un gestore nostro esegue il drain e poi `app.close()` e `process.exit()`. L'uscita esplicita rende superflua la chiusura a mano dei client Redis.

**Files:**
- Create: `apps/backend/src/shutdown/{shutdown.service,shutdown.module,install-signal-handlers}.ts` con gli spec, `shutdown.integration.spec.ts`
- Modify: `apps/backend/src/main.ts`, `app.module.ts`, `health/health.service.ts`, `docker-compose.yml`

**Interfaces:**
- Produces:
  - `ShutdownModule`: `@Global()`, esporta `ShutdownService`.
  - `ShutdownService.stopping: boolean` (getter)
  - `ShutdownService.track<T>(name: string, fn: () => Promise<T>): Promise<T | undefined>` — se `stopping` è vero non esegue `fn` e restituisce `undefined`.
  - `ShutdownService.drain(timeoutMs: number): Promise<{ forced: string[] }>` — nomi di code e attività ancora in corso alla scadenza.
  - `installSignalHandlers(app: INestApplication, opts: { drainMs: number; closeMs: number; exit?: (code: number) => void }): void`

- [ ] **Step 1: Test unitari che falliscono** (worker, `SchedulerRegistry` e `DiscoveryService` finti):

```ts
it('drain ferma i cron prima di aspettare i worker');            // ordine: job.stop() → worker.pause()
it('drain aspetta le attività tracciate');                        // non risolve finché la promise di track è aperta
it('dopo drain track non esegue fn');                             // fn mai chiamata, risultato undefined
it('worker libero: pause() poi close(false)');
it('worker occupato oltre il limite: close(true) e nome in forced');
it('due drain concorrenti condividono la stessa promise');        // pause chiamato una volta per worker
it('errore di un worker non impedisce la chiusura degli altri');
```

`installSignalHandlers`, con `exit` finto: `SIGTERM` → `drain(drainMs)` → `app.close()` → `exit(0)`; secondo `SIGTERM` ignorato; `app.close()` appesa → `exit(1)` dopo `closeMs`.

- [ ] **Step 2:** `vitest run shutdown` → FAIL.
- [ ] **Step 3: Implementare `drain`** in quest'ordine: `stopping = true`; `stop()` su ogni job di `SchedulerRegistry.getCronJobs()`; in parallelo `worker.pause()` su tutti i worker e attesa delle attività tracciate, in gara con `timeoutMs`; infine `worker.close(false)` sui liberi e `worker.close(true)` sugli altri. Usare `pause()` per l'attesa e non `close()`: in BullMQ una seconda `close(true)` restituisce la prima promise e non forza nulla. Worker trovati con `DiscoveryService.getProviders()` filtrando `instance instanceof WorkerHost`. Un log all'inizio (code attive) e uno alla fine (durata, `forced`).
- [ ] **Step 4: `main.ts`.** `NestFactory.create(AppModule, { logger, forceCloseConnections: true })`; `installSignalHandlers` subito prima di `app.listen`, su `SIGTERM` e `SIGINT`, con `drainMs` 50 000 (5 000 se `nodeEnv === 'development'`, per non rallentare l'hot-reload) e `closeMs` 8 000. `HealthService.check()`: se `stopping`, il controller risponde 503 `{ status: 'error', checks }` senza interrogare DB e Redis (entrambi `'error'`); test dedicato.
- [ ] **Step 5: `docker-compose.yml`**, servizio `backend`: `stop_grace_period: 60s`, con commento che lega 60 = 50 + 8 + margine.
- [ ] **Step 6: Test d'integrazione** (Redis reale, coda con nome casuale, `skipIf(!process.env.REDIS_URL)`): job da 1 s in corso + 1 in attesa, `drain(5000)` → il primo è `completed`, il secondo resta `waiting`; job da 3 s con `drain(500)` → ritorna entro 2 s con la coda in `forced`, e un nuovo worker (`stalledInterval: 1000`, `lockDuration` del primo 1000) lo riesegue. Coda eliminata a fine test con `obliterate({ force: true })`.
- [ ] **Step 7:** `vitest run shutdown health` → PASS. Commit `feat: stop ordinato di cron e worker`.

### Task 4: Invii da cron, prova reale e documenti

**Files:**
- Modify: `apps/backend/src/channels/send/send-dispatch.service.ts` (`handleCron`, ciclo di `runOnce`), `campaigns/inad-check-sync.service.ts`, `channels/domicile-verification/domicile-verification-sync.service.ts`, i loro spec, `enrichment/enrichment-resume.service.ts` (solo commenti), `CLAUDE.md`, `docs/claude/bullmq-jobs.md`

**Interfaces:**
- Consumes: `ShutdownService.track`, `ShutdownService.stopping`.

- [ ] **Step 1: Test che falliscono** in `send-dispatch.service.spec.ts`:

```ts
it('stop durante un invio: markSuccess scritto prima che drain finisca, attempt successivi non inviati', async () => {
  // 2 attempt in coda; la fetch del primo resta aperta; drain(5000) parte; la fetch risponde
  // → update SUCCESS con notificationRequestId sul primo, fetch verso PN chiamata una sola volta
});
it('dopo lo stop handleCron non legge nemmeno i candidati');
```

Nei due servizi di sync: con `stopping` vero il ciclo si interrompe prima dell'elemento successivo.

- [ ] **Step 2:** `vitest run send-dispatch inad-check-sync domicile-verification-sync` → i nuovi falliscono.
- [ ] **Step 3: Implementare.** `handleCron` di ognuno dentro `this.shutdown.track('<NomeServizio>', …)`; `if (this.shutdown.stopping) break;` in testa al ciclo. Solo questi tre: inviano richieste non ripetibili (PN, INAD, ANPR) e salvano l'identificativo subito dopo. Gli altri cron leggono stati o puliscono file, e basta che non ripartano (lo fa `drain`).
- [ ] **Step 4:** stesso comando → PASS; suite backend completa → solo la baseline nota; type-check verdi.
- [ ] **Step 5: Prova sullo stack di produzione di prova** (`-p smoke` con l'overlay E2E per Mailpit): campagna Email da ~200 destinatari fittizi, `stop backend` a metà, `start backend`. Atteso: uscita con codice 0 in meno di 60 s; a fine campagna ogni destinatario ha **una** sola mail in Mailpit; nessun attempt `processing`. In dev la prova non vale: PID 1 è `nest start --watch`.
- [ ] **Step 6: Durata degli invii.** Misurare nella prova Email il tempo tra il log `Job … channel=` e `SUCCESS`. Per PEC, App IO, SEND e Posta chiedere all'utente un estratto dei log di produzione (tab Logs di Portainer, senza CF). Se un canale supera di norma 50 s, alzare insieme `drainMs` e `stop_grace_period`; altrimenti lasciare i valori.
- [ ] **Step 7: Documenti.** `CLAUDE.md`: per simulare un crash usare `docker compose restart -t 0 backend`; il restart normale ora chiude in ordine. `docs/claude/bullmq-jobs.md` ~143 e commenti di `enrichment-resume.service.ts`: tolto "non chiama `enableShutdownHooks()`", spiegato che un job forzato resta `active` e lo riprende BullMQ. Nello spec, punto 1: allineare hook e chiusura dei client Redis a quanto scritto nel Task 3.
- [ ] **Step 8:** Commit `feat: lo stop attende gli invii SEND in corso` e PR. Nella descrizione: il primo deploy usa ancora il tempo di stop del vecchio container (10 s); dopo il deploy verificare in Portainer (Inspect del container backend) `StopTimeout` = 60.

---

## PR 3 — Limite login (`feat/limite-login`)

### Task 5: Blocco dei tentativi ripetuti

**Files:**
- Create: `apps/backend/src/auth/login-throttle.service.ts` e spec, `apps/backend/src/auth/auth.controller.spec.ts`, `apps/backend/src/auth/ldap/invalid-credentials.exception.ts`, `apps/backend/src/config/configuration.spec.ts` (se assente), `apps/frontend-admin/src/login-error.ts`, `apps/frontend-admin/tests/login-error.spec.ts`, `e2e/tests/login-throttle.spec.ts`
- Modify: `auth/ldap/ldap.service.ts`, `auth/auth.controller.ts`, `auth/auth.module.ts`, `config/configuration.ts`, `main.ts`, `docker-compose.yml`, `.env.example`, `apps/frontend-admin/src/App.tsx` (~330), `guida.md` (sezione "Non riesco ad accedere")

**Interfaces:**
- Produces:
  - `class InvalidCredentialsException extends UnauthorizedException` (messaggio `Credenziali non valide`)
  - `AppConfiguration.login: { maxFailedAttempts: number; trustProxyHops: number | null }`
  - `LoginThrottleService.run<T>(username: string, ip: string | undefined, login: () => Promise<T>): Promise<T>`
  - Costanti `LOGIN_WINDOW_SECONDS = 900`, `LOGIN_MAX_FAILURES_PER_IP = 30`
  - Frontend: `loginErrorMessage(status: number, body: { message?: string; retryAfterSeconds?: number }): string`

- [ ] **Step 1: Test di configurazione.** `LOGIN_MAX_FAILED_ATTEMPTS` assente o vuota → 10; `TRUST_PROXY_HOPS` assente o vuota → `null`; `2` → 2; `abc`, `-1`, `0` → errore all'avvio che nomina la variabile. Stessa validazione (intero ≥ 1) per entrambe.
- [ ] **Step 2: Test di `LoginThrottleService`** con Redis finto in memoria:

```ts
it('10 errori passano a LDAP, l\'11° dà 429 senza chiamarlo');   // corpo { message, retryAfterSeconds } con 0 < retryAfterSeconds <= 900
it('11 tentativi in parallelo: login chiamato 10 volte');
it('username con maiuscole e spazi condivide il contatore');
it('la chiave Redis non contiene lo username in chiaro');
it('login riuscito azzera il contatore');
it('401 non di credenziali (gruppo mancante, LDAP irraggiungibile) non conta');
it('ip attivo: 30 errori su username diversi, il 31° dà 429');
it('trustProxyHops null: il contatore per IP non viene mai scritto');
it('utente già bloccato non consuma il contatore per IP');
it('Redis giù: login eseguito e warn nel log');
it('i tentativi durante il blocco non allungano la finestra');
```

`auth.controller.spec.ts`: sul blocco la risposta ha l'header `Retry-After`; `req.ip` è passato al servizio.

- [ ] **Step 3: Test LDAP** (`ldap.service.spec.ts` esistente): errore di bind con codice 49 → `InvalidCredentialsException`; mock con password errata → `InvalidCredentialsException`; timeout o connessione rifiutata → `UnauthorizedException` semplice, stesso testo di oggi.
- [ ] **Step 4:** `vitest run login-throttle auth.controller ldap configuration` → FAIL.
- [ ] **Step 5: Implementare.** Prenotare **prima** di chiamare LDAP, così valgono anche le richieste simultanee: `MULTI INCR key; EXPIRE key 900 NX; TTL key`. Oltre soglia → `HttpException` 429. Successo → `DEL` del contatore utente e `DECR` di quello IP. Errore diverso da `InvalidCredentialsException` → `DECR` di entrambi. Ordine: utente, poi IP; se blocca l'IP, restituire la prenotazione dell'utente. Chiavi `comunicapa:login:user:<sha256(username.trim().toLowerCase())>` e `comunicapa:login:ip:<sha256(ip)>`. Client Redis dedicato `lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2000`. Messaggio: `Troppi tentativi falliti. Riprova tra N minuti.` (N arrotondato per eccesso, "1 minuto" al singolare).
- [ ] **Step 6: `main.ts`.** `trustProxyHops` valorizzato → `app.set('trust proxy', n)` e log del valore; `null` → `warn`: limite per IP disattivato. Compose: `LOGIN_MAX_FAILED_ATTEMPTS: ${LOGIN_MAX_FAILED_ATTEMPTS:-10}`, `TRUST_PROXY_HOPS: ${TRUST_PROXY_HOPS:-}`. `.env.example`: 1 = solo nginx del frontend, 2 = un reverse proxy davanti che **aggiunge** l'IP a `X-Forwarded-For`; soglia da tenere sotto quella di blocco account di AD.
- [ ] **Step 7: Frontend.** Test di `loginErrorMessage`: 429 con 840 s → `Troppi tentativi falliti. Riprova tra 14 minuti.`; 429 senza corpo → `Troppi tentativi falliti. Riprova più tardi.`; 401 → messaggio del server; 500 senza corpo → testo attuale. Poi usarla in `handleLogin`.
- [ ] **Step 8:** comandi degli Step 4 e 7 → PASS.
- [ ] **Step 9: E2E.** Utente casuale (`blocco-<random>`), 10 login errati via API, poi dalla pagina: compare `Troppi tentativi falliti`. Subito dopo `admin/admin` entra. Suite E2E verde.
- [ ] **Step 10: Guida.** In "Non riesco ad accedere": causa (10 errori di fila), soluzione (attendere 15 minuti, poi una sola prova con la password del PC). Data aggiornata; `node scripts/check-guida.mjs` verde. `docs/ci-cd-security-baseline.md` §8: limite login. Commit `feat: blocco temporaneo dopo tentativi di login falliti` e PR.

---

## PR 4 — Header di sicurezza (`feat/header-sicurezza`)

### Task 6: Font in locale e header generati all'avvio

**Files:**
- Create: `apps/frontend-{admin,citizen}/src/assets/css/fonts.css`, `apps/frontend-{admin,citizen}/tests/security-headers.spec.ts`
- Modify: `apps/frontend-{admin,citizen}/package.json`, `pnpm-lock.yaml`, `src/main.tsx`, `src/assets/css/tokens.css:19`, `nginx/20-runtime-config.sh`, `nginx/default.conf`, `apps/frontend-citizen/index.html:9`

**Interfaces:**
- Produces: `security-headers.conf` in `${RUNTIME_CONFIG_DIR:-/tmp/runtime-config}`; la variabile serve solo ai test.

- [ ] **Step 1: Inventario.** Cercare in `src/` e `index.html` dei due frontend script, stili, font, immagini, `fetch`, `<embed>`, `window.open` di blob, redirect OIDC, DSN Sentry. Risultato in una tabella nella descrizione della PR: risorsa, vista, direttiva. Già noti: Google Fonts (entrambi), Font Awesome da cdnjs (cittadini), `<embed>` in `WizardPreviews.tsx:130,254`, `window.open` di blob in `NotificationDetailProvider.tsx`, `SendIunLookupView.tsx` e `App.tsx:561` cittadini.
- [ ] **Step 2: Test che falliscono** (identici nei due frontend). Eseguono lo script con `execFileSync('sh', …)` e `RUNTIME_CONFIG_DIR` temporanea:

```ts
it('senza DSN: connect-src solo self', () => expect(directive('connect-src')).toBe("'self'"));
it('DSN con chiave: solo l\'origine', () => {
  // SENTRY_DSN=https://abc123@glitchtip.ente.it/4
  expect(directive('connect-src')).toBe("'self' https://glitchtip.ente.it");
  expect(conf).not.toContain('abc123');
});
it('API_BASE assoluta → la sua origine in connect-src');          // https://api.ente.it/v1 → https://api.ente.it
it('API_BASE=/api → nessuna origine in più');
it('ogni add_header ha always');
it('default.conf: ogni location con add_header include security-headers.conf');
it('nessun riferimento a googleapis, gstatic o cdnjs in src/ e index.html');
```

- [ ] **Step 3:** eseguirli (`docker run` con `nginx/` e `index.html` montati) → FAIL.
- [ ] **Step 4: Dipendenze.** Entrambi: `@fontsource/titillium-web`, `@fontsource/lora`, `@fontsource/jetbrains-mono`, `@fontsource/figtree`. Solo cittadini: `@fortawesome/fontawesome-free` serie **6** (non 7, per non cambiare le icone). Lockfile e volume `node_modules` come da `CLAUDE.md`. `fonts.css` importa i soli pesi in uso: Titillium 300/400/600/700/900, Lora 400/600/400-italic, JetBrains Mono 400/500, Figtree 400/500/600/700. È il primo CSS importato in `main.tsx`, preceduto nei cittadini da `all.min.css` di Font Awesome. Via l'`@import` e il `<link>`.
- [ ] **Step 5: Script e nginx.** Header e CSP con i valori esatti dello spec, punto 3b. `include /tmp/runtime-config/security-headers.conf;` nel blocco `server` e in ogni `location` che ha già un `add_header`. Le origini si ricavano con l'espansione di parametro di `sh`, senza processi esterni.
- [ ] **Step 6:** stessi test → PASS; type-check e build dei due frontend verdi. Commit `feat: header di sicurezza e font in locale`.

### Task 7: Verifica CSP nell'E2E

**Files:**
- Create: `e2e/fixtures/test.ts`, `e2e/tests/security-headers.spec.ts`
- Modify: import di `test` in tutti gli spec di `e2e/tests/`, `scripts/smoke-stack.sh`, `e2e/README.md`, `docs/ci-cd-security-baseline.md`

**Interfaces:**
- Produces: `export const test`, `expect` da `e2e/fixtures/test.ts`, con fixture automatica sul `context` (copre anche le schede aperte dai test).

- [ ] **Step 1: Fixture.** Raccoglie i messaggi console che contengono `Content Security Policy` e le richieste `http(s)` verso host diversi da quelli di `ADMIN_URL` e `CITIZEN_URL`; a fine test entrambe le liste devono essere vuote.
- [ ] **Step 2: Provare che morde.** Test che inietta nella pagina `<img src="http://esterno.invalid/x.png">` e uno script inline: la fixture deve segnalarli. Usare `test.fail()` per tenerlo nella suite.
- [ ] **Step 3: `security-headers.spec.ts`.** Su entrambi i portali: `/`, un file reale sotto `/assets/`, `/config.js`, `/api/version`; per l'admin anche `/guida/guida.md`. Ognuno ha i sei header dello spec, una sola volta. Le icone Font Awesome e il font Titillium risultano caricati (`document.fonts.check`).
- [ ] **Step 4:** build immagini, `IMAGE_TAG=e2e-local bash e2e/run.sh` → fasi 1 e 2 verdi. Una violazione si risolve togliendo la causa; una direttiva si allarga solo se la risorsa è legittima, e lo si scrive nella PR.
- [ ] **Step 5: Smoke test:** `Content-Security-Policy` presente su `/` e `/api/version` dei due portali.
- [ ] **Step 6: Prova manuale** sullo stack di prova, in Chrome e Firefox: anteprima PDF nel wizard e PDF aperto in nuova scheda, download dal portale cittadini, logo ente esterno, tema scuro, simulatore SPID. Il login SPID/CIE reale si prova dopo il primo deploy.
- [ ] **Step 7:** `docker-compose.traefik.yml`: confermare che non imposta header. Baseline di sicurezza §8 aggiornata. Commit `test: E2E con controllo CSP e richieste a terzi` e PR.

---

## PR 5 — Date con fuso (`feat/timestamptz`)

### Task 8: Migration ed entity

**Files:**
- Create: `apps/backend/src/database/migrations/1792100000000-ConvertDateColumnsToTimestamptz.ts`, `apps/backend/src/database/timestamptz.integration.spec.ts`
- Modify: `apps/backend/src/database/schema.list.ts`, le 19 entity dello spec

**Interfaces:**
- Produces: `class ConvertDateColumnsToTimestamptz1792100000000`; `export const CONVERTED_COLUMNS: ReadonlyArray<readonly [table: string, column: string]>` (24 voci, tabella dello spec).

- [ ] **Step 1: Test che falliscono** su DB temporaneo (`createTempDatabase`), migrato fino alla penultima migration:

```ts
it('CONVERTED_COLUMNS coincide con information_schema prima della migration');
it('stesso istante prima e dopo', …);     // '2026-10-10 11:22:07.505' → toISOString() '2026-10-10T11:22:07.505Z'
                                           // e '2026-01-15 23:30:00' → '2026-01-15T23:30:00.000Z' (ora solare)
it('recipients e notification_attempts non riscritte');            // pg_relation_filenode invariato
it('dopo la migration nessuna colonna timestamp without time zone'); // esclusa la tabella `migrations` di TypeORM, se presente
it('riga inserita con now() e riletta da TypeORM: scarto da Date.now() sotto 5 s');
it('fuso del DB diverso da UTC: la migration fallisce e non cambia nulla'); // ALTER DATABASE … SET timezone='Europe/Rome', nuova connessione
it('down() riporta tipo e valori');
```

- [ ] **Step 2:** `vitest run timestamptz` nei due fusi → FAIL.
- [ ] **Step 3: Implementare la migration.** Guardia: `current_setting('TimeZone')` tra `UTC`, `Etc/UTC`, `GMT`, `Etc/GMT`, `UCT`, `Zulu`; altrimenti errore `Fuso del database <x>: le date esistenti non sono UTC, conversione annullata`. Poi `SET LOCAL TimeZone = 'UTC'` e un solo `ALTER TABLE` per tabella, senza `USING`. `down()` simmetrico, con la stessa guardia.
- [ ] **Step 4: Entity.** `type: 'timestamptz'` sulle 24 colonne, come in `resend-scan-job.entity.ts:59`. Registrare la migration in fondo a `MIGRATIONS`.
- [ ] **Step 5: DB dev, prima di riavviare il backend.** `synchronize` farebbe DROP + ADD delle colonne, azzerando quelle date. Con il backend fermo: `pg_dump` di sicurezza nella scratchpad, poi lo stesso SQL della migration via `psql` in un'unica transazione. Controllo: `min(created_at)` di `campaigns` uguale prima e dopo. Lo SQL va anche in `docs/claude/database-queue.md` e nella descrizione della PR. Chi esegue segnala il passaggio all'utente prima di farlo: tocca dati dev esistenti.
- [ ] **Step 6:** `vitest run timestamptz migrations.integration` nei due fusi → PASS, `KNOWN_DRIFT` ancora vuoto. Commit `feat!: colonne data con fuso orario`.

### Task 9: Rimozione delle compensazioni

**Files:**
- Modify: `campaigns/campaigns.service.ts` (~1157, ~1167, ~2756), `legal-attention/legal-attention.util.ts` (`fromUtcWallClock`, `STALE_SQL`), `legal-attention.service.ts` (~175, ~312), `notifications-search/notifications-search.service.ts` (~499), gli spec che li usano (`cost-estimate.integration`, `legal-attention.parity`, `legal-attention.util`, `notifications-search.service`), `CLAUDE.md`, `docs/claude/database-queue.md`, `guida.md` se serve

**Interfaces:**
- Consumes: colonne `timestamptz` del Task 8. Rimuove `fromUtcWallClock` dagli export.

- [ ] **Step 1: Aggiornare gli spec alle attese corrette.** `notifications-search`: `createdAt` di un attempt con `new Date('2026-07-01T09:59:00Z')` → `'2026-07-01T09:59:00.000Z'` in entrambi i fusi. `legal-attention.util`: l'SQL contiene `la.first_at <= now() - interval '45 days'`; via il `describe('fromUtcWallClock')`. Negli spec d'integrazione, `now()` al posto di `now() AT TIME ZONE 'UTC'`.
- [ ] **Step 2:** `vitest run legal-attention notifications-search cost-estimate send-notice` nei due fusi → FAIL.
- [ ] **Step 3: Togliere** le compensazioni nei file elencati. Poi `grep -rnE "AT TIME ZONE|fromUtcWallClock" apps/backend/src` fuori da `migrations/`: nessun risultato.
- [ ] **Step 4: Controllo degli altri usi** delle 24 colonne: export Maggioli, audit log, statistiche, `send-status-sync` e `postal-status-sync` (`COALESCE` con colonne già `timestamptz`), filtri per data (`global-stats.util.ts:74`, `notifications-search.service.ts:211`), i due frontend. I raggruppamenti `date_trunc` (`campaigns.service.ts` ~2554-2568, ~2905) e i filtri `::date` ragionano sul giorno UTC, come oggi: non cambiarli qui, segnalarlo nella PR. Elencare nella PR gli orari che l'operatore vedrà spostati di 1-2 h.
- [ ] **Step 5:** comando dello Step 2 → PASS; suite backend completa nei due fusi → solo la baseline nota; type-check verdi; E2E verde sulle immagini `e2e-local`.
- [ ] **Step 6: Documenti.** Via la nota "Timestamp senza fuso" da `CLAUDE.md` e la sezione omonima di `database-queue.md`, sostituite da una riga: colonne data sempre `timestamptz`. Guida aggiornata se una vista mostra quegli orari. Note di rilascio: orari corretti e controllo `SHOW timezone;`.
- [ ] **Step 7:** Commit `fix: rimosse le compensazioni manuali del fuso` e PR.
- [ ] **Step 8: Prima del rilascio**, l'utente esegue su Provincia e Montesilvano (console psql di Portainer) `SHOW timezone;` → deve dare UTC, e fa un backup del DB. Senza conferma da entrambi gli enti la PR non entra in coda: `latest` arriva a tutti.

---

## Dopo il rilascio (azioni dell'utente, per ente)

- Portainer: backend e frontend `healthy`; `StopTimeout` del backend = 60.
- Verificare che il reverse proxy aggiunga l'IP del client a `X-Forwarded-For`, poi `TRUST_PROXY_HOPS=2` nello stack.
- Tenere `LOGIN_MAX_FAILED_ATTEMPTS` sotto la soglia di blocco account di AD.
- Login SPID/CIE reale dopo la PR 4.
