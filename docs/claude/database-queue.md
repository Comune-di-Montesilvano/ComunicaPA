# Database & Query — Migration, Redis, TypeORM

## Migration DB

Dev: `synchronize` allinea lo schema automaticamente. Prod: le migration in `apps/backend/src/database/migrations/` girano da sole all'avvio (`migrationsRun` in `database.module.ts` — vanno anche registrate in `database/schema.list.ts`, array `MIGRATIONS`). Dopo aver modificato un'entity, generare la migration con un DB temporaneo:

```bash
docker compose exec postgres psql -U comunicapa -d comunicapa_db -c "CREATE DATABASE migration_gen;"
PGPASS=$(docker compose exec postgres printenv POSTGRES_PASSWORD | tr -d '\r')
# ATTENZIONE: typeorm-ts-node-commonjs è rotto col backend ESM (verificato su migration:run il 2026-10-13,
# generate non verificato). Per eseguire le migration usare il DataSource su dist/ (vedi CLAUDE.md, sezione worktree).
docker compose exec -e DATABASE_URL="postgresql://comunicapa:${PGPASS}@postgres:5432/migration_gen" backend node_modules/.bin/typeorm-ts-node-commonjs migration:run -d src/database/data-source.ts
docker compose exec -e DATABASE_URL="postgresql://comunicapa:${PGPASS}@postgres:5432/migration_gen" backend node_modules/.bin/typeorm-ts-node-commonjs migration:generate src/database/migrations/NomeMigration -d src/database/data-source.ts
docker compose exec postgres psql -U comunicapa -d comunicapa_db -c "DROP DATABASE migration_gen;"
```

