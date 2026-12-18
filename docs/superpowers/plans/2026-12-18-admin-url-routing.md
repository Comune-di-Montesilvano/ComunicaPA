# Backoffice — una vista, un indirizzo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ogni vista del backoffice ha un indirizzo (History API): Indietro/Avanti, refresh, link diretti e Ctrl+clic funzionano, bozza del wizard compresa.

**Architecture:** Due moduli puri testati in node (`src/routes.ts`: mappa indirizzi; `src/navigation.ts`: regole di navigazione + adattatore history). In `App.tsx` la route diventa l'unico stato di navigazione (`view` derivata, `setView` eliminato), un solo `navigate`, caricamenti spostati in effetti per vista su `[chiave route, token]` con epoca di navigazione contro i flussi asincroni superati. Backend: `duplicate-source` restituisce anche `status`.

**Tech Stack:** React 19, TypeScript strict, Vite, Vitest (ambiente node), NestJS (backend), Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-18-admin-url-routing-design.md`

## Global Constraints

- Nessuna dipendenza nuova (niente react-router).
- Path reali con History API; mappa indirizzi esattamente come la tabella della spec (`/`, `/campagne`, `/campagne/:id`, `/campagne/nuova`, `/campagne/nuova/singolo`, `/campagne/:id/bozza`, `/statistiche`, `/notifiche`, `/domicili/cerca`, `/domicili/verifica`, `/template`, `/impostazioni[/:tab]`, `/audit`, `/arricchimento`, `/aiuto[#slug]`, `/send/iun`, `/reinvio/:jobId`).
- `:id` e `:jobId` UUID validi, altrimenti route sconosciuta → dashboard con `replace`.
- `/impostazioni` canonico per il tab `personalizzazione`.
- `setView` non deve esistere a fine lavoro; `view` è derivata dalla route.
- `navigate` mai chiamato dentro un effetto; `pushState`/`replaceState` solo dentro `navigate`.
- Ogni modifica visibile all'operatore aggiorna `apps/frontend-admin/public/guida/guida.md` con la data in testa (regola repo).
- Rilascio: patch (nessuna migration), numero da confermare con l'utente prima del tag.

## Comandi (dalla root, Git Bash, path con case esatto `comunicaPA`)

Se `docker compose exec frontend-admin` o i `docker run` sotto danno `MODULE_NOT_FOUND`/vitest mancante: `docker compose build frontend-admin`, poi ricreare il volume `comunicapa_admin_node_modules` (procedura CLAUDE.md) e `docker compose ps` per i sibling.

- **TEST-ADMIN**: `A=apps/frontend-admin; for tz in UTC Europe/Rome; do MSYS_NO_PATHCONV=1 docker run --rm -e TZ=$tz -v "$(pwd)/$A/src:/app/$A/src" -v "$(pwd)/$A/tests:/app/$A/tests" -v "$(pwd)/$A/vitest.config.ts:/app/$A/vitest.config.ts" -v comunicapa_admin_node_modules:/app/node_modules -w /app/$A comunicapa/frontend-admin:dev node_modules/.bin/vitest run; done`
- **TSC-ADMIN**: `docker compose exec frontend-admin node_modules/.bin/tsc -p tsconfig.app.json --noEmit && docker compose exec frontend-admin node_modules/.bin/tsc -p tsconfig.test.json --noEmit` (il secondo vede `tests/` solo con l'immagine ricostruita: in alternativa `docker run` come TEST-ADMIN con `tsc -p tsconfig.test.json --noEmit`)
- **LINT-ADMIN**: `docker compose exec frontend-admin node_modules/.bin/eslint src`
- **GUIDA**: `cd apps/frontend-admin && node scripts/check-guida.mjs` (se Node non c'è sull'host: `docker run` dell'immagine dev con `scripts/` e `public/` montati)
- **TEST-BACKEND**: `docker compose exec backend node_modules/.bin/vitest run campaigns.service route-security` e suite completa `docker compose exec backend node_modules/.bin/vitest run` (baseline: 1 fallimento noto in `app.controller.spec.ts`).
- **E2E**: `bash e2e/run.sh` (stack di produzione di prova; per provare questo branch servono immagini costruite dal branch — vedi Task 8).

## Review Focus

1. Link diretto da sloggato → login → la vista richiesta si carica senza un 401 spurio che riporta al login (closure del token).
2. Indietro (o clic su altra voce) mentre una bozza sta caricando: il prefill finito tardi non riporta nel wizard né scrive stato.
3. Indietro dopo il lancio riuscito di una campagna non riapre il wizard sulla campagna lanciata.
4. Tornando dal reinvio (`/reinvio/:jobId`) al dettaglio campagna i filtri dei destinatari sono intatti.
5. In dev (StrictMode) un ingresso su `/campagne/:id/bozza` scarica la bozza una volta sola e un 404 mostra un solo messaggio.

---

### Task 1: Mappa indirizzi (`src/routes.ts`)

**Files:**
- Create: `apps/frontend-admin/src/routes.ts`
- Modify: `apps/frontend-admin/src/App.tsx:66` (tipo `SettingsTab` spostato in `routes.ts` e importato)
- Modify: `apps/frontend-admin/src/guida.ts:35` (`GUIDA_PER_VISTA: Partial<Record<View, string>>`)
- Test: `apps/frontend-admin/tests/routes.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type View = 'dashboard' | 'invio-massivo' | 'invio-massivo-wizard' | 'statistiche' | 'notifiche-ricerca' | 'cerca-domicilio' | 'verifica-domicili' | 'template-dashboard' | 'impostazioni' | 'campaign-detail' | 'audit-logs' | 'arricchimento' | 'guida' | 'ricerca-iun-send' | 'reinvio-esito';
  export type SettingsTab = /* unione identica a App.tsx:66 */;
  export const SETTINGS_TABS: readonly SettingsTab[];
  export type WizardMode = 'massivo' | 'singolo';
  export type Route =
    | { view: Exclude<View, 'campaign-detail' | 'invio-massivo-wizard' | 'impostazioni' | 'guida' | 'reinvio-esito'> }
    | { view: 'campaign-detail'; campaignId: string }
    | { view: 'invio-massivo-wizard'; draftId: null; wizardMode: WizardMode }
    | { view: 'invio-massivo-wizard'; draftId: string }
    | { view: 'impostazioni'; settingsTab: SettingsTab | null }   // null = personalizzazione (canonico)
    | { view: 'guida'; guidaAnchor: string | null }
    | { view: 'reinvio-esito'; resendJobId: string };
  export function routeToPath(route: Route): string;            // hash incluso per guida
  export function pathToRoute(pathname: string, hash?: string): Route | null;
  export function routeKey(route: Route): string;               // = routeToPath(route)
  export const ADMIN_ONLY_VIEWS: ReadonlySet<View>;             // {'impostazioni'}
  export const VIEW_TITLES: Record<View, string>;               // testi del menu
  export function isPlainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }): boolean;
  ```

- [ ] **Step 1: Write the failing tests** in `tests/routes.spec.ts`

```ts
const ID = '3f2b8c1e-5a6d-4e7f-9a0b-1c2d3e4f5a6b';
it.each<[Route, string]>([
  [{ view: 'dashboard' }, '/'],
  [{ view: 'invio-massivo' }, '/campagne'],
  [{ view: 'campaign-detail', campaignId: ID }, `/campagne/${ID}`],
  [{ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, '/campagne/nuova'],
  [{ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' }, '/campagne/nuova/singolo'],
  [{ view: 'invio-massivo-wizard', draftId: ID }, `/campagne/${ID}/bozza`],
  [{ view: 'statistiche' }, '/statistiche'], [{ view: 'notifiche-ricerca' }, '/notifiche'],
  [{ view: 'cerca-domicilio' }, '/domicili/cerca'], [{ view: 'verifica-domicili' }, '/domicili/verifica'],
  [{ view: 'template-dashboard' }, '/template'], [{ view: 'audit-logs' }, '/audit'],
  [{ view: 'arricchimento' }, '/arricchimento'], [{ view: 'ricerca-iun-send' }, '/send/iun'],
  [{ view: 'impostazioni', settingsTab: null }, '/impostazioni'],
  [{ view: 'impostazioni', settingsTab: 'smtp' }, '/impostazioni/smtp'],
  [{ view: 'guida', guidaAnchor: null }, '/aiuto'],
  [{ view: 'guida', guidaAnchor: 'gestire-i-template' }, '/aiuto#gestire-i-template'],
  [{ view: 'reinvio-esito', resendJobId: ID }, `/reinvio/${ID}`],
])('andata e ritorno %j ↔ %s', (route, path) => {
  expect(routeToPath(route)).toBe(path);
  const [p, h] = path.split('#');
  expect(pathToRoute(p, h ? `#${h}` : '')).toEqual(route);
});
it('slash finale ignorato', () => expect(pathToRoute('/campagne/')).toEqual({ view: 'invio-massivo' }));
it('UUID non valido -> null', () => {
  expect(pathToRoute('/campagne/abc')).toBeNull();
  expect(pathToRoute('/campagne/abc/bozza')).toBeNull();
  expect(pathToRoute('/reinvio/123')).toBeNull();
});
it('nuova non è un id', () => expect(pathToRoute('/campagne/nuova')).toMatchObject({ draftId: null }));
it('tab non valido o personalizzazione -> impostazioni canonico', () => {
  expect(pathToRoute('/impostazioni/xyz')).toEqual({ view: 'impostazioni', settingsTab: null });
  expect(pathToRoute('/impostazioni/personalizzazione')).toEqual({ view: 'impostazioni', settingsTab: null });
});
it('/guida non è la vista Guida', () => expect(pathToRoute('/guida')).toBeNull());
it('sconosciuto -> null', () => expect(pathToRoute('/foo/bar')).toBeNull());
it('ancora codificata', () => expect(pathToRoute('/aiuto', '#date%20e%20termini')).toEqual({ view: 'guida', guidaAnchor: 'date e termini' }));
it('isPlainClick', () => {
  const base = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
  expect(isPlainClick(base)).toBe(true);
  for (const k of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey', 'defaultPrevented'] as const) expect(isPlainClick({ ...base, [k]: true })).toBe(false);
  expect(isPlainClick({ ...base, button: 1 })).toBe(false);
});
it('VIEW_TITLES copre ogni vista, ADMIN_ONLY solo impostazioni', () => {
  expect(Object.keys(VIEW_TITLES)).toHaveLength(15);
  expect([...ADMIN_ONLY_VIEWS]).toEqual(['impostazioni']);
});
```

- [ ] **Step 2: Run TEST-ADMIN** — Expected: FAIL, modulo `../src/routes` non trovato.
- [ ] **Step 3: Implement `src/routes.ts`**; sposta `SettingsTab` da `App.tsx:66` (import in App); `GUIDA_PER_VISTA: Partial<Record<View, string>>`. `VIEW_TITLES` dai testi del menu (`App.tsx` ~10270-10520).
- [ ] **Step 4: Run TEST-ADMIN, TSC-ADMIN, LINT-ADMIN** — Expected: verdi.
- [ ] **Step 5: Commit** `feat(admin): mappa indirizzi delle viste`

---

### Task 2: Regole di navigazione (`src/navigation.ts`)

**Files:**
- Create: `apps/frontend-admin/src/navigation.ts`
- Test: `apps/frontend-admin/tests/navigation.spec.ts`

**Interfaces:**
- Consumes: `Route`, `WizardMode`, `routeKey`, `ADMIN_ONLY_VIEWS`, `routeToPath` (Task 1).
- Produces:
  ```ts
  export type NavOrigin = 'click' | 'pop' | 'boot' | 'auto';
  export type NavIntent = 'new-wizard' | 'duplicate' | 'leave-wizard' | 'redirect' | undefined;  // redirect: rinvii d'errore/guardie e cambio tab — replace, nessun reset, nessuno scroll
  export type Tri = 'unknown' | 'yes' | 'no';
  export interface NavContext {
    origin: NavOrigin; intent?: NavIntent; current: Route | null;
    role: string | null; sendIunLookup: Tri;
    wizardInMemory: { mode: WizardMode; campaignId: string | null } | null;
  }
  export interface NavDecision { route: Route; history: 'push' | 'replace' | 'none'; resetWizard: boolean; resetViewState: boolean; scrollTop: boolean; }
  export function resolveNavigation(target: Route | null, ctx: NavContext): NavDecision;
  export interface HistoryPort { push(path: string): void; replace(path: string): void; current(): { pathname: string; hash: string }; onPop(cb: () => void): () => void; }
  export function browserHistory(win?: Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'>): HistoryPort;
  ```

- [ ] **Step 1: Write the failing tests** — un `it` per regola, con `ctx` base `{ origin: 'click', current: { view: 'dashboard' }, role: 'admin', sendIunLookup: 'yes', wizardInMemory: null }`:

```ts
const ID = '3f2b8c1e-5a6d-4e7f-9a0b-1c2d3e4f5a6b';
const wizNew = { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' } as const;
const bozza = { view: 'invio-massivo-wizard', draftId: ID } as const;
it('target null -> dashboard replace', () => expect(resolveNavigation(null, ctx())).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' }));
it('click verso altra vista -> push, scrollTop, resetViewState', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx())).toMatchObject({ history: 'push', scrollTop: true, resetViewState: true, resetWizard: false }));
it('pop -> none, niente reset, niente scroll', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ origin: 'pop' }))).toMatchObject({ history: 'none', scrollTop: false, resetViewState: false }));
it('boot -> replace (normalizza indirizzo)', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ origin: 'boot', current: null })).history).toBe('replace'));
it('stessa chiave su click -> none, niente reset', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ current: { view: 'audit-logs' } }))).toMatchObject({ history: 'none', resetViewState: false }));
it('operatore su impostazioni -> dashboard replace', () => expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx({ role: 'user' }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' }));
it('IUN unknown resta, no -> dashboard replace', () => {
  expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ sendIunLookup: 'unknown' })).route.view).toBe('ricerca-iun-send');
  expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ sendIunLookup: 'no' }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' });
});
it('dentro il wizard verso bozza -> replace (primo salvataggio, gruppo)', () => expect(resolveNavigation(bozza, ctx({ origin: 'auto', current: wizNew })).history).toBe('replace'));
it('da lista verso bozza (Riprendi) -> push', () => expect(resolveNavigation(bozza, ctx({ current: { view: 'invio-massivo' } })).history).toBe('push'));
it('leave-wizard (lancio riuscito, annulla) -> replace', () => expect(resolveNavigation({ view: 'dashboard' }, ctx({ origin: 'auto', intent: 'leave-wizard', current: bozza })).history).toBe('replace'));
it('redirect -> replace senza reset né scroll', () => expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'redirect', current: { view: 'campaign-detail', campaignId: ID } }))).toMatchObject({ history: 'replace', resetViewState: false, scrollTop: false }));
it('new-wizard da menu -> resetWizard', () => expect(resolveNavigation(wizNew, ctx({ intent: 'new-wizard' })).resetWizard).toBe(true));
it('duplicate -> nuova senza reset', () => expect(resolveNavigation(wizNew, ctx({ intent: 'duplicate' })).resetWizard).toBe(false));
it('pop su nuova con wizard non salvato stessa modalità -> nessun reset', () => expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: { mode: 'massivo', campaignId: null } })).resetWizard).toBe(false));
it('pop su nuova senza wizard in memoria o altra modalità -> reset', () => {
  expect(resolveNavigation(wizNew, ctx({ origin: 'pop' })).resetWizard).toBe(true);
  expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: { mode: 'singolo', campaignId: null } })).resetWizard).toBe(true);
});
it('browserHistory con finto window: push/replace/current/onPop', () => {
  // finto: history.pushState/replaceState registrano le chiamate; location {pathname, hash}; addEventListener('popstate')
  // assert: push('/campagne') chiama pushState(null,'','/campagne'); onPop cb invocata su evento; unsubscribe rimuove il listener
});
```

- [ ] **Step 2: Run TEST-ADMIN** — Expected: FAIL, modulo non trovato.
- [ ] **Step 3: Implement `resolveNavigation` e `browserHistory`** in `src/navigation.ts`. Ordine di valutazione: null → guardie (admin, IUN: sempre replace) → stessa chiave → `redirect` → history per origin/intent/wizard → reset → scroll. `wizNew` + `pop` senza wizard in memoria = reset (nessuno stato da mostrare).
- [ ] **Step 4: Run TEST-ADMIN, TSC-ADMIN, LINT-ADMIN** — Expected: verdi.
- [ ] **Step 5: Commit** `feat(admin): regole di navigazione e adattatore history`

---

### Task 3: Backend — stato nella sorgente bozza

**Files:**
- Modify: `apps/backend/src/campaigns/campaigns.service.ts:394-410` (`getDuplicateSource` restituisce anche `status: Campaign['status']`)
- Test: `apps/backend/src/campaigns/campaigns.service.spec.ts:3925-3990`

- [ ] **Step 1: Failing test** — nel `describe('CampaignsService.getDuplicateSource')` esistente, la campagna fittizia ha `status: 'queued'` e il risultato `toMatchObject({ status: 'queued' })`.
- [ ] **Step 2: Run** `docker compose exec backend node_modules/.bin/vitest run campaigns.service` — Expected: FAIL su `status`.
- [ ] **Step 3: Implement** aggiunta di `status` al tipo di ritorno e all'oggetto.
- [ ] **Step 4: Run** TEST-BACKEND (mirato + `tsc --noEmit` + `tsc -p tsconfig.spec.json --noEmit`) — Expected: verdi; `route-security.inventory.spec.ts` invariato (stessa route).
- [ ] **Step 5: Commit** `feat(campaigns): duplicate-source espone lo stato della campagna`

---

### Task 4: Route come unico stato di navigazione in `App.tsx`

**Files:**
- Modify: `apps/frontend-admin/src/App.tsx` (stato `view` 1664; tutte le `setView`; chiamanti di `handleCampaignClick`, `handleResumeDraft`, `openResendJob`, `openGuida`, `handleDuplicateCampaign`; `handleLogin` 3611; `handleLogout` 3656; menu ~10250-10520)

**Interfaces:**
- Consumes: Task 1, Task 2, `status` di Task 3 (usato in Task 5).
- Produces (dentro `App`, usati da Task 5-7):
  ```ts
  const [route, setRoute] = useState<Route>(...);   // iniziale = pathToRoute(location) ?? dashboard
  const view: View = route.view;
  const navEpoch = useRef(0);
  function navigate(target: Route | null, opts?: { origin?: NavOrigin; intent?: NavIntent }): void;
  ```

- [ ] **Step 1: Sostituisci lo stato.** `useState<View>` → `route`/`setRoute` + `const view = route.view`. Rimuovi `setView`: `tsc` elenca ogni chiamata da migrare (è la checklist del task).
- [ ] **Step 2: `navigate`.** Costruisce `NavContext` dai valori del render corrente (`role`, flag IUN, `wizSingleMode`/`wizCampaignId` per `wizardInMemory`), chiama `resolveNavigation`, poi nell'ordine: `navEpoch.current++`, push/replace via `browserHistory()`, `resetWizard()` se `resetWizard`, reset di stato d'ingresso se `resetViewState` (pagina audit a 1, pulizia Cerca domicilio, filtri/pagina destinatari del dettaglio — oggi negli onClick 10333, 10377 e in `handleCampaignClick` 9527-9544), `window.scrollTo(0, 0)` se `scrollTop`, `setRoute(decision.route)`.
- [ ] **Step 3: Migra le chiamate.** Ogni `setView(x)` di navigazione → `navigate({ view: x, … })` con l'intent giusto: menu "Nuovo invio massivo/singolo" → `intent: 'new-wizard'`; fine lancio `9400-9403` e "Annulla" wizard non salvato (10907) → `origin: 'auto', intent: 'leave-wizard'`; `handleDuplicateCampaign` → `intent: 'duplicate'`. I chiamanti di `handleCampaignClick` (17), `handleResumeDraft` (4), `openResendJob` (3), `openGuida` (2) diventano `navigate(...)`; i gestori perdono la parte di navigazione (il caricamento si sposta in Task 5 — finché Task 5 non è fatto, chiamano il caricatore subito dopo `navigate`).
- [ ] **Step 4: `popstate` e avvio.** Un solo effetto monta `browserHistory().onPop(() => { navEpoch.current++; setRoute(...) })` usando `pathToRoute(location.pathname, location.hash)`; nessuno stato letto nella closure. All'avvio con token: `resolveNavigation(..., { origin: 'boot' })` applicata una volta (correzione indirizzo con replace). `handleLogin`: nessuna navigazione, solo token/ruolo (la route resta quella dell'indirizzo).
- [ ] **Step 5: `handleLogout(reason: 'voluntary' | 'expired')`.** `voluntary` (Esci, 10478) → `navigate({ view: 'dashboard' }, { origin: 'auto' })` con replace; `expired` (apiFetch 3681, 3455, 3521, 4715 — verificare ciascuno) → l'indirizzo resta.
- [ ] **Step 6: Run TSC-ADMIN, LINT-ADMIN, TEST-ADMIN** — Expected: verdi, `grep -n "setView" src/App.tsx` vuoto.
- [ ] **Step 7: Verifica Playwright (stack dev, http://localhost:3000, admin/admin):** clic su ogni voce del menu aggiorna l'indirizzo; Indietro/Avanti tornano alle viste; refresh su `/statistiche`, `/audit`, `/impostazioni/smtp` resta lì; operator su `/impostazioni` → `/`; `/foo` → `/`; nessun errore in console.
- [ ] **Step 8: Commit** `feat(admin): la vista è derivata dall'indirizzo`

