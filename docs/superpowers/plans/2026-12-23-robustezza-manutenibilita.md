# Robustezza e manutenibilità (punti 5-12) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chiudere gli otto punti rimasti dello spec: niente origini `localhost` in produzione, password DB libera, coverage che non cala, backup notturno, stesso schema in dev e produzione, code ferme visibili, test dell'interfaccia, file sotto 1500 righe.

**Architecture:** Una PR per task, in quest'ordine: prima i cambi piccoli e indipendenti, poi quelli medi, infine i test dell'interfaccia e, protetti da questi, gli spostamenti di codice. Nessuna migration e nessuna modifica alla velocità degli invii.

**Tech Stack:** NestJS 12 (ESM), TypeORM, Postgres 18, BullMQ 6.7, React 19 + Vite 8, Vitest 5, Testing Library + jsdom, Docker Compose / podman rootless.

**Spec:** `docs/superpowers/specs/2026-12-22-affidabilita-sicurezza-design.md`, sezione "Punti 5-12"

## Da confermare alla lettura

Scelte fatte scrivendo il piano. Nessuna è ancora codice.

| # | Scelta | Alternativa |
|---|---|---|
| 1 | **Backup (12):** servizio `db-backup` nel compose, acceso di default, ogni notte alle 01:30 UTC, ultimi 7 tenuti in un volume dedicato. Il backup dell'intera VM, dove c'è, comprende anche questi file; allegati e `JWT_SECRET` restano affidati a quello. | Solo procedura scritta, dump a mano. |
| 2 | **Dati personali nei backup:** un dato cancellato dal portale resta nei dump fino a 7 giorni. | Meno giorni (`BACKUP_KEEP`). |
| 3 | **Code (11):** si estende la pagina Motori che c'è già, più avviso in Dashboard e su GlitchTip. | bull-board: altra interfaccia da proteggere, scartata. |
| 4 | **"Coda ferma" (11):** job in attesa, nessuno in lavorazione, coda non in pausa e non al limite di velocità, per 15 minuti di fila. | Altra soglia. |
| 5 | **DB dev (6):** i dati passano in un DB nuovo creato dalle migration; il vecchio resta accanto, rinominato. | Ripartire da DB vuoto. |
| 6 | **Ordine:** backup e migration in dev prima delle code. | Ordine dello spec (8, 7, 10, 6, 12, 11, 9, 5). |

## Global Constraints

- Nessuna modifica a velocità, concorrenza o limiti degli invii.
- `docker-compose.yml` va in produzione su podman rootless, filesystem in sola lettura, `cap_drop: ALL`: niente bind mount, niente `uid=`/`gid=` nei tmpfs.
- Il compose nuovo deve funzionare anche con le immagini della versione precedente: arriva in produzione da `main`, il rollback cambia solo `IMAGE_TAG`.
- Env nuova del backend = `configuration.ts` (o `main.ts` se letta lì) + `.env.example` + blocco `environment:` di `backend`.
- Import relativi del backend con estensione `.js`.
- Baseline backend: un solo fallimento noto in dev (`app.controller.spec.ts`, `isLdapMock`).
- Test con date: verdi con `TZ=UTC` e `TZ=Europe/Rome`.
- Nessun dato personale reale in codice, test, commit.
- Modifica visibile all'operatore = `apps/frontend-admin/public/guida/guida.md` nella stessa PR, con la data in testa.
- PR che cambia ciò che gira in produzione: `softwareVersion` in `publiccode.yml` + `docs/releases/<versione>.md` (modello `docs/releases/README.md`), patch successiva a quella su `main`. Solo test o CI (Task 3 e 7): nessuna versione.
- Merge solo dalla merge queue (`gh pr merge --auto`), dopo l'ok dell'utente.
- Mai `docker compose` da un worktree. Prove dello stack di produzione solo con `-p <nome>` e `--env-file` propri.

## Review Focus

1. **Compose nuovo con immagine backend precedente (rollback):** il backend parte, con password alfanumerica. → Task 2.
2. **`pg_dump` interrotto o disco pieno:** i backup buoni restano, il file a metà non conta come backup, il container diventa `unhealthy`. → Task 4.
3. **DB dev creato da `synchronize` e avviato col codice nuovo:** messaggio che dice quale script lanciare, nessun dato toccato. → Task 5.
4. **Campagna grande in invio regolare, con job in attesa da ore:** nessun avviso di coda ferma. → Task 6.
5. **`CITIZEN_ORIGIN` con `/` finale o percorso:** l'origine CORS resta valida. → Task 1.

## Comandi ricorrenti

