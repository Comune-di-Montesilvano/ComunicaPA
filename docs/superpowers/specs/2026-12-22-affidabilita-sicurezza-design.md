# Affidabilità e sicurezza operativa — design

Data: 2026-12-22 · Versione di partenza: v1.40.3

## Perché

Una revisione del codice ha individuato 12 miglioramenti. Quattro toccano la
correttezza degli invii, delle date e l'esposizione del servizio, e vanno fatti
subito (punti 1-4, con piano di implementazione). Gli altri otto riguardano
manutenibilità e qualità: qui se ne fissa ambito e criterio di accettazione,
ognuno avrà il suo design quando verrà affrontato.

ComunicaPA è installato in più enti (Provincia, Comune di Montesilvano) dietro
reverse proxy diversi e non controllati dal progetto: quello di Montesilvano
inoltra tutti gli header e non filtra nulla. Quindi **ogni protezione deve
stare dentro ComunicaPA** (nginx dei frontend, backend), mai delegata al proxy.

## Obiettivi

- Un deploy non interrompe a metà un invio in corso.
- Ogni data letta dal DB è un istante corretto, senza conversioni a mano.
- Il login operatori resiste a tentativi ripetuti senza far scattare il blocco
  account di Active Directory.
- Le pagine dei due portali escono con gli header di sicurezza standard.
- Lo stato di backend e frontend è visibile in Portainer.

## Non obiettivi

- Cambiare velocità, concorrenza o limiti degli invii a regime.
- Far terminare in modo cooperativo i job lunghi (enrichment, resend-scan):
  restano affidati al resume esistente.
- Limitare `public/download/*`: il link è firmato HMAC con scadenza
  (`download-link.util.ts`), il brute force non è praticabile.
