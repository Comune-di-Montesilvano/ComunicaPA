# Reinvio campagna con dati aggiornati (ANPR / Registro Imprese) — Design

Data: 2026-12-16

## Intento

In una campagna (caso reale: Postale AR, 247 "Non consegnato" su 1048) l'operatore
deve poter rinotificare un sottoinsieme di destinatari — tipicamente i non
consegnati — con una **nuova campagna** (oggi SEND, ma nessun canale escluso a
priori), con gli **stessi documenti** ma con **indirizzi/PEC aggiornati** da ANPR
(persone fisiche) e Registro Imprese (imprese).

Il perché: oggi l'unica strada è riesportare a mano, riverificare gli indirizzi
fuori dal sistema e ricaricare CSV + ZIP allegati in una campagna nuova. Lento e
soggetto a errori (allegato sbagliato, OCR/pagamenti persi).

## Flusso utente

1. Vista dettaglio campagna → "Destinatari Caricati": l'operatore applica i
   filtri esistenti (stato notifica, stato documento, recapito Poste, tipo invio,
   download, canale download, ricerca testo).
2. Nuovo bottone **"Reinvia filtrati (N)"** nella riga dei bottoni filtro
   (accanto a "Controllati su Poste"). Conferma con il numero di destinatari.
3. Parte un **job di verifica reinvio** asincrono: per ogni destinatario
   interroga ANPR (persona) o Registro Imprese (impresa). Avanzamento visibile.
4. A job concluso: maschera **"Esito verifica reinvio"** — per ogni riga vecchio
   vs nuovo indirizzo/PEC, esito, scelta dell'operatore. Nome nuova campagna
   precompilato `"<nome vecchio> (Reinvio)"`, modificabile.
