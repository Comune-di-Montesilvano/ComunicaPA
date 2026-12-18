# Portale cittadini — animazioni e micro-interazioni Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aggiungere animazioni e micro-interazioni al portale cittadini (`apps/frontend-citizen`) secondo le regole approvate, senza dipendenze nuove.

**Architecture:** Token motion in `tokens.css`, tutto lo stile di animazione in un nuovo `motion.css` (importato per ultimo), un helper puro `withViewTransition` per lo shared layout elenco→dettaglio, e una funzione pura `recordDownload` per l'aggiornamento ottimistico del contatore download. `App.tsx` cambia solo per agganciare classi, helper e stato "Scaricato".

**Tech Stack:** React 19, Vite, CSS puro, View Transitions API (`document.startViewTransition`), Vitest (ambiente node).

**Spec:** `docs/superpowers/specs/2026-12-18-citizen-motion-design.md`

## Global Constraints

- Nessuna dipendenza nuova in `package.json`.
- Niente dark mode sul portale cittadini.
- Durate: `--motion-fast: 120ms`, `--motion-base: 220ms`, `--motion-enter: 320ms`.
- Hover, selezione, paginazione, cambio filtro: istantanei o ≤ `--motion-fast`; nessuno stagger fuori dal primo caricamento.
- `prefers-reduced-motion: reduce` → nessuna animazione/transizione percepibile e nessuna view transition.
- Browser senza `document.startViewTransition` → aggiornamento istantaneo, nessun errore.
- Target touch ≥ 44px su `(pointer: coarse)`.
- Copy UI: "Scarica" → "Scaricato" per 2000 ms dopo download riuscito.

## Comandi (dalla root, Git Bash)

Il servizio `frontend-citizen` può non essere attivo: si usa l'immagine dev con `docker run` (come da CLAUDE.md).

```bash
# Test unitari, entrambi i fusi
A=apps/frontend-citizen; for tz in UTC Europe/Rome; do MSYS_NO_PATHCONV=1 docker run --rm -e TZ=$tz -v "$(pwd)/$A/src:/app/$A/src" -v "$(pwd)/$A/tests:/app/$A/tests" -v "$(pwd)/$A/vitest.config.ts:/app/$A/vitest.config.ts" -v comunicapa_citizen_node_modules:/app/node_modules -w /app/$A comunicapa/frontend-citizen:dev node_modules/.bin/vitest run; done

# Type-check app e test
A=apps/frontend-citizen; for p in tsconfig.app.json tsconfig.test.json; do MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd)/$A/src:/app/$A/src" -v "$(pwd)/$A/tests:/app/$A/tests" -v comunicapa_citizen_node_modules:/app/node_modules -w /app/$A comunicapa/frontend-citizen:dev node_modules/.bin/tsc -p $p --noEmit; done

# Lint
A=apps/frontend-citizen; MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd)/$A/src:/app/$A/src" -v "$(pwd)/$A/tests:/app/$A/tests" -v comunicapa_citizen_node_modules:/app/node_modules -w /app/$A comunicapa/frontend-citizen:dev node_modules/.bin/eslint src tests
```

Riferiti sotto come **TEST**, **TSC**, **LINT**. Verifica visiva: `docker compose up -d frontend-citizen` (poi `docker compose ps` per controllare che nessun sibling sia in crash-loop), browser su `http://localhost:3001`, login simulatore (`LDAP_HOST=mock`).

## Review Focus

1. Dettaglio già aperto + clic su un'altra comunicazione → nessun `view-transition-name` duplicato (la transizione verrebbe abortita con errore in console): nessun errore, contenuto si aggiorna.
2. Download fallito (rete/500) → contatore torna al valore precedente, niente stato "Scaricato", errore mostrato come oggi (`alert`).
3. `startViewTransition` che lancia (es. `InvalidStateError` con transizione già in corso) → l'aggiornamento avviene comunque, una sola volta.
4. Doppio clic rapido su Scarica → nessuno stato "Scaricato" bloccato; timer azzerato al nuovo clic e al logout/unmount.
5. Reduced motion attivo → nessuna animazione (shimmer skeleton statico, nessun reveal, nessun morph).

---

### Task 1: Base motion (token, `motion.css`, reduced motion, helper View Transitions)

