# SEND — PN (Piattaforma Notifiche)

## SEND — autenticazione reale verso PN, gotcha critico

PN (`api.notifichedigitali.it`/`api.uat.notifichedigitali.it`) richiede
**ENTRAMBI** gli header su ogni chiamata `/delivery/*`: `x-api-key` (emesso
dal portale self-care PN) **e** `Authorization: Bearer <voucher PDND>`.
Lo spec OpenAPI backend (`components.securitySchemes`) documenta SOLO
`x-api-key` — non descrive il layer di gateway PDND davanti al backend
reale. Verificato solo contro l'esempio curl verbatim della guida ufficiale
(developer.pagopa.it, "Inserimento notifica con il comando curl"), non
fidandosi dello spec YAML da solo. Un solo header → 403/401.

**Upload allegati**: `x-amz-checksum-sha256` sull'URL S3 presigned va come
header HTTP normale, MAI come trailer chunked — un trailer produce
`SignatureDoesNotMatch` (la firma dell'URL presigned assume il checksum tra
gli header firmati). Vedi `send-attachment-upload.service.ts`.

**Payload `documents[].docIdx`**: deve essere stringa (`"0"`), non numero
— lo schema PN è `allOf` di 2 sotto-schemi e un numero fa fallire la
validazione con un errore criptico ("matched only 1 out of 2").

**Campi opzionali ma a volte obbligatori**: `physicalAddress` (destinatario)
è richiesto se PN non risolve un domicilio digitale legale (es. CF non
trovato su ANPR/INAD) — errore "PhysicalAddress cannot be null". `group`
(root payload) è richiesto se l'account PN è associato a più gruppi utenti
(self-care PN) — errore "Specify a group in cx_groups=[...]". Entrambi
configurabili via Impostazioni → SEND, nessun default hardcoded.

**`group` può diventare obbligatorio da un giorno all'altro senza alcuna
modifica di codice — drift di configurazione lato PN, non regressione
nostra.** Un account con un solo `cx_group` non richiede `group` nel
payload (comportamento corretto, campo omesso); se sul portale self-care
PN viene aggiunto un secondo gruppo all'account, PN inizia a rifiutare
con `PN_DELIVERY_INVALIDPARAMETER_GROUP`/"Specify a group in
cx_groups=[...]" invii che fino al giorno prima passavano — incidente
reale il 2026-09-08 (nessun commit toccava SEND/`group` da settimane).
L'errore stesso include l'id del gruppo valido da usare — bastava
incollarlo in Impostazioni → SEND → Gruppo PN (env corretto) e salvare
(submit dell'intero form, non basta selezionare dal dropdown — vedi
gotcha "Salva Impostazioni" sotto).

