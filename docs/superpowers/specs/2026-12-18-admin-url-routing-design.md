# Backoffice — una vista, un indirizzo (design)

Data: 2026-12-18 · Stato: approvato

## Intento

Il backoffice (`apps/frontend-admin`) ha un unico URL: la vista corrente è
solo stato React (`view`, `App.tsx:1664`). Conseguenze che l'utente "ha
sempre odiato": il tasto Indietro del browser esce dall'applicazione, un
refresh riporta sempre alla dashboard, non si può aprire una campagna in una
nuova scheda né mandare a un collega il link a una campagna.

È il primo passo del rifacimento della UI del backoffice. Il programma
complessivo (deciso con l'utente):

1. **questo lavoro** — ogni vista ha il suo indirizzo;
2. poi spezzare il monolite `App.tsx` (20.739 righe, una sola funzione
   `App()` con 458 `useState` e 208 handler) in uno shell + una vista per
   file, con pulizia (fetch unificati su `apiFetch`, hook per caricamento/
   errore, stato derivato invece che duplicato), una PR per vista;
3. poi dark mode e animazioni, vista per vista.

## Obiettivi

- Ogni vista del backoffice ha un indirizzo stabile e leggibile.
- Indietro/Avanti del browser navigano tra le viste visitate.
- Refresh e link diretto aprono la vista dell'indirizzo (dopo il login se
  serve, conservando l'indirizzo richiesto).
- Le voci del menu sono link veri: clic centrale / Ctrl+clic aprono la vista
  in una nuova scheda.
- Nessuna dipendenza nuova (niente react-router).

## Non-obiettivi

- Spezzare `App.tsx` (passo 2): qui si tocca solo la navigazione.
- Filtri, ricerche, paginazione, stato del wizard nell'URL.
- Sostituire `alert`/`confirm`, cambiare stili.
- Conferma "modifiche non salvate" quando si lascia il wizard: oggi il menu
  laterale non la chiede, Indietro si comporta allo stesso modo.
- Servire l'admin sotto un sottopercorso (`/admin/...`): non supportato oggi
  (`index.html` e `API_BASE=/api` assoluti), resta così.
- Query string nell'indirizzo: ignorata e persa nelle correzioni con `replace`.
- Più schede sulla stessa bozza: ora è facile aprirle; i salvataggi
  concorrenti restano "vince l'ultimo", come oggi con due operatori.

## Anti-obiettivi

- Un indirizzo che apre una vista che l'utente non può usare (es. operatore su
  `/impostazioni`).
- Rompere il fallback di nginx sui file statici (`/guida/`, `/assets/`,
  `/config.js`, `/api/`).
- Una voce di cronologia per ogni azione dentro la vista (l'Indietro deve
  tornare alla vista precedente, non annullare un filtro).

## Vincoli

- Nginx di produzione ha già `location / { try_files $uri $uri/ /index.html; }`
  (`apps/frontend-admin/nginx/`): i percorsi profondi funzionano senza toccare
  il server. Vite dev fa lo stesso.
- `location /guida/` serve `guida.md` senza fallback: nessuna vista può avere
  un percorso che inizia con `/guida/`.
- Gli asset sono referenziati in modo assoluto (Vite `base: '/'`): verificare
  che un refresh su `/campagne/123` carichi JS/CSS (nessun percorso relativo).
- E2E (`e2e/tests/*`) navigano a click partendo da `/`: devono restare verdi.

## Approcci considerati

- **Path reali con `history.pushState` + mappatura piccola fatta in casa
  (scelto).** Indirizzi puliti, nessuna dipendenza, nginx già pronto.
- Hash (`#/campagne/123`): nessun vincolo server, ma indirizzi brutti e
  inutile visto che il fallback esiste già.
- react-router: API completa, ma dipendenza e riscrittura della navigazione
  di un monolite da 20k righe proprio prima di spezzarlo; lo shell del passo 2
  può adottarlo dopo se servisse.

## Design

### Mappa indirizzi

| Vista (`view`) | Indirizzo |
|---|---|
| `dashboard` | `/` |
| `invio-massivo` (Lista Campagne) | `/campagne` |
| `campaign-detail` | `/campagne/:id` |
| `invio-massivo-wizard`, nuovo (massivo) | `/campagne/nuova` |
| `invio-massivo-wizard`, nuovo (singolo, `wizSingleMode`) | `/campagne/nuova/singolo` |
| `invio-massivo-wizard`, bozza già salvata | `/campagne/:id/bozza` |
| `statistiche` | `/statistiche` |
| `notifiche-ricerca` | `/notifiche` |
| `cerca-domicilio` | `/domicili/cerca` |
| `verifica-domicili` | `/domicili/verifica` |
| `template-dashboard` | `/template` |
| `impostazioni` | `/impostazioni` e `/impostazioni/:tab` (tab = `SettingsTab`) |
| `audit-logs` | `/audit` |
| `arricchimento` | `/arricchimento` |
| `guida` | `/aiuto` (non `/guida`: conflitto con `location /guida/`) |
| `ricerca-iun-send` | `/send/iun` |
| `reinvio-esito` | `/reinvio/:jobId` |