5. **"Crea bozza"** → nasce una campagna bozza normale (stesso meccanismo di
   "Crea bozza campagna" dell'arricchimento), wizard aperto allo **Step 1
   "Dettagli & Canale"** con canale predefinito **SEND**, cambiabile. Da lì
   l'operatore sceglie canale, configurazione, valore legale ecc. come per
   qualunque campagna; il CSV è già precaricato per lo Step 2. La campagna
   nuova è indipendente dalla vecchia.

## Obiettivi

- Selezione destinatari = **esattamente** il risultato dei filtri a schermo.
- Verifica indirizzi **prima** della bozza: la bozza nasce con i dati freschi.
- Decisione per riga dell'operatore (con default proposti e azioni massive).
- Tutti i dati del destinatario portati nella nuova campagna: `extraData`
  completo (pagamenti PagoPA/rate, OCR/id esterno, numero provvedimento,
  colonne etichetta allegati, …), CF, nominativo, email, PEC.
- Allegati **copiati** nella cartella della nuova campagna (ogni campagna segue
  il suo destino: retention, cancellazione, correzioni indipendenti).

## Non-obiettivi

- Nessun lancio automatico: la bozza passa sempre dal wizard (regola "creazione
  campagne — un solo percorso").
- Nessuna modifica della campagna d'origine (nessuno stato/flag sui destinatari
  vecchi, salvo un riferimento informativo — vedi "Collegamento").
- Nessuna verifica INAD/App IO in questo job: ci pensa il percorso normale del
  wizard/lancio (routing INAD per canale, SEND fa la sua ricerca domicilio).
- Nessun uso di ANPR massivo C030/C007: non restituisce l'indirizzo.

## Anti-obiettivi

- Destinatario rinotificato con **allegato di un altro** o senza allegato
  obbligatorio.
- Perdita silenziosa di dati di pagamento/OCR nel passaggio.
- Indirizzo "aggiornato" applicato senza che l'operatore lo veda.
- Job che resta in stato intermedio per sempre (stato terminale sempre scritto,
  come gli altri job del repo).

## Approcci considerati

- **A. Job "Reinvio" dedicato (scelto).** Coda BullMQ propria, entità job +
  righe, maschera di revisione, creazione bozza riusando il pattern di
  `enrichment/convert-campaign.processor.ts`. Modello dati pensato per decisioni
  per riga; costo: entità/migration/vista nuove.
- **B. Estendere Verifica Domicili.** Riusa avanzamento/retention, ma il modulo è
  orientato a liste CF con CSV in uscita, senza decisioni per riga né copia
  allegati; inoltre non fa residenza (usa solo massivi ANPR). Ibrido confuso.
- **C. Scansione sincrona in richiesta HTTP.** Scartata: centinaia di chiamate
  C002 sforano il timeout del reverse proxy.

L'utente ha scelto A.

## Design

### Selezione destinatari

- Endpoint `POST admin/campaigns/:id/resend-scan` con body = **stessi parametri
  filtro** di `GET :id/stats/recipients` (`search`, `status`, `deliveryStatus`,
  `tags`, `hasDownload`, `postalDeliveryStatus`, `downloadChannels`).
- Il backend risolve i filtri **con la stessa logica** di `getRecipientStats`
  (estrarre il builder della where in una funzione condivisa, mai duplicarlo:
  conteggio a schermo e insieme scansionato devono coincidere) e salva lo
  snapshot degli `recipient_id` sul job. Il numero salvato viene confrontato con
  quello mostrato in conferma; se diverso, la risposta lo segnala (i dati si sono
  mossi nel frattempo) — informativo, non bloccante.
- Limite massimo destinatari per job: impostazione (default 5000), oltre → 400.

### Job di verifica

- Coda BullMQ dedicata `RESEND_SCAN_QUEUE`, concurrency 1 a livello di coda,
  jobId = id del job (pattern `jobId` del repo, vedi `docs/claude/bullmq-jobs.md`).
- Per ogni destinatario dello snapshot:
  - **Impresa** se `isPartitaIva(codiceFiscale)` (11 cifre, `tax-id.util.ts`) →
    `RegistroImpreseService.dettaglioImpresa()`. Esito: indirizzo sede, PEC
    (già filtrata da `dettaglioImpresa`: `pec` undefined se non più
    utilizzabile), stato impresa (cessata/cancellata).
  - **Persona** altrimenti → `AnprService.getResidenza()` (C002). Esito:
    residenza (italiana o località estera), eventuale domicilio digitale da
    `infoSoggettoEnte`.
  - **Esistenza in vita — solo C002, niente C019** (decisione dell'utente):
    C002 restituisce in `infoSoggettoEnte` la voce
    `{chiave:"Verifica esistenza in vita", id:"1003", valore:"S"|"N"}`
    (verificato dal vivo il 2026-12-16 su stack locale con chiavi PDND reali;
    lettura come in `DomicilioService.cercaDomicilio`: chiave che contiene
    "vita", `valore === 'N'` → deceduto). La data decesso (solo C019) non serve
    a questo scopo: C019 non si chiama. Se la selezione contiene persone e
    C002 non è configurato (`anpr.c002.purposeId` vuoto), l'avvio del job è
    **rifiutato** con messaggio chiaro (decisione di design: senza ANPR un
    deceduto finirebbe rinotificato con default "usa vecchio"); selezione di
    sole imprese non richiede ANPR. Voce vita assente nella risposta → nessun
    segnale di decesso, riga classificata sull'indirizzo.
  - Registro Imprese non configurato → righe impresa `not_checked` con motivo,
    job prosegue (ANPR non configurato invece blocca l'avvio, vedi sopra).
  - Errore transitorio → retry con backoff (max 3); poi riga `error` con
    messaggio. Mai fermare l'intero job per una riga.
- Concorrenza delle chiamate esterne bassa (1–2 in parallelo, configurabile):
  limiti di frequenza C002 non documentati. `motivoRichiesta`/tracking C002:
  riferimento alla campagna d'origine (per tracciabilità della consultazione) —
  oggi `getResidenza()` ha il motivo fisso `'comunicapa-cerca-domicilio'`:
  aggiungere un parametro opzionale (default invariato per i chiamanti attuali).
- Checkpoint per riga su DB (ogni riga scritta appena verificata): un riavvio
  del backend riprende dalle righe non ancora verificate. Job senza progressi
  oltre soglia → `failed` con messaggio (stesso schema stallo di Verifica
  Domicili).
- Annullabile dall'operatore (righe già verificate restano consultabili).

### Classificazione esito per riga

Confronto indirizzo vecchio (colonne mappate da `physicalAddressConfig` della
campagna d'origine; se assente, nessun vecchio indirizzo) con quello nuovo,
**normalizzato** (maiuscole, spazi, abbreviazioni comuni via/viale/piazza,
CAP, comune).

L'esito si calcola **sull'indirizzo fisico** (canale predefinito SEND, e
Postale usano quello). La PEC trovata (impresa da Registro, persona da
domicilio digitale ANPR) **non** entra nel calcolo dell'esito: una campagna
d'origine non PEC non ha PEC salvata con cui confrontarla (il wizard la scarta
per canali diversi da PEC), e SEND fa la propria ricerca domicilio. La PEC
trovata si mostra in una colonna a parte e si scrive sempre nel CSV (vedi
Creazione bozza), utile se l'operatore sceglie PEC come canale.

| Esito | Significato |
|---|---|
| `changed` | Indirizzo fisico diverso dal vecchio (o vecchio assente e nuovo trovato) |
| `same` | Stesso indirizzo |
| `not_found` | ANPR/Registro non trovano il soggetto |
| `deceased` | Persona deceduta (C002, esistenza in vita = N) |
| `ceased` | Impresa cessata/cancellata |
| `missing_document` | Allegato/i della riga non più presenti su disco (retention) |
| `not_checked` | Servizio non configurato |
| `error` | Errore dopo i retry |

`missing_document` si calcola all'avvio del job (verifica esistenza file
allegati della riga nella cartella uploads d'origine) ed è **bloccante**: riga
non includibile.

### Maschera "Esito verifica reinvio"

- Raggiungibile dal dettaglio campagna d'origine (avviso/link "Verifica reinvio
  in corso / completata") e da una lista job per campagna.
- Riepilogo per esito (contatori) con filtro per esito.
- Tabella: nominativo, CF/P.IVA, vecchio indirizzo, nuovo indirizzo, PEC
  trovata, esito (badge), scelta. Nessuna scelta di canale qui: il canale si
  sceglie nel wizard.
- Scelta per riga: **usa nuovo** / **usa vecchio** / **escludi**. Azioni massive
  per esito ("tutti i *non trovati* → escludi").
- Default proposti (decisione di design, l'operatore li cambia):
  `changed` → usa nuovo; `same`/`not_found`/`not_checked`/`error` → usa vecchio;
  `deceased`/`ceased` → escludi; `missing_document` → escluso, non modificabile.
- Le scelte si salvano sul server (riga per riga), così la maschera si può
  chiudere e riprendere.
- Campo nome nuova campagna, default `"<nome vecchio> (Reinvio)"`.
- Bottone **"Crea bozza (N inclusi)"**.

### Creazione bozza

- Riusa il pattern di `convert-campaign.processor.ts`: nuova `Campaign` in stato
  bozza con `channelType: 'SEND'` (predefinito richiesto dal DTO di creazione;
  l'operatore lo cambia allo Step 1), `channelConfig` con `wizCsvFilename`,
  `wizCsvHasHeaders: true`, `wizStep: 1`; CSV `draft_recipients.csv` nella
  cartella uploads della nuova campagna; copia degli allegati con
  `fs.copyFileSync` (I/O OS, mai buffer enormi in RAM; `basename()` sui nomi
  file).
- **CSV**: una riga per destinatario incluso, colonne con **nomi standard**
  `codice_fiscale`, `full_name`, `email`, `pec` + **tutte** le chiavi
  `extraData` della campagna d'origine (unione delle chiavi; `extraData` non
  contiene già le colonne originali CF/nome/email/PEC, che il wizard scarta).
  Con scelta "usa nuovo": i valori indirizzo sovrascrivono le colonne mappate
  da `physicalAddressConfig` d'origine. PEC trovata → colonna `pec` (sempre,
  qualunque scelta indirizzo tranne "escludi"). Se l'origine non ha
  `physicalAddressConfig` (es. campagna PEC), si aggiungono colonne standard
  `indirizzo`, `cap`, `comune`, `provincia`, `nazione` (+ `presso` se
  presente).
- Precompilazione wizard: si copiano dalla `channelConfig` d'origine **solo**
  mappatura allegati e `physicalAddressConfig` (colonne `extraData`, nomi
  invariati); la mappatura colonne base (`csvMapping`) **va riscritta** sui
  nomi standard sopra — copiarla verbatim punterebbe a intestazioni originali
  che il nuovo CSV non ha (nome eventualmente spezzato su `full_name`/
  `full_name_2`). Template, oggetto/corpo e impostazioni specifiche di canale
  (tipo servizio postale, AR, config SEND/PagoPA…) **non** si copiano: la bozza
  non ha un canale fisso, l'operatore configura tutto nel wizard.
- **Allegato sparito tra scansione e creazione bozza** (retention nel
  frattempo) — decisione di design: la riga viene scartata, compare nel
  riepilogo della conversione ("N righe escluse: documento non più
  disponibile"), il resto della bozza procede.
- Si possono creare più bozze dallo stesso job (come l'arricchimento): ogni
  click una bozza nuova e indipendente.
- Creazione su coda (o stessa coda del job) se gli allegati sono tanti: la
  copia di migliaia di PDF non sta in una richiesta HTTP. Stato conversione
  sul job (`idle/processing/done/failed`) con terminale sempre scritto e via
  d'uscita in UI per uno stato bloccato (il gap noto dell'arricchimento non va
  replicato).

### Collegamento tra campagne

- Il job salva `sourceCampaignId` e gli id delle bozze create.
- La nuova campagna salva in `channelConfig` (o colonna dedicata, scelta del
  builder) `resendOfCampaignId`: dettaglio campagna mostra "Reinvio di
  <campagna>" con link, e la campagna d'origine "Reinvii: …".

### Modello dati (migration → bump minor)

- `resend_scan_jobs`: id, source_campaign_id, created_by, status
  (`pending/processing/done/failed/cancelled`), filter (jsonb, parametri usati),
  total, done, counts per esito (o calcolati), new_campaign_name,
  conversion_status, created_campaign_ids (jsonb), error_message, timestamps.
- `resend_scan_items`: id, job_id, recipient_id, subject_kind (`PF`/`PG`),
  old_address (jsonb), new_address (jsonb), new_pec, outcome, outcome_detail,
  decision (`new/old/exclude`), checked_at. Indice su `(job_id, outcome)`.
- `@Index` con stesso nome nell'entity per ogni indice della migration (regola
  repo). Snapshot raw ANPR/Registro **non** salvato (dati personali oltre il
  necessario): solo i campi usati.

### Sicurezza e permessi

- Avvio job e lettura esiti: chi può vedere la campagna d'origine
  (`canViewCampaign`) **e** leggerne gli allegati (`canReadCampaignAttachments`),
  perché la bozza ne riceve copia. L'avvio (`admin/campaigns/:id/resend-scan`)
  passa dal `CampaignAccessInterceptor` (solo `canViewCampaign`) più un
  controllo esplicito `canReadCampaignAttachments`; le route per id job
  (stato, esiti, decisioni, crea bozza) **non** sono coperte
  dall'interceptor: caricano la campagna d'origine del job e applicano
  entrambi i controlli (risposta 404 uniforme se non autorizzato).
- Il job e la nuova bozza appartengono all'operatore che l'ha avviato
  (ownership campagne come da `docs/claude/campaigns-wizard.md`).
- Audit log: avvio job, creazione bozza (campagna d'origine, n. destinatari,
  operatore).

### Retention

- Job e righe ripuliti dopo N giorni (impostazione, default 30), stesso schema
  di `EnrichmentRetentionService`. Le bozze create seguono la retention delle
  campagne.

### Frontend

- Bottone in vista dettaglio campagna, riga bottoni filtri (spazio a destra di
  "Controllati su Poste"), visibile se l'operatore ha i permessi; disabilitato
  con 0 risultati.
- Avanzamento: polling dello stato job (pattern "polling stato server" di
  `docs/claude/frontend-ui.md`).
- Maschera esito come nuova vista admin (o pannello), tabella paginata lato
  server.
- **Guida operatori** (`apps/frontend-admin/public/guida/guida.md`) aggiornata
  nella stessa PR con data in testa: nuova sezione in "Operazioni frequenti"
  ("Reinviare i non consegnati con indirizzi aggiornati") + voci in "Problemi
  frequenti" (servizio ANPR non configurato, documento mancante). Ancora per la
  nuova vista in `GUIDA_PER_VISTA`.

### Test

- Unit: classificazione esito (normalizzazione indirizzo, PF/PG), default
  decisioni, costruzione CSV (unione chiavi extraData, sovrascrittura colonne
  indirizzo, colonne standard se manca `physicalAddressConfig`).
- Parità filtri: insieme scansionato = insieme mostrato da `getRecipientStats`
  per gli stessi parametri (test su Postgres reale, `describe.skipIf`).
- Processor: retry, servizio non configurato, ripresa da checkpoint, stallo.
- Integration migration (`migrations.integration`).
- Date/orari con TZ=UTC e Europe/Rome.

## Lasciato al builder

- Nomi esatti di entità, endpoint, componenti, coda.
- Algoritmo di normalizzazione indirizzo (purché documentato e testato).
- Se la creazione bozza usa la stessa coda del job o una separata.
- Colonna dedicata vs `channelConfig` per `resendOfCampaignId`.
- Layout di dettaglio della maschera, nel rispetto di `docs/claude/frontend-ui.md`.