**Files:**
- Modify: `apps/frontend-citizen/src/assets/css/tokens.css` (blocco `:root`)
- Create: `apps/frontend-citizen/src/assets/css/motion.css`
- Modify: `apps/frontend-citizen/src/main.tsx` (import `motion.css` dopo `app.css`)
- Create: `apps/frontend-citizen/src/lib/view-transition.ts`
- Test: `apps/frontend-citizen/tests/view-transition.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface TransitionEnv {
    startViewTransition?: (cb: () => void) => unknown;
    prefersReducedMotion: boolean;
    flushSync: (fn: () => void) => void;
  }
  export interface SharedElement { el: { style: { viewTransitionName: string } } | null; name: string }
  export function browserTransitionEnv(): TransitionEnv;
  export function withViewTransition(update: () => void, shared?: SharedElement, env?: TransitionEnv): void;
  ```
  `env` default = `browserTransitionEnv()` (usa `document.startViewTransition?.bind(document)`, `matchMedia('(prefers-reduced-motion: reduce)').matches`, `flushSync` di `react-dom`; in assenza di `document`/`matchMedia` → niente transizione).
- Produces (CSS): token `--motion-fast`, `--motion-base`, `--motion-enter`, `--ease-out: cubic-bezier(.2,.8,.2,1)`, `--ease-spring: cubic-bezier(.34,1.56,.64,1)`; keyframes `mo-pop-in`, `mo-reveal-down`, `mo-reveal-left`, `mo-slide-in-right`, `mo-pulse`, `mo-shimmer`, `mo-draw` usati dai task successivi.

- [ ] **Step 1: Write the failing tests** in `tests/view-transition.spec.ts`

