# Reinvio campagna con dati aggiornati — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dalla vista destinatari di una campagna, avviare su un insieme filtrato una verifica asincrona ANPR C002 / Registro Imprese, rivedere gli esiti riga per riga e creare una bozza di campagna (canale predefinito SEND) con dati aggiornati e allegati copiati.

**Architecture:** Nuovo modulo backend `apps/backend/src/resend-scan/` con due entità (`resend_scan_jobs`, `resend_scan_items`), coda BullMQ `resend-scan` (un job BullMQ per destinatario, più un job `create-draft` per la conversione), controller `admin/resend-scan/*` più l'avvio sotto `admin/campaigns/:id/resend-scan`. La selezione riusa il filtro di `getRecipientStats`, estratto in un metodo condiviso. La bozza riusa il pattern di `enrichment/convert-campaign.processor.ts` (`draft_recipients.csv` + copia allegati + `wizCsvFilename`), e il frontend la apre con `handleResumeDraft`.

**Tech Stack:** NestJS 12 ESM, TypeORM (Postgres), BullMQ (`@nestjs/bullmq`), Vitest; React 19 (`apps/frontend-admin/src/App.tsx`).

**Spec:** `docs/superpowers/specs/2026-12-16-reinvio-campagna-design.md`

## Global Constraints

- Selezione = esattamente l'insieme mostrato da `GET admin/campaigns/:id/stats/recipients` per gli stessi filtri (`search`, `status`, `deliveryStatus`, `tags`, `hasDownload`, `postalDeliveryStatus`, `downloadChannels`).
- Persone (CF non a 11 cifre, `isPartitaIva` false) → solo `AnprService.getResidenza()` (C002). **Mai C019.** Decesso = voce `infoSoggettoEnte` con chiave che contiene "vita" (case-insensitive) e `valore === 'N'`.
- Imprese (`isPartitaIva` true) → `RegistroImpreseService.dettaglioImpresa()`; la `pec` restituita è già filtrata.
- Persone in selezione e `anpr.c002.purposeId` vuoto → avvio rifiutato con 400 e messaggio `"Verifica ANPR C002 non configurata: impossibile verificare le persone fisiche (Impostazioni → ANPR)."`.
- Registro non configurato o errore di configurazione → righe impresa `not_checked`, il job prosegue.
- Esiti: `changed | same | not_found | deceased | ceased | missing_document | not_checked | error`. Decisioni: `new | old | exclude`.
- Default decisione: `changed`→`new`; `same`/`not_found`/`not_checked`/`error`→`old`; `deceased`/`ceased`/`missing_document`→`exclude`. `missing_document` non è modificabile.
- L'esito si calcola solo sull'indirizzo fisico; la PEC trovata non lo influenza.
- Nome bozza predefinito: `` `${source.name} (Reinvio)` ``, modificabile.
- Bozza creata con `channelType: 'SEND'`, `channelConfig.wizStep: 1`, `wizCsvFilename: 'reinvio.csv'`, `wizCsvHasHeaders: true`, `resendOfCampaignId: <origine>`.
- CSV della bozza: colonne `codice_fiscale,full_name,email,pec` + unione ordinata delle chiavi `extraData` delle righe incluse. Se l'origine non ha `physicalAddressConfig.addressColumn`, si aggiungono `indirizzo,cap,comune,provincia,nazione`.
- Dalla `channelConfig` d'origine si copiano solo `attachments`, `physicalAddressConfig`, `paymentConfig`. `csvMapping` va riscritto come `{ codice_fiscale: 'codice_fiscale', full_name: 'full_name', email: 'email', pec: 'pec' }`. Niente template, oggetto/corpo o impostazioni postali.
- Impostazioni nuove: `resendScan.maxRecipients` (number, default 5000), `resendScan.retentionDays` (number, default 30).
- Limiti di frequenza delle chiamate esterne: processor `concurrency: 1`, `limiter: { max: 2, duration: 1000 }`, `attempts: 3`, backoff esponenziale 5000 ms.
- jobId BullMQ: `${scanJobId}__${recipientId}` e `${scanJobId}__draft__${n}`, mai `:` (bullmq rifiuta i jobId custom con `:`).
- Migration nuova → al rilascio bump **minor**. Ogni indice della migration ha `@Index('<stesso nome>')` nell'entity.
- Nessun dato raw ANPR/Registro salvato: solo i campi indirizzo, PEC ed esito.
- Test con date: TZ=UTC e TZ=Europe/Rome. Nessun dato reale (CF, nomi, indirizzi) nelle fixture: usare `RSSMRA80A01H501U`, `ROSSI MARIO`, `ACME SRL`, `01234567890`.
- Ogni modifica visibile all'operatore aggiorna `apps/frontend-admin/public/guida/guida.md` (data in testa) nella stessa PR.