**Bottone "Carica gruppi" (`GET admin/settings/send/:env/groups`) può
dare 403 anche con apiKey/voucher validi per l'invio — verificato che
NON è correlato al numero di gruppi dell'account.** Spec raw
(`pagopa/pn-external-registries`, `docs/openapi/
pn-selfcare-external-v1.yaml`, endpoint `/ext-registry-b2b/pa/v1/groups`,
security `ApiKeyAuth` solo `x-api-key`, esattamente quello che il nostro
codice manda) documenta solo risposte `200`/`400`/`500` — **mai 403** —
e l'implementazione Java reale (`InfoPaController.getGroupsB2B` /
`InfoSelfcareGroupsService`) non ha alcuna logica sul conteggio gruppi:
un account a gruppo singolo torna 200 con la lista, non 403. Un 403 non
documentato nello spec applicativo arriva quindi PRIMA del codice PN
vero e proprio — livello gateway/API Manager che autorizza le chiamate
in ingresso per quell'apiKey su quello specifico path, non la UI
self-care PN (quella gestisce solo business config: gruppi/ruoli
utente — coerente col fatto che lì non si vede alcuna opzione di
"permesso"/scope per l'apiKey). Non fixabile da codice: header/query
param (`x-api-key`, `statusFilter`) già combaciano esatti con lo spec.
Verificato dal vivo (`send-status-sync`/`send-dispatch` OK su
`/delivery/*`, `getSendGroups` 403 su `/ext-registry-b2b/*` con la
STESSA apiKey) l'8-9 settembre 2026. Workaround sempre disponibile:
l'id del `cx_group` richiesto arriva comunque nell'errore
`PN_DELIVERY_INVALIDPARAMETER_GROUP` di un invio fallito — inseribile a
mano nel campo, nessun bisogno del bottone. Se serve davvero "Carica
gruppi" funzionante, va aperta segnalazione al supporto PN — non
un'azione self-service disponibile in self-care, causa non ancora
identificata con certezza oltre "livello gateway, non applicativo".

**Un errore che finisce solo nei log del demone `@Cron`, mai su
Sentry/GlitchTip — gap reale corretto (PR #43, 2026-09-09).**
`send-dispatch.service.ts`/`send-status-sync.service.ts` (SEND) e
`postal-status-sync.service.ts` (POSTAL) girano fuori da BullMQ (vedi
"pattern jobId = attemptId" sopra) — i loro `catch` non passano MAI da
`notification.processor.ts`, l'unico punto che chiamava
`captureException`. Un 400 reale verso PN (incluso questo stesso
incidente `group`) restava quindi invisibile su GlitchTip, solo `logger.warn`
nei log del container. Fix: `captureException` aggiunto in ogni catch di
quei tre file. Qualunque futuro demone `@Cron` channel-agnostico che
bypassa BullMQ va verificato per lo stesso gap prima di considerarlo
"osservabile allo stesso modo" del resto della pipeline.

**Verifica spec**: mai fidarsi di un riassunto AI dello spec OpenAPI —
scaricare il raw YAML (`curl` su `pagopa/pn-delivery`, `docs/openapi/
api-external-b2b-pa-bundle.yaml` — NON `pn-openapi-devportal`, repo
inesistente/404) e grep diretto su `securitySchemes`/
schema dei singoli campi. Un riassunto ha già portato a un fix sbagliato
una volta in questa stessa giornata di debug.

**Trovare il file giusto tra i repo PagoPA**: `gh search code "<termine>"
--owner pagopa` (richiede `gh` autenticato) batte `WebFetch`/ricerca
GitHub web per individuare quale repo/file OpenAPI/implementazione Java
contiene un endpoint — una `WebFetch` diretta su un path indovinato ha
dato 404 o un riassunto fuorviante una volta in questa sessione;
`gh search code` ha trovato il file corretto (`pn-selfcare-external-v1.yaml`)
al primo colpo e permesso di leggere anche l'implementazione Java reale
per confutare un'ipotesi sbagliata sul 403 di `/ext-registry-b2b/*`.

## SEND — stati notifica PN (sendStatus)

`sendStatus` (colonna `NotificationAttempt`, popolata da
`SendStatusSyncService` da `GET /delivery/v2.9/notifications/sent/{iun}`)
usa l'enum `NotificationStatusV26` dello spec ufficiale PN (repo
`pagopa/pn-delivery`, `docs/openapi/api-external-b2b-pa-bundle.yaml`):
11 valori — `IN_VALIDATION`, `ACCEPTED`, `REFUSED`, `DELIVERING`,
`DELIVERED`, `VIEWED`, `EFFECTIVE_DATE`, `PAID` (deprecato), `UNREACHABLE`,
`CANCELLED`, `RETURNED_TO_SENDER`. Attenzione alla versione:
`RETURNED_TO_SENDER` esiste solo in V26, non nelle versioni più vecchie
dello schema `NotificationStatus` — verificare sempre lo spec raw, non un
riassunto, prima di aggiungere/rimuovere valori da `TERMINAL_STATUSES`
(`send-status-sync.service.ts`) o da `SEND_STATUS_META` (`App.tsx`).


## SEND — costo cartaceo (analogCost) arriva DOPO il primo calcolo

Il costo SEND (`paFee` + somma `analogCost` degli eventi
`SEND_ANALOG_DOMICILE`/`SEND_SIMPLE_REGISTERED_LETTER` della timeline) era
calcolato una sola volta (`costCents === null`), alla prima sync dopo
`ACCEPTED` — ma l'evento cartaceo compare minuti/giorni dopo, insieme al
passaggio a `DELIVERING` (verificato su IUN reale: ACCEPTED 11:26, analogCost
493 alle 11:30). Risultato: tutte le SEND in prod ferme a 1€. Ora
`SendStatusSyncService` ricalcola se l'analogCost in timeline differisce da
quello salvato e ripesca i terminali con `cost_calculated_at <
send_status_updated_at` (auto-recupero dei record già chiusi dopo il deploy).
Importi al netto IVA (PN espone `vat` a parte). Script debug:
`docker compose exec backend node src/debug/send-notification-costi.cjs <IUN>`
(stampa solo stato/timeline/costi, nessun dato personale).


## SEND — costi e scelte di prodotto (listino PagoPA)

Listino ufficiale in vigore dal 1/2/2024
(`https://notifichedigitali.pagopa.it/static/documents/Prezzi%20Ente%202024.pdf`):
la notifica costa **1,00 € + IVA sempre** (gestione piattaforma, addebitata
qualunque sia l'esito); il cartaceo si aggiunge solo se il recapito
digitale fallisce. **A/R costa sistematicamente meno di 890** a parità di
peso (es. Abruzzo, fino a 20 g: 890 ≈ 8,47 € contro A/R ≈ 2,70–3,46 €), per
questo `physicalCommunicationType` ha default `AR_REGISTERED_LETTER`. Le
tariffe cartacee variano per regione/lotto: mai cifre regionali hardcoded in
UI (il progetto è riusabile da altri enti), solo la struttura e il link al
listino.

**Tassonomia**: i codici che finiscono per `P` sono per notifiche con
pagamento, quelli in `N` senza — il wizard filtra la select su questo
suffisso in base al checkbox "Integrazione pagamenti".

**Protocollazione su coda BullMQ `PROTOCOLLAZIONE`, invio SEND via demone
`@Cron`**: la protocollazione ritenta 5 volte con backoff (~10 min,
`PROTOCOLLAZIONE_JOB_OPTIONS`) prima di FAILED — TINN ha disservizi brevi
(`fetch failed`, `-100` FTP); allegato mancante = `UnrecoverableError`.
L'upload degli allegati avviene **solo nel demone di invio**, mai in quello
di protocollazione: gli URL S3 presigned di PN scadono dopo 1 h e tra i due
stadi può passare tempo. Il PDF è rigenerato (deterministico) in ciascuno
stadio.

**"Documenti SEND" (legal-facts) NON contiene il documento notificato**, solo
gli atti opponibili (presa in carico, accesso): il download dell'originale è
sempre la copia locale (sezione Allegati del dettaglio notifica).

**ANALOG_DELIVERY = 3+ documenti diversi, tipo SOLO dalla timeline.** Sotto
la stessa categoria PN mette `PN_PRINTED` (copia conforme AAR, CON020, NON
prova di consegna), `PN_EXTERNAL_LEGAL_FACTS` .zip (cartolina AR, RECRN001B) e
.pdf (plico restituito, RECRN002E) — distinguibili solo da
`details.attachments[].documentType` (`Copia Conforme AAR`/`AR`/`Plico`)
dell'evento timeline col legalFact, mai da nome file né ordine (la copia
conforme può arrivare DOPO la cartolina). `SendLegalFactsService.listDocuments`
(solo backoffice) fa il join; il portale cittadini resta su `listLegalFacts` e
rimanda a notifichedigitali.it. **L'AAR non è nei legal-facts**: chiave in
`generatedAarUrl` (AAR_GENERATION, ripetuta in ANALOG_FAILURE_WORKFLOW),
download da `/delivery-push/{iun}/document/AAR?documentId=<chiave>` (stessa
risposta filename/url/retryAfter; la variante `/v2.0/` dà 403).

**Portale cittadini SEND = solo link, nessun documento** (né allegati né atti PN: `generateAttachmentPdf` rifiuta, DTO senza `attachments`). Link diretto alla notifica = QR dell'AAR (`https://cittadini.notifichedigitali.it/io/?aar=<base64 di IUN_PF-<id>_<uuid>>`, uuid generato da PN, non esposto da nessuna API B2B): `getQuickAccessUrl` lo legge al volo (timeline → AAR → `pdf-extractor /qr-codes`, nessuna cache), accetta solo https `*.notifichedigitali.it`, altrimenti ripiego `cittadini.notifichedigitali.it`. QR dell'AAR vettoriale: si legge solo dal rendering pagina (pyzbar ok a zoom 2, ~0,5 s), non dalle immagini embedded; `cv2.QRCodeDetector` non lo decodifica. Un bug precedente chiedeva la categoria inesistente `ANALOG_DELIVERY_WORKFLOW` e il fallback `facts[0]` dava al cittadino la presa in carico (SENDER_ACK) etichettata come AAR. **Eccezione: oltre i 120 giorni** dalla data legale (`sendDocumentsAvailableUntil`, `send-legal-date.util.ts`) SEND non mostra più i documenti ("rivolgiti all'ente"): il portale torna a elencare e servire gli allegati come copia di cortesia senza valore legale, con data legale da cui decorrono i termini. Stesso file depositato su SEND (`generatePdfBuffer`, anche in `send-dispatch`), mai cancellato dalla retention (campagne SEND escluse).

**Data legale SEND = perfezionamento** = min(`VIEWED`, `EFFECTIVE_DATE`) da
`sendStatusHistory` (`sendLegalDateOf`). App IO fuori da SEND non ha mai
valore di notifica (dicitura `APP_IO_LEGAL_DISCLAIMER` in calce).


## SEND — percorso: storico stati + timeline (send_timeline)

Il percorso del dettaglio notifica mostra `sendStatusHistory` (copia di
`notificationStatusHistory`) e `sendTimeline`: sottoinsieme della timeline PN
estratto da `extractSendTimeline` (`send-status-history.util.ts`) — solo
categoria, timestamp e campi tecnici (`deliveryDetailCode`, `responseStatus`,
`productType`, tipo canale), **mai indirizzi**. Entrambi si confrontano a ogni
poll, non solo al cambio stato: `NOTIFICATION_RADD_RETRIEVED` e gli
avanzamenti del recapitista arrivano mentre lo stato resta DELIVERED
(verificato su IUN reale, 2026-11). Etichette dei `deliveryDetailCode`
(CON080, RECRN010, RECRN003C...) in `frontend-admin/.../send-timeline.ts`,
fonte catalogo ufficiale `pagopa/pn-helpdesk-fe` `src/model/notification.ts`;
i codici A/B/D/E (pre-esito, dematerializzazione) non si mostrano, l'esito
arriva con `SEND_ANALOG_FEEDBACK`. I terminali non vengono ripollati:
ripopolarli forzando `cost_calculated_at = NULL` (il sync li riprende a
batch da 200 ogni 2 minuti, a rotazione per `send_last_checked_at`, poi li richiude da solo).

## SEND — tracking Poste delle raccomandate (v1.16.0)

PN non espone il recapitista (nessun campo in timeline né nella notifica,
verificato su tutti i campi). Gli eventi `SEND_ANALOG_PROGRESS`/`FEEDBACK`
portano `registeredLetterCode` (salvato in `send_timeline`): nel lotto di
Montesilvano sono codici Poste a 12 cifre (`698139…`) tracciabili su poste.it
col flusso già usato per GlobalCom (centro di smistamento Bologna → Pescara →
UP; ritorni a FIUMICINO RM con `flagRitorno`). `backfillSend`
(`poste-postal-tracking.service.ts`) mette in `postal_poste_tracking` le SEND
`DELIVERING` con codice — stessa coda a goccia, stesso limite poste.it; codice
nuovo (secondo tentativo, `sentAttemptMade` 1) = riga ripartita da capo. PN
non più in consegna + controllo Poste dopo il cambio stato → `gave_up`.
**La tabella ospita ora anche attempt SEND**: ogni lettore che deduce esiti
POSTAL (badge/filtri ricerca, `posteDeliveredSql`, `POSTE_CHECKED_SQL`, run di
campagna, API esterna) filtra `channel_type = 'POSTAL'` — un nuovo lettore
deve fare lo stesso. Codici visti dal vivo: `CON020` ("affido conservato" =
copia conforme archiviata) può arrivare DOPO l'esito; `PNRN012` = esito
generato da PN (perfezionamento d'ufficio dopo 10 giorni di giacenza), poi può
seguire `RECRN005C`; cause `deliveryFailureCause` M01–M10/F01–F04/C01–C06 da
`pagopa/pn-ec` `PaperElem.java`.

**Solo codici in formato Poste (v1.16.1)**: 12 cifre o S10 `XX123456789IT`
(`isPosteLetterCode`/`POSTE_LETTER_CODE_SQL` in `poste-postal-tracking.service.ts`,
copia in `journey.ts`). Visto dal vivo un secondo vettore SEND con codici
`PSTAQ…` di 20 caratteri (A/R a 3,00 € contro 4,94 € di Poste: altro lotto):
poste.it risponde `esitoRicerca 3`/`stato 1` senza movimenti, quindi mai
interrogato. Tasto "Verifica ora su Poste" anche per SEND (`checkSendRecipientNow`).

**Poste consegnata, PN ancora DELIVERING = esito mai trasmesso dal recapitista
a PN** (visto dal vivo, QLXK-…-202609: `RECRN010` il 22/09 e poi nulla per 45
giorni, Poste consegnata ad Alanno Scalo lo stesso pomeriggio). PN chiude solo
con l'esito del recapitista (`RECRN00xA/B/C` + demat AR): non è un bug nostro,
serve un ticket all'assistenza SEND. Il verdetto del dettaglio lo segnala come
"Esiti diversi" (`computeVerdict`, ramo SEND); l'esito legale resta PN.

**Irreperibilità totale = notifica valida**: `UNREACHABLE` → `EFFECTIVE_DATE`
10 giorni dopo il deposito dell'AAR su SEND (art. 26, comma 7, D.L. 76/2020;
knowledge base SEND "Perfezionamento della notifica"). Data legale corretta
(`sendLegalDateOf`), ma nessuna consegna: il verdetto lo dice in nota. Data
del verdetto = `activeFrom` dello storico PN, mai `sendStatusUpdatedAt`
(un backfill la spostava alla data del ri-sync).
API esterna: `UNREACHABLE` → `legal.outcome = in_progress` (status `sent`), non
`not_delivered`: è lo stato di deposito che precede EFFECTIVE_DATE (v1.16.4).
Art. 26 comma 20 (Poste "anche" per copia cartacea degli atti e accesso
universale) NON impone Poste come recapitista dell'AAR (comma 7: "a mezzo
posta" ex L. 890/1982): lotti a più operatori, es. codici `PSTAQ…`.

**Due date legali SEND (v1.16.4)**: `sendEntityLegalDateOf` = ACCEPTED dello
storico = data legale per l'ente (art. 26 c. 9 lett. a: messa a disposizione;
c. 10: niente decadenze, prescrizione interrotta). `sendLegalDateOf` resta il
perfezionamento per il destinatario (lett. b), da cui decorrono i SUOI termini.
UI: colonna "Data legale notifica" = ente, "Perfezionata per il destinatario"
= lett. b; CSV e API esterna (`send.entityLegalDate`) hanno entrambe. La
dashboard "Notifiche senza esito legale" e il portale cittadini restano sulla
lett. b. Fa fede l'ora dell'attestazione SENDER_ACK (pochi minuti dopo ACCEPTED).

