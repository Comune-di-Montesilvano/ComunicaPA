# Backoffice: animazioni, conferme e feedback — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every admin action speaks through the UI. Two-click confirm buttons with an anti-double-click pause replace `window.confirm`. Button state plus toasts replace `window.alert`. Spring motion, view and wizard transitions, a shared animated `ModalShell` (notification detail as a blurred side panel), rubber band and skeletons.

**Architecture:** CSS motion tokens plus one `motion.css`, View Transitions API via a `withViewTransition` helper (copied from frontend-citizen), and small React components backed by pure, node-testable state modules (`confirm-arming.ts`, `notify.ts`, `presence.ts`). No new dependencies.

**Tech Stack:** React 19, TypeScript strict, Vite, CSS, Vitest (node env), Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-19-admin-motion-design.md`. Read it in full; it holds the decisions (section "Decisioni prese sul design").

## Global Constraints

- No new npm dependencies.
- Motion tokens in `apps/frontend-admin/src/assets/css/tokens.css`, same names and values as frontend-citizen: `--motion-fast` 120ms, `--motion-base` 220ms, `--motion-enter` 320ms, `--ease-out`, `--ease-spring` (copy the exact curves from `apps/frontend-citizen/src/assets/css/tokens.css`). Plus `--arm-delay: 600ms`, `--arm-timeout: 5s`.
- Confirm: arm delay **600 ms**, during which clicks are ignored. Then a **5 s** window to confirm, then auto-disarm. Esc, click outside the button or blur also disarm.
- Success tick shown ~**1.4 s**. Error shake ~**400 ms**. Error toasts **never auto-dismiss**. Info and success toasts auto-dismiss after **5 s**. At most **4** toasts visible; the oldest non-error toast leaves first.
- One `@media (prefers-reduced-motion: reduce)` block, in `motion.css`. Under it, durations go to ~1 ms or short fades (~120 ms), but the confirm pause and timeout stay unchanged.
- Animate only `transform`/`opacity` (plus `backdrop-filter` on overlays). No layout-shifting animations on frequent actions. Never block input beyond the confirm pause.
- User-facing texts of existing confirms and alerts are kept verbatim. Confirm labels are short questions: "Confermi il lancio?", "Confermi l'annullo?", "Confermi l'eliminazione?" (and similar).
- No real PII in code, tests or commits. Fixtures use ROSSI MARIO / RSSMRA80A01H501U / ACME SRL.
- Comments and UI copy in Italian, matching the codebase style.
- Unit tests: `A=apps/frontend-admin; for tz in UTC Europe/Rome; do MSYS_NO_PATHCONV=1 docker run --rm -e TZ=$tz -v "$(pwd)/$A/src:/app/$A/src" -v "$(pwd)/$A/tests:/app/$A/tests" -v "$(pwd)/$A/vitest.config.ts:/app/$A/vitest.config.ts" -v comunicapa_admin_node_modules:/app/node_modules -w /app/$A comunicapa/frontend-admin:dev node_modules/.bin/vitest run; done` (from the exact-case path `C:\Users\mirko.daddiego\Documents\comunicaPA`, Git Bash).
- Type-check and lint, run in every task: `docker compose exec frontend-admin node_modules/.bin/tsc -p tsconfig.app.json --noEmit`, the same with `tsconfig.test.json` (via `docker run` with `tests/` and `tsconfig.test.json` mounted, like the unit tests), and `eslint src --ignore-pattern 'src/debug/**'`.
- Work on branch `feat/admin-motion`. Never use `git checkout <ref> -- .`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Operator-visible changes update `apps/frontend-admin/public/guida/guida.md` in the same PR. No renaming of headings cited by `GUIDA_PER_VISTA`/`guidaLink`. Check with `cd apps/frontend-admin && node scripts/check-guida.mjs`.

## Review Focus

1. **Fast double click on an armed-capable button** (e.g. "Lancia campagna"): it must arm and never confirm. Pinned by a `confirm-arming` unit test (Task 2) and an E2E (Task 9).
2. **Armed button unmounts** (route change, row removed, modal closed while armed): timers are cleared and `onConfirm` is never called later. Pinned by a `confirm-arming` test (`dispose`) in Task 2.
3. **Esc with an armed button inside an open modal** (e.g. "Annulla su SEND" in the notification detail): the first Esc only disarms the button, the second closes the modal. Pinned by a `modal-close` decision test in Task 6.
4. **Locked modal** (OCR writing, remote-sign POST in flight): Esc, backdrop and × do nothing. Pinned by a test in Task 6.
5. **Error from a store with no button** (polling, async job): the toast persists until closed, and repeated identical errors do not stack endlessly (same text while still visible = one toast). Pinned by a `notify` test in Task 3.

---

### Task 1: Motion base

**Files:**
- Modify: `apps/frontend-admin/src/assets/css/tokens.css` (motion tokens)
- Create: `apps/frontend-admin/src/assets/css/motion.css` (imported last in `src/main.tsx`)
- Create: `apps/frontend-admin/src/lib/view-transition.ts`, a copy of `apps/frontend-citizen/src/lib/view-transition.ts`
- Create: `apps/frontend-admin/src/lib/rubber-band.ts` and `src/lib/use-rubber-band.ts`, copies from frontend-citizen
- Create tests: `apps/frontend-admin/tests/view-transition.spec.ts` and `tests/rubber-band.spec.ts`, ported from the citizen tests in `apps/frontend-citizen/tests/`

**Interfaces:**
- Produces:
  - `withViewTransition(update: () => void, opts?: TransitionOptions, env?: TransitionEnv): void`
  - `rubberBand(distance, dimension, c?)`
  - `useRubberBand(el: HTMLElement | null): void`
  - CSS: tokens; `.btn` press `scale(.94)` on `:active` and spring release; keyframes `mo-shake`, `mo-spin`, `mo-draw`, `mo-pop`, `mo-fade-up`, `mo-slide-in-right`, `mo-row-next`, `mo-row-prev`, `mo-shimmer`; `.sk` skeleton class; `.rb-active`/`.rb-release` rules (`--rb`); the reduced-motion block.

- [ ] Port the two citizen spec files to the admin `tests/` folder, changing only the import paths. Run the unit tests: FAIL (modules missing).
- [ ] Copy the three lib files and add the tokens and `motion.css`. Reuse the citizen keyframes and `.rb-*` rules where they exist, and add the `mo-*` names above. Global `.btn` press/release applies to every `.btn` with no JSX change.
- [ ] Run the unit tests, tsc and eslint: PASS. Manual check in dev (`http://localhost:3000`): buttons spring when pressed.
- [ ] Commit `feat(admin): base del movimento (token, motion.css, helper)`.