## Review Focus

1. **Filtri che cambiano tra conferma e avvio**: il numero salvato è diverso da quello mostrato. La risposta riporta `{ total, expectedTotal }` e la UI avvisa senza bloccare. Test in Task 5.
2. **Destinatario con più allegati, uno solo scaduto**: la riga deve diventare `missing_document`, non includibile. Test in Task 5 (precheck) e Task 7 (ricontrollo alla conversione).
3. **Nome file allegato con componenti di path** in `extraData` (`../../etc/passwd`): non viene mai copiato. Si usa `resolveCustomAttachmentFilename`, che li scarta, e la riga diventa `missing_document`. Test in Task 7.
4. **Residenza ANPR estera** (`localitaEstera`): il nuovo indirizzo ha `country` = stato estero e l'esito non è `not_found`. Test in Task 2.
5. **Riavvio del backend a metà job**: i job per riga restano in Redis e ripartono. Un job già contato non deve incrementare `done` due volte, quindi si incrementa solo se `checked_at` era NULL (UPDATE condizionale). Test in Task 5.

---

### Task 1: Filtro destinatari condiviso

**Files:**
- Modify: `apps/backend/src/campaigns/campaigns.service.ts:3145-3329` (estrarre le righe 3171–3329)
- Test: `apps/backend/src/campaigns/recipient-filter.parity.spec.ts` (nuovo, Postgres reale)

**Interfaces:**
- Produces:
  ```ts
  export interface RecipientListFilters {
    search?: string; status?: string; deliveryStatus?: string; tags?: string[];
    hasDownload?: string; postalDeliveryStatus?: string; downloadChannels?: string;
  }
  // CampaignsService
  private applyRecipientFilters(qb: SelectQueryBuilder<Recipient>, campaign: Campaign, f: RecipientListFilters): void
  async findRecipientIdsByFilter(campaignId: string, f: RecipientListFilters): Promise<string[]>  // NotFoundException se la campagna manca
  ```

- [ ] **Step 1: Scrivi il test di parità** `describe.skipIf(!process.env.DATABASE_URL)`, fixture in transazione con rollback (modello `legal-attention.parity.spec.ts`): una campagna POSTAL con 4 destinatari e tentativi con `postal_status`/`postal_delivery_status` diversi. Per i filtri `{}`, `{ status: 'failed' }`, `{ postalDeliveryStatus: '<valore usato in fixture>' }`, `{ search: 'ROSSI' }` asserisci `new Set(await svc.findRecipientIdsByFilter(id, f))` uguale agli id di `(await svc.getRecipientStats(id, 1, 1000, f.search, f.status, …)).items`.
- [ ] **Step 2: Esegui e verifica che fallisca**: `docker compose exec backend node_modules/.bin/vitest run recipient-filter.parity` → FAIL, `findRecipientIdsByFilter is not a function`.
- [ ] **Step 3: Estrai `applyRecipientFilters`** spostando il corpo delle righe 3171–3329 senza modificarlo. `getRecipientStats` lo chiama. `findRecipientIdsByFilter` costruisce `recipientRepo.createQueryBuilder('r').select('r.id').where('r.campaignId = :campaignId')`, applica i filtri e restituisce `getRawMany()` mappato agli id, senza paginazione.
- [ ] **Step 4: Esegui il test di parità e le suite campagne**: `vitest run recipient-filter.parity campaigns.service` → PASS, con un failure set identico alla baseline.
- [ ] **Step 5: Commit** `refactor(campaigns): filtro destinatari condiviso per selezione reinvio`.

### Task 2: Conversione e confronto indirizzi (puro)

**Files:**
- Create: `apps/backend/src/resend-scan/resend-address.util.ts`
- Test: `apps/backend/src/resend-scan/resend-address.util.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ResendAddress { address: string; zip: string; municipality: string; province: string; country: string; presso?: string }
  export function addressFromAnpr(res: AnprResidenza[] | undefined): ResendAddress | null
  export function addressFromRegistro(ind: RegistroImpreseIndirizzo | undefined): ResendAddress | null
  export function addressFromRecipient(extraData: Record<string, unknown>, cfg: PhysicalAddressConfig | undefined): ResendAddress | null
  export function sameAddress(a: ResendAddress, b: ResendAddress): boolean
  ```

