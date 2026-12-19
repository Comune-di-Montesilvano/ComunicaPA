# Backoffice: pacchetto B UI/UX e minor v1.38.0 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Riepilogo pre-lancio con conteggi e stima costo (fascia storica), errori sotto il campo, ricerca senza accenti, aperte di recente, valori ricordati, dati di esempio nei template, un solo bottone principale, e chiusura dei minor della v1.38.0.

**Architecture:** Funzioni pure testate (backend: stima costo; frontend: riepilogo, campi mancanti, normalizzazione testo, memoria locale) usate da viste React esistenti. Una migration attiva `unaccent`; le query di ricerca su testo libero la usano. Nessuna dipendenza nuova.

**Tech Stack:** NestJS 12 + TypeORM + Postgres 18 (backend), React 19 + Vite + TS strict (frontend-admin), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-admin-package-b-design.md`

## Global Constraints

- Lingua UI e guida: italiano; ogni modifica visibile all'operatore aggiorna `apps/frontend-admin/public/guida/guida.md` (data in testa) nella stessa PR; non rinominare titoli citati (`node scripts/check-guida.mjs`).
- Mai PII reale in codice/test: dati fittizi `ROSSI MARIO`, `RSSMRA80A01H501U`, `ACME SRL`.
- Stima: finestra 180 giorni, campagne `is_test = true` escluse, stessa visibilità operatore di `getCostAnalytics`; fascia POSTAL = destinatari × [P10, P90] del costo unitario per prodotto e Italia/estero; SEND min = tutti digitali (mediana quota PA), max = tutti cartacei (P90 costo totale cartaceo per prodotto); meno di 20 attempt costati per la combinazione → `null` ("Stima non disponibile"); importi al netto IVA, in centesimi.
- La stima non blocca mai il lancio (errore/lentezza → "Stima non disponibile").
- `unaccent` solo sui campi di testo libero (nome destinatario, nome campagna, operatore/campagna/azione del registro); CF, IUN, email, PEC, protocollo, id esterno invariati.
- Memoria locale (recenti, valori ricordati): `localStorage`, chiave con username, nessun dato dei destinatari; recenti = ultime 5.
- Migration = versione minor (v1.39.0); registrata in `apps/backend/src/database/schema.list.ts`; down che toglie `unaccent` solo se l'up l'ha creata.
- Movimento: token e blocco `prefers-reduced-motion` di `assets/css/motion.css`; niente nuovi `alert(`/`confirm(` (test `no-native-dialogs.spec.ts`), niente `overscrollBehavior` nei componenti.
- Comandi test: vedi `CLAUDE.md` (frontend-admin con `docker run` e TZ UTC + Europe/Rome; backend `docker compose exec backend node_modules/.bin/vitest run <pattern>` in entrambi i fusi; tsc app/test; eslint).
- Commit con riga finale `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. CSV con paese vuoto o non riconosciuto: vuoto = Italia nei conteggi, non riconosciuto = riga già esclusa (mai contato due volte o perso) — test in Task 2.
2. Storico con pochissimi costi o costi a zero/null (attempt non ancora costati): mai stima da campioni < 20, `cost_cents` null ignorati — test in Task 1.
3. Ricerca con apostrofi e caratteri speciali (`D'ANGELO`, `%`, `_`): nessun errore SQL, `%`/`_` letterali come oggi — test in Task 4.
4. `localStorage` pieno, disabilitato o con JSON corrotto: nessun crash, si riparte vuoti — test in Task 5.
5. Conferma armata con puntatore che entra/esce ripetutamente: il conto riprende dal residuo, non riparte da 5 s né scade subito — test in Task 8.

---

### Task 1: Stima costo — backend

**Files:**
- Create: `apps/backend/src/campaigns/cost-estimate.util.ts`, `apps/backend/src/campaigns/cost-estimate.util.spec.ts`
- Modify: `apps/backend/src/campaigns/campaigns.service.ts` (nuovo metodo accanto a `getCostAnalytics` ~2662), `apps/backend/src/campaigns/campaigns.controller.ts` (route accanto a `stats/costs` ~695)

**Interfaces:**
- Produces (pure): 
  ```ts
  export const COST_ESTIMATE_MIN_SAMPLES = 20;
  export interface CostRange { minCents: number; maxCents: number; samples: number }
  export function percentile(sorted: number[], p: number): number; // p in [0,1], interpolazione lineare
  export function estimatePostal(unitCosts: { domestic: number[]; foreign: number[] }, counts: { domestic: number; foreign: number }): CostRange | null;
  export function estimateSend(paFees: number[], analogTotals: number[], count: number): CostRange | null;
  ```
- Produces (HTTP): `GET admin/campaigns/estimates/cost?channel=POSTAL|SEND&product=<string>&domestic=<int>&foreign=<int>` → `{ estimate: CostRange | null; reason?: 'few-samples' }`. Route a due segmenti: un segmento solo verrebbe catturato da `@Get(':id')` (riga ~97). Prodotto POSTAL = `channel_config->>'postalServiceType'` con default `'Raccomandata'`; SEND = `channel_config->>'physicalCommunicationType'` (`AR_REGISTERED_LETTER` | `REGISTERED_LETTER_890`). Italia/estero POSTAL = `cost_breakdown->>'nazionale'`. Quota PA e costo cartaceo SEND: dagli stessi campi di `cost-analytics.util.ts` (paFee; `analogEvents[].analogCostCents`).

- [ ] **Step 1: Test puri (RED)** in `cost-estimate.util.spec.ts`:
  - `percentile([10,20,30,40], 0.5) === 25`; `percentile([7], 0.9) === 7`.
  - `estimatePostal` con 19 campioni Italia e 5 destinatari Italia → `null`.
  - `estimatePostal` con 20 campioni Italia `[100..119]` (centesimi) e `{domestic: 10, foreign: 0}` → `{ minCents: 10*P10, maxCents: 10*P90, samples: 20 }` (valori calcolati nel test con `percentile`).
  - Destinatari esteri > 0 con campioni esteri < 20 → `null` (stima parziale mai mostrata come totale).
  - `estimateSend` con 20 quote `[50…]` e 20 totali cartacei, 100 destinatari → min = 100×mediana quote, max = 100×P90 totali.
  - Nessun destinatario → `{ minCents: 0, maxCents: 0, samples }` solo se i campioni bastano; altrimenti `null`.
- [ ] **Step 2:** `docker compose exec -T backend node_modules/.bin/vitest run cost-estimate` → FAIL (modulo mancante).
- [ ] **Step 3:** Implementa le funzioni pure; poi `CampaignsService.getCostEstimate(user, q)` che carica i costi unitari con il perimetro di `loadCostRows` (180 giorni da `now()`, `c.is_test = false`, `visibleCampaignSql`, `cost_cents IS NOT NULL`) filtrando per prodotto, e chiama la funzione pura; controller con validazione dei query param (interi ≥ 0, canale in elenco, prodotto stringa ≤ 64) e `@Roles` come `stats/costs`.
- [ ] **Step 4:** test in UTC e Europe/Rome → PASS; `tsc --noEmit` e `tsc -p tsconfig.spec.json --noEmit` puliti.
- [ ] **Step 5:** Commit `feat(backend): stima del costo di una campagna dallo storico di 6 mesi`.

### Task 2: Riepilogo prima del lancio — frontend

**Files:**
- Create: `apps/frontend-admin/src/views/wizard/launch-summary.ts`, `apps/frontend-admin/tests/launch-summary.spec.ts`, `apps/frontend-admin/src/views/wizard/LaunchSummaryCard.tsx`
- Modify: `apps/frontend-admin/src/views/wizard/StepSummary.tsx`

**Interfaces:**
- Consumes: endpoint di Task 1.
- Produces:
  ```ts
  export interface RecipientSplit { total: number; domestic: number; foreign: number }
  export function splitRecipients(rows: Record<string, string>[], countryColumn: string | null, isForeign: (raw: string) => boolean): RecipientSplit;
  export function formatEuroRange(r: { minCents: number; maxCents: number }): string; // "4.910 € – 5.580 €", it-IT, senza decimali se ≥ 100 €, con 2 decimali sotto
  ```
  `isForeign` riusa `matchCountry()` già usato dalla validazione (`wizard-flows.ts` ~876): paese vuoto = Italia.

- [ ] **Step 1: Test (RED)**: `splitRecipients` con 3 righe (paese vuoto, `ITALIA`, `FRANCIA`) e `isForeign = raw => raw === 'FRANCIA'` → `{ total: 3, domestic: 2, foreign: 1 }`; `countryColumn = null` → tutti Italia; `formatEuroRange({minCents: 491000, maxCents: 558000}) === '4.910 € – 5.580 €'`; `formatEuroRange({minCents: 1250, maxCents: 1980}) === '12,50 € – 19,80 €'`.
- [ ] **Step 2:** vitest frontend (comando CLAUDE.md, file `tests/launch-summary.spec.ts`) → FAIL.
- [ ] **Step 3:** Implementa helper e `LaunchSummaryCard` (titolo "Cosa succede al lancio"): destinatari validi; canale principale con prodotto e conteggio (Italia/estero per POSTAL); co-consegna App IO come frase ("a chi ha l'app attiva", modalità); INAD come frase ("verifica al lancio: chi ha un domicilio digitale passa a PEC") solo se `settInadCheckEnabled`; mittente/server, servizio App IO, fornitore postale e template per nome dalle liste di `stores/app-config.ts`; riga "Stima costo (netto IVA)" solo per POSTAL/SEND, con "dagli invii di <prodotto> degli ultimi 6 mesi (N spedizioni)" oppure "Stima non disponibile: pochi invii simili negli ultimi 6 mesi" / "Stima non disponibile" su errore. Fetch con `apiFetch`, annullata allo smontaggio; il bottone di lancio non dipende dalla stima. Inserisci la card in cima a `StepSummary`.
- [ ] **Step 4:** test entrambi i fusi PASS; tsc app/test; eslint; prova in dev su bozza POSTAL e EMAIL con dati fittizi (mai lanciare).
- [ ] **Step 5:** Commit `feat(admin): riepilogo prima del lancio con conteggi e stima del costo`.

### Task 3: Errori sotto il campo

**Files:**
- Create: `apps/frontend-admin/src/views/wizard/setup-validation.ts`, `apps/frontend-admin/tests/setup-validation.spec.ts`
- Modify: `apps/frontend-admin/src/views/wizard/StepSetup.tsx` (condizioni di `disabled` ~403-415), form Impostazioni SMTP/PEC (`views/settings/MailConfigTab.tsx`), App IO (`AppIoTab.tsx`), Postale (`PostalProvidersTab.tsx`)

**Interfaces:**
- Produces:
  ```ts
  export type SetupField = 'name' | 'mailConfig' | 'ioService' | 'postalServiceType' | 'taxonomy';
  export interface MissingField { field: SetupField; label: string } // label italiana: 'nome campagna', 'server di invio', 'servizio App IO', 'tipo di spedizione', 'tassonomia'
  export function missingSetupFields(s: SetupState): MissingField[]; // SetupState: i soli valori che oggi decidono il disabled
  ```

- [ ] **Step 1: Test (RED)**: per ogni condizione oggi presente in `StepSetup.tsx` ~403-415, un caso che la rende mancante e verifica il `field`; stato completo → `[]`; ordine = ordine dei campi nella pagina.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** `StepSetup` usa `missingSetupFields` sia per `disabled` di Avanti sia per: `is-invalid` + `invalid-feedback` sotto il campo dopo il blur o dopo un clic su Avanti disattivato (wrapper cliccabile, il bottone resta `disabled`); riga accanto ai bottoni flottanti "Manca: <label>, <label>" (`role="status"`). Nei tre form delle Impostazioni: campi obbligatori con messaggio sotto al posto dell'errore generico al salvataggio (stessa logica: helper puro per form se non banale).
- [ ] **Step 4:** test PASS entrambi i fusi; tsc; eslint; prova in dev.
- [ ] **Step 5:** Commit `feat(admin): campi mancanti indicati sotto il campo e accanto ad Avanti`.

### Task 4: Ricerca senza accenti

**Files:**
- Create: `apps/backend/src/database/migrations/1792000000000-EnableUnaccent.ts`, `apps/frontend-admin/src/lib/text-fold.ts`, `apps/frontend-admin/tests/text-fold.spec.ts`, `apps/backend/src/common/text-search.integration.spec.ts`
- Modify: `apps/backend/src/database/schema.list.ts`, `apps/backend/src/notifications-search/notifications-search.service.ts` (~160-182), `apps/backend/src/campaigns/campaigns.service.ts` (~3295), `apps/backend/src/audit-logs/audit-logs.service.ts` (~46-55), `apps/frontend-admin/src/views/CampaignListView.tsx` (~141-146), `docs/claude/database-queue.md`

**Interfaces:**
- Produces: `export function foldText(s: string): string` (minuscole, `normalize('NFD')`, senza diacritici); SQL: `unaccent(lower(<col>)) LIKE unaccent(lower(:q))` con il pattern `%…%` costruito come oggi (stesso escape di `%`/`_`).

- [ ] **Step 1: Test (RED)**: `foldText('Città') === 'citta'`, `foldText("D'ANGÈLO") === "d'angelo"`; integrazione (skipIf senza `DATABASE_URL`, transazione con rollback): destinatario fittizio `NICOLÒ ROSSI` trovato cercando `nicolo`; ricerca `d'a` non solleva errori; `%` cercato letterale.
- [ ] **Step 2:** vitest frontend e backend → FAIL.
- [ ] **Step 3:** Migration: up = controlla `pg_extension`, `CREATE EXTENSION IF NOT EXISTS unaccent` e salva l'esito in un commento sull'estensione (`COMMENT ON EXTENSION unaccent IS 'comunicapa:created'`); down = `DROP EXTENSION` solo se il commento c'è. Registra in `schema.list.ts`. DB dev (synchronize): crea l'estensione all'avvio solo se `synchronize` è attivo, oppure documenta `CREATE EXTENSION unaccent;` in `docs/claude/database-queue.md` (scegli e annota). Applica `unaccent(lower())` solo ai campi di testo libero elencati nei Global Constraints. Lista campagne: `foldText` su nome/descrizione e query.
- [ ] **Step 4:** `vitest run migrations.integration text-search` (con `TEST_DB_MIGRATE=1` come in CI, vedi CLAUDE.md) → PASS; test frontend PASS; tsc backend (anche spec) e frontend.
- [ ] **Step 5:** Commit `feat: ricerca che ignora accenti e maiuscole`.

### Task 5: Aperte di recente e valori ricordati

**Files:**
- Create: `apps/frontend-admin/src/lib/local-memory.ts`, `apps/frontend-admin/tests/local-memory.spec.ts`
- Modify: `apps/frontend-admin/src/components/DashboardView.tsx` (riquadro accanto a "Campagne recenti" ~386), `apps/frontend-admin/src/views/campaign-detail/CampaignDetailView.tsx` (registra l'apertura), `apps/frontend-admin/src/stores/wizard.ts` / `wizard-flows.ts` (proposta e salvataggio dei valori)

**Interfaces:**
- Produces:
  ```ts
  export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
  export const RECENT_MAX = 5;
  export interface RecentCampaign { id: string; name: string; openedAt: string }
  export function readRecent(st: StorageLike, user: string): RecentCampaign[];
  export function pushRecent(st: StorageLike, user: string, c: { id: string; name: string }, now: Date): RecentCampaign[]; // dedup per id, più recente in testa, max 5
  export function dropRecent(st: StorageLike, user: string, id: string): void;
  export interface WizardDefaults { mailConfigByChannel?: Partial<Record<'EMAIL' | 'PEC', string>>; ioServiceId?: string }
  export function readWizardDefaults(st: StorageLike, user: string): WizardDefaults;
  export function saveWizardDefaults(st: StorageLike, user: string, d: WizardDefaults): void;
  ```
  Chiavi: `comunicapa:recent:<user>`, `comunicapa:wizard-defaults:<user>`.

- [ ] **Step 1: Test (RED)**: push di 6 campagne → 5, ordine corretto; push di un id già presente lo porta in testa senza doppione; JSON corrotto → `[]`/`{}`; `setItem` che lancia (quota) → nessuna eccezione; utenti diversi non si vedono.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** Implementa; dashboard: riquadro "Aperte di recente" (nome + stato se presente nella lista campagne già caricata, link al dettaglio); campagna non più accessibile (404/403 all'apertura) → `dropRecent`. Wizard: nuova campagna propone `mailConfigByChannel[canale]` e `ioServiceId` se ancora presenti in `app-config`; si salvano al lancio o al salvataggio bozza riuscito.
- [ ] **Step 4:** test PASS; tsc; eslint; prova in dev.
- [ ] **Step 5:** Commit `feat(admin): aperte di recente in dashboard e ultimi valori proposti nel wizard`.

### Task 6: Dati di esempio nell'editor dei template

**Files:**
- Create: `apps/frontend-admin/src/lib/template-sample.ts`, `apps/frontend-admin/tests/template-sample.spec.ts`
- Modify: `apps/frontend-admin/src/components/TemplateEditor.tsx` (anteprima ~134-145)

**Interfaces:**
- Produces: `export const SAMPLE_VALUES: Record<string, string>` (es. nome `ROSSI MARIO`, CF `RSSMRA80A01H501U`, importo `123,45`, data di esempio) e `export function fillSample(html: string, values?: Record<string, string>): string` — sostituisce solo i segnaposto noti, con la stessa sintassi di segnaposto del wizard (vedi `docs/claude/campaigns-wizard.md`), lasciando invariati gli altri; valori inseriti con escape HTML.

- [ ] **Step 1: Test (RED)**: segnaposto noto sostituito; sconosciuto invariato; valore con `<` esce come `&lt;`.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** Interruttore "Dati di esempio" (`form-switch`) sopra l'anteprima; acceso → `fillSample(editor.getHTML())`.
- [ ] **Step 4:** test PASS; tsc; eslint; prova in dev.
- [ ] **Step 5:** Commit `feat(admin): dati di esempio nell'anteprima dei template`.

### Task 7: Un solo bottone principale

**Files:**
- Modify: `apps/frontend-admin/src/views/campaign-detail/CampaignDetailView.tsx`, `apps/frontend-admin/src/components/campaign-detail/ToolbarMenu.tsx`, `apps/frontend-admin/src/views/settings/*.tsx`

- [ ] **Step 1:** Elenca, per area visibile insieme (intestazione, card principale, ciascuna scheda Impostazioni), i bottoni pieni (`btn-primary`, `btn-success`, `btn-danger` non armati). Scrivi l'elenco nel report.
- [ ] **Step 2:** Dove più di uno: tieni pieno solo quello dell'azione principale dello stato corrente (es. bozza → "Riprendi wizard"/"Lancia"; Impostazioni → "Salva Impostazioni"); gli altri `btn-outline-*` o nel menu esistente. Nessuna funzione rimossa, nessun testo E2E cambiato (grep `e2e/tests` per i nomi dei bottoni toccati).
- [ ] **Step 3:** tsc; eslint; screenshot prima/dopo in dev nel report.
- [ ] **Step 4:** Commit `refactor(admin): un solo bottone principale per area`.

### Task 8: Minor della v1.38.0

**Files:**
- Modify: `apps/frontend-admin/src/confirm-arming.ts` (+ `tests/confirm-arming.spec.ts`), `apps/frontend-admin/src/components/ui/ConfirmButton.tsx`, `apps/frontend-admin/src/notify.ts` (+ `tests/notify.spec.ts`), `apps/frontend-admin/src/components/ui/ToastHost.tsx`, `apps/frontend-admin/src/assets/css/motion.css`, `apps/frontend-admin/src/lib/use-rubber-band.ts`, `apps/frontend-admin/src/views/settings/SettingsView.tsx` (~430) e tab con errore doppio, `apps/frontend-admin/src/lib/view-transition.ts`, `apps/frontend-admin/src/views/campaign-detail/CampaignDetailView.tsx` (`resendOutcomePending`), `apps/frontend-admin/src/views/CampaignListView.tsx` (`deleteTargetAtArm`)

**Interfaces:**
- Produces: `ConfirmArming.pause(): void` e `resume(): void` (in `ready`: ferma il timeout e lo riprende dal residuo; in altri stati no-op); store avvisi `pause(id: number)`/`resume(id: number)` per info/successo.

- [ ] **Step 1: Test (RED)**: arming → ready → avanza 2000 → `pause` → avanza 10000 (resta ready) → `resume` → avanza 2999 (ready) → avanza 1 (idle); pause/resume ripetuti non accumulano né azzerano; avviso info in pausa non si chiude, ripreso si chiude dopo il residuo.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** Implementa pause/resume; `ConfirmButton` chiama `pause` su `pointerenter`/`focus` e `resume` su `pointerleave`/`blur` mentre armato; `ToastHost` lo stesso sugli avvisi. CSS: con `.mshell` aperta la pila avvisi va in alto a destra (`body:has(.mshell) .toast-stack`). Messaggio "salvato" delle Impostazioni → `notify.success`; tab con errore sia inline sia avviso → solo avviso. Rimbalzo di pagina non parte con un menu/popover aperto (`.dropdown-menu.show`, popover del dettaglio). `withViewTransition`: rimuove `rootClass` solo se nessuna transizione più recente l'ha riaggiunta (contatore). Mappe di modulo: voce tolta su `cancel`/scadenza della conferma. Bottoni flottanti: `pointer-events: auto` solo sui `.btn` non disabilitati.
- [ ] **Step 4:** test PASS entrambi i fusi; tsc; eslint; prova in dev (conferma con mouse sopra oltre 5 s resta armata; avviso con finestra aperta in alto).
- [ ] **Step 5:** Commit `fix(admin): conferma e avvisi in pausa sotto il puntatore, avvisi sopra le finestre e altri minor`.

### Task 9: E2E, guida, verifica finale

**Files:**
- Modify: `e2e/tests/admin-smoke.spec.ts` (doppio clic: controllo dopo la pausa, 404 esplicito), `e2e/tests/operator-email-campaign.spec.ts` o nuovo `e2e/tests/admin-package-b.spec.ts`, `apps/frontend-admin/public/guida/guida.md`, `docs/releases/v1.39.0.md`, `publiccode.yml`

- [ ] **Step 1:** E2E: (a) doppio clic: dopo `dblclick` attendi 700 ms, verifica bottone ancora armato e campagna `draft`, poi clic e 404 esplicito (`ApiError` status 404); (b) scenario doppio clic anche su "Conferma ed Avvia Campagna" di una campagna EMAIL che arma (se la condizione `when` lo consente sullo stack E2E; altrimenti annotalo nel report); (c) riepilogo: su una bozza POSTAL o SEND lo stack E2E vuoto mostra "Stima non disponibile"; (d) ricerca: destinatario fittizio con accento trovato senza accento.
- [ ] **Step 2:** Guida: riepilogo e stima (cos'è, da dove viene, quando non c'è), campi mancanti, ricerca senza accenti, aperte di recente, valori proposti, dati di esempio, conferma in pausa sotto il puntatore, avvisi in alto con finestra aperta. `node scripts/check-guida.mjs` → ok.
- [ ] **Step 3:** E2E completi sulle immagini del branch (comando in `CLAUDE.md`/note precedenti: build `e2e-local` + `IMAGE_TAG=e2e-local bash e2e/run.sh`) → tutti verdi; unit backend e frontend in entrambi i fusi; tsc ovunque; eslint.
- [ ] **Step 4:** Note di rilascio `docs/releases/v1.39.0.md` (migration: `unaccent`) e `publiccode.yml` `softwareVersion: "v1.39.0"`, `releaseDate` di oggi.
- [ ] **Step 5:** Commit `test(e2e): pacchetto B; guida e note v1.39.0`.