- Riavvio automatico dei container non sani (Docker e podman non lo fanno da
  soli; l'healthcheck serve alla visibilità).

## Anti-obiettivi

- Allungare i tempi di invio: il tempo di attesa allo stop vale solo quando il
  container viene fermato, mai tra un invio e l'altro.
- Una CSP che rompe una pagina in produzione: nessun rilascio senza E2E verde
  con controllo delle violazioni.
- Bloccare tutti gli operatori perché il backend vede un solo IP (quello del
  proxy).

## Vincoli

- Produzione: stack Portainer da `main` su podman rootless, `IMAGE_TAG=latest`,
  filesystem dei container in sola lettura. Ogni modifica a
  `docker-compose.yml` deve valere anche per podman.
- Ogni env var nuova del backend va in `configuration.ts`, `.env.example` **e**
  nel blocco `environment:` del servizio `backend` in `docker-compose.yml`.
- Dev usa `synchronize`, produzione le migration; `migrations.integration`
  confronta i due schemi e pretende che l'ultima migration sia reversibile.
- Test con date: sempre con `TZ=UTC` e `TZ=Europe/Rome`.
- Modifiche visibili all'operatore: `guida.md` aggiornata nella stessa PR.
- Modifiche a impostazioni di sicurezza: `docs/ci-cd-security-baseline.md`
  aggiornata nella stessa PR.
- Versione: migration DB = minor, altrimenti patch; `publiccode.yml`
  (`softwareVersion`) si aggiorna a mano.

## Consegna

Cinque PR indipendenti, in quest'ordine (dal meno al più rischioso; la 2 usa
l'endpoint della 1):

| # | PR | Punto | Bump |
|---|----|-------|------|
| 1 | Healthcheck | 4 | patch |
| 2 | Stop pulito | 1 | patch |
| 3 | Limite login | 3 | patch |
| 4 | Header di sicurezza | 3 | patch |
| 5 | Date con fuso | 2 | minor |

---

## Punto 1 — Stop pulito del backend

### Oggi

`main.ts` non chiama `enableShutdownHooks()`. Allo stop il processo ignora
`SIGTERM` e viene ucciso dopo 10 s (default) con il job a metà. Il job resta
`active` finché BullMQ non lo dichiara stalled (30 s) e lo riconsegna.
`NotificationProcessor` ha una guardia contro il doppio invio in riconsegna,
ma copre meno di quanto dicono i suoi commenti: riconosce l'attempt già
`SUCCESS` e il `responsePayload` con `notificationRequestId`
(`notification.processor.ts` ~125). Quella chiave la produce solo SEND, che da
questo processor non passa più. Per Email, PEC, App IO e Postal il payload
scritto subito dopo l'ack del provider contiene `messageId`: un job interrotto
tra quell'ack e la scrittura di `SUCCESS` oggi viene **rispedito**.

SEND non è un worker BullMQ: lo invia un cron ogni 2 minuti
(`send-dispatch.service.ts`). Tra l'accettazione di PN e `markSuccess` c'è la
stessa finestra: se il DB si chiude lì, al riavvio l'attempt non ha
`notificationRequestId` e la notifica riparte.

### Approcci

- **A (scelto):** shutdown hook di Nest + chiusura ordinata dei worker + tempo
  massimo di 60 s nel compose. I job lunghi che sforano vengono chiusi come
  oggi e ripresi dal resume esistente.
- **B:** come A, più job lunghi che si fermano al primo checkpoint. Scartato:
  tocca 4-5 processor per un beneficio che il resume dà già.

### Design

- `main.ts`: `app.enableShutdownHooks()`.
- Nuovo servizio (es. `queue/worker-drain.service.ts`) con
  `beforeApplicationShutdown()`: chiude tutti i worker BullMQ
  (`worker.close()`, che smette di prendere job e aspetta quelli attivi) e
  ritorna solo quando hanno finito o è passato il tempo interno. Serve questo
  hook e non il solo `onApplicationShutdown` di `@nestjs/bullmq`
  (`BullExplorer` chiude già i worker lì): in `onApplicationShutdown` anche
  TypeORM chiude la connessione, e un job che finisce dopo non riuscirebbe a
  scrivere `SUCCESS`. `beforeApplicationShutdown` gira prima di tutti gli
  `onApplicationShutdown`.
- I worker si trovano tramite `DiscoveryService` (istanze di `WorkerHost`),
  non con un elenco a mano: un processor nuovo è coperto da solo.
- Invii fatti da cron: lo stesso servizio aspetta anche il giro in corso di
  `SendDispatchService` (stesso tempo interno) e dallo stop in poi i giri nuovi
  non partono. Meccanismo generico (un cron "si registra" mentre lavora), da
  applicare a ogni cron che fa una chiamata esterna non ripetibile; i cron di
  sola lettura dello stato (sync SEND/Postal/INAD, tracking Poste) e le pulizie
  basta che non partano dopo lo stop. Senza questo, con gli shutdown hook il DB
  si chiuderebbe subito sotto un invio SEND in corso: peggio di oggi.
- Tempo interno: 50 s. Allo scadere, `worker.close(true)` (chiusura forzata)
  sui worker ancora occupati: il job resta `active`, il lock scade, BullMQ lo
  riconsegna — lo stesso percorso di oggi, coperto da
  `OrphanReconciliationService` e `EnrichmentResumeService` e, per gli invii,
  dalla guardia (con il limite descritto sopra).
- **Guardia di riconsegna estesa a `messageId`** (deciso): se l'attempt ha già
  nel `responsePayload` un `messageId` o un `notificationRequestId`,
  `strategy.send()` non viene richiamato e si completano solo gli
  aggiornamenti rimasti (`completeSuccess`), come già avviene per
  `notificationRequestId`. Così Email, PEC, App IO e Postal non vengono
  rispediti quando il provider aveva già accettato. Resta scoperta la finestra
  tra l'ack del provider e il salvataggio del payload: si chiude solo con una
  chiave di idempotenza lato provider, fuori ambito.
- `docker-compose.yml`, servizio `backend`: `stop_grace_period: 60s` (10 s di
  margine per chiudere DB e Redis dopo i worker).
- Dal momento dello stop `/health` risponde 503 (vedi punto 4).
- I client Redis creati a mano (`THROTTLE_REDIS`, quello di `external-api`,
  `OidcCitizenStrategy`) si chiudono in `onModuleDestroy`/`onApplicationShutdown`
  come fa già `OidcFlowService`, altrimenti il processo non esce da solo.
- Aggiornare i commenti che citano l'assenza di `enableShutdownHooks`
  (`enrichment-resume.service.ts`).

### Da verificare in fase di piano

- Durata reale di un invio per canale (PEC, Email, App IO, Postal con PDF):
  misurarla dai log/attempt in dev. Se un canale supera regolarmente i 50 s,
  alzare tempo interno e `stop_grace_period` di conseguenza (sempre con 10 s di
  margine).
- Che podman onori `stop_grace_period` del compose.
- Che dopo `worker.close()` il processo termini davvero da solo (nessun timer
  o connessione che lo tenga vivo: cron `@nestjs/schedule`, timer di
  `PostePostalTrackingService`).

### Accettazione

- Test d'integrazione (Redis reale): un job in corso al momento dello stop
  viene completato; nessun job nuovo viene preso dopo il segnale.
- Test: job più lungo del tempo interno → il processo esce comunque entro il
  limite e il job viene riconsegnato.
- Prova manuale su stack dev: campagna Email in corso (Mailpit),
  `docker compose stop backend`, riavvio → nessun destinatario con doppio
  invio, nessun attempt rimasto `PROCESSING`.
- Test: riconsegna di un job con `messageId` già salvato → `strategy.send()`
  non richiamato, attempt portato a `SUCCESS`, contatori incrementati una sola
  volta; riconsegna dopo un invio fallito (nessun `messageId`) → nuovo invio.
- Test: giro SEND in corso allo stop → `markSuccess` viene scritto prima che
  il DB si chiuda; nessun giro nuovo dopo il segnale.
- `CLAUDE.md`: la nota "simulare un crash con `docker compose restart backend`"
  non è più vera; sostituirla con `docker compose restart -t 0 backend`
  (tempo zero = `SIGKILL` immediato).

---

## Punto 2 — Date con fuso (`timestamptz`)

### Oggi

24 colonne in 19 tabelle sono `timestamp without time zone`, tutte
`@CreateDateColumn`/`@UpdateDateColumn` scritte dal DB con `now()` (UTC).
node-postgres le legge come ora locale del container (`TZ=Europe/Rome`):
1-2 h nel passato. Corretto a mano solo in `legal-attention`
(`fromUtcWallClock`) e in tre query (`AT TIME ZONE 'UTC'`). Le altre 38
colonne data sono già `timestamptz`.

Colonne da convertire:

| Tabella | Colonne |
|---------|---------|
| `agid_trust_list_cache` | `fetched_at` |
| `app_settings` | `updated_at` |
| `audit_logs` | `created_at` |
| `campaign_bulk_retry_jobs` | `created_at` |
| `campaigns` | `created_at`, `updated_at` |
| `domicile_verification_jobs` | `created_at` |
| `download_events` | `downloaded_at` |
| `enrichment_address_overrides` | `corrected_at` |
| `enrichment_jobs` | `created_at` |
| `external_api_clients` | `created_at` |
| `io_service_configs` | `created_at`, `updated_at` |
| `mail_server_configs` | `created_at`, `updated_at` |
| `notification_attempts` | `created_at` |
| `operator_directory` | `updated_at` |
| `postal_authorized_users` | `created_at` |
| `postal_provider_configs` | `created_at`, `updated_at` |
| `recipients` | `created_at` |
| `signature_verification_jobs` | `created_at` |
| `templates` | `created_at`, `updated_at` |

L'elenco va ricontrollato sullo schema reale
(`information_schema.columns where data_type = 'timestamp without time zone'`)
prima di scrivere la migration: alla fine non deve restarne nessuna.

### Approcci

- **A (scelto):** una migration converte tutte le colonne; nella stessa PR si
  tolgono i workaround.
- **B:** parser nel driver che legge quelle colonne come UTC. Scartato: lo
  schema resta ambiguo e ogni query SQL con `now()` resta una trappola.

### Design

- Migration `ConvertDateColumnsToTimestamptz`:
  1. Guardia: se il fuso predefinito della sessione non è UTC (`UTC`,
     `Etc/UTC`, `GMT`…), la migration fallisce con un messaggio chiaro. I dati
     sono UTC solo se `now()` ha scritto in UTC; con un altro fuso la
     conversione darebbe istanti sbagliati.
  2. `SET LOCAL TimeZone = 'UTC'`, poi per ogni colonna
     `ALTER TABLE … ALTER COLUMN … TYPE TIMESTAMP WITH TIME ZONE` senza `USING`:
     con sessione UTC Postgres (≥ 12, produzione è 18) non riscrive la tabella.
  3. `down()`: stessa cosa al contrario (`TYPE TIMESTAMP`, sessione UTC).
     Reversibile e senza perdita.
- Entity: `type: 'timestamptz'` su tutte le 24 colonne.
- Codice, stessa PR:
  - togliere `AT TIME ZONE 'UTC'` dove serviva solo a compensare
    (`campaigns.service.ts` ~1157, ~1167, ~2757; `STALE_SQL` in
    `legal-attention.util.ts`) e cercarne altre;
  - eliminare `fromUtcWallClock` e i suoi usi (`legal-attention.service.ts`,
    `notifications-search.service.ts`) con i relativi test;
  - controllare ogni punto dove una di queste date arriva a un'API, a un
    export o a un documento (audit log, export Maggioli, dettaglio notifica,
    statistiche) e i due frontend, per eventuali compensazioni manuali da
    togliere.
- Effetto visibile: gli orari oggi sbagliati si spostano di 1-2 h in avanti
  (diventano corretti). Va scritto nelle note di rilascio e, se una vista
  mostra quegli orari agli operatori, nella guida.
- Dev: `synchronize` cambia tipo facendo DROP + ADD della colonna, cioè azzera
  quelle date nel DB dev. Prima del primo avvio col codice nuovo va eseguito a
  mano lo stesso SQL della migration sul DB dev (snippet nella descrizione
  della PR e in `docs/claude/database-queue.md`).

### Prima del deploy

Su ogni installazione (Provincia, Montesilvano), dalla console `psql`:
`SHOW timezone;` deve dare UTC. Se no, la migration si ferma da sola: il
backend non parte e va ripristinata la versione precedente finché non si
decide la conversione corretta per quell'ente.

### Accettazione

- `migrations.integration` verde (schema entity = schema migration, ultima
  migration reversibile).
- Test su Postgres reale, in entrambi i fusi: riga inserita con `now()`,
  riletta via TypeORM, differenza da `Date.now()` di pochi secondi.
- Test della migration con dati: valori prima/dopo rappresentano lo stesso
  istante; `relfilenode` di `recipients` e `notification_attempts` invariato
  (nessuna riscrittura). Se la riscrittura risultasse inevitabile, misurare il
  tempo su un volume realistico e riportarlo: la migration gira all'avvio, a
  backend fermo, quindi allunga solo l'avvio.
- `legal-attention.parity.spec.ts` verde senza `fromUtcWallClock`.
- Nessuna colonna `timestamp without time zone` rimasta.
- `CLAUDE.md`, `docs/claude/database-queue.md`: rimossa la nota sul fuso.

---

## Punto 3a — Limite ai tentativi di login operatori

### Oggi

`POST admin/auth/login` chiama LDAP a ogni richiesta, senza limiti. Il backend
non ha `trust proxy`: vede solo l'IP del nginx del frontend. Tentativi ripetuti
passano tutti ad Active Directory e possono far scattare il blocco dell'account.

### Approcci

- **A (scelto):** guardia propria su Redis, contatori di login **falliti** per
  username e per IP. Nessuna dipendenza nuova.
- **B:** `@nestjs/throttler` + storage Redis. Scartato: due dipendenze in più e
  solo per IP, il dato meno affidabile dietro proxy diversi.

### Design

- Servizio `auth/login-throttle.service.ts` con client Redis dedicato
  (`lazyConnect`, `maxRetriesPerRequest` basso, come in `external-api`), non
  `THROTTLE_REDIS` (ha `maxRetriesPerRequest: null`: con Redis giù il login
  resterebbe appeso).
- Contatori a finestra fissa di 15 minuti dal primo errore:
  - per username (minuscolo, hash sha256 nella chiave): blocco dopo **10**
    errori;
  - per IP: blocco dopo **30** errori (copre chi prova poche password su tanti
    username). Attivo **solo** se `TRUST_PROXY_HOPS` è impostata (vedi sotto).
- La soglia per username è configurabile (default **10**, deciso): ogni ente
  la tiene sotto la soglia di blocco account del proprio AD.
- Conta solo "credenziali non valide", non gli errori tecnici di LDAP.
- Se un contatore è oltre soglia: risposta `429` con `Retry-After` e corpo
  `{ message, retryAfterSeconds }`, **senza chiamare LDAP**. Stessa risposta
  che lo username esista o no.
- Login riuscito: azzera il contatore dello username.
- Redis non raggiungibile: il login prosegue senza limite (log `warn`). Meglio
  che chiudere fuori tutti gli operatori; AD ha comunque la sua politica.
- Attivo anche con `LDAP_HOST=mock` (stesso codice in E2E).
- IP reale: nuova env `TRUST_PROXY_HOPS` (intero, **nessun default**) passata
  a `app.set('trust proxy', n)`. `1` = solo nginx del frontend; con un reverse
  proxy esterno davanti va messo `2`. Se non è impostata, il contatore per IP
  resta spento (log `warn` all'avvio) e lavora solo quello per username: così
  un'installazione che la dimentica non rischia che 30 errori blocchino tutto
  l'ente dietro l'IP del proxy. Valore effettivo scritto nel log all'avvio.
  Documentare in `.env.example`: troppo basso = tutti condividono l'IP del
  proxy; troppo alto = l'IP si può falsificare con `X-Forwarded-For`. Il valore
  `2` è corretto solo se il proxy esterno **aggiunge** l'IP del client a
  `X-Forwarded-For` (inoltrare l'header ricevuto non basta).
- Frontend admin: sul `429` del login, messaggio "Troppi tentativi falliti.
  Riprova tra N minuti."
- Guida operatori: voce in "Problemi frequenti" (Causa / Soluzione / Apri un
  ticket se), data aggiornata.

### Scelte mie, da confermare alla lettura

- Soglia per username configurabile (default 10 deciso dal committente); soglia per IP (30) e
  finestra (15 minuti) fisse nel codice. Dove vive la configurazione (env di
  bootstrap o registry delle impostazioni) lo decide chi implementa seguendo
  le convenzioni del progetto.
- Contatore per IP spento finché `TRUST_PROXY_HOPS` non è impostata.
- Conseguenza accettata: chi conosce uno username può impedirgli il login a
  ComunicaPA per 15 minuti. È meglio dell'alternativa (account AD bloccato).

### Accettazione

- Test unitari: soglie, finestra, azzeramento al successo, errore tecnico LDAP
  non contato, Redis giù = login consentito.
- Test con asserzioni sul tempo: limiti letti prima e dopo la chiamata.
- Test: oltre la soglia `LdapService.authenticate` non viene chiamato.
- E2E: login errato ripetuto → messaggio di blocco; gli altri test E2E non
  superano la soglia.
- `TRUST_PROXY_HOPS` presente in `configuration.ts`, `.env.example`,
  `docker-compose.yml`.

---

## Punto 3b — Header di sicurezza

### Oggi

`nginx/default.conf` dei due frontend non imposta header di sicurezza. Origini
esterne caricate dalle pagine: Font Awesome da `cdnjs.cloudflare.com`
(`frontend-citizen/index.html`), Google Fonts via `@import` in `tokens.css` di
entrambi i frontend. L'admin mostra anteprime PDF con `<embed>` su URL `blob:`
e su URL dell'API.

### Approcci

- **A (scelto):** header base + CSP completa attiva, verificata dall'E2E.
- **B:** header base + CSP minima. Scartato: copre poco contro XSS.

### Design

- Header su ogni risposta dei due nginx (pagine, asset e `/api/`), con `always`:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: SAMEORIGIN`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` che nega camera, microfono, geolocalizzazione,
    pagamento, USB
  - `Strict-Transport-Security: max-age=31536000` (senza `includeSubDomains`
    né `preload`: il dominio è dell'ente; su HTTP il browser lo ignora)
  - `Content-Security-Policy` (sotto)
- In nginx un `add_header` dentro una `location` annulla quelli ereditati:
  gli header stanno in un file incluso (`include`) da **ogni** `location` che
  ha già un `add_header`, oltre che dal `server`.
- Il file è generato all'avvio da `20-runtime-config.sh` in
  `/tmp/runtime-config/` (filesystem in sola lettura), perché `connect-src`
  dipende da `SENTRY_DSN` e da `API_BASE` (se assoluto).
- CSP di partenza, da stringere o allargare dopo l'inventario:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https:; font-src 'self' data:;
  connect-src 'self' <origine Sentry> <origine API_BASE>;
  frame-src 'self' blob:; object-src 'self' blob:; base-uri 'self';
  form-action 'self'; frame-ancestors 'self'`.
  `img-src https:` perché il logo dell'ente è un URL configurabile;
  `'unsafe-inline'` sugli stili per gli attributi `style` di React.
- Font in locale: Font Awesome e i font Google (Titillium Web, Lora,
  JetBrains Mono, Figtree — tutti quelli dell'`@import` in `tokens.css`, da
  rileggere) entrano nel bundle dei frontend, via i due riferimenti esterni.
  L'aspetto non deve cambiare. Così la CSP non apre a CDN e il browser del cittadino non contatta
  terze parti. Nuove dipendenze frontend: seguire la procedura del lockfile in
  `CLAUDE.md`.
- Lo sviluppo con Vite non passa da nginx: gli header esistono solo nelle
  immagini di produzione, quindi la verifica è l'E2E.

### Da verificare in fase di piano

- Inventario completo di ciò che le pagine caricano o contattano (script,
  stili, font, immagini, `fetch`, `embed`, redirect OIDC, GlitchTip) su tutte
  le viste dei due portali.
- Anteprime PDF dell'admin con `<embed>`: quale direttiva serve davvero
  (`object-src`/`frame-src`) nei browser supportati.
- `docker-compose.traefik.yml`: nessun conflitto con header messi da Traefik.

### Accettazione

- E2E: ogni test fallisce se la pagina emette una violazione CSP
  (`securitypolicyviolation` o errore console); suite verde su entrambe le
  fasi, eseguita sulle immagini costruite dal branch.
- Test dello script di avvio: CSP generata corretta con e senza `SENTRY_DSN`.
- Controllo header su `/`, `/assets/*`, `/config.js`, `/api/version`,
  `/guida/guida.md`: tutti presenti.
- Prova manuale: login SPID/CIE reale (o simulatore), anteprima PDF nel wizard,
  download allegato dal portale cittadini, logo ente, tema scuro.
- Nessuna richiesta verso domini terzi al caricamento dei due portali.
- `docs/ci-cd-security-baseline.md` aggiornata.

---

## Punto 4 — Healthcheck

### Oggi

Nel compose hanno un healthcheck solo `postgres`, `redis` e `pdf-extractor`.
Il backend non ha un endpoint di stato.

### Approcci

- **A (scelto):** `/health` che prova DB e Redis; healthcheck per backend e
  frontend; i frontend partono anche con backend non sano.
- **B:** `/health` che dice solo "processo vivo". Scartato: non vede un DB
  perso.

### Design

- `GET /health`, pubblico, route di root (come `/version`): `SELECT 1` sul DB
  e `PING` su Redis, ognuno con timeout di 2 s.
  - tutto bene: `200 { "status": "ok" }`
  - altrimenti: `503 { "status": "error", "checks": { "db": "ok|error",
    "redis": "ok|error" } }`
  - durante lo stop (punto 1): `503`.
  Nessun'altra informazione (versione, host, messaggi d'errore). Niente
  `@nestjs/terminus`: due controlli non giustificano la dipendenza.
- Raggiungibile da fuori come `/api/health` su entrambi i portali: utilizzabile
  dal monitoraggio dell'ente.
- `docker-compose.yml`:
  - `backend`: `node -e` con `fetch('http://127.0.0.1:8080/health')`
    (nell'immagine non ci sono curl né npm), `interval 30s`, `timeout 5s`,
    `retries 3`, `start_period 120s` (le migration girano all'avvio).
  - `frontend-admin`, `frontend-citizen`: nuova `location = /healthz` in nginx
    che risponde 200 senza toccare il backend; healthcheck con `wget` di
    busybox su `127.0.0.1` (non `localhost`: nginx ascolta solo IPv4).
  - `depends_on` dei frontend verso il backend resta `service_started`: una
    migration lunga non deve tenere giù i portali.
- `docker-compose.override.yml`: in dev i frontend sono Vite su 3000/3001, non
  nginx su 8080: il loro healthcheck va disattivato o ridefinito nell'override,
  altrimenti risultano sempre unhealthy.

### Accettazione

- Test unitari dell'endpoint: ok, DB giù, Redis giù, timeout, stop in corso.
- Stack di produzione di prova (`-p <nome>`): i tre servizi diventano
  `healthy`; fermando `redis` il backend diventa `unhealthy` e torna `healthy`
  al riavvio.
- `docker compose -f docker-compose.yml config --quiet` senza errori; stack dev
  senza servizi unhealthy.
- `scripts/smoke-stack.sh` e l'E2E continuano a passare.

---

## Punti 5-12 — ambito e criteri (senza piano)

Ordine consigliato: 8, 7, 10, 6, 12, 11, 9, 5.

### 5. File troppo grandi

`campaigns.service.ts` (4981 righe, ~66 metodi), `CampaignDetailView.tsx`
(3088), `wizard-flows.ts` (2104), `App.tsx` cittadini (1609).
**Ambito:** estrazioni per responsabilità (lancio, retry, statistiche,
correzione contenuto…), una per PR, senza cambiare comportamento né API.
**Fatto quando:** insieme dei test identico prima/dopo ogni PR; nessun file
sorgente sopra ~1500 righe.

### 6. Migration anche in dev

**Ambito:** togliere `synchronize`; lo schema dev nasce dalle migration.
Percorso di passaggio per i DB dev esistenti; rimozione di
`dev-database-extensions.ts` e delle note sullo scarto (`KNOWN_DRIFT`, indice
DESC mancante). Da fare dopo il punto 2.
**Fatto quando:** DB dev nuovo e DB di produzione hanno schema identico; la
sezione corrispondente di `CLAUDE.md` si accorcia.

### 7. Password del DB senza vincoli

`DATABASE_URL` è composta nel compose senza escaping: `$ @ # ^` nella password
mandano il backend su un host sbagliato.
**Ambito:** il compose passa host, utente, password e nome DB separati;
`DATABASE_URL` resta accettata (CI, test).
**Fatto quando:** uno stack di prova parte con password `p@ss$#^w0rd`.

### 8. CORS

`main.ts` ammette sempre `localhost:3000/3001`, anche in produzione;
`ADMIN_ORIGIN` è letta ma non è nel compose né in `.env.example`.
**Ambito:** origini da `ADMIN_ORIGIN`/`CITIZEN_ORIGIN`; localhost solo con
`NODE_ENV=development`; variabili documentate e presenti nel compose.
**Fatto quando:** in produzione nessuna origine localhost; cambiare porta in
dev non rompe più il login in silenzio.

### 9. Test dei componenti frontend

Oggi Vitest gira in ambiente `node`: solo logica pura.
**Ambito:** secondo progetto Vitest con jsdom e Testing Library; primi test su
wizard e dettaglio campagna.
**Fatto quando:** i passi del wizard e le azioni principali del dettaglio
campagna hanno almeno un test di rendering e uno di interazione.

### 10. Soglie di coverage

**Ambito:** `thresholds` nei tre `vitest.config.ts`, fissate al valore misurato
oggi meno un piccolo margine, da alzare nel tempo.
**Fatto quando:** un calo di coverage fa fallire la merge queue.

### 11. Stato delle code

**Ambito:** numeri per coda (in attesa, attivi, rimandati, falliti, età del più
vecchio in attesa) visibili agli admin, e un avviso quando una coda è ferma.
Forma (vista nell'admin, bull-board, avviso via GlitchTip) da decidere nel suo
design.
**Fatto quando:** una coda bloccata si vede senza leggere i log.

### 12. Backup

Nel repo non c'è nulla su `pg_dump` o ripristino.
**Ambito:** procedura documentata di backup e ripristino (DB, volume allegati,
`JWT_SECRET` senza il quale i secret in `app_settings` non si decifrano);
eventuale servizio opzionale nel compose. Serve sapere come ogni ente fa i
backup oggi.
**Fatto quando:** un ripristino di prova da backup dà uno stack funzionante.

---

## Controlli prima del deploy (per ente)

- `SHOW timezone;` sul DB (punto 2).
- Il reverse proxy esterno aggiunge l'IP del client a `X-Forwarded-For`; poi
  `TRUST_PROXY_HOPS=2` nello stack (punto 3a).

## Lasciato a chi implementa

- Nomi di file, classi e chiavi Redis.
- Come trovare i worker (purché automatico) e come strutturare i test.
- Testo esatto dei messaggi all'operatore e della voce in guida.
- Elenco finale delle direttive CSP dopo l'inventario, purché non si aprano
  origini di terze parti senza segnalarlo.
- Pacchetti usati per portare i font in locale.
- Eventuale cache breve del risultato di `/health`.