### Task 2: Confirm arming and the button components

**Files:**
- Create: `apps/frontend-admin/src/confirm-arming.ts` (pure)
- Create: `apps/frontend-admin/src/components/ui/ActionButton.tsx`, `components/ui/ConfirmButton.tsx`
- Test: `apps/frontend-admin/tests/confirm-arming.spec.ts`

**Interfaces:**
- Produces:
  - `type ArmState = 'idle' | 'arming' | 'ready'`
  - `createConfirmArming(opts: { armDelayMs: number; timeoutMs: number; onChange: (s: ArmState) => void; onConfirm: () => void; setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout }): { click(): void; cancel(): void; dispose(): void; readonly state: ArmState }`
  - `ARM_DELAY_MS = 600`, `ARM_TIMEOUT_MS = 5000` (exported constants)
  - `<ActionButton onAction={() => Promise<unknown>} className? disabled? successToast?: string errorToast?: (err) => string children />`. States idle/busy/done/error. On error: shake plus `notify.error(...)` (needs Task 3; until then a temporary `console.error` is fine, replaced in Task 3). If it unmounts before showing `done` and `successToast` is set, call `notify.success(successToast)` (spec decision 3).
  - `<ConfirmButton confirmLabel: string warning: ReactNode | (() => ReactNode) onConfirm: () => Promise<unknown> | void when?: () => boolean className? disabled? successToast? children />`. `when` returns false → execute immediately, without arming. The warning renders right after the button in a `.confirm-warning` element with `role="alert"`. Esc while armed → `cancel()` and `preventDefault()`/`stopPropagation()` (needed by Task 6). Click outside, or blur → `cancel()`. Busy/done/error reuse ActionButton's states.

- [ ] Write the tests (fake timers via `vi.useFakeTimers()`):
  - `click → arming`; a click 100 ms later → still `arming`, `onConfirm` not called
  - after 600 ms → `ready`; click → `onConfirm` called once, state `idle`
  - `ready` then 5000 ms with no click → `idle`, `onConfirm` never called
  - `cancel()` from `arming` and from `ready` → `idle`
  - `dispose()` while `arming` → advancing 10 s calls neither `onChange` nor `onConfirm` (Review Focus 2)
  - double click (two `click()` calls 50 ms apart from `idle`) → `arming`, `onConfirm` not called (Review Focus 1)