```bash
# Test backend focalizzati, due fusi in parallelo (stack dev acceso)
for tz in UTC Europe/Rome; do docker compose exec -T -e TZ=$tz backend node_modules/.bin/vitest run <pattern> & done; wait

# Type-check backend: sorgenti e spec
docker compose exec -T backend node_modules/.bin/tsc --noEmit & docker compose exec -T backend node_modules/.bin/tsc -p tsconfig.spec.json --noEmit & wait

# Immagini di produzione locali, una build alla volta (RAM), poi E2E
R=ghcr.io/comune-di-montesilvano/comunicapa
for s in backend frontend-admin frontend-citizen; do docker build -f apps/$s/Dockerfile -t $R-$s:e2e-local . || break; done
IMAGE_TAG=e2e-local bash e2e/run.sh
```

I test frontend si lanciano con `docker run` come in `CLAUDE.md`, sezione Test.

---

### Task 1: CORS senza `localhost` in produzione (punto 8)

Branch `fix/cors-origini`.

**Files:**
- Create: `apps/backend/src/config/cors-origins.ts`, `apps/backend/src/config/cors-origins.spec.ts`
- Modify: `apps/backend/src/main.ts:129-139`, `docker-compose.yml` (`backend.environment`), `docker-compose.override.yml` (`backend.environment`), `.env.example`, `CLAUDE.md` (ultimo paragrafo, "CORS backend hardcoded")

**Interfaces:**
- Produces: `corsOrigins(env: NodeJS.ProcessEnv): string[]`

- [ ] **Step 1: Test che falliscono**

```ts
const prod = { NODE_ENV: 'production' };
it('produzione senza origini: nessuna', () => expect(corsOrigins(prod)).toEqual([]));
it('produzione: solo quelle configurate', () =>
  expect(corsOrigins({ ...prod, ADMIN_ORIGIN: 'https://admin.ente.it', CITIZEN_ORIGIN: 'https://cittadini.ente.it' }))
    .toEqual(['https://admin.ente.it', 'https://cittadini.ente.it']));
it('slash finale e percorso ignorati', () =>
  expect(corsOrigins({ ...prod, CITIZEN_ORIGIN: 'https://cittadini.ente.it/portale/' })).toEqual(['https://cittadini.ente.it']));
it('valore non valido: scartato, non blocca l\'avvio', () =>
  expect(corsOrigins({ ...prod, CITIZEN_ORIGIN: 'cittadini.ente.it' })).toEqual([]));
it('NODE_ENV assente: come in produzione', () => expect(corsOrigins({})).toEqual([]));
it('sviluppo: localhost e 127.0.0.1 su 3000/3001 più le configurate, senza doppioni', () =>
  expect(corsOrigins({ NODE_ENV: 'development', ADMIN_ORIGIN: 'http://localhost:3005', CITIZEN_ORIGIN: 'http://localhost:3001' }))
    .toEqual(['http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:3000', 'http://127.0.0.1:3001', 'http://localhost:3005']));
```

- [ ] **Step 2: Verifica che falliscano** — Run: `vitest run cors-origins`. Expected: FAIL, modulo inesistente.
- [ ] **Step 3: Implementa `corsOrigins`** con `new URL(v).origin` e usala in `main.ts` (`origin: corsOrigins(process.env)`; con lista vuota nessun header CORS, il portale è same-origin dietro nginx).
- [ ] **Step 4: Compose.** In `docker-compose.yml`: `ADMIN_ORIGIN: ${ADMIN_ORIGIN:-}`. In override: `ADMIN_ORIGIN: ${ADMIN_ORIGIN:-http://localhost:${ADMIN_PORT:-3000}}` e `CITIZEN_ORIGIN: ${CITIZEN_ORIGIN:-http://localhost:${CITIZEN_PORT:-3001}}`, così cambiare porta non rompe più il login. Documenta `ADMIN_ORIGIN` in `.env.example`; sostituisci il paragrafo CORS di `CLAUDE.md` con una riga.
- [ ] **Step 5: Verifica** — unit nei due fusi e type-check verdi. Stack di prova di produzione: `curl -si -H 'Origin: http://localhost:3000' http://localhost:<ADMIN_PORT>/api/version` → nessun `access-control-allow-origin`. E2E verdi.
- [ ] **Step 6: Commit e PR** — `fix: CORS solo dalle origini configurate`, versione e note.

---

### Task 2: Password del DB con qualsiasi carattere (punto 7)

Branch `fix/password-db`.

**Files:**
- Create: `apps/backend/src/config/database-connection.ts`, `apps/backend/src/config/database-connection.spec.ts`
- Modify: `apps/backend/src/config/configuration.ts` (`database`), `apps/backend/src/database/database.module.ts:15`, `apps/backend/src/database/data-source.ts:14`, `docker-compose.yml` (`backend.environment`), `.env.example:33-39`, `e2e/run.sh` (`POSTGRES_PASSWORD`), `CLAUDE.md` (paragrafo `POSTGRES_PASSWORD`)

