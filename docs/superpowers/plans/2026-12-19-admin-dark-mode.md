# Dark mode del backoffice — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tema scuro per `apps/frontend-admin`: automatico dal sistema più selettore a tre icone nella topbar, colori a ruolo, tema chiaro invariato.

**Architecture:** Un solo file di token semantici (`theme.css`) con i valori chiari su `:root` e quelli scuri su `[data-theme="dark"]`; tutti i colori scritti a mano (CSS e `style` inline) passano ai token. Uno script sincrono in `public/` imposta `data-theme` prima del primo paint; `src/lib/theme.ts` tiene preferenza e risoluzione, il selettore vive in Topbar e login.

**Tech Stack:** React 19, Vite, CSS custom properties, Vitest (ambiente node), lucide-react, recharts, @uiw/react-md-editor, Playwright (E2E).

**Spec:** `docs/superpowers/specs/2026-12-19-admin-dark-mode-design.md` (anteprima approvata: `docs/superpowers/specs/assets/2026-12-19-admin-dark-preview.html`).

## Global Constraints

- Solo `apps/frontend-admin`. Il portale cittadini non si tocca.
- Preferenza: `mode ∈ {'auto','light','dark'}`, default `'auto'`, `localStorage` chiave `comunicapa:theme`, per browser (non per utente).
- Tema effettivo applicato come `data-theme="light"|"dark"` su `<html>` e `color-scheme` coerente.
- Nessun lampo: `public/theme-init.js` caricato in modo sincrono in `index.html` prima di `/src/main.tsx`; nessuno script inline.
- Selettore: `role="radiogroup"` `aria-label="Tema"`, tre `role="radio"` con `aria-checked`, icone lucide `Monitor`/`Sun`/`Moon`, etichette "Automatico (come il computer)", "Chiaro", "Scuro"; frecce sinistra/destra cambiano scelta. In topbar a sinistra dell'avatar e nella pagina di login in alto a destra.
- Palette scura = tabella dello spec, valori esatti (`#0e1621`, `#16212e`, `#1b2836`, `#111b27`, `#e6edf5`/`#b8c4d3`/`#8a9ab0`, `#263445`/`#34465b`, `#4f8fd9`/`#0b1420`, `#7fb2ee`, sidebar `#0a111a`/`#c9d3df`/`#7d8ea5`/`#17263a`, pericolo `#ef5a70`/`#3a1d24`, successo `#4cc07a`/`#173323`, avviso `#3a3012`/`#f0cd6e`, hover `#1c2a3b`, ombra `0 4px 18px rgba(0,0,0,.45)`).
- Tema chiaro: valori dei token = colori di oggi, nessuna differenza visibile — **tranne** i colori sotto AA, che si scuriscono il minimo necessario per arrivare a 4.5:1 (testo) / 3:1 (bordi campi), restando nella stessa tinta (decisione utente).
- Anteprime del cittadino (corpo email/PEC, anteprima template, PDF/allegati, contenuto notifica) sempre chiare: contenitore `bo-citizen-preview` con `data-theme="light"` locale. Logo SEND su fondino chiaro `#fff8d9`.
- MDEditor: `data-color-mode` = tema effettivo, `light` fisso dentro `bo-citizen-preview`.
- Contrasto WCAG AA: 4.5:1 testo, 3:1 bordi dei campi/componenti, in entrambi i temi.
- Cambio tema con `withViewTransition` (`src/lib/view-transition.ts`), niente animazione con `prefers-reduced-motion`.
- Guida operatori aggiornata nella stessa PR; rilascio **v1.40.0** (`publiccode.yml`, `docs/releases/v1.40.0.md`).
- Comandi: vedi `CLAUDE.md` (vitest frontend-admin con `docker run` nei due fusi, tsc `tsconfig.app.json` e `tsconfig.test.json`, check-guida con `MSYS_NO_PATHCONV=1`). Il browser Playwright MCP su `http://localhost:3000` è condiviso con l'utente: mai ridimensionarlo.

## Review Focus