- [ ] Run them: FAIL (module missing).
- [ ] Implement `confirm-arming.ts`, then the two components on top of it. Styling follows the approved mock:
  - armed = `.is-armed` (danger background, label swap animation, fill bar `::after` that runs over `--arm-delay`);
  - ready = `.is-ready` (pop, then a thin bar that drains over `--arm-timeout`);
  - busy spinner, done tick SVG drawn with `mo-draw`, error = `mo-shake`;
  - fixed min-width while busy/done so nothing jumps.
- [ ] Unit tests, tsc and eslint: PASS.
- [ ] Commit `feat(admin): bottone di conferma a due clic con pausa`.

### Task 3: Toast notifications

**Files:**
- Create: `apps/frontend-admin/src/notify.ts` (pure store plus `notify` API, usable outside React)
- Create: `apps/frontend-admin/src/components/ui/ToastHost.tsx`, mounted once in `App.tsx` (outside the login branch too, so errors on the login page show)
- Test: `apps/frontend-admin/tests/notify.spec.ts`

**Interfaces:**
- Produces:
  - `type ToastKind = 'error' | 'info' | 'success'`
  - `interface Toast { id: number; kind: ToastKind; message: string }`
  - `notify.error(msg)`, `notify.info(msg)`, `notify.success(msg)`, `notify.dismiss(id)`, `notify.subscribe(fn: (list: Toast[]) => void): () => void`
  - `createToastStore({ now?, setTimer?, clearTimer? })` for the tests
  - constants `TOAST_AUTO_DISMISS_MS = 5000`, `TOAST_MAX_VISIBLE = 4`
- Consumes: Task 2 ActionButton (swap its temporary error path to `notify.error`).

- [ ] Tests:
  - error never auto-dismisses (advance 60 s, still present)
  - info and success disappear at 5000 ms
  - a 5th toast evicts the oldest non-error toast; with 4 errors plus 1 info, the info is not shown or is evicted first, and the errors stay
  - same kind and same message while still visible → no duplicate (Review Focus 5)
  - `dismiss(id)` removes the toast
- [ ] Run: FAIL. Implement `notify.ts` and `ToastHost`:
  - stack at bottom right; spring in from the right, `--ease-out` out;
  - error toasts `role="alert"` with a red border; others `role="status"`;
  - × button with `aria-label="Chiudi"`; exit animation before removal.
- [ ] Unit tests, tsc and eslint: PASS.
- [ ] Commit `feat(admin): avvisi nell'angolo al posto di alert`.

### Task 4: Replace the 25 `confirm()` calls

**Files:**
- Modify (every `confirm(` / `window.confirm(` in `apps/frontend-admin/src`):
  - `campaign-actions.ts`
  - `components/resend-scan/ResendScanView.tsx`
  - `stores/wizard-flows.ts`
  - `views/ArricchimentoView.tsx`
  - `views/campaign-detail/CampaignDetailView.tsx`
  - `views/campaign-detail/OcrImportModal.tsx`
  - `views/NotificationDetailProvider.tsx`
  - `views/settings/{AppIoTab,ExternalClientsTab,MailConfigTab,PostalProvidersTab,SettingsView}.tsx`
  - `views/TemplateView.tsx`
  - `views/VerificaDomiciliView.tsx`
- Create test: `apps/frontend-admin/tests/no-native-dialogs.spec.ts`

**Interfaces:**
- Consumes: `ConfirmButton` (Task 2).
- Produces: functions that used to call `confirm()` no longer do. Where the confirm lived inside a store or helper, the function now assumes it has already been confirmed. For conditional confirms, the store or helper exposes a predicate the view passes to `ConfirmButton.when`. Example: `campaign-actions.ts` exports the prompt builder separately so the view uses it as `warning`.

- [ ] Write `no-native-dialogs.spec.ts`: it reads every `.ts`/`.tsx` under `src/` (node `fs`, recursive) and asserts no match for `/\b(window\.)?confirm\(/`. Run: FAIL (25 matches).
- [ ] Convert each call site per spec decision 2:
  - the triggering control becomes a `ConfirmButton`;
  - the `confirm` text becomes `warning` (verbatim);
  - dynamic texts use the function form;
  - conditional confirms use `when`;
  - row buttons stay in place and arm inline.