**Interfaces:**
- Produces: `type DatabaseConnection = { url: string } | { host: string; port: number; username: string; password: string; database: string }`; `databaseConnection(env: NodeJS.ProcessEnv): DatabaseConnection`; `AppConfiguration['database']` diventa `DatabaseConnection`.

- [ ] **Step 1: Test che falliscono**

```ts
const parts = { DB_HOST: 'postgres', DB_USER: 'u', DB_PASSWORD: 'p@ss$#^w0rd', DB_NAME: 'd' };
it('variabili separate: password intatta, porta 5432', () =>
  expect(databaseConnection(parts)).toEqual({ host: 'postgres', port: 5432, username: 'u', password: 'p@ss$#^w0rd', database: 'd' }));
it('le separate vincono su DATABASE_URL', () =>
  expect(databaseConnection({ ...parts, DATABASE_URL: 'postgresql://u:p@ss$#^w0rd@postgres:5432/d' })).toHaveProperty('host', 'postgres'));
it('solo DATABASE_URL (CI, test): usata così com\'è', () =>
  expect(databaseConnection({ DATABASE_URL: 'postgres://a:b@h:5432/x' })).toEqual({ url: 'postgres://a:b@h:5432/x' }));
it('DB_HOST vuota: come assente', () =>
  expect(databaseConnection({ DB_HOST: '', DATABASE_URL: 'postgres://a:b@h:5432/x' })).toEqual({ url: 'postgres://a:b@h:5432/x' }));
it('separate incomplete: errore che nomina la variabile, senza la password', () =>
  expect(() => databaseConnection({ ...parts, DB_NAME: '' })).toThrow('DB_NAME'));
```

- [ ] **Step 2: Verifica che falliscano** — Run: `vitest run database-connection`. Expected: FAIL.
- [ ] **Step 3: Implementa** e usa il risultato in `configuration.ts`, `database.module.ts` e `data-source.ts` (spread nelle opzioni TypeORM; nessun URL ricostruito).
- [ ] **Step 4: Compose.** Aggiungi `DB_HOST: postgres`, `DB_PORT: "5432"`, `DB_USER: ${POSTGRES_USER}`, `DB_PASSWORD: ${POSTGRES_PASSWORD}`, `DB_NAME: ${POSTGRES_DB}`. **`DATABASE_URL` resta**: serve alle immagini precedenti in caso di rollback e ai test nel container dev (`describe.skipIf(!process.env.DATABASE_URL)`).
- [ ] **Step 5: Prova permanente.** In `e2e/run.sh`: `POSTGRES_PASSWORD='p@ss$#^$(rand_hex 12)'`. Gli apici singoli restano nel file env: senza, compose interpreta `$`. Verifica con `docker compose … config` che la password sia intera.
- [ ] **Step 6: Documenta** in `.env.example` e `CLAUDE.md`: ogni carattere è ammesso, in `.env` tra apici singoli se contiene `$` o `#`; cambiare la variabile non cambia la password di un DB già creato (serve `ALTER ROLE`); con un `IMAGE_TAG` anteriore a questa versione la password deve restare alfanumerica.
- [ ] **Step 7: Verifica** — unit e type-check verdi; E2E verdi con la nuova password. Rollback: stack di prova col compose nuovo, `IMAGE_TAG=v1.41.0` e password alfanumerica → `scripts/smoke-stack.sh` di `v1.41.0` verde.
- [ ] **Step 8: Commit e PR** — `fix: password del database con caratteri speciali`, versione e note.

---

### Task 3: Soglie di coverage (punto 10)

Branch `test/soglie-coverage`. Solo CI: nessuna versione.

**Files:**
- Modify: `apps/backend/vitest.config.ts`, `apps/frontend-admin/vitest.config.ts`, `apps/frontend-citizen/vitest.config.ts` (`coverage.thresholds`), `.github/workflows/tests.yml:170` (commento "senza soglie"), `CLAUDE.md` (riga "Copertura"), `docs/ci-cd-security-baseline.md` se cita la coverage

Valori misurati nella merge queue del 2026-12-23 (run 51368329457). Rimisurali sulla run più recente di `main` e mantieni lo stesso margine.

| App | Statements | Branches | Functions | Lines | Soglie |
|---|---|---|---|---|---|
| backend | 83.81 | 80.65 | 78.15 | 85.03 | 83 / 80 / 77 / 84 |
| frontend-admin | 11.72 | 11.23 | 11.73 | 11.21 | 11 / 10 / 11 / 10 |
| frontend-citizen | 24.05 | 26.47 | 14.81 | 23.23 | 23 / 25 / 14 / 22 |