---

### Task 5: Caricamenti per vista, epoca, bozza nell'indirizzo

**Files:**
- Modify: `apps/frontend-admin/src/App.tsx` (`handleCampaignClick` ~9503, `fetchCampaignDetail` 4751, `handleResumeDraft` 8568, `prefillWizardFrom` 8341, `syncManualBucket` 7792, effetto arricchimento→bozza 4301, render wizard)

**Interfaces:**
- Consumes: `route`, `navigate`, `navEpoch` (Task 4); `status` (Task 3).
- Produces: `loadCampaignDetail(id: string, epoch: number): Promise<void>`, `loadDraft(id: string, epoch: number): Promise<void>`, stato `wizLoadingDraft: boolean`.

- [ ] **Step 1: Dettaglio campagna.** Parte di caricamento di `handleCampaignClick` → `loadCampaignDetail`. Effetto su `[route.view === 'campaign-detail' ? route.campaignId : null, token]` con guardia idempotente (`useRef` ultima chiave+token) e controllo epoca dopo ogni `await`. Se `selectedCampaignId === id` è già in memoria: solo aggiornamento dati, nessun reset (Review Focus 4). 404/non accessibile → comportamento di `fetchCampaignDetail` 4756-4762 con `navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' })`.
- [ ] **Step 2: Bozza.** `handleResumeDraft`+`prefillWizardFrom` → `loadDraft(id, epoch)`: passa da `apiFetch`; legge `status` e se ≠ `'draft'` → `navigate({ view: 'campaign-detail', campaignId: id }, { origin: 'auto', intent: 'redirect' })`; 404 → `CAMPAIGN_NOT_ACCESSIBLE_MESSAGE` + Lista Campagne; altro errore → messaggio + Lista Campagne (entrambi `intent: 'redirect'`); controllo epoca dopo ogni `await` (download e parse CSV compresi) prima di ogni `set*` del wizard. Effetto su `[route bozza ? draftId : null, token]` con guardia idempotente; se `wizCampaignId === draftId` già in memoria non ricarica. `wizLoadingDraft` mostra "Caricamento bozza…" al posto del wizard.
- [ ] **Step 3: Indirizzo ← wizard.** Effetto su `[view, wizCampaignId]`: se `view === 'invio-massivo-wizard'` e `wizCampaignId` non nullo e la route non è già `bozza` di quell'id → `navigate({ view: 'invio-massivo-wizard', draftId: wizCampaignId }, { origin: 'auto' })` (Task 2 dà replace dentro il wizard). Eccezione al vincolo "navigate mai in un effetto": ammessa solo qui, con commento, perché reagisce a un id assegnato dal server e non a un render; guardata da "route già uguale".
- [ ] **Step 4: Flussi asincroni che navigano.** Fine lancio (9400-9403), `syncManualBucket`, effetto arricchimento→bozza (4301): leggono l'epoca all'inizio e non navigano se è cambiata.
- [ ] **Step 5: Run TSC-ADMIN, LINT-ADMIN, TEST-ADMIN** — Expected: verdi.
- [ ] **Step 6: Verifica Playwright:** refresh su `/campagne/<id>` e `/campagne/<id>/bozza` (bozza reale del DB dev); Riprendi da lista → Indietro torna alla lista; lancio → Indietro non riapre il wizard (Review Focus 3); Indietro-Indietro veloce durante "Caricamento bozza…" non riporta nel wizard (Review Focus 2, rete rallentata con `page.route`); `/campagne/<id di campagna lanciata>/bozza` → dettaglio; dettaglio con filtri → reinvio → Indietro: filtri intatti (Review Focus 4); in dev una sola richiesta a `duplicate-source` per ingresso e un solo messaggio su 404 (Review Focus 5); login da link diretto a `/campagne/<id>` senza ritorno al login (Review Focus 1).
- [ ] **Step 7: Commit** `feat(admin): caricamenti per vista e bozza nell'indirizzo`