**Dashboard "senza esito legale", SEND ferme (v1.16.5)**: motivo distinto per
scissione degli effetti. Con ACCEPTED → "Notificata per l'ente il …; non
perfezionata per il destinatario …: termini di pagamento e ricorso non
avviati, sollecitare SEND" (l'atto non diventa definitivo, niente coattiva).
Senza ACCEPTED → "non ancora messa a disposizione su SEND, nessuna data legale
per l'ente". Solo testo: `kind` e gemella SQL invariati.

## SEND — rifiuto PN in validazione = invio FALLITO (dal v1.29.0)

`notificationRequestStatus: REFUSED` (da `GET /delivery/v2.6/requests`)
arriva DOPO `markSuccess`: la notifica non esiste, niente IUN, costo zero.
Prima restava attempt SUCCESS + recipient SENT con il solo `sendStatus`
REFUSED: campagna "Completata", motivo (`errors[]` PN: code/detail/element)
solo nel log, nessun retry (`retryRecipient` vuole FAILED). Ora
`SendStatusSyncService.markRefused`: attempt FAILED con `errorMessage`
"Rifiutata da SEND: …", recipient SENT→FAILED, `sentCount`−1/`failedCount`+1,
`CampaignCompletionService.refreshAfterLateFailure` (COMPLETED→FAILED se
nessun SENT). I REFUSED rimasti SUCCESS (pre-fix) vengono ripollati una
volta da `resolveMissingIun` per recuperare il motivo da PN.