- [ ] **Step 1: Aggiungi `thresholds: { statements, branches, functions, lines }`** con i valori della tabella. Niente `autoUpdate`: riscriverebbe il file in CI.
- [ ] **Step 2: Prova che mordano.** Alza temporaneamente `lines` del cittadino a 99 → `vitest run --coverage` esce con codice 1 e `does not meet global threshold`; rimetti 22 → esce 0. Backend e admin: esecuzione completa, uscita 0 (backend: soglie rispettate anche senza `DATABASE_URL`, come in `run-tests`).
- [ ] **Step 3: Documenta** in `CLAUDE.md`: le soglie valgono solo per la suite intera (`--coverage` con un pattern fallisce sempre) e si alzano a mano quando la coverage cresce.
- [ ] **Step 4: Commit e PR** — `test: soglie minime di coverage in merge queue`.

---

### Task 4: Backup notturno del DB (punto 12)

Branch `feat/backup-db`.

**Files:**
- Modify: `docker-compose.yml` (servizio `db-backup`, volume `db_backups`), `docker-compose.override.yml` (spento in dev), `.env.example`, `scripts/smoke-stack.sh`, `CLAUDE.md` (indice)
- Create: `docs/backup-ripristino.md`

**Interfaces:**
- Produces: volume `db_backups` montato su `/backups`; file `auto-AAAAMMGG-HHMM.dump` (formato custom); env `BACKUP_ENABLED` (default `true`), `BACKUP_KEEP` (default `7`).

Vincoli del servizio: stessa riga `image:` di `postgres`, digest compreso (il job `images` di `tests.yml` rifiuta due immagini postgres diverse, e un anchor YAML rompe la sua regex). `<<: *hardening` senza `db-caps`, `read_only: true`, `tmpfs: [/tmp]`, `init: true`, utente root del container: provato, scrive nel volume nuovo anche con tutte le capability tolte. Script in linea nel compose con `$$`, come `verify-images`: Portainer non monta file del repo. Connessione solo con `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`. `depends_on: postgres: service_healthy`. Nessun altro servizio dipende da lui: un backup rotto non deve fermare il portale.

- [ ] **Step 1: Controllo che fallisce** in `scripts/smoke-stack.sh`: `db-backup` `running` e `healthy` entro `SMOKE_TIMEOUT`; almeno un `auto-*.dump`; `pg_restore --list` sul più recente contiene `TABLE DATA public campaigns`. Run sullo stack attuale. Expected: FAIL, servizio inesistente.
- [ ] **Step 2: Implementa il servizio.** Script:

```sh
umask 077
[ "$$BACKUP_ENABLED" = true ] || { echo "Backup disattivato"; exec sleep infinity; }
backup() {
  rm -f /backups/*.parziale
  f=/backups/auto-$$(date -u +%Y%m%d-%H%M).dump
  if pg_dump -Fc -f "$$f.parziale" && pg_restore --list "$$f.parziale" >/dev/null; then
    mv "$$f.parziale" "$$f"
    ls -1 /backups/auto-*.dump | sort -r | tail -n +$$((BACKUP_KEEP + 1)) | xargs -r rm -f
    echo "Backup riuscito: $$f"
  else
    rm -f "$$f.parziale"; echo "BACKUP FALLITO" >&2
  fi
}
# All'avvio solo se manca un backup delle ultime 24 ore.
[ -n "$$(find /backups -name 'auto-*.dump' -mmin -1440)" ] || backup
while :; do
  now=$$(date -u +%s); next=$$((now / 86400 * 86400 + 5400)); [ $$next -gt $$now ] || next=$$((next + 86400))
  sleep $$((next - now)); backup
done
```

  `BACKUP_KEEP` non intero o minore di 1 → errore ed uscita, prima del ciclo. Healthcheck: `BACKUP_ENABLED` diverso da `true`, oppure un `auto-*.dump` con meno di 26 ore (`-mmin -1560`); `start_period: 120s`.
- [ ] **Step 3: Verifica i guasti** nello stack di prova, con `docker compose -p <nome> … exec`:
  - `BACKUP_KEEP=2` e tre `auto-*.dump` più vecchi creati con `touch -d` → dopo un backup ne restano 2, i più recenti;
  - `PGPASSWORD` errata → `BACKUP FALLITO` nei log, dump precedenti intatti, nessun `.parziale`, container `unhealthy` quando l'ultimo buono supera 26 ore;
  - `manuale-*.dump` mai toccati dalla rotazione;
  - `docker stop` del servizio sotto i 3 secondi;
  - backend raggiungibile con `db-backup` fermo.