`nuova` è riservato. `:id` deve essere un UUID valido, altrimenti la route è
sconosciuta (oggi un id non valido dà 400 da `ParseUUIDPipe`). `:jobId` idem.
Canonico per Impostazioni senza tab: `/impostazioni` (= tab di default
`personalizzazione`, `App.tsx:3119`); `/impostazioni/personalizzazione` viene
corretto con `replace`. La Guida accetta un'ancora: `/aiuto#<slug>`
(`openGuida(anchor)`, oggi stato `guidaAnchor`).

### Architettura: la route è l'unica fonte

Revisione (Fable, 2026-12-18): un `enterRoute` che chiama i gestori di oggi
diventa circolare (`handleCampaignClick`/`prefillWizardFrom` fanno già
`setView`), legge valori vecchi dalle closure (login, `popstate`) e lascia
flussi asincroni liberi di navigare dopo che l'utente è andato altrove. Per
questo:

- **`route` è stato React** (`const [route, setRoute] = useState<Route>`), la
  vista è **derivata**: `const view = route.view`. `setView` sparisce: ogni
  chiamata dimenticata non compila. Il tipo `View` (oggi unione inline,
  `App.tsx:1664`) va in `routes.ts`; `GUIDA_PER_VISTA` (`guida.ts:35`) e i
  titoli diventano `Record<View, …>`.
- **`navigate(target, opts?)`** è l'unico punto che cambia indirizzo:
  calcola la decisione con `resolveNavigation` (sotto), fa `pushState`/
  `replaceState`, incrementa l'**epoca di navigazione** (`useRef<number>`),
  esegue i **reset d'azione** richiesti e fa `setRoute`. Mai chiamato dentro
  un effetto (StrictMode): solo da gestori di evento e dai flussi asincroni
  che controllano l'epoca.
- **`popstate`**: il listener fa solo `setRoute(pathToRoute(location.pathname
  + hash))` + incremento epoca (nessuna closure di stato). Stessa chiave di
  route della corrente → nessuna azione (es. cambi di solo hash estranei).
