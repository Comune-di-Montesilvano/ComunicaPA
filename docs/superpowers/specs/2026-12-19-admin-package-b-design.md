# Backoffice: pacchetto B delle schede UI/UX e minor della v1.38.0

Data: 2026-12-19. Segue `2026-12-19-admin-motion-design.md` (v1.38.0, animazioni e feedback).

## Intento

L'utente vuole un backoffice che "parli da solo": l'operatore capisce cosa sta per succedere
prima di farlo, perché un bottone è spento, dove trovare quello che ha appena aperto. Il
pacchetto B raccoglie le schede UI/UX che cambiano il prodotto (non solo il movimento),
scelte dall'utente fra le 30 condivise. Insieme si chiudono i difetti minori rimasti dalla
revisione finale della v1.38.0 ("sistema i minor").

## Obiettivi

1. **Riepilogo prima del lancio (scheda 23)**: conteggio dei destinatari per canale e stima
   del costo come fascia minimo–massimo, dichiarata come stima, ricavata dallo storico degli
   ultimi 6 mesi (decisione dell'utente).
2. **Errori sotto il campo (27)**: chi compila sa cosa manca senza indovinare perché "Avanti"
   è spento.
3. **Ricerca tollerante (25)**: accenti e maiuscole non contano in nessuna ricerca.
4. **Aperte di recente (30)**: in dashboard le ultime campagne aperte dall'operatore.
5. **Valori proposti (29)**: il wizard ricorda l'ultimo server/mittente usato dall'operatore.
6. **Anteprima template con dati di esempio (24)**: anche nell'editor dei template.
7. **Un solo bottone principale (9/22)**: passata sulle viste più affollate.
8. **Minor della v1.38.0** (elenco sotto).

## Non obiettivi

- Scheda 10 (risposta ottimistica): non esistono tag sulle campagne né altre azioni innocue
  frequenti; si toglie dal pacchetto (proposta accettata in silenzio dall'utente).
- Listino prezzi in Impostazioni (scartato: invecchia e dà numeri sbagliati in silenzio).
- Verifica INAD prima del lancio (consuma la quota giornaliera; resta dopo il lancio).
- Tema scuro (lavoro successivo).

## Anti-obiettivi

- Un numero che sembra preciso quando non lo è: ogni stima dice di essere una stima e da cosa
  viene; senza storico si scrive "stima non disponibile", mai zero.
- Togliere funzioni per "pulire" una vista (9/22 riordina, non elimina).
- Rallentare il wizard: il riepilogo non blocca il lancio se la stima non arriva.

## Vincoli

- Nessun listino nel sistema: i costi arrivano a posteriori (POSTAL: costo netto GlobalCom
  per spedizione; SEND: paFee + analogCost dalla timeline PN, al netto IVA —
  `apps/backend/src/campaigns/cost-analytics.util.ts`).
- INAD si verifica dopo il lancio (stato CHECKING_INAD, `inad-check-sync.service.ts`), con
  quota giornaliera: prima del lancio non si sa quanti passeranno a PEC.
- Ricerca: oggi ILIKE senza `unaccent` (nessuna estensione Postgres attiva); la lista
  campagne filtra lato client. Abilitare `unaccent` = migration = versione minor.
- Regole di repo: niente PII reale in codice/test; guida operatori aggiornata nella stessa
  PR; migration con `@Index` omonimo nelle entity se servono indici; DB dev in synchronize
  (l'estensione va creata anche lì, vedi sotto).

## Approcci

### Stima del costo (scelta dall'utente: A)

- **A — storico degli ultimi 6 mesi per prodotto** (scelto): nessun dato da mantenere,
  numeri veri; senza storico niente stima.
- B — listino a mano in Impostazioni: funziona senza storico ma invecchia; migration.
- C — A con B di riserva: doppio lavoro per un caso raro.

### Ricerca tollerante (mia scelta)

- **`unaccent` di Postgres + `lower`** nelle query backend esistenti (campagne, notifiche,
  destinatari, registro attività), con la lista campagne portata a cercare anche con la
  stessa normalizzazione lato client (`normalize('NFD')` senza diacritici). Scartato
  `pg_trgm`/fuzzy sugli errori di battitura: indici nuovi e risultati meno prevedibili per un
  operatore che cerca un CF o un nome esatto; si fa solo accenti+maiuscole.

## Design

### 1. Riepilogo prima del lancio (StepSummary)

Nuovo blocco "Cosa succede al lancio" in testa al passo 6:

```
Destinatari validi: 1.240
  Canale principale  Postalizzazione — raccomandata AR      1.240
  Co-consegna        App IO (parallela)                     a chi ha l'app attiva
  Domicilio digitale verifica INAD al lancio: chi ha un domicilio passa a PEC
Stima costo (netto IVA)   4.910 € – 5.580 €
  dagli invii di raccomandata AR degli ultimi 6 mesi (312 spedizioni)
```

- Conteggi: dal CSV validato già nel wizard. `wizValidRows` contiene tutte le righe valide,
  validate nel browser (`stores/wizard.ts:171`, `wizard-flows.ts` ~850-946): niente endpoint
  di conteggio. Co-consegna App IO e INAD: frase qualitativa (il conteggio vero esiste solo
  dopo il lancio). POSTAL: Italia/estero dalla colonna paese mappata
  (`wizPostalCountryColumn`, stessa logica `matchCountry()` della validazione); paese vuoto =
  Italia, come oggi.
- Stima, endpoint nuovo `GET admin/campaigns/cost-estimate?channel=…&product=…&domestic=N&foreign=N`
  (nomi finali a chi implementa), calcolo puro testato:
  - Dati: `notification_attempts.cost_cents` e `cost_breakdown` (jsonb), con lo stesso
    perimetro di `getCostAnalytics` (`campaigns.service.ts` ~2662/2750): canale, ultimi 180
    giorni, `c.is_test = false`, visibilità dell'operatore. Nessuna colonna nuova; il
    volume (decine di migliaia di righe) non richiede indici, la query è una sola per stima.
  - **POSTAL**: prodotto = `campaign.channel_config->>'postalServiceType'` (default
    `'Raccomandata'` come `postal.strategy.ts:100`); Italia/estero =
    `cost_breakdown->>'nazionale'`. Fascia = destinatari Italia × [P10, P90] del costo
    unitario Italia + destinatari estero × [P10, P90] estero. Mostra su quante spedizioni si
    basa.
  - **SEND**: prodotto = `channel_config->>'physicalCommunicationType'` (AR o 890, scelto nel
    wizard prima del lancio, `wizPhysicalCommunicationType`). Minimo = tutti in digitale
    (quota PA mediana storica); massimo = tutti in cartaceo (P90 del costo totale delle
    notifiche andate in cartaceo con quel prodotto, da `cost_breakdown.analogEvents`).
  - Altri canali (Email, PEC, App IO): nessun costo, la riga non compare.
  - Meno di 20 attempt costati nel periodo per quel prodotto → "Stima non disponibile:
    pochi invii simili negli ultimi 6 mesi".
  - Errore o lentezza dell'endpoint: la riga mostra "Stima non disponibile", il lancio resta
    possibile.
- Mittente/server e template usati compaiono nel riepilogo (oggi assenti), con i nomi
  presi dalle liste già caricate in `stores/app-config.ts` (`mailConfigs`, `templates`,
  `ioServices`, `postalProviders`): nessuna chiamata nuova.

### 2. Errori sotto il campo (27)

- Wizard passo 1 (e passi con campi obbligatori: App IO servizio, tipo postale, tassonomia):
  il campo mancante mostra il messaggio sotto (`is-invalid` + testo) dopo che l'operatore ci
  è passato (blur) o dopo il primo tentativo di "Avanti".
- "Avanti" spento: accanto, una riga "Manca: nome campagna, server di invio" (stesso elenco
  delle condizioni di oggi in `StepSetup.tsx`), così il motivo è sempre visibile.
- Le regole restano quelle di oggi: cambia solo come vengono mostrate. Un helper puro per
  passo restituisce l'elenco dei campi mancanti (testato), usato sia per `disabled` sia per i
  messaggi: una sola fonte.
- Impostazioni: stesso schema sui campi obbligatori dei form che oggi rifiutano il salvataggio
  con un messaggio generico (chi implementa individua i form; almeno SMTP/PEC, App IO,
  Postale).

### 3. Ricerca tollerante (25)

- Migration: `CREATE EXTENSION IF NOT EXISTS unaccent` (reversibile: `DROP EXTENSION` solo se
  creata dalla migration). Dev in synchronize: la stessa istruzione all'avvio in dev se
  l'estensione manca (o documentare il comando), chi implementa sceglie il modo più semplice
  e lo annota in `docs/claude/database-queue.md`.
- `unaccent` 1.1 è già disponibile nell'immagine `postgres:18-alpine` di produzione e CI
  (verificato in dev: disponibile, non installata); è un'estensione "trusted", la crea anche
  l'utente proprietario del DB.
- Query: `unaccent(lower(col)) LIKE unaccent(lower(:q))` **solo sui campi di testo libero**:
  nome destinatario (`fullName`) in ricerca notifiche e destinatari della campagna, nome
  campagna in ricerca notifiche, `operator`/`campaignName`/`action` nel registro attività.
  CF, IUN, email, PEC, protocollo e id esterno restano come oggi (nessun accento possibile;
  la ricerca esatta non cambia). Nessun indice nuovo (oggi `%x%` non usa comunque indici).
- Lista campagne: non ha ricerca backend (`findAll` senza parametri), filtra nel browser:
  stessa normalizzazione (minuscole, senza diacritici) in un helper puro condiviso.
- Down della migration: `DROP EXTENSION IF EXISTS unaccent` solo se all'up non esisteva
  (controllo su `pg_extension` prima del CREATE; nel dubbio il down non la toglie).
- Test: proprietà nel fuzz `untrusted-input.fuzz.spec.ts` se la normalizzazione tocca input
  non fidato; test di integrazione su Postgres reale per la query (skipIf senza DB).

### 4. Aperte di recente (30)

- Ultime 5 campagne aperte dall'operatore, salvate in `localStorage` per utente (chiave con
  username), aggiornate all'apertura del dettaglio campagna; in dashboard un riquadro
  "Aperte di recente" con nome, stato e link. Campagne non più accessibili o eliminate: si
  tolgono in silenzio alla prima lettura fallita.
- Nessun dato personale dei destinatari nella lista (solo id e nome campagna).

### 5. Valori proposti (29)

- Il wizard ricorda per operatore (localStorage, chiave con username) l'ultimo server/mittente
  (Email/PEC) e l'ultimo servizio App IO scelti, e li propone in una nuova campagna se ancora
  configurati; altrimenti campo vuoto come oggi. Nessuna sincronizzazione tra browser
  diversi (mia scelta: il caso è raro e non giustifica un'API).

### 6. Anteprima template con dati di esempio (24)

- Nell'editor dei template, interruttore "Dati di esempio" che sostituisce i segnaposto con
  valori fittizi (ROSSI MARIO, RSSMRA80A01H501U, importi di esempio) usando lo stesso elenco di
  segnaposto del wizard; nessuna chiamata al backend.

### 7. Un solo bottone principale (9/22)

- Passata su dettaglio campagna e Impostazioni (solo queste due viste, finestre escluse):
  per area, un solo bottone pieno (azione principale), gli altri secondari/outline o nei
  menu esistenti. Nessuna funzione tolta.
  Chi implementa propone l'elenco delle modifiche nel report; screenshot prima/dopo.

### 8. Minor della v1.38.0

- Avvisi sopra i piedi delle finestre: con una finestra (ModalShell) aperta la pila degli
  avvisi si sposta in alto a destra, per tutte le finestre (regola unica in CSS).
- Conferma a due clic: il conto dei 5 s si ferma con il puntatore o il focus sul bottone
  armato e riparte all'uscita (WCAG 2.2.1); idem per gli avvisi info/successo (pausa al
  passaggio).
- Rimbalzo di pagina e elementi fissi: il messaggio "salvato" delle Impostazioni (oggi
  `position: fixed` nel contenuto, `SettingsView.tsx` ~430) diventa un avviso
  `notify.success`; con un menu o popover aperto il rimbalzo di pagina non parte. Il
  contenitore resta trasformato solo durante il rimbalzo.
- Impostazioni: un errore compare in un solo posto (avviso in basso a destra), niente doppione
  nella scheda.
- `pointer-events` dei bottoni disabilitati nei bottoni flottanti: nessun effetto collaterale.
- Test E2E del doppio clic: controllo "non eseguito" dopo la pausa (non subito) e verifica
  404 esplicita; scenario anche sul lancio (spec v1.38.0).
- Transizioni di pagina sovrapposte: la seconda non perde la sua animazione.
- Mappe a livello di modulo (`resendOutcomePending`, `deleteTargetAtArm`) ripulite quando la
  conferma scade.

## Verifica

- Unit test in entrambi i fusi; tsc app/test; eslint; check-guida.
- Backend: test puri per la stima (percentili, soglia 20, SEND min/max, test esclusi), test
  di integrazione per la ricerca con accenti, migration testata da zero e reversibile
  (`migrations.integration`).
- E2E: riepilogo con stima "non disponibile" sullo stack E2E vuoto; ricerca con accento;
  aggiornamenti dei test esistenti.
- Guida operatori: riepilogo e stima, campi mancanti, ricerca senza accenti, aperte di
  recente, dati di esempio nei template.
- Versione: minor (migration) → v1.39.0.

## Lasciato a chi implementa

- Nomi di endpoint, DTO e componenti; disposizione esatta del blocco riepilogo.
- Quali form delle Impostazioni ricevono gli errori inline oltre ai tre indicati.
- Elenco preciso delle modifiche 9/22, proposto nel report.
- Modo di creare `unaccent` nel DB dev.