- [ ] **Step 4: Scrivi `docs/backup-ripristino.md`**, con comandi eseguibili dalla console Portainer del container `db-backup`:
  - cosa copre (solo DB) e cosa resta al backup della VM: allegati, `JWT_SECRET`, `DOWNLOAD_LINK_SECRET`. Senza lo stesso `JWT_SECRET` i secret di Impostazioni non si decifrano;
  - dump a mano prima di un aggiornamento con migration: `pg_dump -Fc -f /backups/manuale-$(date -u +%Y%m%d-%H%M).dump`;
  - ripristino: fermare `backend`; `createdb -T template0 ripristino`; `pg_restore --exit-on-error -d ripristino /backups/<file>`; poi `psql -d postgres` con `ALTER DATABASE … RENAME` per mettere da parte il DB guasto e dare a `ripristino` il nome vero; riavviare `backend` con la versione di quando è stato fatto il dump; eliminare il DB guasto solo a verifica finita;
  - i dump contengono dati personali reali e restano `BACKUP_KEEP` giorni oltre la cancellazione dal portale;
  - upgrade major di Postgres: rimando a `docs/claude/database-queue.md`.
- [ ] **Step 5: Prova di ripristino vera** seguendo il documento alla lettera: campagna di prova nello stack → dump → cancellazione della campagna → ripristino → la campagna c'è, login e `scripts/smoke-stack.sh` verdi. Lo stesso giro con **podman rootless** (WSL o macchina di prova): se non disponibile, dichiararlo nella PR e provare prima sull'istanza con meno dati.
- [ ] **Step 6: Dev.** Nell'override `BACKUP_ENABLED: "false"`.
- [ ] **Step 7: Commit e PR** — `feat: backup notturno del database`, versione e note (spazio richiesto: circa 7 dump compressi).

---

### Task 5: Migration anche in dev, via `synchronize` (punto 6)

Branch `refactor/migration-in-dev`. In produzione non cambia nulla: le migration girano già all'avvio.

**Files:**
- Create: `apps/backend/src/database/temp-database.ts`, `apps/backend/src/database/schema-guard.ts` + `schema-guard.integration.spec.ts`, `apps/backend/src/database/generate-migration.ts` + `generate-migration.integration.spec.ts`, `scripts/dev-db-to-migrations.sh`
- Modify: `apps/backend/src/database/database.module.ts`, `apps/backend/vitest.global-setup.ts` (riesporta da `temp-database.ts`), `apps/backend/src/database/migrations.integration.spec.ts` (via `KNOWN_DRIFT`: scarto atteso `[]`), commenti "synchronize" in `entities/campaign.entity.ts`, `notification-attempt.entity.ts`, `recipient.entity.ts`, `CLAUDE.md`, `docs/claude/database-queue.md`
- Delete: `apps/backend/src/database/dev-database-extensions.ts` e relativo spec

**Interfaces:**
- Produces: `assertMigratedSchema(ds: DataSource): Promise<void>`; `renderMigration(name: string, timestamp: number, up: string[], down: string[]): string`; `createTempDatabase(adminUrl, prefix)` invariata, spostata in `src/`.

- [ ] **Step 1: Test che falliscono** (DB temporanei, `skipIf(!DATABASE_URL)`):
  - `assertMigratedSchema`: DB vuoto → ok; DB migrato → ok; DB con le tabelle create da `ds.synchronize()` e senza righe in `migrations` → errore che contiene `scripts/dev-db-to-migrations.sh`, e nessuna tabella cambiata;
  - `renderMigration('AggiungiX', 1793000000000, ['ALTER TABLE "a" ADD "b" text'], ['ALTER TABLE "a" DROP COLUMN "b"'])` → classe `AggiungiX1793000000000` con `up` e `down`, backtick e `${` nel SQL correttamente protetti.