1. Testo bianco su fondo bianco (o scuro su scuro) in un angolo dimenticato — badge, alert, toast, tooltip, menu a tendina, righe di tabella, finestre `.mshell`, select native, autofill del browser: deve restare leggibile. → guardia "nessun colore fisso fuori da theme.css" (Task 2, poi stretta in 3–5) + giro visivo Task 6.
2. `localStorage` non disponibile, bloccato o con valore sconosciuto (`"blue"`, JSON vecchio): parte in Automatico senza errori, anche in `theme-init.js`. → test Task 1.
3. Sistema che passa da chiaro a scuro con la pagina aperta in Automatico: il tema segue subito; in Chiaro/Scuro forzati non cambia. → test Task 1.
4. Tema chiaro cambiato senza volerlo da una sostituzione con il ruolo sbagliato. → screenshot prima/dopo in Task 3–5, valori chiari dei token = colori di oggi (test Task 2).
5. Anteprima di ciò che riceve il cittadino resa scura (o testo bianco su sfondo bianco dentro l'anteprima). → Task 5 + E2E Task 6.

---

### Task 1: Preferenza tema, script anti-lampo, selettore

**Files:**
- Create: `apps/frontend-admin/src/lib/theme.ts`, `apps/frontend-admin/public/theme-init.js`, `apps/frontend-admin/src/components/ui/ThemeSwitch.tsx`, `apps/frontend-admin/tests/theme.spec.ts`
- Modify: `apps/frontend-admin/index.html`, `apps/frontend-admin/src/shell/Topbar.tsx`, login in `apps/frontend-admin/src/App.tsx`, `apps/frontend-admin/nginx/default.conf` (se `config.js` ha regole di cache: `theme-init.js` senza cache lunga come `config.js`), `apps/frontend-admin/public/guida/guida.md`

**Interfaces:**
- Produces:
  - `type ThemeMode = 'auto' | 'light' | 'dark'`; `type EffectiveTheme = 'light' | 'dark'`
  - `THEME_STORAGE_KEY = 'comunicapa:theme'`
  - `readThemeMode(storage?: Pick<Storage,'getItem'> | null): ThemeMode` (valore sconosciuto/eccezione → `'auto'`)
  - `saveThemeMode(mode: ThemeMode, storage?: Pick<Storage,'setItem'> | null): void` (eccezioni ignorate)
  - `resolveTheme(mode: ThemeMode, systemDark: boolean): EffectiveTheme`
  - `applyTheme(theme: EffectiveTheme, root?: HTMLElement): void` (imposta `data-theme` e `style.colorScheme`)
  - `useTheme(): { mode: ThemeMode; theme: EffectiveTheme; setMode(m: ThemeMode): void }` (ascolta `matchMedia('(prefers-color-scheme: dark)')` `change`; `setMode` salva, applica dentro `withViewTransition`)
  - `<ThemeSwitch />` (nessuna prop)

- [ ] **Step 1: Test che falliscono** in `tests/theme.spec.ts`:
  - `readThemeMode` → `'dark'` per `'dark'`; `'auto'` per `null`, `'blue'`, `'{"x":1}'`, storage che lancia, storage `null`.
  - `saveThemeMode('light')` scrive `'light'` su `comunicapa:theme`; storage che lancia → nessuna eccezione.
  - `resolveTheme('auto', true) === 'dark'`, `resolveTheme('auto', false) === 'light'`, `resolveTheme('light', true) === 'light'`, `resolveTheme('dark', false) === 'dark'`.
  - `applyTheme('dark', fakeRoot)` → `fakeRoot.dataset.theme === 'dark'` e `fakeRoot.style.colorScheme === 'dark'`.
  - `public/theme-init.js` (letto da disco ed eseguito con `new Function('window','document','localStorage', src)` su finti oggetti): con `'dark'` salvato → `data-theme="dark"`; con storage che lancia e `matchMedia` scuro → `dark`; senza `matchMedia` → `light`.
- [ ] **Step 2:** lancia vitest frontend-admin (comando di CLAUDE.md, UTC) → FAIL per modulo mancante.
- [ ] **Step 3:** implementa `theme.ts` e `theme-init.js` (ES5, `try/catch` intorno a tutto, stessa logica di `readThemeMode`/`resolveTheme` duplicata a mano: commento che rimanda a `theme.ts`). `index.html`: `<script src="/theme-init.js"></script>` dentro `<head>`.
- [ ] **Step 4:** vitest nei due fusi → PASS.
- [ ] **Step 5:** `ThemeSwitch.tsx` come da Global Constraints (pillola segmentata, attiva in rilievo; stile con le classi `bo-theme-switch` in `backoffice-shell.css`, colori provvisori presi dai `--bo-*` esistenti). In `Topbar.tsx` prima dell'avatar; nel login in alto a destra. Frecce sinistra/destra spostano scelta e focus.
- [ ] **Step 6:** verifica in dev (`http://localhost:3000`): clic su Scuro → `document.documentElement.dataset.theme === 'dark'`, ricarica → resta, `localStorage['comunicapa:theme'] === 'dark'`; Automatico segue `emulateMedia({colorScheme})`. (I colori sono ancora chiari: si cambiano nei task seguenti.)
- [ ] **Step 7:** guida: in "Accesso" (o sezione equivalente) una riga "Tema chiaro/scuro: tre icone nella barra in alto…". `check-guida` ok, tsc app+test ok.
- [ ] **Step 8: Commit** `feat(admin): preferenza tema chiaro/scuro e selettore nella barra in alto`

### Task 2: Token semantici e guardia sui colori fissi

**Files:**
- Create: `apps/frontend-admin/src/assets/css/theme.css`, `apps/frontend-admin/tests/theme-tokens.spec.ts`, `apps/frontend-admin/tests/hardcoded-colors.spec.ts`
- Modify: import CSS in `src/main.tsx` (theme.css per primo), `backoffice-shell.css` `:root` (i `--bo-*` esistenti diventano alias dei nuovi ruoli o vengono spostati in theme.css)

**Interfaces:**
- Produces: in `theme.css` i ruoli (nomi definitivi qui, usati da Task 3–5): `--bo-bg`, `--bo-surface`, `--bo-surface-soft`, `--bo-input`, `--bo-ink-1`, `--bo-ink-2`, `--bo-ink-3`, `--bo-border`, `--bo-border-strong`, `--bo-accent`, `--bo-accent-hover`, `--bo-on-accent`, `--bo-link`, `--bo-row-hover`, `--bo-shadow`, `--bo-sidebar-bg`, `--bo-sidebar-text`, `--bo-sidebar-muted`, `--bo-sidebar-active`, `--bo-danger`/`--bo-danger-soft`/`--bo-on-danger-soft`, `--bo-success`/`--bo-success-soft`/`--bo-on-success-soft`, `--bo-warning`/`--bo-warning-soft`/`--bo-on-warning-soft`, `--bo-info`/`--bo-info-soft`/`--bo-on-info-soft`, `--bo-neutral` (badge grigi), `--bo-overlay`, `--bo-focus`. Il builder può aggiungerne (stesso prefisso) se un colore non ha ruolo; ogni aggiunta con valore chiaro e scuro.
  - Blocco `[data-theme="light"]` identico a `:root` (serve per `bo-citizen-preview`), blocco `[data-theme="dark"]` con la palette scura.
  - `tests/hardcoded-colors.spec.ts` esporta nulla; contiene `PENDING_FILES` (elenco di file non ancora migrati) che Task 3–5 svuotano.

- [ ] **Step 1: Test che falliscono:**
  - `theme-tokens.spec.ts`: legge `theme.css`, estrae i due blocchi; per le coppie testo/fondo (`ink-1|2` su `bg`, `surface`, `surface-soft`; `ink-3` su `surface`; `link` su `surface`; `on-accent` su `accent`; `on-*-soft` su `*-soft`; `danger` su `surface`; `sidebar-text` su `sidebar-bg`) rapporto ≥ 4.5 in light e dark; `border-strong` su `input` ≥ 3 in entrambi. Valori scuri dello spec presenti esattamente (`--bo-bg: #0e1621` ecc.). Valori chiari = quelli di oggi (`--bo-surface: #ffffff`, `--bo-ink-1: #0f1b2d`, `--bo-border: #e2e7ee`, …: elenca quelli già presenti in `backoffice-shell.css` `:root`), salvo quelli scuriti per AA.
  - `hardcoded-colors.spec.ts`: scansiona `src/**/*.css` e `src/**/*.tsx`; fuori da `theme.css` e `tokens.css` nessun `#rgb/#rrggbb/#rrggbbaa`, `rgb(`/`rgba(` con canali letterali, nomi `white`/`black` come colore; eccezioni ammesse solo con commento `/* theme-ok: <motivo> */` sulla stessa riga (loghi, fondino SEND, stemma, colori di serie dei grafici). I file in `PENDING_FILES` sono saltati. In questo task `PENDING_FILES` = tutti i file con colori fissi trovati oggi.
- [ ] **Step 2:** vitest → FAIL (theme.css mancante).
- [ ] **Step 3:** crea `theme.css`, importalo per primo; i `--bo-*` di `backoffice-shell.css` puntano ai ruoli; i colori che non passano AA in chiaro si scuriscono il minimo necessario (stessa tinta) e si elencano nel report con valore vecchio → nuovo; nessuna lista di eccezioni.
- [ ] **Step 4:** vitest nei due fusi → PASS; screenshot dev Dashboard e Lista Campagne in chiaro identici a prima (confronto visivo).
- [ ] **Step 5: Commit** `feat(admin): token di colore per ruolo con valori chiari e scuri`

### Task 3: Migrazione di shell, compat e app.css

**Files:**
- Modify: `src/assets/css/backoffice-shell.css`, `src/assets/css/no-bootstrap-compat.css`, `src/assets/css/app.css`, `tests/hardcoded-colors.spec.ts` (togli questi tre da `PENDING_FILES`)

**Interfaces:** Consumes i ruoli di Task 2.

- [ ] **Step 1:** togli i tre file da `PENDING_FILES` → test FAIL con l'elenco delle righe.
- [ ] **Step 2:** sostituisci ogni colore con il ruolo (navy: accento/sidebar/link secondo contesto, spec "Scelte del progettista"). `rgba` di ombre → `--bo-shadow` o `color-mix(in srgb, var(--bo-…) N%, transparent)`.
- [ ] **Step 3:** vitest → PASS; screenshot dev in chiaro prima/dopo di login, Dashboard, Lista Campagne, Impostazioni (una scheda), wizard passo 1: nessuna differenza visibile; in scuro le stesse pagine leggibili (screenshot nel report).
- [ ] **Step 4: Commit** `feat(admin): shell e componenti base con i colori del tema`

### Task 4: Migrazione dei CSS di area

**Files:**
- Modify: `src/assets/css/motion.css`, `campaign-detail.css`, `notification-detail.css`, `statistics.css`, `tests/hardcoded-colors.spec.ts`

- [ ] **Step 1:** togli i quattro file da `PENDING_FILES` → FAIL.
- [ ] **Step 2:** sostituisci come in Task 3 (toast, conferma armata, bolla "Manca", bottoni flottanti spenti `#EEF1F5/#D5DAE3/#7A8796` → ruoli con equivalente scuro, schede opzioni postali).
- [ ] **Step 3:** vitest PASS; screenshot chiaro prima/dopo e scuro di: dettaglio campagna, dettaglio notifica (finestra), Statistiche, toast di errore, conferma armata, wizard con bolla "Manca".
- [ ] **Step 4: Commit** `feat(admin): dettagli, statistiche e animazioni con i colori del tema`

### Task 5: Colori inline, anteprime del cittadino, editor e grafici

**Files:**
- Modify: tutti i `.tsx` con colori in `style={{…}}` (≈114 occorrenze), `src/views/wizard/WizardPreviews.tsx`, `src/views/TemplateView.tsx`, `src/components/TemplateEditor.tsx`, `src/views/NotificationDetailProvider.tsx`, `src/views/GuidaView.tsx`, `src/components/DashboardView.tsx`, `src/components/StatisticsView.tsx`, `src/views/campaign-detail/CampaignDetailView.tsx`, `theme.css` (regola `.bo-citizen-preview { color-scheme: light; }`), `tests/hardcoded-colors.spec.ts` (`PENDING_FILES` vuoto, poi rimuovi la costante)
- Create: `src/lib/use-chart-colors.ts` (se serve un valore risolto)

**Interfaces:**
- Consumes: `useTheme()` (Task 1) per `data-color-mode`; ruoli (Task 2).
- Produces: classe `bo-citizen-preview` (contenitore con `data-theme="light"`); `useChartColors(): { axis: string; grid: string; text: string; tooltipBg: string; tooltipBorder: string }` letti con `getComputedStyle(document.documentElement)` e ricalcolati al cambio di `theme`.

- [ ] **Step 1:** `PENDING_FILES` vuoto → FAIL con l'elenco.
- [ ] **Step 2:** colori inline → `var(--bo-…)`; colori di serie dei grafici e loghi restano fissi con `/* theme-ok */` (nei `.tsx`: commento `{/* theme-ok: … */}` o `// theme-ok:` sulla riga).
- [ ] **Step 3:** anteprime del cittadino in `<div className="bo-citizen-preview" data-theme="light">` (WizardPreviews, anteprima TemplateView/TemplateEditor, contenuto e allegati in NotificationDetailProvider); il loro `data-color-mode="light"` resta. Guida e editor non-anteprima: `data-color-mode={theme}`.
- [ ] **Step 4:** recharts: assi/griglia/tooltip/legenda da `useChartColors` o `var()`.
- [ ] **Step 5:** vitest PASS, tsc app+test, eslint sui file toccati; screenshot scuro: wizard passi 4 e 6, Template, Guida, Dashboard, Statistiche, dettaglio notifica con contenuto; chiaro prima/dopo delle stesse.
- [ ] **Step 6: Commit** `feat(admin): anteprime sempre chiare, editor e grafici seguono il tema`

### Task 6: Giro completo in scuro, E2E, guida e rilascio

**Files:**
- Create: `e2e/tests/admin-theme.spec.ts`
- Modify: CSS/TSX per i difetti trovati, `apps/frontend-admin/public/guida/guida.md`, `publiccode.yml` (`softwareVersion: "v1.40.0"`, `releaseDate` = giorno del rilascio), `docs/releases/v1.40.0.md`

- [ ] **Step 1:** giro in scuro in dev, tutte le schermate dello spec ("Verifica"): Dashboard, Lista Campagne, wizard (passi 1–6), dettaglio campagna (tutte le sezioni e i menu), dettaglio notifica, Ricerca Notifiche, Ricerca IUN SEND, Verifica Anagrafica/Domicili, Arricchimento, Statistiche, Template, Impostazioni (ogni scheda), Registro Attività, Guida, login, toast, conferme, finestre, select con ricerca, date picker. Correggi ogni testo illeggibile; screenshot nel report.
- [ ] **Step 2:** `e2e/tests/admin-theme.spec.ts`: login, clic sul radio "Scuro" della topbar → `html[data-theme="dark"]`; `page.reload()` e, con un listener `addInitScript` che legge `document.documentElement.dataset.theme` a `DOMContentLoaded`, verifica `"dark"` già lì; apertura di un'anteprima template/messaggio → l'elemento `.bo-citizen-preview` ha sfondo chiaro (`getComputedStyle(...).backgroundColor` = `rgb(255, 255, 255)`); radio "Automatico" con `page.emulateMedia({ colorScheme: 'dark' })` → dark, `'light'` → light.
- [ ] **Step 3:** E2E completi sulle immagini del branch (`docker build … -t …:e2e-local` dei tre frontend/backend come in `e2e/README.md`, `IMAGE_TAG=e2e-local bash e2e/run.sh`) → tutti verdi.
- [ ] **Step 4:** suite frontend-admin nei due fusi, tsc app+test e e2e, eslint, check-guida; guida completa (dove si sceglie il tema, cosa resta chiaro e perché); note `docs/releases/v1.40.0.md` (stile di `v1.39.0.md`, Aggiornamento: nessun passo manuale); `publiccode.yml` v1.40.0.
- [ ] **Step 5: Commit** `test(e2e): tema scuro; guida e note v1.40.0`
