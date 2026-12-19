<p align="center">
  <img src="apps/frontend-admin/public/favicon.svg" alt="Logo ComunicaPA" width="120" height="120">
</p>

# ComunicaPA

[![Test Integrati](https://github.com/Comune-di-Montesilvano/ComunicaPA/actions/workflows/tests.yml/badge.svg?event=merge_group)](https://github.com/Comune-di-Montesilvano/ComunicaPA/actions/workflows/tests.yml)
[![publiccode.yml validation](https://github.com/Comune-di-Montesilvano/ComunicaPA/actions/workflows/publiccode-validate.yml/badge.svg)](https://github.com/Comune-di-Montesilvano/ComunicaPA/actions/workflows/publiccode-validate.yml)
[![Licenza EUPL-1.2](https://img.shields.io/badge/licenza-EUPL--1.2-blue.svg)](LICENSE)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15983/badge)](https://www.bestpractices.dev/projects/15983)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Comune-di-Montesilvano/ComunicaPA/badge)](https://scorecard.dev/viewer/?uri=github.com/Comune-di-Montesilvano/ComunicaPA)

**HUB open-source per la trasmissione asincrona di comunicazioni massive della Pubblica Amministrazione.**

ComunicaPA consente agli enti pubblici di inviare comunicazioni di massa (TARI, avvisi tributari, sanzioni, notifiche) su canali multipli in modo asincrono, scalabile e conforme alla normativa italiana ed europea. Un operatore carica un CSV di destinatari dal portale admin, sceglie canale e template, e il sistema gestisce invio, retry, tracciamento esiti e download degli allegati — senza intervento manuale per singolo destinatario.

## Indice

- [Screenshot](#screenshot)
- [Perché ComunicaPA](#perché-comunicapa)
- [Canali supportati](#canali-supportati)
- [Altre funzionalità](#altre-funzionalità)
- [Componenti tecnologici](#componenti-tecnologici)
- [Requisiti](#requisiti)
- [Avvio rapido](#avvio-rapido)
- [Configurazione](#configurazione)
- [Sviluppo](#sviluppo)
- [Architettura](#architettura)
- [API esterna — caricamento puntuale](#api-esterna--caricamento-puntuale)
- [Riuso da parte di altre PA](#riuso-da-parte-di-altre-pa)
- [Contribuire](#contribuire)
- [Licenza](#licenza)

## Screenshot

Backoffice in tema chiaro o scuro secondo il sistema, oppure scelto dal selettore **Tema** in alto a destra. Le immagini seguono il tema di GitHub; il portale cittadini è solo chiaro. Dati di esempio fittizi.

| Login | Dashboard |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/01-login-dark.png"><img src="docs/screenshots/01-login.png" alt="Login operatori"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/02-dashboard-dark.png"><img src="docs/screenshots/02-dashboard.png" alt="Dashboard"></picture> |

| Lista campagne | Wizard: template e anteprima |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/03-campagne-dark.png"><img src="docs/screenshots/03-campagne.png" alt="Lista campagne"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/04-wizard-template-dark.png"><img src="docs/screenshots/04-wizard-template.png" alt="Wizard nuova campagna, template e anteprima"></picture> |

| Dettaglio campagna | Statistiche |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/05-dettaglio-campagna-dark.png"><img src="docs/screenshots/05-dettaglio-campagna.png" alt="Dettaglio campagna"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/06-statistiche-dark.png"><img src="docs/screenshots/06-statistiche.png" alt="Statistiche"></picture> |

| Template | Impostazioni |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/07-template-dark.png"><img src="docs/screenshots/07-template.png" alt="Modifica template"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/08-impostazioni-dark.png"><img src="docs/screenshots/08-impostazioni.png" alt="Impostazioni, personalizzazione ente"></picture> |

| Portale cittadini: le mie notifiche |
|---|
| <img src="docs/screenshots/09-cittadino.png" alt="Portale cittadini, elenco comunicazioni"> |

## Perché ComunicaPA

- **Multicanale reale**: un'unica campagna può usare un canale primario (PEC, Email, SEND, Postalizzazione) e **co-consegnare** su App IO in parallelo o in esclusiva, con contenuto differenziato per canale.
- **Asincrono e resiliente**: coda BullMQ/Redis con retry automatico, motori pausabili/riprendibili dalla UI, log per singolo job — nessuna richiesta HTTP bloccante per migliaia di destinatari.
- **Conforme**: SEND (Servizio Notifiche Digitali, D.Lgs. 82/2005) con protocollazione preventiva obbligatoria, autenticazione SPID/CIE per i cittadini, allegati con retention configurabile e link di download firmati/scadenti.
- **Autoconsistente**: intero stack in Docker, nessuna dipendenza da servizi cloud esterni oltre ai provider dei singoli canali (PEC/SMTP, PagoPA App IO, PN, operatore postale).

## Canali supportati

| Canale | Descrizione | Note |
|--------|-------------|------|
| **PEC** | Posta Elettronica Certificata | Ricevute di consegna tracciate |
| **Email** | Posta elettronica ordinaria | SMTP configurabile da UI |
| **App IO** | Piattaforma nazionale IO (PagoPA) | Canale primario o co-consegna su altro canale |
| **SEND** | Servizio Notifiche Digitali (D.Lgs. 82/2005) | Autenticazione PDND + protocollazione preventiva |
| **Postalizzazione** | Invio cartaceo tramite GlobalCom (Poste/Postel/Irideos) | Lettera, raccomandata, raccomandata A/R |

Ogni canale integra opzionalmente **pagoPA** (avvisi di pagamento) e la **protocollazione** automatica delle comunicazioni inviate.

### Comportamenti per canale

| Canale primario | App IO co-consegna | Dirottamento INAD¹ | Protocollazione | Allegato |
|---|:---:|---|:---:|:---:|
| **PEC** | parallela / esclusiva | trova PEC più recente → aggiorna indirizzo, stesso canale | opzionale | opzionale |
| **Email** | parallela / esclusiva | trova domicilio digitale → dirotta a PEC | opzionale | opzionale |
| **Postalizzazione** | parallela / esclusiva | trova domicilio digitale → dirotta a PEC (niente stampa/spedizione) | opzionale | **obbligatorio** |
| **App IO** | — (è già il canale) | trova domicilio digitale → dirotta a PEC | opzionale | opzionale |
| **SEND** | — (pipeline propria, gestita da PN) | — (PN risolve da sé via ANPR/INAD) | **obbligatoria** | **obbligatorio** |

¹ INAD = Indice Nazionale dei Domicili Digitali. Se un destinatario ha una
co-consegna App IO **esclusiva** configurata e viene dirottato da INAD, la
co-consegna si declassa automaticamente a **parallela** per quel destinatario:
il canale legalmente valido (PEC) è sempre garantito.

Dettaglio completo delle combinazioni: [`docs/superpowers/specs/2026-07-17-matrice-comportamenti-campagne-design.md`](docs/superpowers/specs/2026-07-17-matrice-comportamenti-campagne-design.md).

## Altre funzionalità

Oltre all'invio massivo da CSV, il portale operatori offre:

- **Invio Manuale**: uno o più destinatari inseriti a mano, senza caricare un file. Ogni riga può avere un canale diverso (es. una PEC e due App IO nello stesso lotto): il sistema lancia una campagna per canale e le raggruppa come un unico invio nella lista campagne. Stesse validazioni del wizard massivo (formato codice fiscale/email, allegati obbligatori, lunghezze testo).
- **Invio di prova**: dal riepilogo del wizard, prima del lancio definitivo.
- **Template**: modelli di messaggio Email/PEC e App IO, con template "gemelli" per l'invio combinato canale primario + App IO e segnaposto `%%nome%%` (anche da qualsiasi colonna del CSV).
- **Verifica Anagrafica**: ricerca il domicilio digitale reale di un destinatario (ANPR, INAD, App IO, Registro Imprese per le imprese) prima di scegliere il canale, evitando dirottamenti a sorpresa. Ricerca per Codice Fiscale, per denominazione su Registro Imprese, o per anagrafica su ANPR (nome, cognome, data di nascita) quando il CF non è noto; per le imprese mostra anche lo stato (cessata/cancellata). Le interrogazioni ad ANPR e INAD passano dalla **Piattaforma Digitale Nazionale Dati (PDND)**: autenticazione tramite voucher (client assertion firmata, non semplice chiave statica), con audit obbligatorio di ogni ricerca (operatore + codice fiscale cercato).
- **Verifica Domicili Digitali**: verifica massiva di un elenco di codici fiscali da file CSV su INAD, App IO e Registro Imprese, in un job asincrono, con esiti scaricabili in CSV per fonte e aggregati.
- **Arricchimento Tracciati**: converte un tracciato Maggioli (CSV + allegati PDF, anche caricato in più ZIP consecutivi) in un CSV pronto per l'invio, estraendo automaticamente indirizzo postale e dati di pagamento pagoPA dai PDF (codice a barre/QR, anche più rate), con correzione manuale riga per riga e creazione diretta della bozza campagna a job completato.
- **Verifica firma digitale**: controllo automatico delle firme PAdES sugli allegati PDF, con validazione dei certificati sulla trust list AgID.
- **Ricerca Notifiche**: consultazione trasversale di tutte le notifiche inviate, per codice fiscale, destinatario o ID campagna, con dettaglio esiti per canale (stati SEND, stati del provider postale, tracking Poste).
- **Tracking Poste Italiane**: per le raccomandate che il provider postale dà come non consegnate o ferme da troppo tempo, verifica periodica dell'esito reale sul tracking Poste (finestra 90 giorni, ritmo e pause configurabili).
- **Costi**: costo per campagna (SEND a tariffa configurabile, Postalizzazione a costo reale del fornitore) e risparmio stimato per i destinatari dirottati da carta a PEC.
- **Statistiche**: andamento invii, esiti per canale, tasso di download, costi SEND/postali e campagne più costose nel periodo.
- **Registro Attività**: log di controllo per ogni ricerca su un registro anagrafico esterno (ANPR/INAD/App IO/Registro Imprese) — chi ha cercato quale codice fiscale e quando.
- **Guida**: manuale operativo integrato nel portale (regole per canale, segnaposto, costi, dirottamento INAD).
- **Impostazioni** (solo amministratori): server SMTP/PEC, App IO, client PDND, SEND, INAD, ANPR, protocollo, provider di postalizzazione e utenti abilitati all'invio postale, API esterne, SPID/CIE (OIDC), branding e **Motori di Invio** — pannello delle code per canale con pausa/ripresa, job falliti e log per singolo invio. Le modifiche si applicano subito, senza riavvio.

Il **portale cittadini** mostra tutte le comunicazioni ricevute al proprio codice fiscale su qualunque canale, con stato di consegna, allegati scaricabili e avviso di avvenuta ricezione SEND. Accesso con SPID/CIE, anche **per conto di un'impresa** (SPID persona giuridica, attivabile da Impostazioni → SPID / CIE): in quel caso le comunicazioni si cercano per Partita IVA dell'impresa.

## Componenti tecnologici

- **Backend:** NestJS 12 (ESM) + TypeScript (porta 8080) — API REST + worker asincroni BullMQ
- **Frontend Admin:** React 19 + Vite 8 — portale operatori PA (porta 3000)
- **Frontend Cittadino:** React 19 + Vite 8 — portale accesso cittadini, SPID/CIE (porta 3001)
- **pdf-extractor:** microservizio Python (FastAPI + PyMuPDF/pdfplumber) per l'estrazione dati dai PDF
- **Database:** PostgreSQL 17 (TypeORM)
- **Coda:** Redis 7 + BullMQ
- **Test:** Vitest
- **Monitoraggio errori (opzionale):** Sentry/GlitchTip
- **Monorepo:** pnpm workspaces (compilazione/test/controllo qualità interamente dentro Docker — nessuno strumento richiesto sull'host)

## Requisiti

- Docker Engine + Docker Compose v2
- Nessuna altra dipendenza sull'host (Node.js/pnpm non richiesti: tutto il ciclo di sviluppo gira in container)

## Avvio rapido

```bash
git clone https://github.com/Comune-di-Montesilvano/ComunicaPA.git
cd ComunicaPA
cp .env.example .env
docker compose build
docker compose up -d
```

| Servizio | URL |
|----------|-----|
| Backend API (solo sviluppo: in produzione si passa da `/api/` dei frontend) | http://localhost:8080 |
| Portale Admin | http://localhost:3000 |
| Portale Cittadino | http://localhost:3001 |

**Dev locale senza Active Directory/LDAP reale:** imposta `LDAP_HOST=mock` in `.env` per abilitare le credenziali simulate `admin`/`admin` (ruolo admin) e `operator`/`operator` (ruolo operatore), più un simulatore di login cittadino SPID/CIE — **mai in produzione**.

## Configurazione

Il file `.env` contiene **solo** variabili di avvio (porte, credenziali PostgreSQL, secret, LDAP, URL pubblico) — vedi `.env.example` per l'elenco completo con documentazione inline. Tutto il resto (branding dell'ente, server SMTP/PEC, provider App IO/SEND/Postalizzazione, OIDC SPID/CIE, retention allegati) si configura dalla UI admin (menu **Impostazioni**) ed è persistito in database, con i secret cifrati.

In produzione sono obbligatori (il compose si rifiuta di partire senza): `JWT_SECRET`, `DOWNLOAD_LINK_SECRET` — generali con `openssl rand -hex 32`.

## Sviluppo

Tutto il ciclo di sviluppo avviene dentro Docker.

```bash
# Avvia stack di sviluppo con ricarica automatica (richiede COMPOSE_FILE in .env, vedi .env.example)
docker compose up -d

# Log in tempo reale
docker compose logs -f backend

# Ricompila dopo una modifica a package.json o Dockerfile
docker compose up -d --build backend

# Test backend (worker limitati a 2 in vitest.config.ts, non serve un flag)
docker compose exec backend node_modules/.bin/vitest run

# Controllo dei tipi (backend, spec di test inclusi, e frontend)
docker compose exec backend node_modules/.bin/tsc --noEmit
docker compose exec backend node_modules/.bin/tsc -p tsconfig.spec.json --noEmit
docker compose exec frontend-admin node_modules/.bin/tsc -p tsconfig.app.json --noEmit
docker compose exec frontend-citizen node_modules/.bin/tsc -p tsconfig.app.json --noEmit

# Ripristino completo (inclusi i volumi del database)
docker compose down -v
```

Ricarica automatica attiva: le modifiche ai file sorgente in `apps/*/src/` sono riflesse nei container tramite bind mount (il watch di NestJS a volte non le rileva su Windows — vedi `CLAUDE.md`).

Per il contesto architetturale (gotcha, pattern interni, migration, CI/CD) vedi **[`CLAUDE.md`](CLAUDE.md)** e le note per argomento in **[`docs/claude/`](docs/claude/)** (SEND, Postalizzazione/GlobalCom, App IO, ANPR/INAD, protocollo, firma PAdES, arricchimento...) — pensati sia per Claude Code sia come riferimento tecnico per chi contribuisce.

## Architettura

```
apps/
├── backend/          # API REST + worker asincroni BullMQ (Strategy Pattern per canale)
├── frontend-admin/   # Portale operatori PA — wizard invio manuale/massivo, verifiche anagrafiche, impostazioni
└── frontend-citizen/ # Portale cittadini — login SPID/CIE (anche per conto di impresa), notifiche ricevute
packages/
└── shared-types/     # Interfacce TypeScript condivise (@comunicapa/shared-types)
services/
└── pdf-extractor/    # Microservizio Python (FastAPI) per estrazione dati da PDF/allegati
```

**Flusso:** caricamento CSV → elaborazione a flusso (nessun caricamento in memoria) → coda BullMQ (Redis) → worker asincroni → Strategy Pattern per canale (PEC/Email/App IO/SEND/Postal), con co-consegna opzionale su App IO in parallelo al canale primario.

**Autenticazione:** LDAP/Active Directory per operatori PA (ruoli admin/operatore); OIDC (SPID/CIE, Authorization Code + PKCE) per cittadini e rappresentanti di impresa.

**Integrazioni esterne:** PDND (voucher per ANPR/INAD), SEND/PN, App IO, GlobalCom (postalizzazione) + tracking Poste Italiane, Registro Imprese, Protocollo Informatico TINN, trust list AgID per la verifica firme.

## API esterna — caricamento puntuale

Oltre alla procedura guidata admin (invii massivi da CSV), un sistema PA esterno può lanciare **una notifica puntuale per chiamata** (qualunque canale: PEC/Email/App IO/SEND/Postalizzazione) via API REST autenticata con chiave API, senza passare dal portale operatore:

- `GET /external/v2/capabilities` — canali attivi e **tutti i valori ammessi** sull'istanza (tassonomie SEND, servizi e contratti di postalizzazione, mittenti EMAIL/PEC, servizi App IO, opzioni Agol), con i default
- `POST /external/v2/domicilio/cerca` — domicilio digitale del destinatario: codice fiscale (ANPR/INAD/App IO) o partita IVA (Registro Imprese)
- `POST /external/v2/attachments/upload/{init,chunk,complete}` — caricamento allegato a blocchi (obbligatorio per SEND/Postalizzazione)
- `POST /external/v2/notifications` — crea e lancia la notifica per una persona fisica o un'impresa, con indirizzo, pagamento pagoPA e opzioni del canale tipizzati; header `Idempotency-Key` obbligatorio (un retry non genera un secondo invio)
- `GET /external/v2/notifications/{notificationId}` — stato, esito legale (IUN e data di perfezionamento SEND, consegna della raccomandata), eventuale dirottamento a PEC ed elenco eventi

Come per gli invii da backoffice, il destinatario viene verificato su INAD/Registro Imprese prima dell'invio e, se ha un domicilio digitale, la notifica è dirottata su PEC in automatico.

Tutte le risposte sono **sempre HTTP 200** (esito nel campo `success` del body — un proxy inverso di produzione sostituisce altrimenti il body delle risposte non-2xx con una pagina HTML). Gestione dei client (creazione/revoca chiave API) dalla UI admin, menu **Impostazioni → API Esterne**.

I percorsi sopra sono quelli interni al backend (`apps/backend/src/external-api/`). Nel compose di produzione il backend non pubblica porte sull'host: un chiamante esterno li raggiunge tramite un frontend, col prefisso `/api/` che nginx rimuove prima di inoltrare (`https://<origine>/api/external/v2/...`, vedi `apps/backend/openapi/external-api-v2.yaml`, `servers: /api/external/v2`).

Specifica completa: [`apps/backend/openapi/external-api-v2.yaml`](apps/backend/openapi/external-api-v2.yaml).

## Riuso da parte di altre PA

ComunicaPA è distribuito secondo le linee guida AgID per il riuso del software nella Pubblica Amministrazione (art. 69 CAD) e descritto tramite [`publiccode.yml`](publiccode.yml), validato automaticamente a ogni modifica (vedi badge in cima a questo file).

Per adottarlo in un altro ente:

1. **Fork o clone** di questo repository — nessuna dipendenza dall'infrastruttura del Comune di Montesilvano, tutto lo stack (incluso il database) gira in Docker autoconsistente.
2. **Configurazione di avvio** via `.env` (porte, secret, LDAP/AD dell'ente) — vedi [Configurazione](#configurazione).
3. **Branding e integrazioni specifiche dell'ente** (logo, provider SMTP/PEC, App IO, SEND, Postalizzazione, OIDC SPID/CIE) si configurano interamente dalla UI admin dopo il primo avvio, senza modificare codice.
4. **Immagini Docker pronte** pubblicate su `ghcr.io/comune-di-montesilvano/comunicapa-*` a ogni release (`docker-compose.yml` in produzione le usa direttamente, senza compilazione locale).

Per domande su un'adozione o per segnalare che il software è in uso presso un altro ente (campo `usedBy` di `publiccode.yml`), contattare l'ente titolare: **supporto@comune.montesilvano.pe.it**.

## Contribuire

Issue e pull request sono benvenute: regole complete, policy sui test e stile in [CONTRIBUTING.md](CONTRIBUTING.md). Prima di aprire una PR:

1. Verifica che la suite test passi (`docker compose exec backend node_modules/.bin/vitest run`)
2. Verifica il controllo dei tipi di backend (spec inclusi) e frontend — la CI esegue anche lint e build completa
3. Leggi `CLAUDE.md` e il file pertinente in `docs/claude/` per i pattern e i gotcha del progetto (evita di reintrodurre bug già risolti)

## Licenza

Distribuito sotto [European Union Public Licence v1.2 (EUPL-1.2)](LICENSE).

In conformità con le linee guida AgID per il riuso del software nella Pubblica Amministrazione (art. 69 CAD).