- [ ] **Step 2: Verifica che falliscano**, poi implementa. Il controllo gira in `dataSourceFactory` di `TypeOrmModule.forRootAsync`: `new DataSource({ ...options, migrationsRun: false }).initialize()` → `assertMigratedSchema` → `runMigrations()`. In `useFactory` `synchronize: false` sempre.
- [ ] **Step 3: Generatore.** `docker compose exec backend node dist/database/generate-migration.js <Nome>`: DB temporaneo migrato, `createSchemaBuilder().log()` contro le entity, scrive `src/database/migrations/<timestamp>-<Nome>.ts` (bind mount, visibile sull'host), ricorda di registrarla in `schema.list.ts` ed elimina il DB temporaneo. Nessuna differenza → nessun file, messaggio, uscita 0. Sostituisce `typeorm-ts-node-commonjs`, rotto con il backend ESM. Prova dal vivo: aggiungi una colonna a un'entity, genera, registra, riavvia, colonna presente; poi annulla tutto.
- [ ] **Step 4: Passaggio dei DB esistenti**, `scripts/dev-db-to-migrations.sh`. Backend fermo (altrimenti rifiuta). Passi: crea `comunicapa_nuovo`; esegue le migration; svuota tutte le tabelle tranne `migrations` (alcune migration inseriscono template); `pg_dump --data-only --disable-triggers` del vecchio, escluse le tabelle assenti nel nuovo (oggi `app_io_verification_jobs` e `inad_verification_jobs`, elencate a video con il numero di righe); confronta il conteggio di ogni tabella; solo se tutti uguali rinomina il vecchio in `<nome>_synchronize_<data>` e il nuovo col nome vero. Qualunque errore → il vecchio DB resta al suo posto. Non cancella mai nulla.
- [ ] **Step 5: Prova lo script su una copia** del DB dev (`createdb` + `pg_dump | psql`), mai sull'originale: conteggi uguali, impronte delle date uguali (`md5` di `extract(epoch …)` per colonna), backend avviato sulla copia, seconda esecuzione rifiutata. **L'esecuzione sul DB dev vero si fa solo con l'ok dell'utente.**
- [ ] **Step 6: Documentazione.** In `CLAUDE.md` via la sezione "DB dev = `synchronize`", il paragrafo sul DB dev pre-v1.41.0, l'avviso sulle query lente per l'indice DESC mancante e il comando `node --input-type=module` per le migration; al loro posto: entity cambiata = migration generata nello stesso commit. Stessa pulizia in `docs/claude/database-queue.md`. Resta la guardia `TEST_DB_MIGRATE`: i test non devono migrare un DB senza richiesta.
- [ ] **Step 7: Verifica** — suite backend completa nei due fusi, avvio dev da volume vuoto in un progetto compose separato: lo scarto rispetto alle entity è `[]` e `idx_notification_attempts_recipient_attempt` esiste.
- [ ] **Step 8: Commit e PR** — `refactor: schema di sviluppo dalle migration`, versione e note (nessuna azione in produzione).

---

### Task 6: Code ferme visibili (punto 11)

Branch `feat/stato-code`.

**Files:**
- Create: `apps/backend/src/engines/queue-monitor.service.ts` + `.spec.ts` + `.integration.spec.ts`
- Modify: `apps/backend/src/engines/engines.module.ts` (registra tutte le code), `engines.controller.ts` (`GET admin/engines/queues`), `apps/backend/src/common/sentry.util.ts`, `apps/frontend-admin/src/stores/settings.ts`, `views/settings/MotoriTab.tsx`, `components/DashboardView.tsx`, `public/guida/guida.md`

**Interfaces:**
- Produces:

```ts
interface QueueStatus {
  name: string; label: string; paused: boolean;
  counts: { waiting: number; active: number; delayed: number; failed: number };
  oldestWaitingAt: string | null;  // ISO, dal timestamp del job
  stalledSince: string | null;     // null = non ferma
}
// GET admin/engines/queues → { queues: QueueStatus[] }, @Roles('admin')
captureWarning(message: string, context?: Record<string, unknown>): void  // sentry.util.ts
```

Code coperte, tutte quelle con un `@Processor`: `CHANNEL_QUEUES`, `PROTOCOLLAZIONE_QUEUE`, `ENRICHMENT_QUEUE`, `CONVERT_CAMPAIGN_QUEUE`, `CAMPAIGN_BULK_RETRY_QUEUE`, `REGISTRO_IMPRESE_QUEUE`, `APP_IO_VERIFY_BULK_QUEUE`, `REMOTE_SIGN_QUEUE`, `RESEND_SCAN_QUEUE`, `SIGNATURE_VERIFICATION_QUEUE`. SEND non usa BullMQ: ha già i suoi conteggi in Motori e resta fuori.

- [ ] **Step 1: Test che falliscono** su `QueueMonitorService.sample(now: Date)`, code finte:
  - in attesa 5, attivi 0, non in pausa: campioni a 0 e 10 minuti → `stalledSince` null; a 15 → ISO del primo campione;
  - in attesa 5.000, attivi 1, job più vecchio di 6 ore → mai ferma;
  - in pausa con job in attesa → mai ferma; `getRateLimitTtl() > 0` con attivi 0 → mai ferma; solo `delayed` → mai ferma;
  - ferma, poi un job attivo → `stalledSince` null; di nuovo ferma → nuovo conteggio da zero;
  - `captureWarning` chiamato una volta per episodio, con nome coda e numeri, senza dati dei job;
  - Redis irraggiungibile per una coda → le altre vengono campionate, nessuna eccezione dal cron.
- [ ] **Step 2: Test che nessuna coda sfugga:** i nomi trovati nei decoratori `@Processor(` di `src/**/*.ts` coincidono con quelli del monitor.
- [ ] **Step 3: Implementa.** `@Cron` ogni 5 minuti, stato in memoria: dopo un riavvio servono altri 15 minuti. Lo stop ordinato ferma già i cron (`ShutdownService`). Il job più vecchio con `getJobs(['waiting'], 0, 0, true)`: il test di integrazione su Redis vero conferma che sia davvero il più vecchio di due.
- [ ] **Step 4: Interfaccia.** In Motori, tabella "Altre code e stato": nome leggibile, in attesa, in corso, rimandati, falliti, "in attesa da", badge **Ferma** con testo, non solo colore. In Dashboard, riquadro **Da attenzionare**, solo per gli admin: "La coda PEC è ferma dalle 10:35", con link a Motori. Colori solo dai token (`hardcoded-colors.spec.ts`). Il polling usa quello di Motori e Dashboard già esistente.
- [ ] **Step 5: Guida**: cosa vuol dire "Ferma", cosa fare (controllare la pausa, riavviare `backend` da Portainer, poi aprire un ticket). `node scripts/check-guida.mjs` verde.
- [ ] **Step 6: Verifica dal vivo** in uno stack di prova: job aggiunto a una coda senza worker → badge e avviso dopo 15 minuti (soglia abbassata solo per la prova); riavvio → rientra. E2E verdi, nessuna violazione CSP.
- [ ] **Step 7: Commit e PR** — `feat: avviso quando una coda è ferma`, versione e note.

---

### Task 7: Test dell'interfaccia (punto 9)

Branch `test/interfaccia`. Nessuna versione. Va prima del Task 8: ne è la rete di protezione.

**Files:**
- Modify: `apps/frontend-admin/package.json`, `pnpm-lock.yaml`, `apps/frontend-admin/vitest.config.ts`, `CLAUDE.md` (Test)
- Create: `apps/frontend-admin/tests/dom/setup.ts`, `render-app.tsx`, `wizard.dom.spec.tsx`, `campaign-detail.dom.spec.tsx`

**Interfaces:**
- Produces: `renderApp(path: string, opts?: { role?: 'admin' | 'user'; api?: Record<string, unknown | ((init: RequestInit) => Response)> }): { calls: Array<{ method: string; path: string; body: unknown }> }`

Si monta sempre `<App />` intero con `fetch` finto, mai i singoli pezzi: così i test restano validi quando il Task 8 sposta il codice. Sessione dalle chiavi `localStorage` `comunicapa_token`, `comunicapa_username`, `comunicapa_role`. Chiave di `api` = `"GET /campaigns/…"`; una chiamata non prevista fa fallire il test e ne stampa il percorso.

- [ ] **Step 1: Dipendenze** `jsdom`, `@testing-library/react`, `@testing-library/user-event` (procedura del lockfile in `CLAUDE.md`). Due progetti Vitest: `unit` (ambiente `node`, `tests/*.spec.ts`, invariato) e `dom` (`jsdom`, `tests/dom/**/*.dom.spec.tsx`, `setup.ts`). In `setup.ts` solo ciò che jsdom non ha e l'app usa (`matchMedia`, `ResizeObserver`, `getClientRects` per Tiptap) e la pulizia dopo ogni test.
- [ ] **Step 2: Test del wizard** (`/campagne/nuova`), selezione per ruolo e nome accessibile:
  - per ogni passo raggiungibile, titolo e campi obbligatori visibili (bozza finta caricata da `/campagne/<id>/bozza` al passo voluto);
  - Configurazione: "Avanti" ha `aria-disabled` finché manca il nome; compilato, porta al passo dopo;
  - Caricamento CSV: file con due righe → colonne proposte nella mappatura;
  - "Salva bozza" → una sola chiamata di creazione, col nome scritto;
  - Riepilogo: primo clic su lancio → "Confermi il lancio?" e nessuna chiamata; secondo → una sola `POST` di lancio.
- [ ] **Step 3: Test del dettaglio campagna** (`/campagne/<id>`):
  - bozza: "Lancia Campagna" con conferma, una sola `POST`;
  - in corso: annullo con "Confermi l'annullo?";
  - con falliti: rimessa in coda del gruppo, con conferma;
  - completata: esiti e destinatari visibili; ricerca di un destinatario → nuova richiesta col testo;
  - utente non admin su campagna altrui: le azioni riservate non ci sono;
  - errore 500 sul dettaglio → messaggio, non pagina bianca.
- [ ] **Step 4: Prova che mordano:** togli la conferma dal lancio in una copia di lavoro → il test fallisce; ripristina.
- [ ] **Step 5: Verifica** — i due progetti nei due fusi, `tsc -p tsconfig.test.json`, durata del progetto `dom` sotto 60 secondi. Alza le soglie del Task 3 ai nuovi valori misurati.
- [ ] **Step 6: Commit e PR** — `test: interfaccia di wizard e dettaglio campagna`.

---

### Task 8: File sotto 1500 righe (punto 5)

Sei PR in sequenza, ognuna solo spostamenti. **Nessun cambio di comportamento, API o testo a video.** Una sola versione patch, nell'ultima.

Regole per ogni PR:
- prima di iniziare, salva l'elenco dei test (`vitest list`) e l'esito della suite; dopo, elenco e failure set identici. Negli spec cambia solo la costruzione del servizio, mai un'asserzione;
- metodi e JSX spostati senza riscriverli: `git diff --color-moved=dimmed-zebra` mostra solo import, costruttori e chiamate;
- chi chiamava il metodo usa la classe nuova direttamente: nessun metodo passacarte in `CampaignsService`;
- nessuna dipendenza circolare (`forwardRef`): se serve, il metodo condiviso scende in una utility.

| PR | Nuovo file | Contenuto spostato |
|---|---|---|
| 8a | `campaigns/campaign-stats.service.ts` | da `getStats` a `loadCostRows` e `recentSendShipAvgCents`, breakdown SEND/POSTAL, costo, risparmio e pagamenti |
| 8b | `campaigns/campaign-recipients.service.ts`, `campaigns/campaign-reports.service.ts` | filtri, pagina destinatari e opzioni; report download/SEND/POSTAL, Maggioli e OCR |
| 8c | `campaigns/campaign-retry.service.ts`, `campaigns/campaign-attachments.service.ts` | falliti, retry, PEC da rivedere, correzione indirizzo, tracking postale; allegati mancanti, anteprima, avanzamento, finalizzazione |
| 8d | `campaigns/campaign-launch.service.ts` | controlli pre-lancio, `launch`, `launchTestSend`, ciclo INAD, `createAttemptsAndEnqueue`, `skipInadCheck` |
| 8e | `views/campaign-detail/`: `badges.tsx`, `charts.tsx`, `use-report-exports.ts`, `use-resend.ts`, `RecipientsSection.tsx`, `ActionsSection.tsx`; `stores/`: `wizard-manual-rows.ts`, `wizard-draft.ts`, `wizard-attachments.ts`, `wizard-launch.ts`; `views/settings/PdndSection.tsx` | parti di `CampaignDetailView.tsx`, `wizard-flows.ts` e chiavi/test PDND di `SettingsView.tsx` |
| 8f | `frontend-citizen/src/`: `use-citizen-session.ts`, `use-notifications.ts`, `views/LoginView.tsx`, `views/NotificationsView.tsx`, `views/NotificationDetail.tsx` | parti di `App.tsx` |

Per ogni PR, da 8a a 8f:

- [ ] **Step 1:** salva elenco test ed esito di partenza.
- [ ] **Step 2:** sposta un file nuovo per commit, type-check verde a ogni commit (`refactor(<area>): estratto <nome>`).
- [ ] **Step 3:** suite completa nei due fusi, elenco e failure set identici. 8d: anche la prova dal vivo, campagna Email da 300 destinatari su Mailpit → 300 mail, 0 doppioni. 8e: test del Task 7 senza modifiche. 8f: E2E cittadini.
- [ ] **Step 4:** E2E verdi, PR.

In 8f, infine:

- [ ] **Step 5:** ESLint `max-lines: ['error', { max: 1500 }]` nelle tre app, esclusi i test: nessun file del repo sopra soglia, e un file di prova da 1501 righe dà errore.
- [ ] **Step 6:** aggiorna i percorsi citati in `CLAUDE.md` e `docs/claude/` (`git grep -nE "campaigns\.service|wizard-flows|CampaignDetailView|App\.tsx" CLAUDE.md docs/claude`), versione e note.

---

## Copertura dello spec

| Punto | Task | "Fatto quando" verificato in |
|---|---|---|
| 5 | 8 | 8f, step 5; elenco test a ogni PR |
| 6 | 5 | step 7 |
| 7 | 2 | step 5 e 7 |
| 8 | 1 | step 1 e 5 |
| 9 | 7 | step 2 e 3 |
| 10 | 3 | step 2 |
| 11 | 6 | step 1, 4 e 6 |
| 12 | 4 | step 5 |