**Bug reale — migration scritta ma non registrata è invisibile, nessun errore.** Una migration con solo `CREATE INDEX` raw (nessun `@Index` sull'entity) dimenticata nell'array `MIGRATIONS` di `database/schema.list.ts` non produce log né eccezioni: gli indici restano assenti sia in prod (mai eseguita) sia in dev (`synchronize` sincronizza solo i metadata delle entity, non SQL raw di una migration) — sintomo osservato solo indirettamente come lentezza su una query, non un errore. Dopo aver scritto una migration, verificare SEMPRE che la classe sia sia importata sia presente nell'array `MIGRATIONS` (`grep NomeMigration schema.list.ts`; lo spec `database.module.migrations.spec.ts` lo verifica). Se serve testarla subito in dev senza aspettare un redeploy prod, applicare a mano l'SQL della migration sul DB dev (`docker compose exec postgres psql -U comunicapa -d comunicapa_db -c "..."`, idempotente con `IF NOT EXISTS`).

**Estensioni Postgres in dev: le crea `DevDatabaseExtensions` all'avvio.** `synchronize` non crea estensioni, quindi quelle che in prod arrivano da una migration (oggi `unaccent`, migration `EnableUnaccent`: ricerca senza accenti con `foldedLikeSql`/`containsPattern` di `common/text-search.ts`) le crea `database/dev-database-extensions.ts` con `CREATE EXTENSION IF NOT EXISTS` solo se `synchronize` è attivo — basta `docker compose restart backend`. Nuova estensione = migration + riga lì. La migration crea `unaccent` solo se mancava e la marca con `COMMENT ON EXTENSION … 'comunicapa:created'`: il down la toglie solo con quel commento. `unaccent(lower(col)) LIKE unaccent(lower(:q))` solo sui campi di testo libero (nome destinatario, nome campagna, registro attività); CF/IUN/email/PEC/protocollo/id esterno restano `LOWER … LIKE`. `containsPattern` rende letterali `%`, `_` e `\` dell'operatore (prima erano jolly).

**`repository.save({ id: 'stringa-fissa', ... })` su una colonna
`@PrimaryGeneratedColumn('uuid')` fallisce sempre** ("invalid input
syntax for type uuid") — se il chiamante è fail-open (try/catch che
logga solo un warn, pattern comune per un refresh/cache "meglio dati
vecchi che un crash"), l'errore sparisce silenziosamente e la tabella
resta vuota per sempre. Invisibile ai test se il repository è mockato
(il mock non valida i tipi). Se serve un record "singleton" riletto per
ultimo aggiornamento (es. una cache TSL/registro esterno), non forzare
un id fisso: lasciarlo autogenerato e leggere sempre `ORDER BY
<colonna-timestamp> DESC LIMIT 1`.

**Stessa cosa vale per una entity NUOVA**: va aggiunta sia all'array
`ENTITIES` sia (se introduce una migration) all'array `MIGRATIONS` di
`database/schema.list.ts` — mancare `ENTITIES` fa fallire silenziosamente
l'injection del Repository per quella entity, nessun errore a compile-time.

## Upgrade major di Postgres — mai solo il bump dell'immagine, serve una migrazione automatica nel compose

Una major di Postgres non legge i file della precedente: la 18 sul volume della 17 esce subito senza toccare i file ("upgrading the Docker image without upgrading the underlying database"), e dalla 18 l'immagine vuole un solo mount su `/var/lib/postgresql` (dati in `18/docker`): il vecchio mount su `.../data` la fa uscire anche a volume vuoto. Incidente reale (#290, bump Dependabot della sola immagine): produzione senza DB dopo il redeploy, ripristinata col revert (#308); volume della 17 intatto (verificato: file identici dopo tre avvii della 18). Dependabot per questo ignora le major di `postgres`.

17 → 18 fatta con #309 (commit a248b6a, ricetta da riprendere per la 19), poi tolta a migrazione chiusa su tutte le produzioni:

- volume nuovo (`postgres18_data:/var/lib/postgresql`), quello vecchio mai scritto dalla nuova major → rollback = rimettere la vecchia immagine sul vecchio volume;
- job `postgres-dump` (immagine vecchia, una tantum, `postgres` dipende da lui): dati vecchi presenti e niente dump → server temporaneo senza rete (socket in `/tmp`), `pg_dump -Fc` nel volume vecchio. Compose crea tutti i container prima di avviarne uno, quindi il vecchio server è già fermo; se uno risponde comunque su `postgres` esce con errore (mai due server sugli stessi file);
- job `postgres-restore` (immagine nuova, dopo `postgres` healthy): dump presente e DB senza marker `COMMENT ON DATABASE … 'restored-from-17'` → `DROP SCHEMA public CASCADE`, `pg_restore --exit-on-error`, marker. Fallito → backend fermo, il deploy successivo riprova;
- backend con `depends_on` sul restore E un'etichetta cambiata: `depends_on` non entra nell'hash di compose, senza l'etichetta il vecchio backend resta acceso e si riconnette alla nuova major a metà restore (visto in prova);
- `smoke-stack.sh` controlla che i due job escano 0; provare in locale con `-p` separato: redeploy con la vecchia accesa, secondo deploy, restore interrotto, stack fermo, installazione nuova, rollback.

Dopo la rimozione il volume `postgres_data` (dati 17) resta sugli host finché non lo si cancella a mano da Portainer, così come i container fermi `postgres-dump`/`postgres-restore`.

## Redis — AOF obbligatorio (`--appendonly yes`), mai solo RDB di default per una coda BullMQ in produzione

`redis:7-alpine` di default fa solo snapshot RDB periodici (finestra
minima "60s/10000 scritture") — un container recreate (Portainer
"Recreate" sullo stack) tra due snapshot perde i job BullMQ accodati.
Incidente reale ripetuto due volte in una sessione (coda PEC svuotata,
poi un job di arricchimento). Fix: `command: redis-server --appendonly
yes` sul servizio in `docker-compose.yml` — persiste ogni scrittura.

## Migration enum Postgres — ALTER TYPE ADD VALUE

`typeorm migration:generate` NON sa generare `ALTER TYPE ... ADD VALUE` per un
nuovo valore enum Postgres: produce un diff invasivo (rename tipo esistente →
crea nuovo tipo → `ALTER COLUMN ... USING ... ::testo::nuovo_tipo` → drop/ricrea
eventuali FK coinvolte). Per aggiungere un valore enum, scrivi la migration a
mano con `ALTER TYPE "public"."<tabella>_status_enum" ADD VALUE IF NOT EXISTS '<valore>'`
(una query per tipo coinvolto; `IF NOT EXISTS` per le nuove, le 3 storiche
non lo hanno), `down()` no-op documentato (Postgres non ha `DROP VALUE`) e
`static readonly irreversible = true` sulla classe. Verifica eseguendo
l'intera catena di migration su un DB temporaneo pulito, non fidandoti
dell'output grezzo del generatore.

## Test delle migration — `migrations.integration.spec.ts`

`apps/backend/src/database/migrations.integration.spec.ts` (gira se c'è
`DATABASE_URL`: container dev e job CI `integration-tests`) crea un DB
temporaneo `migr_<random>` (helper `createTempDatabase` in
`vitest.global-setup.ts`, mai il DB di `DATABASE_URL`) e controlla:

- tutte le `MIGRATIONS` girano da zero;
- **scarto schema/entity congelato**: le `upQueries` di
  `createSchemaBuilder().log()` (cosa farebbe `synchronize` sopra le
  migration) devono coincidere con `KNOWN_DRIFT` nello spec. Entity cambiata
  senza migration (o viceversa) → test rosso con la query nel diff: scrivere
  la migration. Una voce di `KNOWN_DRIFT` che sparisce (es. aggiunto
  l'`@Index` mancante) → test rosso: toglierla dalla lista. Mai aggiungere
  voci per far passare una modifica nuova, salvo scarto voluto e commentato.
  Gli indici creati dalle migration sono dichiarati nelle entity con lo
  **stesso nome** (`@Index('IDX_campaigns_group_id', ['groupId'])`): su un
  DB migrato synchronize non li tocca (confronta per nome e colonne), su un
  DB dev li crea. Indice che TypeORM non sa rappresentare (colonna `DESC`,
  espressione): `@Index('<nome>', { synchronize: false })`, mai creato né
  droppato da synchronize — oggi `idx_notification_attempts_recipient_attempt`,
  quindi assente in dev. Stessa regola per le FK con nome esplicito in
  migration: `@JoinColumn({ name, foreignKeyConstraintName: '<nome>' })`,
  altrimenti TypeORM vuole il nome hash (DROP + ADD). Una FK senza relazione
  nell'entity (es. self-reference `campaigns.parent_campaign_id`) si dichiara
  con un `@ManyToOne` mai caricato accanto alla `@Column`. Dal 2026-11-16
  `KNOWN_DRIFT` è vuota: in dev synchronize ha rinominato FK/indice con i nomi
  delle migration (prod già così, nessuna migration);
- **reversibilità dell'ultima migration**: `undoLastMigration()` +
  `runMigrations()`, scarto invariato. Saltato se l'ultima ha
  `static readonly irreversible = true` — da mettere su ogni migration con
  `down()` no-op o che non ripristina lo schema (oggi: `AddCancelledStatus`,
  `AddCheckingInadStatus`, `AddPendingReviewStatus`,
  `CreateDomicileVerificationJobs`, `RemoveInipecSettings`).

```bash
docker compose exec backend node_modules/.bin/vitest run migrations.integration
```

`vitest.global-setup.ts` sta fuori da `src/`: non è nel bind mount, dopo
averlo modificato serve `docker compose build backend` (o `docker cp` nel
container per una prova).

## TypeORM v1 — select/relations vogliono forma oggetto, non più string[]

`FindOptionsSelect`/`FindOptionsRelations` in typeorm 1.x rifiutano
`select: ['a','b']`/`relations: ['a','b']` (`TS2559: no properties in
common`) — serve `select: { a: true, b: true }`. Bug reale: un mock di
test che leggeva `select.includes('campo')` per emulare la select va
riscritto come `select.campo` — non solo il codice prod, anche i mock
che leggono l'oggetto `select`/`relations` passato al repo.

## TypeORM — leftJoinAndSelect + orderBy + take, bug interno

TypeORM 0.3.30 lancia `Cannot read properties of undefined (reading
'databaseName')` in `createOrderByCombinedWithSelectExpression` quando
`take()`+`orderBy()` sono combinati con `leftJoinAndSelect()` su relazioni
dichiarate per stringa (`@ManyToOne('Campaign', ...)`, pattern usato in
tutte le entity di questo repo per evitare import circolari). Il bug è
silenzioso nei log di produzione (una riga di errore ogni tick cron, senza
stack trace) — un demone `@Cron` che lo colpisce non processa MAI nulla,
senza errori visibili all'avvio. Workaround: due query separate — la prima
(senza join) seleziona solo gli id con `where`/`orderBy`/`take`, la seconda
carica le relazioni via `Repository.find({ where: { id: In(ids) },
relations })`, senza `orderBy`/`take`. Vedi `protocollazione-sync.service.ts`
e `send-dispatch.service.ts`.

## Query paginata destinatari — subquery EXISTS va ancorata a recipient_id, non DISTINCT ON

`CampaignsService.getRecipientsPage()` faceva scansione full-table con
`DISTINCT ON` per calcolare l'ultimo tentativo per destinatario — su
campagne grandi (migliaia di righe) niente indice utile. Fix: subquery
`EXISTS` ancorata direttamente a `recipient_id` (scan indice, non
full-table), più indici dedicati (migration
`AddRecipientAndAttemptIndexes`): `recipients(campaign_id, status)` e
`notification_attempts(recipient_id, attempt_number, send_status,
postal_status, postal_delivery_status)`. Qualunque nuova query paginata
su `Recipient`/`NotificationAttempt` con filtro/ordinamento va verificata
con `EXPLAIN` per lo stesso pattern prima di aggiungerla, non assumere che
un indice esistente coincida per colonna d'ordine.

**`notification_attempts` non ha `updated_at`, solo `created_at`.** Una
query manuale/debug che assume anche un updated_at fallisce con
`column na.updated_at does not exist` (Postgres suggerisce da solo
`created_at`) — verificare sempre le colonne reali sull'entity prima di
scrivere SQL ad-hoc contro questa tabella.

**`download_events` — nessun indice su `recipient_id` di default.**
Qualunque query che filtra/aggrega per destinatario (combinazione canali
download, filtro "Canale download") degenera in scan completo della
tabella per riga senza indice — su campagne grandi (~19k destinatari)
sembra "il filtro si applica solo al poll successivo" quando in realtà è
solo lento oltre la finestra percepita come immediata.
Indice `idx_download_events_recipient_id` (migration
`AddDownloadEventsRecipientIdIndex`, dichiarato anche con `@Index`
nell'entity: presente pure in dev).


## Contatori denormalizzati — mai usarli per statistiche

**`campaign.sentCount`/`failedCount` sono incrementi per TENTATIVO, non per
destinatario** (`notification.processor.ts`, `send-dispatch.service.ts`,
retry/rinvii/correzioni contenuto): possono superare il numero di
destinatari (visto dal vivo: 9 "inviati" su 3 destinatari). Qualunque KPI,
percentuale o classifica va contata da `recipients.status` (stato attuale),
come fa ora `getGlobalStats`.

**`recipient.downloadCount` lo incrementa SOLO il link pubblico email/PEC**
(`public-download.controller.ts`) — i download da Portale Cittadino e App IO
scrivono solo un `DownloadEvent`. "Ha scaricato" = contatore > 0 **oppure**
`EXISTS download_events` (costante `HAS_DOWNLOAD_SQL` in
`campaigns.service.ts`, il contatore resta in OR per download precedenti alla
tabella eventi); numero download mostrato = il maggiore tra le due fonti
(`DOWNLOAD_COUNT_SQL`). Usarle ovunque: Statistiche, filtri/ordinamento/
colonna del dettaglio campagna, report CSV download — mai `downloadCount`
da solo.

## Colonne data: sempre `timestamptz`

Anche per `@CreateDateColumn`/`@UpdateDateColumn` va scritto `type: 'timestamptz'`: il default di TypeORM è senza fuso, e node-postgres legge quelle colonne come ora locale del processo (1-2 h di scarto nel container `Europe/Rome`). `timestamptz.integration.spec.ts` va in rosso se una migration ne crea una senza fuso. Mai compensare a mano (`AT TIME ZONE`, ricostruzioni in TS).

**DB dev creato prima della v1.41.0**: `synchronize` cambia tipo con DROP + ADD, cioè azzera quelle date (`now()` per tutte le righe). Prima di avviare il backend con le entity nuove, a backend fermo e dopo un `pg_dump`:

```sql
BEGIN;
SET LOCAL TimeZone = 'UTC';
ALTER TABLE agid_trust_list_cache ALTER COLUMN fetched_at TYPE timestamptz;
ALTER TABLE app_settings ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE audit_logs ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE campaign_bulk_retry_jobs ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE campaigns ALTER COLUMN created_at TYPE timestamptz, ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE domicile_verification_jobs ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE download_events ALTER COLUMN downloaded_at TYPE timestamptz;
ALTER TABLE enrichment_address_overrides ALTER COLUMN corrected_at TYPE timestamptz;
ALTER TABLE enrichment_jobs ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE external_api_clients ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE io_service_configs ALTER COLUMN created_at TYPE timestamptz, ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE mail_server_configs ALTER COLUMN created_at TYPE timestamptz, ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE notification_attempts ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE operator_directory ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE postal_authorized_users ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE postal_provider_configs ALTER COLUMN created_at TYPE timestamptz, ALTER COLUMN updated_at TYPE timestamptz;
ALTER TABLE recipients ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE signature_verification_jobs ALTER COLUMN created_at TYPE timestamptz;
ALTER TABLE templates ALTER COLUMN created_at TYPE timestamptz, ALTER COLUMN updated_at TYPE timestamptz;
COMMIT;
```