```ts
const el = () => ({ style: { viewTransitionName: '' } });
const env = (over: Partial<TransitionEnv> = {}): TransitionEnv =>
  ({ prefersReducedMotion: false, flushSync: (fn) => fn(), ...over });

it('senza startViewTransition: update sincrono, nome condiviso non toccato', () => {
  const u = vi.fn(); const e = el();
  withViewTransition(u, { el: e, name: 'notif-subject' }, env());
  expect(u).toHaveBeenCalledTimes(1);
  expect(e.style.viewTransitionName).toBe('');
});
it('reduced motion: niente transizione', () => {
  const start = vi.fn(); const u = vi.fn();
  withViewTransition(u, undefined, env({ startViewTransition: start, prefersReducedMotion: true }));
  expect(start).not.toHaveBeenCalled(); expect(u).toHaveBeenCalledTimes(1);
});
it('supportata: nome messo prima, tolto dentro il callback prima di update, update via flushSync', () => {
  const e = el(); const seen: string[] = []; const flush = vi.fn((fn: () => void) => fn());
  const start = vi.fn((cb: () => void) => { seen.push(e.style.viewTransitionName); cb(); });
  withViewTransition(() => seen.push(`update:${e.style.viewTransitionName}`), { el: e, name: 'notif-subject' },
    env({ startViewTransition: start, flushSync: flush }));
  expect(seen).toEqual(['notif-subject', 'update:']);
  expect(flush).toHaveBeenCalledTimes(1);
});
it('startViewTransition che lancia: update eseguito una volta, nome ripulito', () => {
  const e = el(); const u = vi.fn();
  withViewTransition(u, { el: e, name: 'x' }, env({ startViewTransition: () => { throw new Error('InvalidStateError'); } }));
  expect(u).toHaveBeenCalledTimes(1); expect(e.style.viewTransitionName).toBe('');
});
it('shared con el null: transizione senza errori', () => {
  const start = vi.fn((cb: () => void) => cb()); const u = vi.fn();
  withViewTransition(u, { el: null, name: 'x' }, env({ startViewTransition: start }));
  expect(start).toHaveBeenCalledTimes(1); expect(u).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run TEST** — Expected: FAIL, modulo `../src/lib/view-transition` non trovato.

- [ ] **Step 3: Implement `withViewTransition` e `browserTransitionEnv`** in `src/lib/view-transition.ts`. Se `startViewTransition` lancia prima di aver chiamato il callback: ripulire il nome ed eseguire `update()` direttamente (guardia "già eseguito" per non chiamarlo due volte).

- [ ] **Step 4: Run TEST** — Expected: PASS (inclusi i test esistenti).

- [ ] **Step 5: Token e `motion.css`.** Token in `tokens.css` come da Interfaces. In `motion.css`: le keyframes elencate (reveal = `clip-path: inset(...)` da chiuso ad aperto; `mo-draw` = `stroke-dashoffset` → 0; `mo-pulse` = scale 1 → 1.06 → 1 con `--ease-spring`); `::view-transition-old(root)`/`::view-transition-new(root)` a `--motion-base`; `::view-transition-group(notif-subject)` a `--motion-enter` `--ease-out`; blocco finale `@media (prefers-reduced-motion: reduce)` che porta a `0.01ms` `animation-duration`/`transition-duration` di `*, *::before, *::after` con `animation-iteration-count: 1` e mette `animation: none` sugli pseudo-elementi `::view-transition-*`. Import in `main.tsx` dopo `app.css`.

- [ ] **Step 6: Run TSC e LINT** — Expected: nessun errore.

- [ ] **Step 7: Commit**

```bash
git add apps/frontend-citizen/src/lib/view-transition.ts apps/frontend-citizen/tests/view-transition.spec.ts apps/frontend-citizen/src/assets/css/tokens.css apps/frontend-citizen/src/assets/css/motion.css apps/frontend-citizen/src/main.tsx
git commit -m "feat(citizen): base animazioni — token, reduced motion, helper View Transitions"
```

---

### Task 2: Download — risposta ottimistica, pulse e crossfade icona

**Files:**
- Modify: `apps/frontend-citizen/src/lib/notification.ts`
- Create: `apps/frontend-citizen/src/components/CheckIcon.tsx`
- Modify: `apps/frontend-citizen/src/App.tsx` (`handleDownloadAttachment` ~489-523, bottone `.tile-btn` ~1424-1431)
- Modify: `apps/frontend-citizen/src/assets/css/motion.css`
- Test: `apps/frontend-citizen/tests/notification.spec.ts`

**Interfaces:**
- Consumes: keyframes `mo-pulse`, `mo-draw`, token motion (Task 1).
- Produces:
  ```ts
  export function recordDownload<T extends { extraData?: Record<string, unknown> }>(n: T, at: Date): T;
  export function CheckIcon(props: { className?: string }): React.JSX.Element; // SVG 16x16, path con classe "check-path", aria-hidden
  ```

- [ ] **Step 1: Write the failing tests** (nuovo `describe('recordDownload')` in `tests/notification.spec.ts`)

```ts
const at = new Date('2026-12-18T10:00:00.000Z');
it('senza extraData -> count 1 e downloaded_at ISO', () => {
  expect(recordDownload({}, at).extraData).toEqual({ download_count: 1, downloaded_at: '2026-12-18T10:00:00.000Z' });
});
it('incrementa count numerico o stringa', () => {
  expect(recordDownload({ extraData: { download_count: 3 } }, at).extraData?.['download_count']).toBe(4);
  expect(recordDownload({ extraData: { download_count: '3' } }, at).extraData?.['download_count']).toBe(4);
});
it('count non numerico -> 1', () => {
  expect(recordDownload({ extraData: { download_count: 'abc' } }, at).extraData?.['download_count']).toBe(1);
});
it('non muta input e conserva altre chiavi', () => {
  const n = { id: 'a', extraData: { download_count: 1, x: 'y' } };
  const out = recordDownload(n, at);
  expect(n.extraData.download_count).toBe(1);
  expect(out).toMatchObject({ id: 'a', extraData: { x: 'y', download_count: 2 } });
});
```

- [ ] **Step 2: Run TEST** — Expected: FAIL, `recordDownload` non esportata.

- [ ] **Step 3: Implement `recordDownload`** in `src/lib/notification.ts`.

- [ ] **Step 4: Run TEST** — Expected: PASS.

- [ ] **Step 5: `handleDownloadAttachment` ottimistico.** Al clic, prima del fetch: salvare `prev` (notifica dalla lista e `selectedNotif`), applicare `recordDownload(x, new Date())` alla voce in `notifications` e a `selectedNotif` se è la stessa. Su errore o `!res.ok`: ripristinare `prev`, poi `alert` come oggi. Su 401: `handleLogout(true)` come oggi. Su successo: aprire il blob come oggi, rimuovere la chiamata `fetchNotifications()`, mantenere il refetch del dettaglio come riconciliazione in background e, se ok, aggiornarne `selectedNotif` e copiare solo `extraData` sulla voce della lista. Poi `setJustDownloaded(\`${notifId}:${attachmentIndex}\`)` con timeout 2000 ms che lo azzera; un nuovo clic cancella il timeout precedente; il timeout va cancellato su unmount (ref + `useEffect` cleanup).

- [ ] **Step 6: Bottone `.tile-btn`.** Classe aggiuntiva `is-done` quando `justDownloaded === key`. Contenuto: `<span className={`icon-swap ${done ? 'is-swapped' : ''}`}><i className="fas fa-download icon-a" aria-hidden /> <CheckIcon className="icon-b" /></span>` + etichetta `Scarica`/`Scaricato` dentro `<span aria-live="polite">`. In `motion.css`: `.icon-swap` sovrappone le due icone (grid stack); `.icon-b` invisibile (`opacity:0; scale:.6; filter: blur(4px)`); con `.icon-swap.is-swapped` le due icone si scambiano (`--motion-base`, `--ease-out`) e la `.check-path` anima con `mo-draw`; `.tile-btn.is-done` sfondo verde (`--ms-green-600`) e `animation: mo-pulse var(--motion-enter) var(--ease-spring)`.

- [ ] **Step 7: Run TEST, TSC, LINT** — Expected: tutto verde.

- [ ] **Step 8: Verifica visiva.** Desktop: Scarica → contatore "Scaricato N volte" aggiornato subito, spunta che si disegna, rimbalzo, ritorno a "Scarica" dopo 2 s. Doppio clic rapido → stato non resta bloccato (Review Focus 4). Con DevTools offline → contatore torna indietro, `alert` (Review Focus 2).

- [ ] **Step 9: Commit**

```bash
git add apps/frontend-citizen/src/lib/notification.ts apps/frontend-citizen/tests/notification.spec.ts apps/frontend-citizen/src/components/CheckIcon.tsx apps/frontend-citizen/src/App.tsx apps/frontend-citizen/src/assets/css/motion.css
git commit -m "feat(citizen): download con conferma animata e contatore ottimistico"
```

---

### Task 3: Elenco → dettaglio (shared layout, reveal, skeleton, mobile)

**Files:**
- Modify: `apps/frontend-citizen/src/App.tsx` (lista ~1013-1100, header/scroll dettaglio ~1101-1135, tab nav ~883-897)
- Modify: `apps/frontend-citizen/src/assets/css/motion.css`

**Interfaces:**
- Consumes: `withViewTransition`, `SharedElement` (Task 1); keyframes `mo-reveal-down`, `mo-reveal-left`, `mo-slide-in-right`, `mo-shimmer`.

- [ ] **Step 1: Shared layout.** `onClick` di `.notif-list-item`: se `selectedNotif === null` → `withViewTransition(() => setSelectedNotif(n), { el: e.currentTarget.querySelector('.notif-list-item-title'), name: 'notif-subject' })`; altrimenti `setSelectedNotif(n)` diretto (evita nome duplicato con `.webmail-subject` già in pagina — Review Focus 1). In `motion.css`: `.webmail-subject { view-transition-name: notif-subject; }`. Bottoni "Indietro"/"Chiudi" e cambio tab (`setActiveTab`) passano per `withViewTransition(update)` senza shared (crossfade root).

- [ ] **Step 2: Reveal contenuto dettaglio.** `key={selectedNotif.id}` su `.webmail-detail-scroll` così il contenuto si rimonta al cambio comunicazione; animazione `mo-reveal-down` a `--motion-base` sul primo figlio. Mobile (`max-width: 920px`): `.webmail-layout.has-detail .webmail-detail-pane` con `mo-slide-in-right` a `--motion-enter`.

- [ ] **Step 3: Stagger solo al primo caricamento.** `useRef(false)` `listRevealedRef`: finché è `false` la `.notif-list` ha classe `notif-list--enter` e ogni voce `style={{ '--i': idx } as React.CSSProperties}`; un `useEffect` lo porta a `true` dopo il primo render con `pagedNotifications.length > 0`. CSS: `.notif-list--enter .notif-list-item { animation: mo-reveal-left var(--motion-enter) var(--ease-out) both; animation-delay: calc(min(var(--i), 8) * 30ms); }`. Hover/selected di `.notif-list-item`: `transition` di `background-color` e `box-shadow` a `--motion-fast`.

- [ ] **Step 4: Skeleton.** Il ramo `loadingNotifications && notifications.length === 0` mostra `<div className="notif-skeleton" aria-busy="true">` con 5 `.notif-skeleton-row` (due barre ciascuna) e `<span className="visually-hidden">Caricamento…</span>` (verificare che `visually-hidden` esista nel CSS, altrimenti aggiungerla in `motion.css`). Shimmer con `mo-shimmer` (gradiente `background-position`), statico in reduced motion.

- [ ] **Step 5: Scroll.** `overscroll-behavior: contain` su `.webmail-list-scroll` e `.webmail-detail-scroll`.

- [ ] **Step 6: Run TSC, LINT, TEST** — Expected: verdi.

- [ ] **Step 7: Verifica visiva** desktop e mobile (viewport 390×844): morph del titolo al primo clic; clic su un'altra comunicazione col dettaglio aperto → nessun errore in console (Review Focus 1); cambio pagina/filtro senza stagger; skeleton visibile al login (throttling rete "Slow 4G"); Firefox o browser senza View Transitions → cambio istantaneo senza errori.

- [ ] **Step 8: Commit**

```bash
git add apps/frontend-citizen/src/App.tsx apps/frontend-citizen/src/assets/css/motion.css
git commit -m "feat(citizen): transizione elenco-dettaglio, reveal e skeleton"
```

---

### Task 4: Login, menu, filtri, target touch

**Files:**
- Modify: `apps/frontend-citizen/src/App.tsx` (`.btn-filter-toggle` ~922-929)
- Modify: `apps/frontend-citizen/src/assets/css/motion.css`

**Interfaces:**
- Consumes: keyframes `mo-reveal-down`, `mo-pop-in`, token motion (Task 1).

- [ ] **Step 1: Login.** `.login-card` entra con `mo-reveal-down` a `--motion-enter`; `.login-card-body > *` con fade breve sfalsato (max 3 elementi, 40 ms).

- [ ] **Step 2: Menu utente e popover filtri.** `.fo-user-dropdown` e `.advanced-filters-popover` entrano con `mo-pop-in` (`opacity 0 → 1`, `scale .96 → 1`, `transform-origin: top right`) a `--motion-base`; chiusura istantanea. `.fo-user-btn .chev` ruota di 180° quando `[aria-expanded="true"]` (transition `--motion-base`).

- [ ] **Step 3: Icona filtri crossfade.** In `.btn-filter-toggle` stesso markup `.icon-swap` del Task 2 con `fa-sliders-h` (`icon-a`) e `fa-times` (`icon-b`), classe `is-swapped` quando `showAdvancedFilters`. Bottone con `aria-expanded={showAdvancedFilters}`.

- [ ] **Step 4: Fitts / touch.** `@media (max-width: 920px)`: `.notif-back-btn` a tutta larghezza, `min-height: 48px`, testo più grande; `.notif-close-btn` nascosto (ridondante). `@media (pointer: coarse)`: `min-height: 44px; min-width: 44px` su `.tile-btn`, `.btn-filter-toggle`, `.fo-user-btn`, `.nav-item`, `.notif-back-btn`, `.fo-user-dropdown button`.

- [ ] **Step 5: Run TSC, LINT, TEST** — Expected: verdi.

- [ ] **Step 6: Verifica visiva** finale su tutto il portale, desktop e mobile, poi con `reducedMotion: 'reduce'` (Playwright `browser_emulate_media`): nessuna animazione, skeleton statico, nessun morph (Review Focus 5).

- [ ] **Step 7: Commit**

```bash
git add apps/frontend-citizen/src/App.tsx apps/frontend-citizen/src/assets/css/motion.css
git commit -m "feat(citizen): animazioni login, menu e filtri; target touch ampi"
```