- **Caricamenti per vista**: i gestori di oggi vengono divisi. La parte che
  carica dati diventa un caricatore senza navigazione (`loadCampaignDetail(id)`
  da `handleCampaignClick`, `loadDraft(id)` da `handleResumeDraft`/
  `prefillWizardFrom`, ecc.), chiamato da **effetti per vista** su
  `[chiave route, token]`. L'effetto gira nel render in cui il token è valido
  (niente fetch senza Authorization dopo il login, niente `handleLogout`
  spurio) ed è il pezzo che nel passo 2 si sposta tale e quale nella vista
  estratta. Guardia idempotente (`useRef` con l'ultima chiave+token applicata)
  contro la doppia esecuzione di StrictMode. Molte viste caricano già così
  (`App.tsx:2463-2502, 3500, 4258`).
- **Chiamanti da migrare**: non sono le 34 `setView` ma i chiamanti dei
  gestori che navigano: `handleCampaignClick` (17 chiamanti, es. 10742, 14027,
  18702, 19771, 20151, 20244), `handleResumeDraft` (4: 4301, 10800, 15212,
  18910), `openResendJob` (3), `openGuida` (2), `handleDuplicateCampaign` (1),
  più le `setView` dirette (menu, fine lancio `App.tsx:9400-9403`, 404,
  annulla wizard 10907…). Diventano `navigate({ view, … })`.
- **Epoca di navigazione**: ogni flusso asincrono che alla fine scrive stato
  di una vista o naviga (`loadDraft` con download e parse del CSV,
  `loadCampaignDetail`, fine lancio, `syncManualBucket`, conversione
  arricchimento → bozza `App.tsx:4301`, redirect su 404) legge l'epoca
  all'inizio e la ricontrolla dopo ogni `await`: se è cambiata, non scrive e
  non naviga. È la generalizzazione di `isCurrentCampaign` (`App.tsx:1735`).

### `resolveNavigation` — regole in una funzione pura

`resolveNavigation(current: Route | null, target: Route, ctx) → { route,
history: 'push' | 'replace' | 'none', resetWizard: boolean, scrollTop: boolean }`
con `ctx = { origin: 'click' | 'pop' | 'boot' | 'auto', role, sendIunLookup:
'unknown' | 'yes' | 'no', wizardInMemory: { mode, campaignId } | null }`.
Regole (tutte testate in node):

- `origin: 'pop'` → `history: 'none'`; `'boot'` → `'replace'` solo se
  l'indirizzo va corretto.
- Stessa chiave di route → `history: 'none'`, nessun reset.
- Operatore su vista admin-only (`impostazioni`) → dashboard, `replace`.
- `ricerca-iun-send` con `sendIunLookup: 'unknown'` → resta (segnaposto di
  caricamento); `'no'` → dashboard, `replace`. Un errore di rete su
  `/send-iun-lookup/status` lascia `'unknown'` (oggi il `.catch` mette `false`,
  `App.tsx:3774`).
- Route sconosciuta → dashboard, `replace`.
- **Push contro replace nel wizard**: `replace` solo se la route corrente è già
  una route wizard (`nuova`, `nuova/singolo`, `bozza`) — primo salvataggio,
  avanzamento gruppo multicanale. Da qualunque altra vista (Riprendi dalla
  lista, dal dettaglio, dal reinvio, dall'arricchimento) è `push`, così
  Indietro torna lì.
- **Uscita dal wizard dopo il lancio riuscito** (oggi `resetWizard();
  setView('dashboard')`) e "Annulla" di un wizard mai salvato → `replace`: la
  voce del wizard esce dalla cronologia e Indietro non riapre una campagna già
  lanciata.
- **Reset d'azione, non di route**: `resetWizard` è `true` solo per clic
  espliciti su "Nuovo invio massivo"/"Nuovo invio singolo" del menu. Indietro/
  Avanti verso `nuova` con un wizard non salvato in memoria della stessa
  modalità lo mostra com'è. "Duplica" naviga a `nuova` **senza** reset (il
  precompilato resta; un refresh prima del primo salvataggio perde la copia,
  come oggi). Il bottone "Nuova campagna" della dashboard (`App.tsx:10506`)
  mantiene il comportamento di oggi: riprende il wizard in memoria, senza
  reset.
- **Ritorno contro ingresso**: i reset di stato che oggi stanno negli onClick
  (pagina audit a 1 `App.tsx:10377`, pulizia Cerca domicilio `10333`, filtri e
  pagina destinatari in `handleCampaignClick` `9527-9544`) valgono solo per
  ingresso da clic. Con `pop` si ricaricano i dati e si tiene lo stato. Per il
  dettaglio: se `selectedCampaignId === id` è già in memoria, nessun reset
  (filtri del reinvio intatti tornando da `/reinvio/:jobId`).
- `scrollTop`: `true` per `click`, `false` per `pop` (lo scroll lo gestisce il
  browser). Oggi non c'è nessuna gestione.

### Wizard e bozze (decisione dell'utente: bozza nell'indirizzo)

- Menu "Nuovo invio massivo/singolo" → `/campagne/nuova[/singolo]`, wizard
  azzerato.
- Con `view` wizard e `wizCampaignId` non nullo, l'indirizzo segue
  `/campagne/:id/bozza` (regola push/replace sopra). Nei gruppi multicanale
  segue la bozza del canale in compilazione.
- **Ingresso su `/campagne/:id/bozza`** (refresh, Indietro/Avanti, link
  diretto): se il wizard in memoria è già quella bozza, nessun ricaricamento.
  Altrimenti `loadDraft(id)` con segnaposto "Caricamento bozza…" (flag
  `wizLoadingDraft`) al posto del wizard vecchio o vuoto.
- **Solo bozze**: `GET /campaigns/:id/duplicate-source` oggi risponde per
  qualunque stato e non dice lo stato (`campaigns.service.ts:394-410`). Si
  aggiunge `status` alla risposta (backend, nessuna migration); se non è
  `draft` → `replace` su `/campagne/:id` (dettaglio). Oggi il filtro è solo nel
  bottone "Riprendi" (`App.tsx:10795`).
- Errori di `loadDraft`: 404 → `CAMPAIGN_NOT_ACCESSIBLE_MESSAGE` + Lista
  Campagne (`replace`); altro errore → messaggio + Lista Campagne (`replace`),
  perché da link diretto non c'è una vista precedente. `loadDraft` passa da
  `apiFetch` (oggi `fetch` nudo, `App.tsx:8569`: un 401 non riporta al login).
- Lo step del wizard non va nell'indirizzo.

### Accesso e sessione

- Avvio: la route viene dall'indirizzo. Senza token si mostra il login e
  l'indirizzo resta; dopo il login gli effetti per vista caricano la route
  (nessun caricatore chiamato da `handleLogin`).
- `handleLogout(reason: 'voluntary' | 'expired')`. Chiamanti: `3455, 3521,
  3681 (apiFetch), 4715, 10478 (Esci)`; il piano assegna il motivo a ciascuno.
  `expired`: l'indirizzo resta, dopo il nuovo login si torna lì.
  `voluntary`: `/` con `replace`.
- Campagna inesistente o non accessibile su `/campagne/:id`: il
  comportamento già esistente in `fetchCampaignDetail` (`App.tsx:4756-4762`),
  con navigazione `replace` sulla Lista Campagne e controllo d'epoca.

### Altri comportamenti

- **Finestre sovrapposte**: ogni cambio di route chiude le finestre globali
  (Dettaglio Notifica `notifDetail` `App.tsx:14133` e simili; elenco nel
  piano).
- **Cambio tab in Impostazioni**: `navigate` con `replace`, conservando gli
  effetti del clic di oggi (`setEditingMailConfig(null)` per smtp/pec
  `App.tsx:16794`, `fetchEngines()` per `motori`).
- **Titolo della pagina**: un solo effetto su `[view, brandName,
  nome campagna]` scrive `<titolo vista> — <ente> — ComunicaPA Admin`
  (dettaglio: nome campagna). Sostituisce la scrittura in `App.tsx:2543-2548`,
  che altrimenti sovrascriverebbe il titolo di vista.

### Link veri

- Voci del menu laterale e marchio della sidebar (oggi `<div onClick>`,
  `App.tsx:10254`) diventano `<a href={routeToPath(...)}>`. Clic semplice
  (tasto sinistro, nessun modificatore) → `preventDefault()` + `navigate`;
  altrimenti si lascia fare al browser (nuova scheda). Funzione pura
  `isPlainClick(event)`.
- Gli `<a>` verso una campagna già presenti (Ricerca Notifiche 14021/14084,
  Registro Attività 18695, gruppo nel dettaglio 20167) ricevono l'`href` vero.
  Le righe-tabella della Lista Campagne (`<tr onClick>`, 10742/10758) restano
  righe (nessun Ctrl+clic su `<tr>`).
- Bottone "? Guida" della topbar → link vero a `/aiuto#<ancora>`.

### Modulo puro `src/routes.ts`

`View`, `Route` (unione discriminata con `campaignId`, `wizardMode`,
`settingsTab`, `resendJobId`, `guidaAnchor`), `routeToPath`, `pathToRoute`
(pathname + hash; slash finale ignorato; segmenti codificati; UUID validati;
tab non valido → `/impostazioni`; sconosciuto → `null`), `routeKey(route)`,
`ADMIN_ONLY_VIEWS`, `resolveNavigation`, `isPlainClick`. Accesso a
`history`/`location` dietro un piccolo adattatore iniettabile, provato con un
oggetto finto.

## Verifica

- Unit test (vitest, node) su `routes.ts`: andata/ritorno per ogni vista,
  slash finale, codifica, UUID non valido, tab non valido, ancora guida,
  sconosciuti, `nuova` contro `:id`; `resolveNavigation` per ogni regola
  sopra (push/replace nel wizard, uscita dopo lancio, reset d'azione,
  ritorno contro ingresso, admin-only, IUN a tre stati, stessa chiave);
  `isPlainClick`; adattatore history con oggetto finto.
- Backend: test di `duplicate-source` con `status` nella risposta.
- Playwright manuale su stack dev: Indietro/Avanti tra viste; refresh su
  `/campagne/<id>`, `/campagne/<id>/bozza`, `/impostazioni/smtp`, `/send/iun`;
  link diretto da sloggato → login → vista richiesta; Indietro dopo il lancio
  non riapre il wizard; Riprendi da lista → Indietro torna alla lista; filtri
  del dettaglio intatti tornando dal reinvio; Indietro con Dettaglio Notifica
  aperto la chiude; operatore su `/impostazioni`; Ctrl+clic su voce di menu;
  Indietro-Indietro veloce durante il caricamento di una bozza non riporta nel
  wizard.
- E2E: esistenti verdi; nuovi scenari: refresh sul dettaglio campagna resta
  sul dettaglio; link diretto da sloggato → login → vista richiesta; Indietro
  dopo il lancio non riapre il wizard.
- Reverse proxy esterno davanti a nginx: verificare che inoltri tutti i
  percorsi (non solo `/`, `/assets`, `/api`) — `docs/claude/http-proxy-perf.md`.
- Guida operatori: sezione breve (indirizzi, Indietro, link da condividere,
  "/aiuto"), data aggiornata, `check-guida.mjs` verde.
- Rilascio: nessuna migration → patch (salvo diversa indicazione).

## Lasciato al builder

Nomi interni dei caricatori e degli effetti, elenco esatto delle finestre da
chiudere, testi dei titoli di vista (dai testi del menu), ordine dei commit.
