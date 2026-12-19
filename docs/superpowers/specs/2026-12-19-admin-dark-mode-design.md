# Dark mode del backoffice — design

Data: 2026-12-19 · App: `apps/frontend-admin` · Ultimo passo del programma "ritocchiamo tutta la UI" (animazioni cittadino v1.36, URL backoffice v1.37, animazioni admin v1.38, pacchetto B v1.39).

## Intento

Gli operatori passano ore nel backoffice; chi lavora con il computer in tema scuro, o in ambienti poco illuminati, vuole che il backoffice segua. Il portale cittadini **resta solo chiaro** (decisione dell'utente).

## Decisioni dell'utente

- **Attivazione**: automatica (segue `prefers-color-scheme` del sistema) **più** selettore manuale con tre scelte: Automatico, Chiaro, Scuro.
- **Posizione del selettore**: nella **barra in alto** (topbar), **non** nel menu utente.
- **Forma**: **tre icone affiancate** in un controllo segmentato a pillola (monitor = Automatico, sole = Chiaro, luna = Scuro), quella attiva in rilievo. Variante "un bottone che gira" scartata.
- **Colori**: approvati quelli dell'anteprima (sotto, "Palette scura").
- **Approccio**: colori a ruolo (token semantici) con override per il tema scuro.

## Approcci considerati

1. **Token semantici + override `[data-theme="dark"]`** — scelto. Ogni colore scritto a mano passa a un ruolo (sfondo, superficie, testo, bordo, stato…); il tema scuro ridefinisce solo i ruoli. Lavoro iniziale più lungo, poi ogni schermata nuova è scura gratis e la palette dello stemma resta una sola.
2. Foglio scuro separato che riscrive i selettori — scartato: ogni modifica futura va fatta due volte, il tema scuro resta indietro.
3. Filtro di inversione (`filter: invert`) — scartato: rovina loghi, stemma, grafici, effetto negativo.

## Stato attuale (recon)

- CSS in `src/assets/css/`: `tokens.css` (palette stemma `--ms-*`, `--bi-*`), `backoffice-shell.css` (già ruoli `--bo-shell-bg`, `--bo-surface`, `--bo-ink-1..3`, `--bo-border*`, `--bo-sidebar-*`), `no-bootstrap-compat.css`, `app.css`, `motion.css`, `campaign-detail.css`, `notification-detail.css`, `statistics.css`. ~5.350 righe, ~510 colori esadecimali + ~100 `rgba()` scritti a mano.
- ~114 colori esadecimali in `style={{…}}` dentro i `.tsx`.
- `@uiw/react-md-editor` con `data-color-mode="light"` fisso (GuidaView, NotificationDetailProvider, editor template).
- `recharts` in DashboardView e StatisticsView (colori passati come prop).
- Anteprime di email/PEC/PDF rese inline (`WizardPreviews.tsx`, `TemplateView.tsx`, `NotificationDetailProvider.tsx`), nessun iframe.
- Topbar: `src/shell/Topbar.tsx`. Memoria locale per utente: `src/lib/local-memory.ts`.
- `index.html` carica `/config.js` in modo sincrono prima di `main.tsx`; nessuna CSP in `nginx/default.conf`.

## Design

### Tema e preferenza

- Preferenza `mode ∈ {auto, light, dark}`, default `auto`, salvata in `localStorage` chiave `comunicapa:theme` (per browser, **non** per utente: deve valere già sulla pagina di login, prima di sapere chi è l'utente).
- Tema effettivo = `mode`, o per `auto` il valore di `matchMedia('(prefers-color-scheme: dark)')`, aggiornato dal vivo all'evento `change`.
- Applicato come `data-theme="light|dark"` su `<html>`, più `color-scheme: light|dark` (scrollbar, controlli nativi, autofill).
- **Niente lampo bianco**: script sincrono `public/theme-init.js` caricato in `index.html` prima del bundle (stesso schema di `config.js`, niente script inline per restare compatibile con una futura CSP). Legge la preferenza e imposta `data-theme` prima del primo paint.
- Modulo `src/lib/theme.ts` (logica pura testabile: lettura/scrittura preferenza con fallback su JSON/localStorage rotto, risoluzione del tema effettivo) + hook React per il selettore.
- Il cambio di tema usa `withViewTransition` già esistente (dissolvenza breve), nessuna animazione con `prefers-reduced-motion`.

### Selettore nella topbar

- In `Topbar.tsx`, a sinistra dell'avatar: gruppo `role="radiogroup"` `aria-label="Tema"` con tre `role="radio"` (`aria-checked`), icone lucide `Monitor`, `Sun`, `Moon`, `title`/`aria-label` "Automatico (come il computer)", "Chiaro", "Scuro". Frecce sinistra/destra spostano la scelta (pattern radiogroup).
- Visibile anche nella pagina di login (angolo in alto a destra), così la scelta si fa prima di entrare.
- Su schermi stretti (topbar compatta) resta visibile: è 3×30 px.

### Token semantici

Ruoli (nomi definitivi a scelta del builder, prefisso `--bo-`): sfondo pagina, superficie, superficie tenue, superficie input, testo 1/2/3, bordo, bordo forte, accento (bottone principale) e testo su accento, link, riga in hover, ombra, sidebar (fondo, testo, attenuato, attivo), stati (pericolo, successo, avviso, info: colore pieno + fondo tenue + testo su fondo tenue), overlay delle finestre (`.mshell`), focus ring.

Tutti i colori scritti a mano nei CSS e nei `style` inline dei `.tsx` passano ai ruoli. Colori di dati che non devono cambiare (colori dei canali nei grafici, logo, stemma) restano fissi ma vanno verificati su fondo scuro.

### Palette scura (approvata)

| Ruolo | Chiaro (oggi) | Scuro |
|---|---|---|
| sfondo pagina | `#f4f6fa` | `#0e1621` |
| superficie | `#ffffff` | `#16212e` |
| superficie tenue | `#f8fafc` | `#1b2836` |
| input | `#ffffff` | `#111b27` |
| testo 1/2/3 | `#0f1b2d` / `#38465b` / `#6b7a90` | `#e6edf5` / `#b8c4d3` / `#8a9ab0` |
| bordo / forte | `#e2e7ee` / `#c9d1dc` | `#263445` / `#34465b` |
| accento / testo su accento | navy `--bi-navy` / `#fff` | `#4f8fd9` / `#0b1420` |
| link | navy | `#7fb2ee` |
| sidebar fondo / testo / attenuato / attivo | navy / `#d5dce5` / `#8ea0b8` | `#0a111a` / `#c9d3df` / `#7d8ea5` / `#17263a` |
| pericolo / fondo | `#D9364F` / `#fdecef` | `#ef5a70` / `#3a1d24` |
| successo / fondo | `#1B7F3B` / `#e3f4e8` | `#4cc07a` / `#173323` |
| avviso fondo / testo | `#fff4d6` / `#7a5600` | `#3a3012` / `#f0cd6e` |
| riga hover | `#f0f6ff` | `#1c2a3b` |
| ombra | `0 4px 16px rgba(23,50,77,.10)` | `0 4px 18px rgba(0,0,0,.45)` |

Riferimento visivo: anteprima approvata `docs/superpowers/specs/assets/2026-12-19-admin-dark-preview.html` (aprirla da un server http, es. copiandola temporaneamente in `apps/frontend-admin/public/`; non committarla lì). Ruoli non in tabella (info, badge grigi, hover, disabilitato, focus ring, overlay, toast, tooltip, righe alternate) si derivano da lì e dalla tabella, dentro AA.

### Elevazione (decisione utente)

Principio: **più un elemento è in alto, più è illuminato**. In scuro l'altezza si esprime con superfici via via più chiare (le ombre su fondo scuro si vedono poco); in chiaro le superfici restano bianche e l'altezza resta affidata alle ombre di oggi. Il tema scuro può usare colori diversi dal chiaro quando servono a questo principio o alla leggibilità.

| Livello | Elementi | Chiaro | Scuro |
|---|---|---|---|
| 0 `--bo-elev-0` | sfondo pagina | `#f4f6fa` | `#0e1621` |
| 1 `--bo-elev-1` | riquadri, topbar, tabelle | `#ffffff` | `#16212e` |
| 2 `--bo-elev-2` | menu a tendina, popover, barre flottanti, select aperte | `#ffffff` | `#1d2a39` |
| 3 `--bo-elev-3` | finestre (`.mshell`), conferme | `#ffffff` | `#233245` |
| 4 `--bo-elev-4` | messaggi (toast), suggerimenti | `#ffffff` | `#2a3b50` |

In scuro i livelli 2–4 hanno anche un bordo superiore appena più chiaro (luce dall'alto) e ombre più profonde. La sidebar resta sotto il livello 1 (`#0a111a`). Testi e bordi devono restare AA su ogni livello in cui compaiono (test di contrasto su tutti i livelli).

### Eccezioni (restano chiare in entrambi i temi)

- **Anteprime di ciò che riceve il cittadino**: corpo email/PEC, anteprima template, PDF/allegati, dettaglio contenuto notifica. Restano su fondo bianco con il loro testo, dentro una cornice del tema.
- **Logo SEND e altri loghi canale** pensati per fondo chiaro: su fondino chiaro (`#fff8d9` per SEND come oggi).
- Stemma/logo del Comune: invariato.

### Componenti di terze parti

- `@uiw/react-md-editor`: `data-color-mode` segue il tema effettivo **tranne** dove mostra un'anteprima per il cittadino (resta `light`). La Guida segue il tema.
- `recharts`: assi, griglia, tooltip e legenda dai ruoli (lettura delle custom property o prop dal tema corrente); colori delle serie invariati, contrasto verificato su fondo scuro.
- Select nativi, date picker, checkbox: `color-scheme` + ruoli. `SearchableSelect`, `base-select` personalizzati: ruoli.

### Accessibilità

- Contrasto WCAG AA (4.5:1 testo normale, 3:1 testo grande/componenti e bordi dei campi) in entrambi i temi, verificato sulle coppie dei ruoli con un test automatico che calcola i rapporti dai valori dei token.
- Focus visibile in entrambi i temi.

## Obiettivi / non obiettivi / anti-obiettivi

- Obiettivi: tutto il backoffice (login compreso) leggibile e coerente in scuro; tema chiaro **visivamente invariato** rispetto a oggi, salvo i colori oggi sotto WCAG AA che si scuriscono il minimo necessario (decisione utente).
- Non obiettivi: portale cittadini; temi personalizzabili; preferenza salvata sul server.
- Anti-obiettivi: lampo bianco all'apertura; testo illeggibile o bianco su bianco in qualche angolo (badge, alert, tabelle, finestre, toast, menu a tendina, tooltip); anteprime del cittadino in scuro; regressioni del tema chiaro.

## Verifica

- Unit test di `theme.ts` (preferenza, fallback, risoluzione auto) e del calcolo contrasti dei token.
- Screenshot di confronto tema chiaro prima/dopo sulle schermate principali (nessuna differenza visibile attesa) e giro manuale in scuro: Dashboard, Lista Campagne, wizard (tutti i passi), dettaglio campagna, dettaglio notifica (finestra), Ricerca Notifiche, Statistiche, Template, Impostazioni (tutte le schede), Registro Attività, Guida, login, toast, conferme.
- E2E: un test che sceglie Scuro dalla topbar, ricarica e verifica `data-theme="dark"` senza lampo (attributo presente al primo `DOMContentLoaded`).
- Guida operatori aggiornata (dove si cambia il tema).
- Rilascio: **v1.40.0** (deciso dall'utente: funzione nuova visibile, anche senza migration).

## Scelte del progettista (dopo la lettura del builder)

- **Navy con più ruoli**: oggi il navy fa da accento, sidebar e link. Nel tema chiaro i tre ruoli hanno lo stesso valore, quindi assegnare il ruolo "sbagliato" non cambia il chiaro: si decide caso per caso dal contesto e l'errore si vede solo in scuro, dove lo cattura il giro visivo.
- **Anteprime del cittadino isolate**: contenitore dedicato (es. classe `bo-citizen-preview`) con `data-theme="light"` locale che ridefinisce i token ai valori chiari, più `color-scheme: light`. Nessun colore fisso duplicato nei `.tsx`.
- **Verifica visiva**: niente infrastruttura di screenshot nuova. Screenshot Playwright (MCP) in dev delle schermate elencate, tema chiaro prima e dopo ogni gruppo di sostituzioni e giro in scuro; gli E2E restano sull'immagine.
- **Colori inline nei `.tsx`**: `var(--bo-…)` direttamente nello `style`. Per recharts: `stroke`/`fill` accettano `var()`; tooltip e legende personalizzate con classi CSS; dove una prop vuole un valore risolto, hook che legge `getComputedStyle` e si aggiorna al cambio tema.

## Lasciato al builder

Nomi esatti dei token, divisione dei file CSS, ordine delle sostituzioni, come passare i colori a recharts, tonalità esatte di stati secondari non in tabella (info, badge grigi) purché dentro AA e coerenti con l'anteprima.
