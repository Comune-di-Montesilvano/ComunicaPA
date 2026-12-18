# Divisione di App.tsx per vista — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Spezzare `apps/frontend-admin/src/App.tsx` (~21.200 righe) in una vista per file con contesto condiviso minimo e store in App, a comportamento invariato (salvo la correzione di Impostazioni).

**Architecture:** `AppContext` (sessione, `apiFetch`, routing, branding) + hook-store creati una volta in App (`useWizardStore`, `useCampaignDetailStore`, `useCampaignsStore`, `useAppConfig`, memorie filtri) + `NotificationDetailProvider`; ogni vista in `src/views/<Nome>View.tsx` legge da context/store. Routing (History API) resta in App come oggi.

**Tech Stack:** React 19 + Vite 8 + TypeScript strict, Vitest (node, funzioni pure), Playwright E2E (`e2e/`). Nessuna nuova dipendenza.

**Spec:** `docs/superpowers/specs/2026-12-18-admin-app-split-design.md`. Mappa delle dipendenze di partenza (righe esatte a dd26fa2): `C:\Users\mirko.daddiego\AppData\Local\Temp\claude\s\835527745971\scratchpad\app-coupling.md` — leggerla prima di ogni task.

## Global Constraints

- Nessuna nuova dipendenza (`package.json` invariati); niente router, niente libreria di stato, niente toast.
- Comportamento per l'operatore invariato: stessi testi, indirizzi, API, grafica, `alert`/`confirm`. Unica eccezione voluta: Impostazioni non espone più le modifiche non salvate alle altre viste (Task 3).
- Filtri che oggi sopravvivono a Indietro continuano a sopravvivere (Lista Campagne, Registro Attività, Cerca Domicilio, Ricerca Notifiche) e si azzerano negli stessi momenti di oggi.
- Le viste non chiamano mai `history`/`window.history`: solo `navigate(target, opts)`. Ogni flusso asincrono che oggi controlla `navEpoch` lo fa ancora con `const stale = captureEpoch(); await …; if (stale()) return;`.
- File: viste in `src/views/<Nome>View.tsx`, store in `src/stores/<nome>.ts(x)`, contesto in `src/app-context.tsx`, API in `src/api.ts`, helper condivisi in `src/ui/` e `src/format.ts`. Componenti già estratti (`components/DashboardView.tsx`, `StatisticsView.tsx`, ecc.) restano dove sono.
- `settProtoTimeoutMs` resta com'è.
- Guida operatori (`public/guida/guida.md`) non cambia, salvo Task 3 se la correzione la contraddice.
- Verifica di ogni task: unit admin in UTC ed Europe/Rome (comando `docker run` di CLAUDE.md "Unit test frontend-admin"), `docker compose exec frontend-admin node_modules/.bin/tsc -p tsconfig.app.json --noEmit`, `tsc -p tsconfig.test.json` via `docker run` con `src/` e `tests/` montati (il container dev ha una copia vecchia di `tests/`), `eslint src --ignore-pattern 'src/debug/**'`, prova nel browser (http://localhost:3000, admin/admin e operator/operator) delle viste toccate senza errori in console.
- E2E completi su immagini costruite dal branch dopo i Task 6, 8 e 13: `docker build` di backend/frontend-admin/frontend-citizen con tag `ghcr.io/comune-di-montesilvano/comunicapa-<app>:e2e-local` (pdf-extractor: retag di `:latest`), poi `IMAGE_TAG=e2e-local bash e2e/run.sh`.
- Commit in italiano, Conventional Commits (`refactor(admin): …`), riga finale `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Lavoro sul branch `feat/admin-app-split` nel checkout principale, mai worktree, mai `git checkout <ref> -- .`. Solo dati fittizi (ROSSI MARIO, ACME SRL).

## Review Focus

1. Indietro dopo dettaglio campagna riporta Lista Campagne / Registro Attività / Ricerca Notifiche / Cerca Domicilio con filtri, pagina e risultati intatti → E2E Task 1.
2. Wizard compilato e non salvato, uscita verso un'altra vista e Indietro: i dati del wizard ci sono ancora → E2E Task 1.
3. 401 da una chiamata fatta dentro una vista estratta porta al login (`instanceof ApiAuthError` deve funzionare tra moduli) → unit Task 2.
4. Risposta lenta che arriva dopo aver cambiato vista non scrive nella vista nuova (epoca) → `captureEpoch` unit Task 3 + review di ogni task.
5. Modifica non salvata in Impostazioni (nome ente) non appare nella sidebar; dopo Salva sì → E2E Task 3.

---

### Task 1: Rete di sicurezza E2E

**Files:**
- Create: `e2e/tests/admin-smoke.spec.ts`

**Interfaces:**
- Consumes: fixtures esistenti `Api`, `runSuffix` (`e2e/fixtures/api.ts`), `ADMIN_URL`, `DEFAULT_MAIL_CONFIG_NAME` (`fixtures/env.ts`), `loginAdmin`, `sidebarLink` (`fixtures/ui.ts`).
- Produces: suite che ogni task successivo deve mantenere verde.

- [ ] **Step 1: Scrivere gli scenari** (selettori presi dal DOM reale, nessun `waitForTimeout`, dati fittizi con `runSuffix()`):
  - `ogni vista si apre senza errori` — per operatore e admin, `page.goto` su ogni indirizzo di `routeToPath` (`/`, `/campagne`, `/campagne/nuova`, `/statistiche`, `/notifiche`, `/domicili/verifica`, `/domicili/cerca`, `/arricchimento`, `/template`, `/audit`, `/aiuto`, `/impostazioni/<ogni tab>` solo admin; controllare i path reali in `src/routes.ts`): `h2.bo-topbar-title` = `documentTitle`/titolo atteso, zero `pageerror` e zero `console.error`.
  - `dettaglio notifica da Ricerca Notifiche` — campagna creata via API con un destinatario fittizio, ricerca per nome campagna, apertura del dettaglio notifica (overlay visibile), Esc lo chiude.
  - `Duplica dalla Lista apre il wizard precompilato` — campagna via API, Lista Campagne, Duplica, nome campagna nel wizard.
  - `filtri dopo Indietro` — Lista Campagne: ricerca per nome → clic campagna → Indietro → campo ricerca con lo stesso valore e la riga visibile; Registro Attività: ricerca → link campagna → Indietro → ricerca intatta.
  - `wizard non salvato dopo Indietro` — Nuovo invio, scrive il nome, clic Statistiche, `goBack()` → nome ancora nel campo.
- [ ] **Step 2: Eseguire sulle immagini di `main` attuale** (build dal branch, che a questo punto ha solo questo test): tutti verdi. Uno scenario rosso = selettore sbagliato, correggere il test, mai il prodotto.
- [ ] **Step 3: Commit** `test(e2e): controllo di tutte le viste admin prima della divisione`.

### Task 2: API e helper condivisi fuori da App

**Files:**
- Create: `src/api.ts`, `src/format.ts`, `src/ui/badges.tsx`, `tests/api.spec.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Produces:
  - `export class ApiAuthError extends Error`
  - `export function createApiFetch(getToken: () => string | null, onUnauthorized: () => void): (path: string, init?: RequestInit) => Promise<Response>` — `path` relativo a `ADMIN_API_BASE`; aggiunge `Authorization: Bearer`; su 401 chiama `onUnauthorized()` e lancia `ApiAuthError`. Stessa semantica dell'`apiFetch` attuale (leggerla, App.tsx ~3770, e replicarla esattamente, compreso il trattamento di `body` FormData).
  - Da `src/ui/badges.tsx` e `src/format.ts`: gli helper elencati come "shared" nella sezione 1 della mappa, stessi nomi.

- [ ] **Step 1: Test che fallisce** `tests/api.spec.ts`: con `globalThis.fetch` finto — (a) aggiunge `Authorization: Bearer t1`; (b) su 401 chiama `onUnauthorized` una volta e la promessa rigetta con `instanceof ApiAuthError`; (c) su 200 restituisce la Response senza chiamare `onUnauthorized`.
- [ ] **Step 2: Eseguirlo** → FAIL (modulo assente).
- [ ] **Step 3: Implementare `src/api.ts`**, usare `createApiFetch` in App, togliere la classe da App.
- [ ] **Step 4: Sostituire le 56 `fetch(\`${ADMIN_API_BASE}…` con header scritto a mano** con `apiFetch` (stesso metodo/body/gestione errori; quelle che oggi su 401 fanno altro vanno annotate nel report e mantenute uguali).
- [ ] **Step 5: Spostare gli helper condivisi** in `src/format.ts`/`src/ui/badges.tsx`, import da App.
- [ ] **Step 6: Codice morto**: `wizPendingMapping`, `wizPendingAttachments`, `wizPendingPhysicalAddressConfig` e i loro fallback; `auditPageSize` → `const AUDIT_PAGE_SIZE = 25`; `canUsePostal` azzerato in `handleLogout`.
- [ ] **Step 7: Verifica** (Global Constraints) + `grep -c "Bearer" src/App.tsx` → 0 fuori da `api.ts`.
- [ ] **Step 8: Commit** (anche più commit logici) `refactor(admin): apiFetch e helper condivisi in moduli propri`.

### Task 3: AppContext e configurazione salvata

**Files:**
- Create: `src/app-context.tsx`, `src/stores/app-config.ts`, `tests/epoch.spec.ts`
- Modify: `src/App.tsx`, `e2e/tests/admin-smoke.spec.ts`

**Interfaces:**
- Produces:
  - `export function makeEpoch(ref: { current: number }): { captureEpoch(): () => boolean }` (puro: `captureEpoch` ricorda il valore e la funzione restituita dice se è cambiato).
  - `AppContextValue` con: `token`, `role`, `username`, `displayName`, `canUsePostal`, `canSelectPostal`, `handleLogout(reason)`, `apiFetch`, `route`, `view`, `navigate`, `linkProps`, `currentRoute(): Route`, `captureEpoch(): () => boolean`, `brandName`, `brandLogoUrl`, `brandSubtitle`, `backendStatus`, `appVersion`, `isLdapMock`, `sendIunLookup`, `openGuida`, `guidaLink`. `export function useApp(): AppContextValue` (lancia se fuori dal provider).
  - `useAppConfig()` (creato in App, esposto come `config` nel context): `{ entityName, subtitle, inadCheckEnabled, sendTaxonomies, mailConfigs, ioServices, ioServicesLoaded, postalProviders, templates, reloadSettings(), reloadMailConfigs(), reloadIoServices(), reloadPostalProviders(), reloadTemplates() }` — solo valori **salvati**.

- [ ] **Step 1: Test che fallisce** `tests/epoch.spec.ts`: `captureEpoch()` poi incremento del ref → `stale()` true; senza incremento → false.
- [ ] **Step 2: FAIL**, poi implementare `makeEpoch` in `src/app-context.tsx` → PASS.
- [ ] **Step 3: Provider in App** che avvolge shell e viste; nessuna vista ancora spostata.
- [ ] **Step 4: Correzione Impostazioni**: i lettori fuori da Impostazioni (shell, dashboard, wizard, dettaglio, pannello notifica, Verifica Domicili: elenco nella sezione 3.E della mappa) leggono `config`; i moduli di Impostazioni restano stato proprio, inizializzati dal caricamento, e dopo un salvataggio riuscito chiamano il `reload*` corrispondente.
- [ ] **Step 5: E2E** in `admin-smoke.spec.ts` `modifica non salvata di Impostazioni non cambia la sidebar`: admin, Impostazioni → Personalizzazione, cambia nome ente senza salvare, vai a Statistiche → sidebar con il nome vecchio. (Non salvare: lo stack E2E è condiviso tra scenari.)
- [ ] **Step 6: Verifica** + prova nel browser: dopo Salva il nome nuovo appare in sidebar.
- [ ] **Step 7: Commit** `refactor(admin): AppContext e configurazione salvata separata dai moduli`.

### Task 4: Store in App come hook

**Files:**
- Create: `src/stores/wizard.ts`, `src/stores/campaign-detail.ts`, `src/stores/campaigns.ts`, `src/stores/view-memory.ts`
- Modify: `src/App.tsx`, `src/app-context.tsx`

**Interfaces:**
- Produces (creati una volta in App, esposti via context come `wizard`, `detail`, `campaignsStore`, `memory`):
  - `useWizardStore(deps)` → tutti gli stati `wiz*`/`single*` (getter+setter con gli stessi nomi di oggi) e `resetWizard`, `prefillWizardFrom`, `applyCsvText`, `loadDraft`, `assignWizCampaignId`, `releaseLaunchedDraft`, refs collegati (`wizSavedAfterLeavingRef`, `wizGenerationRef`, ecc.).
  - `useCampaignDetailStore(deps)` → stato del dettaglio, `selectedCampaignId`, `isCurrentCampaign(id)`, `loadCampaignDetail(id)`, `campaignName`.
  - `useCampaignsStore(deps)` → `campaigns`, `loadingCampaigns`, `dashboardError`, `fetchCampaigns()`, `patchCampaign(c)`.
  - `useViewMemory()` → `{ list, audit, cercaDomicilio, notificationSearch }`, ognuno con gli stati di filtro/pagina/risultati di oggi (sezione 1 della mappa) e `reset()`.
  - `deps` = ciò che serve dal context (apiFetch, navigate, captureEpoch, config…): passati esplicitamente, gli store non chiamano `useApp()`.
- [ ] **Step 1: Spostare lo stato** nei quattro hook senza cambiare il JSX (che legge dagli oggetti store). `navigate` chiama `wizard.resetWizard`, `memory.audit.reset`, `memory.cercaDomicilio.reset`, `detail.loadCampaignDetail` dove oggi chiama i setter.
- [ ] **Step 2: Effect legati all'indirizzo** (caricamento bozza, nuovo wizard, dettaglio con le guardie StrictMode) restano montati in App anche se la vista non lo è.
- [ ] **Step 3: Verifica** + browser: Indietro dopo dettaglio con filtri intatti (Lista, Registro), wizard non salvato dopo Indietro, refresh bozza.
- [ ] **Step 4: Commit** `refactor(admin): stato di wizard, dettaglio, campagne e filtri in store`.

### Task 5: Viste semplici — Statistiche, Ricerca IUN, Reinvio, Guida, Registro Attività

**Files:**
- Create: `src/views/StatisticsRouteView.tsx` (o uso diretto di `StatisticsView`), `src/views/GuidaView.tsx`, `src/views/AuditLogsView.tsx`; wrapper per IUN/Reinvio solo se servono
- Modify: `src/App.tsx`

**Interfaces:** consumano `useApp()` e `memory.audit`.
- [ ] **Step 1: Guida**: `renderGuidaView` + `guidaMd/guidaError/guidaActiveId` + i 3 effect (fetch md, scroll all'ancora, scroll spy) nella vista.
- [ ] **Step 2: Registro Attività**: JSX + `fetchAuditLogs` nella vista; stato in `memory.audit`.
- [ ] **Step 3: Statistiche/IUN/Reinvio**: render diretto dei componenti esistenti con props dal context.
- [ ] **Step 4: Verifica** (browser: `/aiuto#gestire-i-template` scorre; Registro filtri → campagna → Indietro intatti).
- [ ] **Step 5: Commit** per vista, `refactor(admin): vista <Nome> in file proprio`.

### Task 6: Cerca Domicilio, Template, Verifica Domicili

**Files:**
- Create: `src/views/CercaDomicilioView.tsx`, `src/views/TemplateView.tsx`, `src/views/VerificaDomiciliView.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Produces: `navigate` espone nel context `sameRouteClick: number` (contatore incrementato da un clic su una voce di menu già attiva). Verifica Domicili lo osserva per ricaricare job e opzioni, al posto della chiamata diretta dalla sidebar.
- [ ] **Step 1: Cerca Domicilio** con stato in `memory.cercaDomicilio` (reset come oggi).
- [ ] **Step 2: Template**: CRUD nella vista; `templates` da `config` (`reloadTemplates` dopo salva/duplica/elimina).
- [ ] **Step 3: Verifica Domicili** con i suoi 3 effect; servizio IO di default da `config.ioServices`; `sameRouteClick`.
- [ ] **Step 4: Verifica** + **E2E completi su immagini del branch**.
- [ ] **Step 5: Commit** per vista.

### Task 7: Pannello dettaglio notifica e Ricerca Notifiche

**Files:**
- Create: `src/views/NotificationDetailProvider.tsx`, `src/views/NotificationSearchView.tsx`
- Modify: `src/App.tsx`, `src/app-context.tsx`

**Interfaces:**
- Produces: `useNotificationDetail(): { openNotificationDetail(recipientId: string): void }`; il provider possiede i 19 stati, gli handler e il JSX del pannello, chiude al cambio di `routeKey` (togliere quella parte dall'effect globale di chiusura), mantiene Esc e backdrop come oggi.
- [ ] **Step 1: Provider** montato in App attorno alle viste.
- [ ] **Step 2: Ricerca Notifiche** con stato in `memory.notificationSearch` e i suoi 3 effect.
- [ ] **Step 3: Verifica** (browser: apertura da Ricerca, Dashboard e dettaglio campagna; Indietro chiude il pannello).
- [ ] **Step 4: Commit**.

### Task 8: Dashboard e Arricchimento

**Files:**
- Create: `src/views/DashboardRouteView.tsx` (wrapper di `components/DashboardView.tsx` con i suoi stati online/attività), `src/views/ArricchimentoView.tsx`
- Modify: `src/App.tsx`
- [ ] **Step 1: Dashboard**: stati `onlineCount`, `onlineUsers`, `recentActivity*` e i 2 effect nella vista; campagne da `campaignsStore`.
- [ ] **Step 2: Arricchimento**: 30 stati `enrich*`, 18 handler, 3 effect; la conversione in campagna usa `wizard` + `navigate` con `enrichConversionEpochRef` come oggi.
- [ ] **Step 3: Verifica** + **E2E completi su immagini del branch**.
- [ ] **Step 4: Commit** per vista.

### Task 9: Impostazioni

**Files:**
- Create: `src/views/settings/SettingsView.tsx` e un file per scheda grande (`MailConfigTab.tsx`, `PostalProvidersTab.tsx`, `ExternalClientsTab.tsx`, altri a scelta)
- Modify: `src/App.tsx`
- [ ] **Step 1: Spostare** i ~131 stati, ~51 handler e le render function delle schede; scheda attiva sempre da `route`.
- [ ] **Step 2: Motori**: `engines`/`sendStageCounts` caricati nella scheda come oggi (la dashboard ha il suo caricamento).
- [ ] **Step 3: Verifica** (browser: ogni scheda; salvataggio Personalizzazione e una mail config; operatore su `/impostazioni` → Dashboard).
- [ ] **Step 4: Commit**.

### Task 10: Dettaglio campagna e OCR

**Files:**
- Create: `src/views/campaign-detail/CampaignDetailView.tsx`, `src/views/campaign-detail/OcrImportModal.tsx` (+ sotto-componenti a scelta)
- Modify: `src/App.tsx`, `src/stores/campaign-detail.ts`
- [ ] **Step 1: JSX + handler** del dettaglio nella vista, stato in `detail`; helper usati solo dal dettaglio (sezione 1 della mappa) vanno con la vista.
- [ ] **Step 2: OCR** (stati `ocrImport*`, `maggioliSummary`) dentro la vista; chiusura al cambio indirizzo rispettando `ocrImportWritingRef`, come oggi.
- [ ] **Step 3: Topbar e titolo** leggono `detail.campaignName`.
- [ ] **Step 4: Verifica** (browser: dettaglio, reinvio → Indietro con filtri intatti, export, rilancio gruppo).
- [ ] **Step 5: Commit**.

### Task 11: Lista Campagne

**Files:**
- Create: `src/views/CampaignListView.tsx`, `src/campaign-actions.ts` (`handleDeleteCampaign`, `campaignIsLegalValue`, `campaignAllFailed`, `campaignInProgress`, `campaignDeleteLocked` — stessi nomi, parametri espliciti)
- Modify: `src/App.tsx`
- [ ] **Step 1: Lista** con filtri in `memory.list`, highlight/scroll come oggi; Duplica usa `wizard.prefillWizardFrom` + `navigate`.
- [ ] **Step 2: Verifica** + commit.

### Task 12: Wizard

**Files:**
- Create: `src/views/wizard/WizardView.tsx` + un file per passo (`StepSetup.tsx`, `StepRecipients.tsx`, `StepValidation.tsx`, `StepTemplate.tsx`, `StepAttachments.tsx`, `StepSummary.tsx`: nomi a scelta, uno per passo) + `UnsignedDecisionModal` reso dentro la vista
- Modify: `src/App.tsx`, `src/stores/wizard.ts`
- [ ] **Step 1: JSX** nella vista; stati solo-vista (anteprima, invio in corso, progresso upload, ecc. — sezione 1 della mappa) locali; il resto da `wizard`.
- [ ] **Step 2: Modale firma** dentro la vista.
- [ ] **Step 3: Verifica** (browser: singolo e massivo fino al riepilogo, salvataggio bozza, refresh bozza, Annulla, invio di test).
- [ ] **Step 4: Commit**.

### Task 13: Chiusura

**Files:** Modify: `src/App.tsx`, eventuali residui.
- [ ] **Step 1: App.tsx** contiene solo shell, routing, sessione, store e provider: `wc -l src/App.tsx` sotto 2.000 (se sopra, spostare la shell in `src/shell/Sidebar.tsx` e `Topbar.tsx`).
- [ ] **Step 2: Nessuna vista legge stato di un'altra** se non da context/store: `grep` di `useState` in App ≤ stato di shell/sessione/routing.
- [ ] **Step 3: Verifica completa** + **E2E completi su immagini del branch** + `node scripts/check-guida.mjs`.
- [ ] **Step 4: Commit**.