- [ ] Unit tests (the existing ones keep passing, e.g. `resend-scan`, `ocr-csv`), tsc and eslint: PASS. Manual check in dev of at least: launch campaign, cancel campaign, delete template, OCR overwrite, cancel on SEND in the notification detail. Never actually launch a campaign to real recipients in dev: use a draft with fictitious email recipients, or stop at the armed state.
- [ ] Commit `feat(admin): conferme a due clic al posto di confirm()`.

### Task 5: Replace the 141 `alert()` calls

**Files:**
- Modify every file with `alert(` (counts as of planning):
  - `views/campaign-detail/CampaignDetailView.tsx` 30
  - `views/NotificationDetailProvider.tsx` 28
  - `stores/wizard-flows.ts` 24
  - `views/ArricchimentoView.tsx` 16
  - `views/VerificaDomiciliView.tsx` 10
  - `views/settings/AppIoTab.tsx` 8
  - `components/resend-scan/ResendScanView.tsx` 8
  - `views/settings/SettingsView.tsx` 3
  - `views/campaign-detail/OcrImportModal.tsx` 2
  - `views/TemplateView.tsx` 2
  - `views/CampaignListView.tsx` 2
  - `stores/wizard.ts` 2
  - `stores/campaign-detail.ts` 2
  - `views/settings/MotoriTab.tsx` 1
  - `components/StatisticsView.tsx` 1
  - `campaign-actions.ts` 1
  - `App.tsx` 1
- Modify test: `tests/no-native-dialogs.spec.ts` (also forbid `/\b(window\.)?alert\(/`)

**Interfaces:**
- Consumes: `ActionButton`, `ConfirmButton` (Task 2), `notify` (Task 3).

- [ ] Extend `no-native-dialogs.spec.ts` with the alert pattern. Run: FAIL.
- [ ] Convert using the spec table:
  - success of a button action → the button's `done` tick (wrap the button in `ActionButton`, or use `ConfirmButton`'s states), with no toast unless the button unmounts (`successToast`);
  - error of a button action → shake plus `notify.error(sameText)`;
  - form validation → `notify.error`;
  - store or async messages with no button → `notify.info`/`notify.success`/`notify.error`.

  Keep the texts verbatim. Do it file by file and commit in two or three chunks if useful (e.g. campaign-detail plus notification detail, then wizard/stores, then the rest).
- [ ] Unit tests, tsc and eslint: PASS. Grep check: `grep -rnE "\b(window\.)?(alert|confirm)\(" apps/frontend-admin/src` → no output.
- [ ] Commit(s) `feat(admin): esiti sul bottone e avvisi al posto di alert()`.

### Task 6: ModalShell with animated exit; notification detail as a side panel

**Files:**
- Create: `apps/frontend-admin/src/presence.ts` (pure), `src/modal-close.ts` (pure), `src/components/ui/ModalShell.tsx`
- Modify:
  - `views/NotificationDetailProvider.tsx` (variant `side`)
  - `views/campaign-detail/OcrImportModal.tsx`
  - `components/signature/UnsignedDecisionModal.tsx`
  - `components/signature/RemoteSignModal.tsx`
  - `components/legal-attention/LegalAttentionPanel.tsx`
  - mount points: `App.tsx` (OCR, UnsignedDecision), `components/signature/SignaturePanel.tsx`, `UnsignedDecisionModal.tsx` → RemoteSign, `views/settings/SettingsView.tsx` (prova firma), `components/legal-attention/LegalAttentionCard.tsx`
  - CSS: overlay and panel rules in `motion.css`; remove the inline `rgba(0,0,0,.4/.5)` backgrounds
- Test: `apps/frontend-admin/tests/presence.spec.ts`, `tests/modal-close.spec.ts`

**Interfaces:**
- Produces:
  - `type Presence = 'open' | 'closing' | 'closed'`; `createPresence({ exitMs, onChange, setTimer?, clearTimer? }): { setOpen(open: boolean): void; dispose(): void; readonly state: Presence }`. Reopening during `closing` goes back to `open` and cancels the unmount timer.
  - `shouldCloseModal(reason: 'escape' | 'backdrop' | 'button', ctx: { locked: boolean; eventDefaultPrevented: boolean }): boolean`
  - `<ModalShell open onClose variant="center" | "side" locked? size? ("md" | "lg" | "xl") labelledBy? ariaLabel? className? children>`. It renders the overlay (`rgba(15,23,42,.28)` + `backdrop-filter: blur(6px)`) and the dialog (`role="dialog" aria-modal="true"`). It handles Esc on `document` (ignored if `event.defaultPrevented`), backdrop close via `useBackdropClose`, focus into the panel on open and back to the previously focused element after close. The exit lasts `--motion-base` (220 ms); `exitMs` is read as 220, or 120 with reduced motion. Variant `side`: width `min(1100px, 94vw)`, full height, internal scroll, enters from the right with the spring, timeline items staggered by 50 ms.