---

### Task 6: Comportamenti di contorno

**Files:**
- Modify: `apps/frontend-admin/src/App.tsx` (flag IUN 3774-3779, branding/titolo 2543-2548, finestre sovrapposte 14133 e simili, tab Impostazioni 16794, `openGuida` 1694)

- [ ] **Step 1: IUN a tre stati.** `sendIunLookupEnabled: boolean` → `Tri`; iniziale `'unknown'`, risposta → `'yes'|'no'`, errore di rete → resta `'unknown'`. Il rinvio in dashboard (3777-3779) diventa `navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'redirect' })` quando il flag passa a `'no'` con vista IUN; con `'unknown'` la vista mostra un segnaposto di caricamento.
- [ ] **Step 2: Titolo.** Un solo effetto su `[view, brandName, campaign?.name]`: `${titolo vista} — ${ente} — ComunicaPA Admin` (dettaglio: nome campagna come titolo vista); rimuovi la scrittura del titolo in 2543-2548 (resta il salvataggio del nome ente).
- [ ] **Step 3: Finestre sovrapposte.** In `navigate` e nel listener `popstate`: chiudi `notifDetail` e le altre finestre globali (cercare gli stati di modali/overlay a livello App: `grep -n "Modal\|Overlay\|Detail(null)"`; elencare nel commit).
- [ ] **Step 4: Impostazioni.** Clic su un tab → `navigate({ view: 'impostazioni', settingsTab: t === 'personalizzazione' ? null : t })` con `{ origin: 'auto', intent: 'redirect' }` (replace, nessun reset), mantenendo `setEditingMailConfig(null)` per smtp/pec e `fetchEngines()` per `motori`; `activeSettingsTab` derivato dalla route.
- [ ] **Step 5: Guida.** `openGuida(anchor)` → `navigate({ view: 'guida', guidaAnchor: anchor ?? null })`; la vista Guida legge l'ancora dalla route (sostituisce lo stato `guidaAnchor` 1671).
- [ ] **Step 6: Run TSC-ADMIN, LINT-ADMIN, TEST-ADMIN** — Expected: verdi.
- [ ] **Step 7: Verifica Playwright:** refresh su `/send/iun` con funzione attiva resta lì; titolo della scheda per 3 viste; Dettaglio Notifica aperto + Indietro lo chiude; tab Impostazioni → indirizzo cambia, Indietro esce da Impostazioni (nessuna voce per tab); `/aiuto#gestire-i-template` apre la sezione.
- [ ] **Step 8: Commit** `feat(admin): IUN, titolo, finestre e tab con l'indirizzo`

