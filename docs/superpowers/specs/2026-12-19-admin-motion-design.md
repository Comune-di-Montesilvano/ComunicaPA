# Backoffice — animazioni, conferme e feedback (design)

Data: 2026-12-19 · Anteprima approvata: mock HTML (`admin-motion-preview.html`, scratch, non versionato) — "va bene tutto".

## Intento

L'utente: "il bounce ovunque. e poi transizioni, quando si apre il dettaglio notifica sfocare lo sfondo, i tasti diventano animati a conferma del click (no popup di conferma separati). insomma l'ui deve parlare da sola."

Il backoffice (`apps/frontend-admin`) deve comunicare esito e stato con il movimento e con il bottone stesso, non con finestre del browser. Stessa famiglia del portale cittadini (v1.36.0, `docs/superpowers/specs/2026-12-18-citizen-motion-design.md`). Il tema scuro viene dopo, in un lavoro separato.

Chi lo usa: operatori che lavorano tutto il giorno, con centinaia di clic. Ogni animazione su un'azione frequente deve stare sotto ~220 ms e non bloccare mai l'input.

## Obiettivi

1. **Niente `window.confirm`** (25 punti oggi): conferma a due clic sul bottone stesso, con pausa anti doppio clic.
2. **Niente `window.alert`** (141 punti oggi): successo come spunta sul bottone che ha avviato l'azione, errore come scossa del bottone e avviso nell'angolo.
3. **Rimbalzo** (molla) su bottoni, pannelli e modali; elastico a fine scorrimento su liste e tabelle; righe che scorrono nella direzione del cambio pagina.
4. **Transizioni**: tra le viste (View Transitions: dissolvenza e scivolamento della voce di menu attiva) e tra gli step del wizard (avanti/indietro direzionale, barra di avanzamento che si riempie).
5. **Dettaglio notifica** come pannello laterale da destra, con sfondo sfocato e scurito, chiusura con Esc o clic sullo sfondo. Tutte le altre modali ricevono lo stesso sfondo sfocato e un'entrata a molla.
6. **Scheletri** che pulsano al posto della rotellina su pagina vuota, dove una vista carica i suoi dati.
7. Con `prefers-reduced-motion: reduce` restano solo dissolvenze brevi (~120 ms). La pausa e il timeout della conferma restano: sono sicurezza, non decorazione.

## Non-obiettivi

- Tema scuro.
- Nuove dipendenze (niente framer-motion o simili).
- Ridisegno di layout e contenuti delle viste. Unica eccezione: il dettaglio notifica passa da modale centrata a pannello laterale.
- Test dei componenti React: l'ambiente vitest dell'admin è `node`. Si testa la logica pura; il resto lo coprono E2E e la prova a mano.

## Anti-obiettivi

Sarebbe un fallimento, anche se tecnicamente funziona:

- un doppio clic involontario che conferma un'azione irreversibile;
- un'animazione che ritarda l'input o il secondo clic oltre la pausa voluta;
- un errore che sparisce da solo prima che l'operatore l'abbia letto;
- perdere il testo di avvertimento che oggi sta nei `confirm` (es. "I messaggi già inviati NON verranno toccati…").

## Approcci

- **A. Solo CSS + View Transitions API + piccoli componenti React propri (scelto).** È già il pattern del portale cittadini, scelto dall'utente per la v1.36.0. Zero dipendenze, e con le URL per vista (v1.37.0) le transizioni di pagina sono naturali.
- B. Libreria di animazione (framer-motion/motion). Fa molle e layout animation più ricche, ma è una dipendenza in più da tenere aggiornata e incoerente con il portale cittadini. Scartato.
- C. Solo CSS, senza View Transitions. Niente transizioni tra viste né scivolamento della voce di menu: perde metà della richiesta. Scartato.

## Design

### Base (come il portale cittadini)