- [ ] **Step 1: Scrivi i test**
  - `addressFromAnpr` italiano: `{indirizzo:{cap:'65015',comune:{nomeComune:'MONTESILVANO',siglaProvinciaIstat:'PE'},toponimo:{specie:'VIA',denominazioneToponimo:'ROMA'},numeroCivico:{numero:'10',lettera:'B'}}}` → `{address:'VIA ROMA 10/B', zip:'65015', municipality:'MONTESILVANO', province:'PE', country:''}`.
  - Estero: `localitaEstera.indirizzoEstero` con `{cap:'1000', localita:{descrizioneLocalita:'BRUXELLES', descrizioneStato:'BELGIO'}, toponimo:{denominazione:'RUE X', numeroCivico:'5'}}` → `{address:'RUE X 5', zip:'1000', municipality:'BRUXELLES', province:'', country:'BELGIO'}`.
  - `presso` presente → campo `presso` valorizzato.
  - Array vuoto → `null`. Con più voci si usa quella con `tipoIndirizzo === '1'` se presente, altrimenti la prima.
  - `addressFromRegistro({toponimo:'VIA', via:'ROMA', nCivico:'10', cap:'65015', comune:'MONTESILVANO', provincia:'PE'})` → `address:'VIA ROMA 10'`.
  - `addressFromRecipient` legge le colonne di `cfg` (`addressColumn` …); `cfg` assente o `addressColumn` vuota → `null`.
  - `sameAddress` vero per `'V. ROMA, 10'`/`'VIA ROMA 10'`, `'P.ZZA'`/`'PIAZZA'`, `'V.LE'`/`'VIALE'`, maiuscole/spazi/virgole diversi e CAP uguale. Falso se cambia comune o CAP, oppure se cambia civico (`'VIA ROMA 10'` vs `'VIA ROMA 12'`).
- [ ] **Step 2: Esegui** `vitest run resend-address` → FAIL (modulo inesistente).
- [ ] **Step 3: Implementa.** Normalizzazione per `sameAddress`: maiuscole, rimozione di punteggiatura (`.,;/-` → spazio), spazi compressi, mappa abbreviazioni sul primo token dopo la normalizzazione (`V`→`VIA`, `VLE`→`VIALE`, `PZA`/`PZZA`→`PIAZZA`, `CSO`→`CORSO`, `LGO`→`LARGO`, `LOC`→`LOCALITA`; le forme puntate `V.LE`/`P.ZZA`/`C.SO` vanno unite prima di spezzare in token, rimuovendo i punti interni senza spazio), confronto di `address`+`zip`+`municipality` normalizzati (provincia e paese esclusi: dato spesso assente nel vecchio tracciato).
- [ ] **Step 4: Esegui** → PASS.
- [ ] **Step 5: Commit** `feat(resend-scan): conversione e confronto indirizzi ANPR/Registro`.

### Task 3: Classificazione esito e decisione predefinita (puro)

**Files:**
- Create: `apps/backend/src/resend-scan/resend-outcome.util.ts`
- Test: `apps/backend/src/resend-scan/resend-outcome.util.spec.ts`

**Interfaces:**
- Consumes: `ResendAddress`, `sameAddress` (Task 2).
- Produces:
  ```ts
  export type ResendOutcome = 'changed'|'same'|'not_found'|'deceased'|'ceased'|'missing_document'|'not_checked'|'error';
  export type ResendDecision = 'new'|'old'|'exclude';
  export function isDeceasedFromInfo(info: AnprInfoSoggettoEnte[] | undefined): boolean
  export function classifyOutcome(i: { found: boolean; deceased?: boolean; ceased?: boolean; oldAddress: ResendAddress | null; newAddress: ResendAddress | null }): ResendOutcome
  export function defaultDecision(o: ResendOutcome): ResendDecision
  export function isDecisionAllowed(o: ResendOutcome, d: ResendDecision): boolean  // missing_document → solo 'exclude'; 'new' ammesso solo se c'è un newAddress (passato dal chiamante come outcome ≠ not_found/error/not_checked)
  ```