---

### Task 7: Link veri

**Files:**
- Modify: `apps/frontend-admin/src/App.tsx` (menu ~10250-10520, marchio 10254, `<a>` campagna 14021/14084/18695/20167, bottone "? Guida" topbar 10457-10461)

- [ ] **Step 1:** Helper locale `linkProps(route: Route, opts?)` → `{ href: routeToPath(route), onClick: (e) => { if (!isPlainClick(e)) return; e.preventDefault(); navigate(route, opts); } }`.
- [ ] **Step 2:** Applica a tutte le voci del menu (con l'intent di Task 4), al marchio (`<div onClick>` → `<a>`), agli `<a>` verso campagne elencati, al bottone "? Guida" (`/aiuto#<ancora>` da `GUIDA_PER_VISTA`). Le `<tr onClick>` della Lista Campagne restano.
- [ ] **Step 3: Run TSC-ADMIN, LINT-ADMIN, TEST-ADMIN** — Expected: verdi.
- [ ] **Step 4: Verifica Playwright:** Ctrl+clic su "Statistiche" e su un link campagna in Registro Attività apre una nuova scheda sull'indirizzo giusto (nuova scheda: login già valido da localStorage); clic semplice resta nella scheda.
- [ ] **Step 5: Commit** `feat(admin): menu e link campagna come link veri`

---

### Task 8: Guida operatori ed E2E

**Files:**
- Modify: `apps/frontend-admin/public/guida/guida.md` (data in testa → 2026-12-18; nuova sottosezione in "Operazioni frequenti": `### Usare indirizzi, Indietro e link`)
- Create: `e2e/tests/admin-urls.spec.ts`

- [ ] **Step 1: Guida.** Testo breve: ogni pagina ha il suo indirizzo, Indietro/Avanti, refresh resta sulla pagina, bozze riaperte dall'indirizzo, link da mandare ai colleghi (vedono solo ciò che il loro profilo permette), Ctrl+clic per nuova scheda, Guida su `/aiuto`. Run GUIDA — Expected: OK.
- [ ] **Step 2: E2E** con `loginAdmin`/`sidebarLink` di `e2e/fixtures/ui.ts`:
  - `refresh sul dettaglio campagna resta sul dettaglio` (campagna creata via `Api` di `fixtures/api.ts`, `page.goto(`${ADMIN_URL}/campagne/${id}`)`, reload, titolo campagna visibile);
  - `link diretto da sloggato: login poi vista richiesta` (`page.goto(`${ADMIN_URL}/statistiche`)`, login, vista Statistiche visibile, indirizzo invariato);
  - `Indietro dopo il lancio non riapre il wizard` (riusa il flusso di `operator-email-campaign.spec.ts` fino al lancio, `page.goBack()`, il wizard non è visibile).
- [ ] **Step 3:** Typecheck E2E: `docker run` come da `tests.yml` (`pnpm --filter @comunicapa/e2e run typecheck`) — Expected: verde. L'esecuzione completa avviene nella merge queue (job `e2e` di `release.yml` costruisce le immagini del branch).
- [ ] **Step 4: Run suite completa** TEST-ADMIN, TSC-ADMIN, LINT-ADMIN, TEST-BACKEND completa (baseline nota) — Expected: verdi.
- [ ] **Step 5: Commit** `docs(guida): indirizzi e Indietro nel backoffice; e2e indirizzi`