- **Token di movimento** in `apps/frontend-admin/src/assets/css/tokens.css`, stessi nomi e valori del cittadino: `--motion-fast` 120ms, `--motion-base` 220ms, `--motion-enter` 320ms, `--ease-out`, `--ease-spring`. In più `--arm-delay: 600ms` e `--arm-timeout: 5s`.
- **Un unico file** `assets/css/motion.css`: keyframes e regole di movimento. Ha un solo blocco `@media (prefers-reduced-motion: reduce)` che porta durate e animazioni a 1 ms, tranne la barra della conferma (vedi sotto).
- **Helper `withViewTransition(update)`**, copia del cittadino (`startViewTransition` + `flushSync`, con fallback se l'API manca).

### Bottone di conferma (sostituisce `confirm`)

Componente `ConfirmButton` con prop `confirmLabel` (es. "Confermi il lancio?"), `warning` (il testo che oggi sta nel `confirm`), `onConfirm` (async) e le stesse props di classe e disabilitazione di un `<button>`.

Comportamento, dal mock approvato:

1. **Primo clic:** il bottone si arma. Diventa rosso, l'etichetta passa a `confirmLabel` con un cambio animato, e sotto si apre la riga `warning` (testo rosso, ~13px, `role="alert"`/`aria-live`).
2. **Pausa di 600 ms:** il clic è ignorato, il cursore è "attesa" e una barra riempie il bottone. 600 ms perché il doppio clic di Windows è 500 ms.
3. **Bottone pronto:** piccolo pop a molla. Da qui ci sono 5 s per confermare; una barrina in basso mostra il tempo che resta.
4. **Annullo:** a 5 s scaduti, con Esc, con un clic fuori dal bottone o perdendo il focus, il bottone torna normale e l'avvertimento si chiude.
5. **Secondo clic dopo la pausa:** esegue `onConfirm` con lo stato di attesa → successo/errore del bottone di azione (sotto).
6. Funziona da tastiera: Invio o Spazio contano come clic, con la stessa pausa.
7. Con riduci movimento: niente pop, la barra resta, pausa e timeout restano uguali.

Logica pura in `src/confirm-arming.ts`, una macchina a stati testabile in node con orologio iniettato o fake timers: `idle → arming → ready → (confirmed | idle)`. Clic in `arming` = no-op, timeout in `ready` → `idle`, `cancel()` da qualunque stato → `idle`. Il componente usa solo questa macchina.

Casi particolari:

- `confirm` condizionali, cioè chiesti solo in certi casi (OCR che sovrascrive, `wizard-flows.ts:1479`, `campaign-actions.ts:41` con prompt variabile): il bottone si arma solo quando la condizione è vera, altrimenti esegue subito.
- `confirm` dentro uno store o un flusso senza un bottone dedicato: il flusso espone lo stato "da confermare" e la vista lo rende con `ConfirmButton`. Chi implementa decide come.

### Bottone di azione e avvisi (sostituisce `alert`)

Componente `ActionButton` con `onAction` (async). Stati `idle → busy` (rotellina, etichetta nascosta, larghezza fissa per evitare salti) `→ done` (verde, spunta disegnata, ~1,4 s, poi `idle`) `| error` (scossa ~400 ms + avviso nell'angolo). Il `ConfirmButton` riusa la stessa parte busy/done/error.

**Avvisi** (`ToastHost` montato una volta in App, API `notify.error(msg)`, `notify.info(msg)`, `notify.success(msg)` da un modulo `src/notify.ts` chiamabile anche dagli store):

- Errore: resta finché l'operatore non lo chiude (×). Bordo rosso, entra a molla da destra, `role="alert"`.
- Info e successo senza un bottone a cui appoggiarsi (es. esito da un polling, messaggio arrivato a fine processo): spariscono da soli dopo ~5 s, si possono chiudere prima, `role="status"`.
- Pila in basso a destra, al massimo ~4 visibili: i più vecchi non-errore escono per primi.

Regola di sostituzione dei 141 `alert`:

| `alert` di oggi | Diventa |
|---|---|
| esito positivo di un'azione nata da un bottone | spunta sul bottone (nessun avviso) |
| errore di un'azione nata da un bottone | scossa del bottone + `notify.error` con lo stesso testo |
| validazione di un form ("campi obbligatori…") | `notify.error` (scossa del bottone se c'è) |
| messaggio informativo o di esito non legato a un bottone | `notify.info` / `notify.success` |

I testi restano quelli di oggi.

### Rimbalzo

- **Bottoni** (`.btn` globale): `scale(.94)` alla pressione, rilascio a molla (`--ease-spring`, 320 ms). Solo `transform`, così non sposta il layout.
- **Modali e pannelli:** entrata a molla, uscita `--ease-out` più breve.
- **Elastico:** liste e tabelle scrollabili (tabella destinatari del dettaglio campagna, lista campagne, ricerca notifiche) e paginazione. Si riusa l'approccio di `use-rubber-band.ts` del cittadino, adattato.
- **Paginazione:** le righe nuove entrano scorrendo da destra (avanti) o da sinistra (indietro), con un piccolo sfalsamento tra le righe (≤ 20 ms l'una, massimo ~12 righe animate). Il bottone già al limite (prima/ultima pagina) trema invece di non fare nulla.

### Transizioni

- **Cambio vista** (sidebar e navigazione URL): `withViewTransition` sull'aggiornamento della vista. La vecchia vista sfuma e sale di 6px, la nuova entra salendo di 10px. La "pillola" della voce attiva nel menu ha `view-transition-name` e scivola sulla voce nuova con la molla.
- **Wizard:** gli step scorrono in avanti o indietro secondo la direzione; la barra degli step si riempie con `transform: scaleX`.
- Se View Transitions non c'è, o con riduci movimento: aggiornamento diretto o dissolvenza breve.

### Dettaglio notifica

- Diventa un pannello che entra da destra (`NotificationDetailProvider.tsx` oggi usa `modal modal-xl`), largo `min(1100px, 94vw)`, alto tutta la finestra, con scroll interno. La griglia interna (`nd-grid`, `nd-side`) resta: sotto una certa larghezza va in colonna come già fa.
- Sfondo: `rgba(15,23,42,.28)` più `backdrop-filter: blur(6px)`, in dissolvenza.
- Le voci del percorso entrano in sequenza (50 ms l'una).
- Si chiude con Esc, con la × o con `useBackdropClose` (che c'è già). L'uscita è animata prima di smontare il componente.
- Focus sul pannello all'apertura; alla chiusura torna all'elemento che l'aveva aperto.

### Altre modali

`OcrImportModal`, `RemoteSignModal`, `UnsignedDecisionModal`, `LegalAttentionPanel` e le altre con `.modal`: stesso sfondo sfocato ed entrata a molla, via CSS comune in `no-bootstrap-compat.css`/`motion.css`. Restano centrate.

### Scheletri

Classe `.sk` (shimmer) da usare nelle viste che oggi mostrano una rotellina a pagina vuota durante il primo caricamento: lista campagne, dettaglio campagna, impostazioni. Quali viste esattamente lo decide chi implementa: dove c'è una rotellina "a tutto schermo" o un "Caricamento…".

### Microcopy e guida

- Etichette `confirmLabel` brevi, a domanda: "Confermi il lancio?", "Confermi l'annullo?", "Confermi l'eliminazione?".
- La guida operatori (`apps/frontend-admin/public/guida/guida.md`) va aggiornata nella stessa PR: le azioni irreversibili si confermano con un secondo clic sul bottone (pausa breve, si annulla con Esc o aspettando), gli errori restano nell'angolo finché non li si chiude. Senza rinominare titoli citati da `GUIDA_PER_VISTA`/`guidaLink`.

## Verifica

- **Unit test (vitest node):** `confirm-arming.ts` (clic in pausa ignorato, timeout, cancel, conferma dopo la pausa), coda e scadenza degli avvisi in `notify.ts` (gli errori non scadono, gli info sì, tetto della pila). Lanciati in UTC e Europe/Rome.
- **Grep di controllo:** zero `confirm(` e `alert(` in `apps/frontend-admin/src`. Uno script o test che lo verifichi, così non tornano.
- **E2E Playwright:** gli scenari esistenti che oggi accettano un dialog (`page.on('dialog')`/`dialog.accept`) vanno adattati al doppio clic con pausa. Va aggiunto uno scenario: doppio clic rapido su "Lancia campagna" → campagna non lanciata.
- **Prova a mano** nel browser su dev: ogni gruppo sopra, più riduci movimento emulato.
- **Release:** versione minor (cambia come l'operatore conferma le azioni). Da confermare al momento del tag.

## Decisioni prese sul design (dalla rilettura di chi implementa)

Sono mie scelte, non dell'utente:

1. **`warning` dinamico.** `warning` accetta anche una funzione `() => ReactNode`, valutata al primo clic. Copre i testi costruiti al momento, es. il numero di destinatari in `CampaignDetailView` o il prompt variabile di `campaign-actions.ts`.
2. **Ogni `confirm` diventa un `ConfirmButton`, anche nei bottoni di riga ripetuti.** Da armato il bottone si allarga sul posto e l'avvertimento compare sotto la riga o il gruppo di bottoni. Se il controllo oggi non è un `<button>` (link, voce di menu), lo diventa. Conferme dentro una callback o uno store (es. `ResendScanView` annulla verifica, wizard): il `ConfirmButton` va sul bottone che avvia la callback. Se è vincolata a una condizione, la callback espone "serve conferma?" e il bottone si arma solo in quel caso.
3. **Successo su un bottone che sparisce** (cambio vista, riga eliminata): `ActionButton` capisce di essere smontato prima del `done` e ripiega su `notify.success` con lo stesso testo di oggi. Niente spunta persa in silenzio.
4. **Uscita animata per tutte le modali (deciso dall'utente) con una cornice comune `ModalShell`.** Prop: `open: boolean`, `onClose()`, `variant: 'center' | 'side'` (`side` = pannello da destra, per il dettaglio notifica), `locked?: boolean` (mentre è vero Esc, sfondo e × non chiudono), `labelledBy`/`aria-label`, `size` per la larghezza. `ModalShell` gestisce:
   - sfondo sfocato unico (sostituisce i grigi in linea 0.4/0.5);
   - entrata a molla e uscita `--ease-out`;
   - Esc e `useBackdropClose`;
   - focus nel pannello all'apertura e ritorno all'elemento di partenza alla chiusura;
   - presenza: resta montata `--motion-base` (220 ms) dopo `open=false`, poi si smonta. Con riduci movimento ~120 ms.

   Le 5 finestre: `NotificationDetailProvider` (side), `OcrImportModal`, `UnsignedDecisionModal`, `RemoteSignModal`, `LegalAttentionPanel`. I 6 punti di apertura (App ×2, `SignaturePanel`, `UnsignedDecisionModal` → `RemoteSignModal`, `SettingsView` prova firma, `LegalAttentionCard`) passano da `{cond && <X/>}` a `<X open={cond}/>`.

   `locked`:
   - `OcrImportModal` mentre scrive: oggi c'è `ocrImportBusy` più `writingRef`, si mantiene.
   - `RemoteSignModal` mentre è in corso la POST che apre la sessione OTP. La firma vera è asincrona nel backend, la finestra aspetta solo quella chiamata. Oggi Esc e sfondo non sono gestiti, è disabilitata solo la ×.

   La logica di presenza (open → closing → unmounted, con timer) va in un modulo puro testabile in node.
5. **View Transitions.** Partono per i cambi vista da sidebar, link interni e indietro/avanti del browser (`popstate`). Non partono al primo caricamento né sui deep link. La sidebar (`shell/Sidebar.tsx`) sta fuori dalle viste e resta montata, quindi la "pillola" della voce attiva può scivolare senza ristrutturare la shell.
6. **E2E nella stessa PR.** Si adattano gli scenari che accettano dialog e si aggiunge lo scenario del doppio clic. Il run locale si fa sulle immagini del branch prima del merge, come per la v1.37.1.
7. **Una sola PR e un solo rilascio**, con task in ordine: base, poi conferme, poi avvisi, poi il resto. Alla fine il controllo "zero `confirm(`/`alert(`" deve passare. Dagli store `notify.*` si chiama senza contesto di bottone (vedi tabella).
8. **Guida.** `check-guida.mjs` controlla solo i titoli citati, quelli ripetuti e l'HTML. Si aggiunge testo senza rinominare titoli esistenti.

## Modifica dopo la prova in dev (utente, 2026-12-19)

"No non mi piace, deve aprirsi nel punto del clic, e non a tutto schermo (ora neanche si scrolla)". Il pannello laterale è sostituito:
- dettaglio notifica = finestra centrata della larghezza di prima, altezza massima ~90vh, corpo con scroll interno;
- tutte le finestre `ModalShell` si aprono crescendo dal punto del clic (scala .6 → 1 più dissolvenza, `--ease-spring`) e si chiudono rimpicciolendosi verso lo stesso punto;
- se la finestra è aperta da tastiera, l'animazione parte dal centro.

## Barra di navigazione del wizard (utente, 2026-12-19)

"I tasti avanti devono essere flottanti, non devo tornare su o giù per trovarli." Oggi ogni step del wizard ripete Indietro/Avanti in cima e in fondo. Diventano:
- una sola barra per step, fissata in basso alla vista (sticky bottom), sempre visibile durante lo scroll;
- sfondo pieno con un'ombra leggera in alto, che entra con `mo-fade-up`;
- dentro, gli stessi bottoni di oggi (Indietro, Avanti, Salva bozza, Conferma ed Avvia…) con la stessa logica `disabled`;
- le copie in cima allo step vengono tolte.

## Pacchetto A dalle 40 schede UI/UX (utente, 2026-12-19)

L'utente ha condiviso 40 schede di principi UI/UX ("non tutti si applicano ma vorrei implementarli"). Decisioni dell'utente:
- il rimbalzo resta ovunque (punto 40 respinto);
- le finestre restano a scala 0,6 dal punto del clic (punto 34 respinto per le finestre).

Già coperti: 2, 4, 6, 7, 15, 21 (wizard), 31, 33, 35. Non adatti: 12 (si tiene la conferma a due clic), 13, 19, 20, 28, 38.

In questa PR (task 8b):
1. Successo con impulso: la spunta di `ActionButton`/`ConfirmButton` aggiunge un anello che pulsa (box-shadow che si espande e svanisce, ~600 ms).
3. Icone che si scambiano con sfumatura: il passaggio "copia → copiato" e gli altri scambi di icona usano dissolvenza + `filter: blur` + scala. Classe riusabile e applicata ai bottoni di copia esistenti.
5. Grafici di Statistiche che si rivelano con una maschera (`clip-path` a tendina, ~500 ms) al primo disegno.
8. Bersagli: la × delle finestre e i bottoni a sola icona nelle righe hanno un'area cliccabile di almeno 36×36 px.
11/35. Interruttori (`form-switch`) con "schiaccia e allunga": il pomello si allarga durante il passaggio.
14/39. Linguetta che scivola: i tab delle Impostazioni e i gruppi di filtri a pillole hanno un indicatore che scivola sotto la voce attiva, con ease-in-out.
15. Dissolvenza dallo scheletro al contenuto (esteso dal task 8).
16. Bottone che diventa barra di avanzamento con percentuale, dove l'avanzamento è noto (caricamenti a blocchi: CSV, allegati, ZIP di Arricchimento).
17/32. Menu che si aprono dal bottone che li ha aperti (transform-origin dal bottone), scala 0,95 → 1, in 180 ms.
18. I campi di ricerca delle liste si allargano un po' quando ricevono il focus.
21. Barra fissa in basso anche per "Salva impostazioni".
26. Etichetta o `title`/`aria-label` su tutti i bottoni a sola icona.
36. Piccola rincorsa (l'icona arretra di 2-3 px e poi scatta) sui bottoni di invio e lancio.
37. Movimento che si assesta: nelle finestre il contenuto entra 60 ms dopo il contenitore.
39. `--ease-in-out` per ciò che si sposta da un punto all'altro dello schermo (linguetta, voce attiva del menu).

In una PR separata, con decisioni dell'utente (pacchetto B): 9, 10, 22, 23, 24, 25, 27, 29, 30.

## Lasciato a chi implementa

- Come gli store espongono le conferme e gli esiti alle viste (prop, stato nello store, callback).
- La scelta esatta di quali rotelline diventano scheletri.
- I nomi CSS interni, purché i token restino quelli sopra.
- Ordine e taglio dei task.