- [ ] **Step 1: Scrivi i test**
  - `isDeceasedFromInfo([{chiave:'Verifica esistenza in vita',valore:'N'}])` → true; con `'S'` → false; `undefined` → false.
  - Precedenze: `!found` → `not_found`; `deceased` → `deceased` (anche se l'indirizzo è cambiato); `ceased` → `ceased`; `newAddress` null con found → `not_found`; `oldAddress` null + nuovo → `changed`; `sameAddress` → `same`; altrimenti `changed`.
  - `defaultDecision` per ciascuno degli 8 esiti, secondo i Global Constraints.
  - `isDecisionAllowed('missing_document','old')` → false; `('not_found','new')` → false; `('changed','new')` → true.
- [ ] **Step 2: Esegui** → FAIL.
- [ ] **Step 3: Implementa.**
- [ ] **Step 4: Esegui** → PASS.
- [ ] **Step 5: Commit** `feat(resend-scan): classificazione esito e default decisione`.

### Task 4: Entità, migration, impostazioni, parametro motivo C002

**Files:**
- Create: `apps/backend/src/entities/resend-scan-job.entity.ts`, `apps/backend/src/entities/resend-scan-item.entity.ts`, `apps/backend/src/database/migrations/1791700000000-CreateResendScan.ts`
- Modify: `apps/backend/src/database/schema.list.ts` (entità + migration), `apps/backend/src/settings/settings.registry.ts` (2 chiavi), `apps/backend/src/channels/anpr/anpr.service.ts:86` (`getResidenza`)
- Test: `apps/backend/src/channels/anpr/anpr.service.spec.ts` (aggiunta), `vitest run migrations.integration`

**Interfaces:**
- Produces:
  ```ts
  // resend_scan_jobs
  ResendScanJob { id: uuid; sourceCampaignId: uuid (FK campaigns ON DELETE CASCADE); createdBy: string;
    status: 'processing'|'done'|'failed'|'cancelled'; filters: RecipientListFilters (jsonb); total: int; done: int;
    newCampaignName: string; conversionStatus: 'idle'|'processing'|'done'|'failed'; conversionMessage: string|null;
    createdCampaignIds: string[] (jsonb, default []); errorMessage: string|null; createdAt; updatedAt }
    @Index('idx_resend_scan_jobs_source') su sourceCampaignId
  // resend_scan_items
  ResendScanItem { id: uuid; jobId: uuid (FK ON DELETE CASCADE); recipientId: uuid; subjectKind: 'PF'|'PG';
    oldAddress: ResendAddress|null; newAddress: ResendAddress|null; newPec: string|null;
    outcome: ResendOutcome|null (null = da verificare); outcomeDetail: string|null; decision: ResendDecision|null; checkedAt: timestamptz|null }
    @Index('idx_resend_scan_items_job_outcome') su (jobId, outcome); @Index('uq_resend_scan_items_job_recipient', { unique: true }) su (jobId, recipientId)
  // AnprService
  getResidenza(codiceFiscale: string, operatorUsername: string, motivoRichiesta = 'comunicapa-cerca-domicilio'): Promise<AnprResidenzaResult>
  ```
  Colonne enum come `varchar(20)` (niente enum Postgres: valori che possono crescere).

- [ ] **Step 1: Scrivi il test** in `anpr.service.spec.ts`: `getResidenza(cf, 'op', 'reinvio-campagna-<id>')` invia quel valore nel body C002 (stesso campo dove oggi va `'comunicapa-cerca-domicilio'`); senza terzo argomento invia ancora `'comunicapa-cerca-domicilio'`.
- [ ] **Step 2: Esegui** `vitest run anpr.service` → FAIL sul primo caso.
- [ ] **Step 3: Implementa** il parametro, le entità, la migration (up crea tabelle, FK e indici con i nomi sopra; down li elimina), la registrazione in `schema.list.ts` e le chiavi `'resendScan.maxRecipients': { type: 'number', default: 5000 }`, `'resendScan.retentionDays': { type: 'number', default: 30 }`.
- [ ] **Step 4: Esegui** `vitest run anpr.service migrations.integration` (quest'ultimo con DB temporaneo, vedi `docs/claude/database-queue.md`) e `tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(resend-scan): entità, migration e impostazioni`.

### Task 5: Avvio job e processor di verifica

**Files:**
- Create: `apps/backend/src/resend-scan/resend-scan-job.types.ts`, `resend-scan.service.ts`, `resend-scan.processor.ts`, `resend-scan.module.ts`
- Modify: `apps/backend/src/campaigns/campaigns.controller.ts` (endpoint di avvio), `apps/backend/src/app.module.ts` (import modulo)
- Test: `apps/backend/src/resend-scan/resend-scan.service.spec.ts`, `resend-scan.processor.spec.ts`

**Interfaces:**
- Consumes: `findRecipientIdsByFilter` (T1), `addressFromAnpr`/`addressFromRegistro`/`addressFromRecipient` (T2), `classifyOutcome`/`defaultDecision`/`isDeceasedFromInfo` (T3), entità (T4), `resolveAttachmentsConfig` + `resolveCustomAttachmentFilename` + `getUploadsDir`, `canViewCampaign`/`canReadCampaignAttachments`.
- Produces:
  ```ts
  export const RESEND_SCAN_QUEUE = 'resend-scan';
  export const RESEND_CHECK_JOB = 'check'; export const RESEND_DRAFT_JOB = 'create-draft';
  export interface ResendCheckJobData { scanJobId: string; itemId: string }
  export interface ResendDraftJobData { scanJobId: string; name: string; requestedBy: string }
  // ResendScanService
  startScan(campaignId: string, filters: RecipientListFilters, expectedTotal: number | undefined, requester: CampaignRequester): Promise<{ jobId: string; total: number; expectedTotal: number | null }>
  getJob(jobId: string, requester: CampaignRequester): Promise<ResendScanJobView>   // 404 se non autorizzato o inesistente
  listJobsForCampaign(campaignId: string, requester: CampaignRequester): Promise<ResendScanJobView[]>
  cancel(jobId: string, requester: CampaignRequester): Promise<void>
  loadAuthorizedJob(jobId: string, requester: CampaignRequester): Promise<{ job: ResendScanJob; source: Campaign }>  // usato anche da T6/T7
  // ResendScanJobView = { id, sourceCampaignId, sourceCampaignName, status, total, done, counts: Record<ResendOutcome, number>, newCampaignName, conversionStatus, conversionMessage, createdCampaignIds, createdAt }
  ```
- Endpoint: `POST admin/campaigns/:id/resend-scan`, body `RecipientListFilters & { expectedTotal?: number }` (DTO `StartResendScanDto` con class-validator, `tags` come `string[]`), audit `action: 'RESEND_SCAN_START'`, `details: { jobId, total }`.

- [ ] **Step 1: Scrivi i test del service** (repo e queue mockati):
  - requester senza `canReadCampaignAttachments` sull'origine → `NotFoundException` (la campagna passa già l'interceptor, quindi qui è un 404 coerente).
  - selezione vuota → `BadRequestException('Nessun destinatario corrisponde ai filtri.')`.
  - `total > resendScan.maxRecipients` → `BadRequestException` con il numero massimo nel messaggio.
  - selezione con almeno un CF persona e `anpr.c002.purposeId` vuoto → `BadRequestException` con il testo esatto dei Global Constraints; selezione di sole P.IVA → nessun errore.
  - riga con un allegato configurato il cui file manca su disco → item salvato con `outcome:'missing_document'`, `decision:'exclude'`, `checkedAt` valorizzato e nessun job BullMQ accodato per quella riga; `done` iniziale = numero di questi item.
  - righe normali → `queue.addBulk` con `name: RESEND_CHECK_JOB`, `opts.jobId === \`${jobId}__${recipientId}\``, `attempts: 3`, `backoff: { type: 'exponential', delay: 5000 }`.
  - `expectedTotal` diverso da `total` → restituito com'è; uguale o assente → `null`.
  - tutte le righe `missing_document` → job creato direttamente in `status:'done'`.
- [ ] **Step 2: Scrivi i test del processor** (`AnprService`, `RegistroImpreseService`, repo mockati):
  - PF trovato, residenza diversa → item `changed`/`new`, `newAddress` valorizzato, `newPec` dal domicilio digitale ANPR se in `infoSoggettoEnte` (chiave che contiene "domicilio digitale"), altrimenti null.
  - PF con `valore:'N'` → `deceased`/`exclude`.
  - PF `found:false` → `not_found`/`old`.
  - PG con `data.sede.statoImpresa` valorizzato → `ceased`/`exclude`; PG con `pec` → `newPec`.
  - PG e `dettaglioImpresa` che lancia un errore di configurazione (messaggio che contiene "Configurazione") → `not_checked` senza rilancio.
  - errore generico al tentativo `job.attemptsMade + 1 < job.opts.attempts` → rilancia (retry BullMQ); all'ultimo tentativo → item `error` con `outcomeDetail` = messaggio, senza rilancio.
  - incremento `done` con UPDATE condizionale: una seconda esecuzione sullo stesso item già `checkedAt` non incrementa (Review Focus 5); quando `done >= total` → `status:'done'`.
  - job in stato `cancelled` → l'item non viene verificato.
  - `getResidenza` chiamato con motivo `` `reinvio-${sourceCampaignId.slice(0, 8)}` `` (16 caratteri: limite di `motivoRichiesta` non documentato, ANPR ha già rifiutato campi oltre i 30 come `idOperazioneClient`); `getEsistenzaInVita` **mai** chiamato.
- [ ] **Step 3: Esegui** `vitest run resend-scan` → FAIL.
- [ ] **Step 4: Implementa** service, processor (`@Processor(RESEND_SCAN_QUEUE, { concurrency: 1, limiter: { max: 2, duration: 1000 } })`, dispatch per `job.name`; `RESEND_DRAFT_JOB` resta uno stub fino a T7), modulo (`BullModule.registerQueue`, `TypeOrmModule.forFeature`, import `AnprModule`, `RegistroImpreseModule`, `CampaignsModule` o `forwardRef` se serve), endpoint e audit. `cancel` imposta `cancelled` e rimuove i job in attesa come `RegistroImpreseVerifyQueueService.removePendingVerify`. Stallo: in `getJob`, un job `processing` con `updatedAt` più vecchio di 48 h passa a `failed` con `errorMessage: 'Verifica interrotta: nessun progresso da 48 ore.'`.
- [ ] **Step 5: Esegui** `vitest run resend-scan` (TZ=UTC e TZ=Europe/Rome) e `tsc -p tsconfig.spec.json --noEmit` → PASS.
- [ ] **Step 6: Commit** `feat(resend-scan): avvio verifica e processor ANPR/Registro`.

### Task 6: Endpoint di revisione e decisioni

**Files:**
- Create: `apps/backend/src/resend-scan/resend-scan.controller.ts`, `apps/backend/src/resend-scan/dto/*.ts`
- Modify: `resend-scan.service.ts`
- Test: `apps/backend/src/resend-scan/resend-scan.controller.spec.ts`, aggiunte in `resend-scan.service.spec.ts`

**Interfaces:**
- Consumes: `loadAuthorizedJob`, `isDecisionAllowed` (T3).
- Produces (tutte `@Roles('user','admin')`, controller `admin/resend-scan`):
  - `GET jobs/:jobId` → `ResendScanJobView`
  - `GET campaigns/:campaignId/jobs` → `ResendScanJobView[]` (verifica `canViewCampaign` + `canReadCampaignAttachments` sull'origine)
  - `GET jobs/:jobId/items?page&pageSize&outcome` → `{ page, pageSize, total, items: Array<{ id, recipientId, fullName, codiceFiscale, subjectKind, oldAddress, newAddress, newPec, outcome, outcomeDetail, decision }> }` (join su `recipients` per nominativo e CF, ordinamento per nominativo)
  - `PATCH jobs/:jobId/items/:itemId` body `{ decision }` → 400 se `!isDecisionAllowed`
  - `PATCH jobs/:jobId/decisions` body `{ outcome, decision }` → aggiorna tutte le righe di quell'esito dove ammesso; restituisce `{ updated }`
  - `PATCH jobs/:jobId` body `{ newCampaignName }` (1–255 caratteri, trim)
  - `POST jobs/:jobId/cancel`

- [ ] **Step 1: Scrivi i test**: job di un'altra campagna non leggibile → 404 su ogni route; `PATCH` di un item `missing_document` con `'old'` → 400; bulk `{ outcome:'not_found', decision:'exclude' }` → `updated` uguale al numero di righe `not_found`; filtro `outcome` sugli items; `pageSize` > 200 → 400; decisioni rifiutate se job non `done` (`BadRequestException('Verifica non ancora conclusa.')`).
- [ ] **Step 2: Esegui** → FAIL.
- [ ] **Step 3: Implementa.**
- [ ] **Step 4: Esegui** → PASS; esegui anche `campaign-access.routes` (deve restare verde: le nuove route non sono sotto `admin/campaigns/:id`).
- [ ] **Step 5: Commit** `feat(resend-scan): revisione esiti e decisioni per riga`.

### Task 7: Creazione della bozza

**Files:**
- Create: `apps/backend/src/resend-scan/resend-draft-csv.util.ts`, `apps/backend/src/resend-scan/resend-draft.service.ts`
- Modify: `resend-scan.processor.ts` (ramo `RESEND_DRAFT_JOB`), `resend-scan.controller.ts`
- Test: `resend-draft-csv.util.spec.ts`, `resend-draft.service.spec.ts`

**Interfaces:**
- Consumes: entità, `ResendAddress`, `resolveAttachmentsConfig`, `resolveCustomAttachmentFilename`, `getUploadsDir`, `CampaignsService.create`, `buildEnrichedCsv` o un serializzatore CSV esistente con escaping `;`/`"` (verificare quale usa `convert-campaign.processor.ts` e riusarlo).
- Produces:
  ```ts
  export interface ResendDraftInputRow { codiceFiscale: string; fullName: string|null; email: string|null; pec: string|null; newPec: string|null;
    extraData: Record<string, unknown>; decision: 'new'|'old'; newAddress: ResendAddress|null }
  export function buildResendDraftCsv(rows: ResendDraftInputRow[], addressCfg: PhysicalAddressConfig | undefined): { headers: string[]; csv: string }
  export function buildResendDraftChannelConfig(sourceCfg: Record<string, unknown>, sourceCampaignId: string): Record<string, unknown>
  // ResendDraftService
  requestDraft(jobId: string, requester: CampaignRequester): Promise<{ conversionStatus: 'processing' }>   // POST admin/resend-scan/jobs/:jobId/create-draft
  processDraft(data: ResendDraftJobData): Promise<void>   // chiamato dal processor
  resetStuckConversion(jobId: string, requester): Promise<void>  // POST jobs/:jobId/conversion/reset — solo se processing da > 30 min; riporta a 'idle'
  ```

- [ ] **Step 1: Scrivi i test del CSV**:
  - header = `codice_fiscale,full_name,email,pec` + chiavi `extraData` unite e ordinate per prima apparizione (le chiavi di pagamento/OCR come `numero_avviso` ed `external_id` restano invariate).
  - `decision:'new'` con `addressCfg.addressColumn:'via'` → la colonna `via` contiene `newAddress.address`, e lo stesso per zip/comune/provincia/paese; `decision:'old'` → valori originali.
  - `addressCfg` assente e `decision:'new'` → colonne aggiunte `indirizzo,cap,comune,provincia,nazione` valorizzate; per le righe `'old'` vuote.
  - `newPec` presente → colonna `pec` = `newPec`; assente → `pec` originale.
  - `buildResendDraftChannelConfig` copia solo `attachments`, `physicalAddressConfig`, `paymentConfig`; imposta `csvMapping` standard, `wizStep:1`, `wizCsvFilename:'reinvio.csv'`, `wizCsvHasHeaders:true`, `resendOfCampaignId`; **non** contiene `subject`, `body`, `postalServiceType`, `postalReturnReceipt`.
- [ ] **Step 2: Scrivi i test del service** (fs su cartella `mkdtemp` iniettata via `getUploadsDir` mockato):
  - `requestDraft` con 0 righe incluse → 400 `'Nessun destinatario incluso.'`; con conversione già `processing` → 409.
  - `processDraft`: crea la campagna con `channelType:'SEND'`, nome `job.newCampaignName`, `createdBy: requestedBy`; scrive `draft_recipients.csv`; copia ogni allegato delle righe incluse (anche il 2° allegato); riga con allegato sparito o nome file con path (`'../x.pdf'`) → esclusa, e `conversionMessage` = `'1 righe escluse: documento non più disponibile.'`; `createdCampaignIds` aggiunge il nuovo id; `conversionStatus:'done'`. Un'eccezione a metà porta a `conversionStatus:'failed'` con messaggio, mai `processing`.
  - seconda chiamata dopo `done` → nuova bozza indipendente (2 id in `createdCampaignIds`).
  - audit `RESEND_DRAFT_CREATE` con `{ jobId, newCampaignId, count }`.
- [ ] **Step 3: Esegui** → FAIL.
- [ ] **Step 4: Implementa** (copia con `fs.copyFileSync`, un file alla volta).
- [ ] **Step 5: Esegui** → PASS.
- [ ] **Step 6: Verifica manuale nello stack locale**: avvia una verifica su una campagna dev con pochi destinatari (script `fetch` in `apps/backend/src/debug/`, JWT dallo snippet di CLAUDE.md), attendi `done`, crea la bozza, controlla che `draft_recipients.csv` e gli allegati siano nella cartella uploads della nuova campagna. Poi cancella lo script.
- [ ] **Step 7: Commit** `feat(resend-scan): creazione bozza con dati aggiornati e allegati copiati`.

### Task 8: Retention

**Files:**
- Create: `apps/backend/src/resend-scan/resend-scan-retention.service.ts`
- Test: `resend-scan-retention.service.spec.ts`

**Interfaces:**
- Consumes: `resendScan.retentionDays`.
- Produces: `ResendScanRetentionService.cleanup(): Promise<number>` con cron giornaliero (stesso decoratore/orario di `EnrichmentRetentionService`). Elimina i job (gli item vanno in cascade) con `createdAt` più vecchio di N giorni e stato diverso da `processing`.

- [ ] **Step 1: Scrivi il test**: job di 31 giorni `done` eliminato; di 31 giorni `processing` mantenuto; di 29 giorni mantenuto; restituisce il numero di eliminati. Limiti letti prima e dopo per il `Date.now()` (regola #398).
- [ ] **Step 2: Esegui** → FAIL. **Step 3: Implementa.** **Step 4: Esegui** (entrambi i TZ) → PASS.
- [ ] **Step 5: Commit** `feat(resend-scan): retention job di verifica reinvio`.

### Task 9: Frontend — bottone, avanzamento, maschera esito, bozza

**Files:**
- Create: `apps/frontend-admin/src/components/resend-scan/ResendScanView.tsx`, `apps/frontend-admin/src/resend-scan.ts` (logica pura: parametri filtro, etichette esiti), `apps/frontend-admin/tests/resend-scan.spec.ts`
- Modify: `apps/frontend-admin/src/App.tsx` (bottone dopo "Controllati su Poste" ~riga 18903, nuova `view === 'reinvio-esito'`, titolo topbar ~10305, link "Reinvio di …" nel dettaglio), `apps/frontend-admin/src/guida.ts` (`GUIDA_PER_VISTA['reinvio-esito']`), `apps/frontend-admin/public/guida/guida.md`

**Interfaces:**
- Consumes: endpoint di T5–T7; `handleResumeDraft(campaignId)` (App.tsx:8448).
- Produces:
  ```ts
  export function buildResendFilters(s: { search: string; status: string; deliveryStatus: string; postalDeliveryStatus: string; tags: string[]; hasDownload: string; downloadChannels: string }): RecipientListFilters  // omette i campi vuoti, search trim
  export const RESEND_OUTCOME_LABELS: Record<ResendOutcome, string>
  // { changed:'Indirizzo cambiato', same:'Stesso indirizzo', not_found:'Non trovato', deceased:'Deceduto', ceased:'Impresa cessata', missing_document:'Documento mancante', not_checked:'Non verificato', error:'Errore verifica' }
  ```

- [ ] **Step 1: Scrivi i test puri** in `tests/resend-scan.spec.ts`: `buildResendFilters` omette le stringhe vuote e i tag vuoti e fa il trim di search; `RESEND_OUTCOME_LABELS` copre gli 8 esiti.
- [ ] **Step 2: Esegui** con il comando `docker run` per frontend-admin di CLAUDE.md (TZ UTC e Europe/Rome) → FAIL.
- [ ] **Step 3: Implementa**:
  - bottone `Reinvia filtrati ({recipientsPage.total})` con icona `RotateCcw`, `btn-outline-primary`, disabilitato a 0, visibile solo se l'operatore può leggere gli allegati (stessa condizione già usata in vista per gli allegati), `confirm()` con il numero; la `POST` invia `expectedTotal`. Se `expectedTotal` torna diverso da `total`: alert informativo. Poi `setView('reinvio-esito')` con il jobId.
  - nel dettaglio campagna: avviso "Verifica reinvio in corso (done/total) / completata — Apri", letto da `GET admin/resend-scan/campaigns/:id/jobs` (ultimo job).
  - `ResendScanView`: polling di `GET jobs/:id` ogni 3 s finché `processing` (pattern polling di `docs/claude/frontend-ui.md`); contatori per esito cliccabili come filtro; tabella paginata server-side con colonne nominativo, CF/P.IVA, vecchio indirizzo, nuovo indirizzo, PEC trovata, esito (badge), scelta (select `Usa nuovo`/`Usa vecchio`/`Escludi`, con le opzioni non ammesse disabilitate); azioni massive per esito; campo nome (salvato al blur); bottone `Crea bozza ({inclusi})`; polling di `conversionStatus` e, a `done`, `handleResumeDraft(ultimo createdCampaignIds)`. Con `failed` mostra il messaggio; con `processing` da oltre 30 minuti mostra il bottone "Sblocca" (reset).
  - dettaglio della nuova campagna: "Reinvio di <nome>" con link se `channelConfig.resendOfCampaignId`.
  - guida: nuova sezione `### Reinviare i non consegnati con indirizzi aggiornati` in "Operazioni frequenti" (flusso, esiti, default, ANPR obbligatorio per le persone, bozza su SEND modificabile); in "Problemi frequenti" `### Reinvio: «Verifica ANPR C002 non configurata»` e `### Reinvio: righe «Documento mancante»` con Causa/Soluzione/Apri un ticket se; data aggiornata in testa; `GUIDA_PER_VISTA['reinvio-esito'] = 'reinviare-i-non-consegnati-con-indirizzi-aggiornati'`.
- [ ] **Step 4: Esegui** i test puri → PASS; `tsc -p tsconfig.app.json --noEmit` e `tsc -p tsconfig.test.json --noEmit` → nessun errore; `cd apps/frontend-admin && node scripts/check-guida.mjs` → OK.
- [ ] **Step 5: Verifica nel browser** (dev, `LDAP_HOST=mock`): filtra "Non consegnato", avvia, osserva l'avanzamento, cambia una decisione, rinomina, crea la bozza e verifica che il wizard si apra allo Step 1 su SEND con il CSV precaricato.
- [ ] **Step 6: Commit** `feat(frontend-admin): reinvio destinatari filtrati con verifica ANPR/Registro`.

### Task 10: Documentazione interna e verifica finale

**Files:**
- Modify: `docs/claude/anpr-inad-registro.md` (C002: voce vita verificata dal vivo 2026-12-16, `id:"1003"`; C019 serve solo per la data decesso), `CLAUDE.md` indice `docs/claude/` se si aggiunge un file (preferibile: una sezione "Reinvio campagna" in `docs/claude/campaigns-wizard.md`, con modulo, coda, regola "un solo percorso" rispettata e jobId senza `:`).

- [ ] **Step 1: Aggiorna la documentazione** come sopra.
- [ ] **Step 2: Suite completa backend** `docker compose exec backend node_modules/.bin/vitest run` → failure set identico alla baseline (solo `app.controller.spec.ts` › isLdapMock).
- [ ] **Step 3: Type-check** `tsc --noEmit`, `tsc -p tsconfig.spec.json --noEmit`, eslint `src --ignore-pattern 'src/debug/**'` → puliti.
- [ ] **Step 4: Commit** `docs: reinvio campagna in docs/claude`.