- Consumes: `ConfirmButton` Esc `preventDefault` (Task 2).

- [ ] Tests:
  - presence: `setOpen(false)` → `closing`, then `closed` after `exitMs`; reopen during `closing` → `open` and no later `closed`; `dispose` clears timers
  - modal-close: locked → false for all three reasons (Review Focus 4); escape with `eventDefaultPrevented` → false (Review Focus 3); unlocked backdrop or button → true
- [ ] Run: FAIL. Implement the modules and `ModalShell`, then migrate the 5 modals and their 6 mount points from `{cond && <X/>}` to `<X open={cond} …/>` (data-dependent content stays rendered while closing: keep the last data in a ref so the panel does not go blank during the exit).

  Locks:
  - `OcrImportModal` keeps its `ocrImportBusy`/`writingRef` rules → `locked`.
  - `RemoteSignModal` → `locked={busy}`. Keep `e.stopPropagation()` on submit (portal note in the file).
- [ ] Unit tests (including the existing `backdrop-close.spec.ts`), tsc and eslint: PASS. Manual check in dev:
  - notification detail from campaign detail and from search: blur, side panel, Esc, backdrop, focus return
  - OCR modal during the write: cannot be closed
  - remote sign "Prova firma" in Impostazioni: no real signature unless the user provides OTP credentials; only check that the modal opens, closes, and that Esc does nothing while the button is busy
  - legal attention panel
- [ ] Commit `feat(admin): ModalShell con uscita animata, dettaglio notifica laterale`.

### Task 7: View and wizard transitions

**Files:**
- Modify: `apps/frontend-admin/src/App.tsx` (the `setRoute(next)` in `navigate`, ~line 517, and in the popstate listener, ~line 563)
- Modify: `src/shell/Sidebar.tsx` (active-item pill element with `view-transition-name: bo-nav-pill`, present only on the active item)
- Modify: the main view container (gets `view-transition-name: bo-page`)
- Modify: `views/wizard/WizardView.tsx` (step change direction plus progress fill)
- CSS in `motion.css`

**Interfaces:**
- Consumes: `withViewTransition` (Task 1).

- [ ] Wrap `setRoute(next)` in `withViewTransition(() => setRoute(next))` only when the view key changes (not for same-route clicks or filter or hash changes inside the same view), in both `navigate` and popstate. Never on first load.
- [ ] CSS:
  - `::view-transition-old(bo-page)` fades and moves up 6px (`--motion-base`); `::view-transition-new(bo-page)` fades in from +10px (`--motion-enter`, `--ease-out`)
  - `::view-transition-group(bo-nav-pill)` uses `--motion-enter`/`--ease-spring`
  - in the reduced-motion block: no transition names, plain update (the helper already skips under reduced motion)
- [ ] Wizard: step changes use `withViewTransition(update, { rootClass: forward ? 'vt-wiz-forward' : 'vt-wiz-back' })`, with the step body named `bo-wiz-step`. Slide ±30px as in the mock. The step progress indicator fills with `transform: scaleX` over `--motion-enter`.
- [ ] tsc, eslint and unit tests: PASS (the existing `navigation.spec.ts`/`routes.spec.ts` unchanged). Manual check: sidebar clicks, browser back/forward, deep link (no animation on load), wizard forward and back.
- [ ] Commit `feat(admin): transizioni tra viste e tra step del wizard`.

### Task 8: Lists, pagination, skeletons

**Files:**
- Modify: the scrollable lists and tables. At least the recipients table in `views/campaign-detail/CampaignDetailView.tsx`, `views/CampaignListView.tsx` and `views/NotificationSearchView.tsx`; other internal scroll containers at the implementer's discretion.
- Modify: the pagination controls in those views.
- Modify: the full-page loading spinners or "Caricamento…" text on first load in the campaign list, campaign detail and settings views (and others the implementer finds) → skeletons with `.sk`.

**Interfaces:**
- Consumes: `useRubberBand`, `.rb-*`, `mo-row-next`/`mo-row-prev`, `mo-shake`, `.sk` (Task 1).

