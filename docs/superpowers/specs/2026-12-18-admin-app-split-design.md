# Backoffice: divisione di App.tsx per vista — design

Stato: bozza da approvare · 2026-12-18 · segue `2026-12-18-admin-url-routing-design.md` (v1.37.0)

## Perché

`apps/frontend-admin/src/App.tsx` è un unico componente di ~21.200 righe (460 `useState`, 27 `useRef`,
73 effect): ogni vista è un blocco JSX inline `{view === '…' && (…)}` e quasi metà del file è stato e
logica condivisi. Ogni modifica tocca il monolite, le review sono lente, gli errori di accoppiamento
(stato di una vista letto da un'altra) passano inosservati. È anche il prerequisito per il passo
successivo del programma UI (dark mode e animazioni del backoffice): toccare lo stile vista per vista
richiede viste separate.

## Obiettivi

- Un file per vista in `src/views/`, con il suo JSX, la sua logica e lo stato che non serve ad altri.
- Un contesto condiviso minimo per ciò che è davvero trasversale.
- Ripulitura: codice morto, duplicazioni di autenticazione, helper condivisi in moduli propri.
- **Comportamento invariato per l'operatore**, salvo il bug di Impostazioni (sotto) che viene corretto.

## Non obiettivi

- Nessuna nuova dipendenza (niente router, niente libreria di stato, niente toast library).
- `alert`/`confirm` (132/24) restano: la loro sostituzione appartiene alla fase dark mode/animazioni.
- Nessun cambio di grafica, testi, indirizzi o API backend.
- `settProtoTimeoutMs` (salvato ma senza campo UI): lasciato com'è, fuori ambito *(mia scelta)*.

## Approcci considerati

- **A — viste + contesto minimo + store in App (scelto).** Ogni vista è un componente; lo stato che deve
  sopravvivere allo smontaggio della vista vive in hook creati una volta in App e passati via context.
  Nessuna dipendenza, passi piccoli e verificabili.
- B — libreria di stato (Zustand/Redux). Scartato: nuova dipendenza, riscrittura di tutto lo stato.
- C — solo spostare il JSX in file, props giganti. Scartato: sposta il problema senza ripulirlo.

## Architettura

### Contesto condiviso (`AppContext`)

Sessione (`token`, `role`, `username`, `displayName`, `canUsePostal`, `handleLogout`), `apiFetch`,
routing (`route`, `view`, `navigate`, `linkProps`, `currentRoute()`, `captureEpoch(): () => boolean`),
branding e stato backend (`brandName`, logo, `backendStatus`, `appVersion`, `isLdapMock`),
`sendIunLookup`, `openGuida`/`guidaLink`. Pattern asincrono invariato:
`const stale = captureEpoch(); await …; if (stale()) return;`.

Resta in App (o in un `useRouter()` chiamato solo da App): `route`, `navEpoch`, `routeRef`,
`lastPushRef`, `navCtxRef`, `navigate`, listener popstate, effect del titolo, correzione al boot,
guardie ruolo/IUN, effect di sessione (backend, branding, scadenza JWT, versione, heartbeat).
Le viste non toccano mai `history`.

### Store che sopravvivono alla vista (hook creati una volta in App)

| Store | Contenuto | Perché non può stare nella vista |
|---|---|---|
| `useWizardStore` | ~108 stati `wiz*`/`single*`, `resetWizard`, `prefillWizardFrom`, `applyCsvText`, `loadDraft`, `assignWizCampaignId`, `releaseLaunchedDraft`, loader legati all'indirizzo | Il wizard non salvato sopravvive a uscita/rientro; Duplica (Lista), Arricchimento e `navigate` lo scrivono; E2E Indietro/refresh bozza |
| `useCampaignDetailStore` | stato del dettaglio, `loadCampaignDetail`, `isCurrentCampaign`, `campaignName` per topbar/titolo | Sopravvive a dettaglio → reinvio → Indietro; `navigate` lo ricarica |
| `useCampaignsStore` | `campaigns`, caricamento, `fetchCampaigns`, `patchCampaign` | Letto da Dashboard, Lista, dettaglio, wizard |
| `useAppConfig` | configurazione **salvata**: nome ente, sottotitolo, INAD, tassonomie SEND, mail config, servizi IO, fornitori postali, template | Letta da wizard, shell, dashboard, dettaglio, pannello notifica, Verifica Domicili |
| Memoria filtri | Registro Attività (pagina, ricerca), Cerca Domicilio (form e risultato), Ricerca Notifiche (filtri, pagina, risultati), Lista Campagne (9 filtri, pagina) | **Decisione dell'utente: i filtri restano dopo Indietro, come oggi** |

Le memorie filtri si azzerano esattamente quando si azzerano oggi (es. Cerca Domicilio al clic sul menu,
Registro Attività al cambio azione), non allo smontaggio della vista.

### Pannello dettaglio notifica

`NotificationDetailProvider`: possiede i suoi 19 stati, handler e JSX, espone
`openNotificationDetail(recipientId)` via context (usato da Dashboard, Ricerca Notifiche, dettaglio
campagna) e si chiude da solo al cambio di indirizzo.

### Correzione: Impostazioni

Oggi lo stato dei moduli di Impostazioni è anche la configurazione dell'app: una modifica **non salvata**
(nome ente, INAD, mail config, servizi IO, fornitori postali, tassonomie) è già vista da wizard, shell e
dashboard. Dopo: `SettingsView` tiene le bozze dei moduli in stato locale (inizializzate da `/settings`),
le altre viste leggono solo `useAppConfig`, ricaricato dopo ogni salvataggio riuscito.

### Ripulitura

- `ApiAuthError` e factory di `apiFetch` in `src/api.ts` (oggi la classe è dichiarata dentro App e
  `instanceof` si romperebbe tra componenti). Le 56 `fetch` con header di autenticazione scritto a mano
  passano da `apiFetch` (stesso comportamento su 401: logout `expired`).
- Helper condivisi (badge, meta di stato, formattazione importi, validazioni CF/P.IVA/email) in
  `src/ui/` e `src/format.ts`; quelli usati da una sola vista vanno con la vista.
- Codice morto: `wizPendingMapping`, `wizPendingAttachments`, `wizPendingPhysicalAddressConfig` (sempre
  `null`) e i loro fallback; `auditPageSize` diventa costante; parametro inutilizzato di
  `handleResendByOutcome`.
- `canUsePostal` azzerato al logout (oggi resta in memoria per l'utente successivo nella stessa scheda).
- Il modale firma (`unsignedDecision`) e il pannello OCR si spostano dentro la vista che li usa.
- Il "clic sulla voce già attiva" diventa un contatore generico da `navigate` (serve a Verifica Domicili e
  al ricaricamento del dettaglio), al posto delle chiamate dirette dalla sidebar.

## Ordine di lavoro

0. **Rete di sicurezza**: E2E di controllo che visita ogni indirizzo (operatore e admin) senza errori in
   console, apre un dettaglio notifica da Ricerca Notifiche, usa Duplica dalla Lista, apre ogni scheda di
   Impostazioni, e verifica che i filtri di Lista/Registro restino dopo dettaglio → Indietro.
1. Fondamenta: `src/api.ts`, helper condivisi, `AppContext`, `useAppConfig` (con la correzione di
   Impostazioni), store in App come hook (ancora usati dal JSX esistente).
2. Viste piccole: Statistiche, Ricerca IUN, Reinvio → Guida → Registro Attività → Cerca Domicilio →
   Template → Verifica Domicili.
3. Pannello notifica (provider) → Ricerca Notifiche → Dashboard → Arricchimento.
4. Impostazioni → dettaglio campagna (+ OCR) → Lista Campagne → wizard (+ modale firma).

Un commit per vista; dopo ogni passo: test unitari admin (UTC ed Europe/Rome), `tsc`, eslint e prova nel
browser della vista. Dopo i passi 2, 3 e 4: E2E completi su immagini costruite dal branch.

## Criteri di accettazione

- `App.tsx` contiene solo shell (sidebar, topbar), routing, sessione, store e provider: indicativamente
  sotto le 2.000 righe.
- Ogni vista in `src/views/<Nome>View.tsx`; nessuna vista legge lo stato di un'altra se non da context/store.
- Tutti gli E2E (esistenti + controllo del passo 0) verdi su immagini del branch; test unitari invariati e verdi.
- Guida operatori: nessuna modifica attesa (comportamento invariato); la correzione di Impostazioni non
  cambia testi della guida salvo verifica.

## Lasciato a chi costruisce

Nomi interni degli hook e dei file oltre a quelli indicati, divisione dei sotto-componenti dentro le viste
grandi (wizard per passo, Impostazioni per scheda), forma esatta delle props dei componenti già estratti
(`DashboardView`, `StatisticsView`, …).