## SEND — esito senza ricevuta (pre-esito) e solleciti (v1.41.1)

Il recapitista manda l'esito in tre fasi: `…A` (`…D` per l'irreperibilità) =
pre-esito, `…B`/`…E` = scansione arrivata, `…C`/`…F` = fascicolo chiuso, che
genera `SEND_ANALOG_FEEDBACK`. **PN perfeziona solo con la scansione** (risposta
dell'assistenza SEND, 2026-12): il pre-esito informa, mai data legale; quando
la ricevuta arriva la decorrenza parte dalla data scritta sulla ricevuta, anche
se passata. `RECAG011A` finisce per A ma è la giacenza 890, non un esito.

Il percorso e la nota del verdetto mostrano il pre-esito finché non arriva il
FEEDBACK (`pendingOutcomeOf`, `send-timeline.ts`). Dashboard → "Solleciti SEND"
(`legal-attention/send-reminders.util.ts`, stessa regola in SQL): DELIVERING con
pre-esito, o esito Poste sull'ultima raccomandata, da almeno N giorni; CSV senza
dati personali. I giorni in consegna da soli non bastano per un ticket: con la
giacenza di 30 giorni una notifica regolare supera facilmente i 45.

**Verifica Poste solo dopo `postalPosteTracking.sendStaleDays` giorni di
DELIVERING** (default 15, `sendDeliveringSinceSql`): con ~8.000 SEND in viaggio
e ~950 controlli al giorno un giro durava 9 giorni. PN che chiude prima della
soglia → riga `gave_up` senza interrogare Poste.