- [ ] Rubber band: `useRubberBand(ref.current)` (callback ref or state) on each internal scroll container, with `overscroll-behavior: none` on it.
- [ ] Pagination:
  - the tbody gets `.rows-next`/`.rows-prev` for the new page, by direction, with stagger `animation-delay: calc(var(--i) * 18ms)` on at most the first 12 rows;
  - a prev/next button pressed at the first or last page runs `mo-shake` instead of being a silent no-op, so the button stays enabled at the limit only if that is the current behaviour; if it is disabled today, leave it disabled;
  - filter changes (not page changes) do not animate direction.
- [ ] Skeletons: each converted view shows 3–6 `.sk` bars shaped like its content during the first load only (not on background refresh or polling).
- [ ] tsc, eslint and unit tests: PASS. Manual check in dev.
- [ ] Commit `feat(admin): elastico, paginazione animata e scheletri`.

### Task 8b: Pacchetto A (40 schede UI/UX)

**Spec:** section "Pacchetto A dalle 40 schede UI/UX". Implement every numbered item listed there under "In questa PR".

**Files:** `motion.css`; `components/ui/ActionButton.tsx`/`ConfirmButton.tsx` (pulse); the copy buttons (grep `navigator.clipboard`); `components/StatisticsView.tsx`/`stats-ui.tsx` (chart reveal); `ModalShell.tsx` (× hit area, content follow-through); the settings tabs (`views/settings/SettingsView.tsx`) and the filter pill groups (sliding indicator, pure helper for indicator geometry if any); the upload buttons with chunked progress (grep `chunked`/`onProgress`); the dropdown menus (grep `dropdown-menu`); the list search inputs; `SettingsView` save bar; icon-only buttons (grep buttons whose only child is an icon).
**Interfaces:** consumes the Task 1–8 tokens and components; adds the `--ease-in-out` token.

- [ ] Pure helpers (if any), with unit tests first (RED then GREEN). Example: the progress percentage formatting, or the indicator position from offsets.
- [ ] Implement items 1, 3, 5, 8, 11/35, 14/39, 15, 16, 17/32, 18, 21, 26, 36, 37 and 39 per the spec. Under reduced motion each item is reduced to a fade or removed (the single block in `motion.css`).
- [ ] Run the unit tests in both TZ, both tsc and eslint: all PASS. Manual check in dev of each item. Never launch or send.
- [ ] Commit `feat(admin): micro-interazioni (impulso, linguette, menu, progresso, icone)`.

### Task 9: E2E, guide, final verification

**Files:**
- Modify: `e2e/tests/operator-email-campaign.spec.ts:60-64` and `e2e/tests/admin-urls.spec.ts:73-77`. They wait for a `dialog` with "avviata con successo": the launch button unmounts (wizard → dashboard), so this is now a success toast. Assert the toast text is visible instead.
- Modify: any other E2E using `page.on('dialog')`, `waitForEvent('dialog')` or `dialog.accept` (grep `e2e/`).
- Create: one scenario in the most fitting existing spec (or `e2e/tests/admin-confirm.spec.ts`), using an existing draft or campaign flow with fictitious recipients:
  1. a fast double click on a confirm button (e.g. cancel a campaign, or delete a template created in the test) leaves it armed and does not run the action (verified by API or UI);
  2. a click after ≥ 700 ms runs it.
- Modify: `apps/frontend-admin/public/guida/guida.md`. Update the date at the top. Explain in the relevant sections: irreversible actions are confirmed with a second click on the same button after a short pause, cancelled with Esc or by waiting; errors stay in the bottom-right corner until closed; the notification detail opens as a side panel and closes with Esc or a click outside. No renamed headings.

- [ ] Grep `e2e/` for dialog handling and update each spot. Typecheck: `docker run` or the CI command `pnpm --filter @comunicapa/e2e run typecheck` equivalent in a container, then PASS.
- [ ] Update the guide, then `cd apps/frontend-admin && node scripts/check-guida.mjs` → PASS.
- [ ] Full local E2E on the branch images: `for app in backend frontend-citizen frontend-admin; do docker build -q -f apps/$app/Dockerfile --build-arg APP_VERSION=e2e -t ghcr.io/comune-di-montesilvano/comunicapa-$app:e2e-local . ; done && IMAGE_TAG=e2e-local bash e2e/run.sh` → all green.
- [ ] Final: unit tests (UTC plus Europe/Rome), both tsc, eslint and the grep check, all PASS.
- [ ] Commit `test(e2e): conferme a due clic e avvisi; guida aggiornata`.
