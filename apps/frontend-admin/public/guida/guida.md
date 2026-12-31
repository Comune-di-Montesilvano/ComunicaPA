# ComunicaPA – Guida per gli operatori

_Ultimo aggiornamento: 2026-12-24_

## Cos'è e chi lo usa

ComunicaPA è il portale con cui l'Ente invia comunicazioni ufficiali a cittadini e imprese (avvisi TARI, notifiche, sanzioni) su più canali: Email, PEC, App IO, SEND e Posta cartacea. Lo usano gli uffici che devono spedire comunicazioni, singole o massive, e chi ha bisogno di sapere se un cittadino o un'impresa ha un domicilio digitale.

Ogni invio resta tracciato: stato di consegna, errori, costi e report si consultano in qualsiasi momento dal dettaglio della campagna.

## Accesso

- **Indirizzo**: il portale operatori dell'Ente (il link è nella plancia dei dipendenti).
- **Credenziali**: utente e password di dominio, cioè gli stessi con cui accedi al PC. Nella pagina di accesso premi **Accedi con Active Directory**.
- **Ruoli**: gli operatori usano tutte le funzioni di invio e verifica. Gli amministratori vedono anche la voce **Impostazioni**.
- **Tema chiaro/scuro**: tre icone nella barra in alto (e in alto a destra nella pagina di accesso): **Automatico** (monitor, come il computer), **Chiaro** (sole), **Scuro** (luna). La scelta resta su quel browser, anche dopo l'uscita, e vale subito anche nelle altre schede del portale aperte. Da tastiera: Tab fino al selettore, poi frecce, Home ed End. In **Automatico** il portale cambia da solo quando il computer passa da chiaro a scuro (anche a pagina aperta). Le anteprime di ciò che riceve il cittadino (testo di email e PEC, anteprima del template, messaggio App IO, PDF e allegati, contenuto della notifica) restano **sempre chiare**: le vedi come le vedrà il destinatario. Anche i loghi pensati per fondo chiaro (es. SEND) restano su un fondino chiaro.
- **Posta cartacea**: il canale Posta è riservato agli amministratori e agli operatori abilitati (vedi «Non vedo il canale Posta nel wizard»).

## Operazioni frequenti

### Verificare anagrafica e domicilio digitale

È la funzione più usata e non richiede di inviare nulla.

1. Apri **Verifica Anagrafica** dal menu.
2. Inserisci un Codice Fiscale (16 caratteri) o una Partita IVA (11 cifre).
3. Leggi in un'unica scheda i dati anagrafici, il domicilio digitale (INAD) e, per le imprese, l'estratto del Registro Imprese (vedi «Consultare la scheda di un'impresa»).

Casi particolari:

- **Imprese**: la ricerca avviene sempre per Codice Fiscale. Per la maggior parte delle imprese coincide con la Partita IVA, ma non sempre (enti pubblici, cooperative sociali).
- **Non conosci il Codice Fiscale dell'impresa**: usa il link **Non hai il codice fiscale?** e cerca per denominazione su Registro Imprese.
- **Impresa individuale**: il suo Codice Fiscale ha lo stesso formato di quello di una persona. Se la ricerca trova il soggetto sbagliato, spunta **Forza ricerca come impresa**.
- **Impresa cessata**: la scheda mostra in alto a destra un'etichetta con data e causale della cessazione.
- **Persona senza Codice Fiscale**: con cognome, nome, sesso, data e comune di nascita puoi fare una ricerca ANPR per anagrafica dallo stesso pannello. Serve indicare anche il motivo della ricerca.

### Consultare la scheda di un'impresa

Cercando un'impresa in **Verifica Anagrafica**, il riquadro **Registro Imprese** mostra un estratto dei dati camerali, simile a una visura. In alto a destra c'è lo stato: **ATTIVA**, oppure lo stato reale con data e causale della cancellazione.

Sempre visibili:

- denominazione e forma giuridica;
- CF/P.IVA, numero REA con la Camera di Commercio, indirizzo della sede;
- PEC, con il bottone per copiarla;
- data di costituzione e di iscrizione al Registro Imprese.

Le altre informazioni sono in riquadri da aprire con un clic:

| Riquadro | Contenuto |
| --- | --- |
| Attività | Attività prevalente, esercitata e secondaria; elenco dei codici ATECO con descrizione e importanza |
| Amministratori e cariche | Persone con cariche e, aprendo **Poteri**, i poteri conferiti; la stella indica il legale rappresentante (es. il titolare) |
| Localizzazioni / unità locali | Sede e unità locali con indirizzo, attività svolta e data di apertura |
| Soci | Soci con codice fiscale e diritto (es. proprietà) |
| Assetto societario e patrimonio | Durata della società, primo esercizio, sistema di amministrazione, collegio sindacale, controllo contabile, capitale sociale deliberato, sottoscritto e versato |
| Altri dati | Fonte, tipo di soggetto e di impresa, data di inizio attività |

I codici fiscali di amministratori e soci sono cliccabili: aprono la loro scheda per proseguire la ricerca. Un riquadro manca solo se quel dato non esiste per l'impresa (es. i soci di una ditta individuale).

L'estratto serve per consultazione interna e non sostituisce una visura camerale ufficiale.

### Inviare una comunicazione a pochi destinatari

1. Apri **Invio Manuale** dal menu.
2. **Dettagli & Destinatario**: inserisci a mano uno o più destinatari. Ogni riga può avere un canale diverso (es. una PEC e due App IO): il sistema crea una campagna per canale e le mostra insieme nella lista come un unico invio.
3. **Template**: scrivi oggetto e testo, se il canale li prevede.
4. **Anteprima e Invio**: controlla l'anteprima e lancia l'invio.

Prima di un invio manuale verifica il domicilio digitale da **Verifica Anagrafica**: qui il dirottamento automatico su PEC non si applica.

Con un solo destinatario il nome della campagna è proposto in automatico («Invio singolo a …»). Se aggiungi un secondo destinatario il nome proposto si svuota e va scelto a mano: **Conferma e Invia** resta bloccato finché il nome inizia ancora con «Invio singolo a».

Su SEND l'oggetto si scrive in **Anteprima e Invio**: il contatore sotto il campo indica i caratteri usati, oltre 134 l'invio non parte.

### Lanciare un invio massivo da file CSV

1. Apri **Invio Massivo** dal menu.
2. **Dettagli & Canale**: dai un nome alla campagna e scegli il canale. Un invio massivo usa un solo canale. Per Email e PEC il mittente predefinito del canale è già selezionato: cambialo solo se serve un altro server. In una campagna nuova il portale propone invece l'ultimo mittente (per canale) e l'ultimo servizio App IO che hai usato in una bozza salvata o in un invio, se sono ancora configurati; le bozze riprese e le campagne duplicate tengono i loro valori. Il ricordo vale per il tuo utente su questo browser. Per la Posta scegli il tipo di invio e, nei riquadri affiancati sotto, le opzioni di stampa: **Ricevuta di ritorno (AR)**, **Stampa a colori** e **Fronte-retro** (clic sul riquadro per attivarla o spegnerla; per l'Atto Giudiziario la ricevuta di ritorno è sempre inclusa).
3. **Caricamento File**: carica il CSV dei destinatari. Il separatore (punto e virgola o virgola) si riconosce dalla riga di intestazione e vale per tutto il file: un file salvato da Excel con il punto e virgola può avere importi come 187,72 senza virgolette.
4. **Mappatura & Validazione**: indica quale colonna contiene codice fiscale, nome, email o PEC, allegato. Per SEND e Posta anche le colonne dell'indirizzo (via, città, CAP, provincia, paese): via e città sono obbligatorie, la provincia per gli indirizzi italiani. Le righe con errori sono elencate con il motivo e restano fuori dall'invio.
5. **Template & Anteprima**: scrivi oggetto e testo, con i segnaposto se servono (vedi sotto).
6. **Upload Allegati**: carica gli allegati, anche in un unico file ZIP. Se al passo Mappatura non hai indicato nessuna colonna allegato, questo passo non compare: da **Template & Anteprima** si va direttamente ad **Anteprima e Invio** (che nella barra dei passi diventa il quinto).
7. **Anteprima e Invio**: in cima, il riquadro **Cosa succede al lancio** riassume quanti destinatari validi partono, su quale canale (per la Posta anche quanti in Italia e quanti all'estero), mittente, fornitore e servizio App IO scelti, e se al lancio scattano la co-consegna App IO o il controllo INAD. Per Posta e SEND mostra anche una **stima del costo** al netto IVA, come fascia minimo–massimo ricavata dagli invii dello stesso tipo degli ultimi 6 mesi (vedi [Costi degli invii](#costi-degli-invii)). Poi controlla l'anteprima destinatario per destinatario. Per Email, PEC e App IO puoi fare un **Invio di prova** a un tuo indirizzo prima del lancio definitivo, per controllare che il testo si legga bene. Per la Postalizzazione la prova c'è solo se sono attivi App IO o il controllo INAD, e **non spedisce mai la raccomandata**: arriva solo su App IO o via PEC, se il Codice Fiscale di prova ha un domicilio digitale su INAD. Per SEND l'invio di prova non c'è: ogni invio ha un costo e il contenuto è l'allegato, che controlli nell'anteprima.

In ogni passo i bottoni **Indietro**, **Salva bozza**, **Avanti** (e, all'ultimo passo, **Conferma ed Avvia Campagna**) restano fissi in basso a destra della finestra: visibili mentre scorri, senza dover tornare in cima o scendere in fondo alla pagina. Lo stesso vale per **Aggiungi destinatario** e **Conferma e Invia** nell'Invio Manuale.

Al passo **Dettagli & Canale**, finché manca un campo obbligatorio **Avanti** resta spento: sopra il bottone compare per 10 secondi cosa manca, con i nomi dei campi, ad esempio «Manca: Nome della Campagna, Server di Invio / Mittente» (torna se premi **Avanti** spento), e i campi mancanti hanno il bordo rosso. Se premi **Avanti** spento, o lasci vuoto un campo obbligatorio passando al successivo, sotto il campo compare anche il messaggio. **Avanti** spento si raggiunge anche con il tasto Tab: premuto con Invio o Spazio mostra gli stessi messaggi, senza andare avanti.

Dopo il lancio lo stato si segue dal dettaglio della campagna (vedi «Seguire lo stato di una campagna»).

### Personalizzare oggetto e testo con i segnaposto

Nell'oggetto e nel testo puoi inserire segnaposto che vengono sostituiti, destinatario per destinatario, con il suo valore. Il formato usa sempre il doppio percento: `%%nome_segnaposto%%`. Un `%` singolo nel testo (es. "sconto del 60%") resta com'è.

- Sempre disponibili: `%%nominativo%%`, `%%codice_fiscale%%`.
- Con allegati: `%%elenco_allegati%%` oppure `%%allegato1%%`, `%%allegato2%%` e così via. Se ci sono allegati, il testo deve contenere `%%elenco_allegati%%` oppure tutti i singoli `%%allegatoN%%`, altrimenti il destinatario non può scaricarli. Questi segnaposto valgono solo nel testo: nell'oggetto il wizard non li accetta. Al contrario, se la campagna non ha allegati (o ne ha meno di quelli citati, es. `%%allegato3%%` con due allegati) il wizard mostra un messaggio e blocca il pulsante **Riepilogo**: togli il segnaposto dal testo, anche da quello App IO differenziato, oppure aggiungi gli allegati al passo Mappatura. I pulsanti «Elenco Allegati» e «Link: …» compaiono solo se c'è almeno un allegato con la colonna scelta. Lo stesso controllo blocca il lancio delle bozze già salvate.
- Con la protocollazione: `%%numero_protocollo%%`.
- Con pagoPA: numero avviso, importo e scadenza.
- Nell'invio massivo: qualsiasi colonna del file non usata per CF, nome o email, scritta come `%%NomeColonna%%`, esattamente come nell'intestazione.

L'editor mostra sempre l'elenco dei segnaposto disponibili. Sopra l'anteprima l'interruttore **Dati di esempio** sostituisce i segnaposto noti con valori fittizi (nominativo, codice fiscale, importo...) per vedere il testo compilato; gli altri segnaposto restano visibili, evidenziati in giallo: passandoci sopra un fumetto ricorda che nell'invio reale prendono il dato del destinatario, o restano vuoti.

Se nella mappatura colleghi una colonna del CSV all'**Oggetto**, l'oggetto scritto nel wizard viene ignorato e vale quello della colonna, riga per riga.

### Convertire un tracciato Maggioli in CSV

**Arricchimento Tracciati** trasforma un tracciato Maggioli (CSV + PDF, es. avvisi TARI) in un CSV pronto per l'invio massivo.

1. Apri **Arricchimento Tracciati** e carica lo ZIP. Se il file è troppo grande puoi caricarlo in più parti: i pezzi vengono uniti in un unico lavoro. Sono accettati i tracciati di avvisi e solleciti, con il file indice separato da punto e virgola o da virgola. Nei solleciti, quando il nome del comune è troppo lungo e il tracciato perde la sigla della provincia, la provincia viene ricavata dal codice catastale del comune.
2. Il sistema legge da ogni PDF l'indirizzo postale e i dati pagoPA (numero avviso, importo, scadenza, anche con più rate), dal codice a barre o dal QR. Se il CSV del tracciato non ha l'indirizzo (ad esempio i tracciati per PEC), lo prende dal PDF: dalle etichette («Residente in:», «Residenza:», «Sede:») o, nei solleciti, dal blocco del destinatario in alto a destra (nominativo, via, CAP comune provincia, oppure città e stato per l'estero).
3. Le righe che non si possono leggere in automatico (indirizzo mancante, QR illeggibile) compaiono come avviso: correggile a mano, una per una, senza ricaricare tutto.
4. A lavoro completato premi **Crea bozza campagna**: si apre il wizard di invio massivo con il CSV già caricato.

Lo ZIP con i PDF e **Crea bozza campagna** sono riservati a chi ha caricato il tracciato e agli amministratori. Se la bozza la crea un amministratore, risulta comunque creata da chi ha caricato il tracciato.

### Seguire lo stato di una campagna

L'elenco mostra 20 campagne per pagina. La casella di ricerca cerca per nome o ID, senza badare ad accenti e maiuscole (`citta` trova «Città»); per stato, autore, tipo e date usa i filtri accanto. Se ci sono campagne SEND compare anche il filtro **Tassonomia SEND** (le campagne senza tassonomia salvata sono sotto «Tassonomia non indicata»).

1. Apri **Lista Campagne** e scegli la campagna. Le ultime 5 campagne che hai aperto sono anche in Dashboard, nel riquadro **Aperte di recente** (con lo stato, se la campagna è nell'elenco già caricato): l'elenco è per il tuo utente e resta su questo browser. Una campagna eliminata o non più accessibile sparisce dal riquadro la prima volta che provi ad aprirla.
2. Il dettaglio mostra lo stato di ogni destinatario (In coda, Inviato, Letto, Fallito…) e si aggiorna da solo mentre l'invio è in corso. Per SEND lo stato segue le fasi della notifica: **Protocollata** (protocollo assegnato, invio a SEND in arrivo), **Richiesta inviata a SEND** (SEND la sta validando, lo IUN non c'è ancora), **Depositata su SEND** (IUN assegnato: da qui conta la colonna **Stato SEND**, con consegna e lettura). La colonna **Stato SEND dal** indica da quando la notifica è in quello stato secondo SEND: i passaggi del percorso dentro lo stesso stato (ad esempio la stampa della raccomandata) non la cambiano. Cliccando l'intestazione ordini per questa data. Passando il mouse sulla data vedi l'ultimo controllo dello stato su SEND; nel dettaglio della notifica lo trovi nel riquadro **Stato su SEND**. Gli stessi stati si scelgono nel filtro **Stato**. Per SEND la tabella non ha la colonna dei recapiti: il domicilio digitale lo individua SEND e lo trovi nel **Percorso** del dettaglio della notifica.
3. Per ogni destinatario si vede il **canale effettivo**: per il dirottamento su domicilio digitale può essere diverso da quello della campagna.
4. Il widget **Costo Campagna** mostra il costo di SEND e Posta. Dal dettaglio scarichi i report in CSV dal menu **Esporta**, sopra la tabella dei destinatari. I report **Storico completo** di SEND e Posta riportano anche indirizzo, città e stato estero del destinatario, presi dalle colonne indirizzo mappate nella campagna (stato estero vuoto per l'Italia).

Per le campagne SEND, PEC e Posta con l'**External ID** valorizzato con il codice OCR dell'atto Maggioli, le voci **Maggioli: Notifiche (n)** e **Maggioli: Mancate (n)** del menu **Esporta** scaricano i due file TXT da importare in Sicr@Web (tracciati "Service Maggioli"):

- **Notifiche**: atti notificati, con la data legale di notifica. Sono incluse compiuta giacenza, rifiuto e invii dirottati su PEC; per SEND vale la data di perfezionamento per il destinatario.
- **Mancate**: raccomandate restituite, con il motivo (sconosciuto, trasferito, irreperibile, deceduto, indirizzo insufficiente/inesatto/inesistente), e notifiche SEND con destinatario irreperibile.
- **Campagne PEC**: solo il file **Notifiche**, con la data di invio della PEC, il protocollo nel campo raccomandata e `PEC` nel campo note. ComunicaPA non legge le ricevute di consegna: le PEC non inviate restano fuori dai file (correggile e rimettile in coda), non diventano mancate notifiche.

La chiave è il riferimento verbale: i primi 16 caratteri dell'OCR, senza i 2 caratteri di controllo. Gli invii ancora senza esito definitivo e quelli senza OCR non compaiono nei file: il numero è indicato passando il mouse sui bottoni. Nei campi raccomandata va il numero della raccomandata (Postalizzazione o recapitista SEND); se una raccomandata non c'è (dirottati su PEC, SEND digitale) ci va il protocollo nel formato numero/anno (con l'anno a due cifre se il numero è troppo lungo per il campo). In quel caso nel campo note "numero inkjet" c'è il canale (nelle notifiche abbreviato a 8 caratteri: `SEND IO`, `SENDRACC`, `SENDRADD`) (`PEC` per i dirottati su PEC) e, nelle mancate notifiche, di nuovo il protocollo nel campo lotto. Per SEND il canale c'è sempre, anche con la raccomandata: `SEND PEC`, `SEND RACC`, `SEND APPIO`, `SEND WEB` o `SEND RADD`. `SEND APPIO` significa che SEND ha mandato il messaggio di cortesia su App IO: SEND non dice da dove il destinatario ha aperto la notifica.

Se la campagna è stata caricata senza OCR, puoi aggiungerlo dopo:

- **Abbina OCR da CSV** (menu **Azioni** nel dettaglio campagna SEND, PEC o Posta): carichi un CSV con codice fiscale / partita IVA e OCR (ad esempio estratto da Sicr@Web) e scegli le due colonne. Sotto compare subito l'anteprima con quanti destinatari verranno aggiornati, ricalcolata a ogni cambio di colonna; **Scrivi OCR** salva; mentre salva la finestra resta aperta anche se cambi pagina, così vedi l'esito. Di norma l'OCR viene scritto solo dove manca e i valori già presenti non cambiano; se un OCR caricato è sbagliato, spunta **Sovrascrivi gli OCR già presenti diversi da quelli del CSV**: l'anteprima mostra quanti verranno sostituiti e prima di scrivere ti viene chiesta conferma. Un codice fiscale presente più volte nella campagna, o con OCR diversi nel CSV, viene saltato. Le partite IVA a cui Excel ha tolto gli zeri iniziali vengono riconosciute comunque.
- **Dettaglio notifica**: sotto il nome del destinatario c'è l'**External ID**. Se manca, nelle notifiche SEND, PEC e Posta premi **+ Aggiungi External ID**, inseriscilo e salvalo. Una volta salvato non è più modificabile.
5. Nelle campagne SEND non compaiono i dati sui documenti scaricati: il destinatario apre la notifica su SEND (app IO, sito di SEND o punto di ritiro), non da ComunicaPA. Per sapere se l'ha letta guarda lo stato SEND **Letta dal destinatario**.
6. Con **Torna a Campagne** l'elenco riporta in vista la campagna appena consultata e la evidenzia per qualche secondo.

### Reinviare i non consegnati con indirizzi aggiornati

Serve a ripetere una notifica non andata a buon fine (ad esempio le raccomandate **Non consegnate** di una campagna Posta) con gli indirizzi aggiornati e gli stessi documenti, di norma su SEND. Prima di creare la nuova campagna ComunicaPA riverifica ogni destinatario: su ANPR le persone (residenza ed esistenza in vita), sul Registro Imprese le imprese (sede e stato dell'impresa).

1. Apri il dettaglio della campagna e, in **Destinatari Caricati**, imposta i filtri sui destinatari da reinviare (ad esempio **Stato consegna** = Non consegnato). Sopra la tabella, accanto a **Filtri**, ci sono i filtri rapidi (cambiano le righe mostrate); a destra del titolo **Reinvia filtrati** e i menu **Azioni** (Abbina OCR da CSV, Riattiva errori GlobalCom, Verifica su Poste) ed **Esporta** (report CSV e tracciati Maggioli). Per tornare all'elenco usa il bottone **Lista Campagne** in alto, prima del nome della campagna.
2. Premi **Reinvia filtrati (n)**: il numero è quello dei destinatari che vedi in tabella. Dopo la conferma parte la verifica; non parte nessun invio. Il bottone c'è solo per chi può aprire gli allegati della campagna (vedi [Chi vede allegati e bozze](#chi-vede-allegati-e-bozze)).
3. La pagina **Reinvio con indirizzi aggiornati** mostra l'avanzamento. Puoi uscire: la verifica prosegue e la riapri da **Apri verifica** nel dettaglio della campagna. Sotto l'avviso trovi anche le **Verifiche di reinvio precedenti** (comprese quelle annullate), consultabili in sola lettura se non concluse.
4. A verifica conclusa vedi, per ogni destinatario, l'indirizzo usato, quello verificato, l'eventuale PEC trovata e l'esito:
   - **Indirizzo cambiato**: proposto il nuovo indirizzo.
   - **Stesso indirizzo**, **Non trovato**, **Non verificato**, **Errore verifica**: proposto l'indirizzo attuale.
   - **Deceduto**, **Impresa cessata**: proposta l'esclusione.
   - **Documento mancante**: il documento della notifica non c'è più, la riga resta esclusa (vedi [Reinvio: righe «Documento mancante»](#reinvio-righe-documento-mancante)).
5. Per ogni riga scegli **Nuovo**, **Attuale** o **Escludi**. Cliccando un esito filtri la tabella e puoi applicare la stessa scelta a tutte le righe con quell'esito. **Esporta CSV** scarica le righe del filtro scelto (tutte le pagine, oppure tutte le righe se nessun esito è selezionato) con indirizzi, PEC, esito e scelta, ad esempio per inviare all'Ufficio Tributi l'elenco dei deceduti.
   I destinatari già presenti in un'altra campagna di reinvio non hanno la scelta: al suo posto trovi **Già in reinvio** (bozza o invio in corso), **Già rimandato** (reinvio partito) o **Reinvio fallito** con il nome della campagna, che apri cliccandolo. Non entrano in una nuova bozza, nemmeno con **Crea un'altra bozza**, così nessuno viene rimandato due volte. Il bottone **Già in reinvio (n)** mostra solo queste righe. Un reinvio fallito (ad esempio rifiutato da SEND) conta comunque come reinvio fatto: se va ripetuto, si rimanda dalla campagna di reinvio. Tornano selezionabili solo se la bozza viene eliminata o se il reinvio viene annullato prima di partire.
6. Controlla il **Nome della nuova campagna** (di base il nome originale seguito da «(Reinvio)») e premi **Crea bozza (n)**, dove n è il numero di destinatari inclusi (senza quelli già in reinvio).
7. La bozza si apre nel wizard come una campagna normale: canale proposto SEND, modificabile, con documenti, dati di pagamento ed External ID (OCR) della campagna originale. La PEC trovata da ANPR o dal Registro Imprese è nella colonna PEC. Completa il wizard e avvia.

I documenti vengono copiati nella nuova campagna. Nella campagna originale, quando la nuova campagna invia un destinatario, anche con esito fallito, accanto al suo stato compare **Rimandato**: cliccandolo apri la campagna di reinvio. Lo stato originale (ad esempio «Non consegnato») resta. I destinatari esclusi e quelli di una bozza mai avviata non diventano «Rimandato». Se il reinvio è fallito, l'esito si vede nella campagna di reinvio, ed è da lì che si rimanda di nuovo. I bottoni **Rimandati (n)** ed **Escludi rimandati**, accanto a **Filtri** in **Destinatari Caricati**, filtrano la tabella: con **Escludi rimandati** puoi preparare un nuovo reinvio senza ripetere chi è già stato rimandato. Dal dettaglio della nuova campagna **Apri la campagna originale** riporta a quella di partenza. Si possono verificare al massimo 5.000 destinatari per volta; le verifiche si cancellano dopo 30 giorni, le bozze create restano.

### Consultare le statistiche

Dalla voce **Statistiche** vedi invii, esiti, costi e download del periodo scelto (preset o date **Dal**/**Al**). I numeri escludono le campagne di prova.

- **Scaricati** e **Tasso di download per campagna** contano solo chi poteva scaricare: tutti gli inviati di Email, PEC, App IO e SEND; per la Posta solo i destinatari dirottati su PEC dal controllo INAD o raggiunti anche su App IO. Una lettera solo cartacea non ha nulla da scaricare: una campagna di 3.000 raccomandate con 100 dirottati e 10 download vale 10 su 100. La colonna **Online** della classifica dice su quanti destinatari è calcolata; le campagne solo cartacee non compaiono.
- **SEND per tassonomia**: per ogni tassonomia SEND usata nel periodo, campagne, notifiche, esito (perfezionate, in corso, irreperibili, fallite comprese quelle rifiutate da SEND, annullate) e costo. L'esito è quello dell'ultimo tentativo di ogni destinatario.
- **Tassonomia SEND** (in alto, o clic su una riga della tabella): tutte le statistiche della pagina si limitano alle campagne SEND con quella tassonomia, compreso l'elenco CSV **Mai scaricato**. Un nuovo clic sulla riga toglie il filtro.

### Cercare una singola notifica

Apri **Ricerca Notifiche** e cerca per codice fiscale, nome, email, PEC, IUN, numero di protocollo, OCR (External ID) o numero di raccomandata. Nel nome di destinatario e campagna accenti e maiuscole non contano: `nicolo` trova «NICOLÒ», e lo stesso vale nella ricerca del **Registro Attività**. Anche la casella di ricerca dei destinatari, nel dettaglio di una campagna, trova OCR e raccomandata oltre a nominativo e codice fiscale, e nel nominativo ignora gli accenti; la ricerca di **Lista Campagne** ignora gli accenti nel nome della campagna. Codice fiscale, email, PEC, IUN, protocollo e OCR si cercano invece come sono scritti. Il protocollo si cerca esatto: `1234` trova il protocollo 1234 di qualunque anno, `1234/2026` solo quello del 2026. Funziona anche a distanza di tempo dall'invio. Il nome della campagna, nei risultati e nel dettaglio della notifica, apre la campagna. I filtri permettono, ad esempio, di vedere solo le notifiche lette o quelle restituite al mittente. Il filtro **Autore** limita la ricerca alle notifiche delle campagne create da un certo operatore. I filtri si adattano tra loro: ogni elenco mostra solo i valori presenti con gli altri filtri scelti, con il numero di notifiche tra parentesi. Ad esempio, con la data di oggi il **Canale** offre solo i canali usati oggi. Con il canale SEND il filtro **Stato** offre gli stati SEND (Protocollata, Richiesta inviata a SEND, Depositata su SEND) e compare il filtro **Stato SEND** (accettata, in consegna, consegnata, letta, perfezionata…), lo stesso stato mostrato accanto a ogni risultato. Il filtro **Tassonomia SEND** mostra solo le notifiche SEND con quella tassonomia. **Stato SEND** e **Tassonomia SEND** compaiono con canale **Tutti** o **SEND** e si azzerano se scegli un altro canale; **Verifica Poste** compare con canale **Tutti** o **Postalizzazione**. I risultati sono 20 per pagina: scorri le pagine con i pulsanti **Precedente** e **Successiva** sotto l'elenco.

Una notifica ha due date, una per ciascuna parte (scissione degli effetti; per SEND art. 26, comma 9, D.L. 76/2020):

- **Notificata per l'ente** (solo SEND): il giorno in cui SEND mette il documento a disposizione, cioè la presa in carico. Da quel momento l'ente non incorre in decadenze e la prescrizione è interrotta (comma 10), anche se il destinatario riceve o legge la notifica dopo. Fa fede l'**attestazione «notifica presa in carico»** tra i Documenti SEND.
- **Notificata per il destinatario**: per SEND la prima tra la lettura della notifica e il perfezionamento per decorrenza dei termini; per le raccomandate la consegna o la compiuta giacenza. **Da questa data decorrono i termini del destinatario**: pagamento, ricorso, adempimento (per esempio i 90 giorni per demolire di un'ordinanza). Non usare la data per l'ente per contare questi termini.

Le colonne con questi nomi compaiono nell'elenco destinatari della campagna e nei report CSV, la data per l'ente anche nel dettaglio della notifica. Come si contano i termini, con esempi: [Date di notifica e termini](#date-di-notifica-e-termini).

Per una notifica SEND il **Percorso** del dettaglio riporta ogni cambio di stato con la sua data (accettata, in consegna, consegnata, letta, perfezionata) e i passaggi registrati da SEND: avviso di cortesia, invio al domicilio digitale, affidamento della raccomandata al recapitista con il tipo di raccomandata (è il momento in cui nasce il numero di raccomandata: stampa e imbustamento arrivano dopo, come «Stampata e imbustata»), avanzamenti del recapitista (avviso di giacenza, giacenza, esito con il codice del recapitista), ritiro da parte del destinatario presso un punto di ritiro SEND. Se il destinatario non ha un domicilio digitale, SEND gli invia l'avviso di cortesia e attende 5 giorni prima di spedire la raccomandata: finché la raccomandata non parte (e la notifica non viene aperta) il percorso mostra **Raccomandata prevista dal …** con la data indicata da SEND, e la timeline mostra la stessa data come prevista per la tappa «In consegna». Per l'invio al domicilio digitale e per gli avvisi di cortesia il percorso indica dove sono stati inviati (PEC, numero di cellulare, indirizzo email; per App IO lo stato dell'app e l'esito); se il destinatario ha attivato il domicilio digitale su SEND la notifica gli arriva nella sua area personale SEND, senza un indirizzo da mostrare. I passaggi arrivano con l'aggiornamento automatico dello stato, che controlla a rotazione tutte le notifiche SEND ancora aperte: con poche notifiche ogni pochi minuti, con migliaia di notifiche in corso anche dopo un'ora o due. Per le raccomandate il percorso riporta il numero della raccomandata (con il link **Traccia su poste.it** quando il numero è in formato Poste) e, quando il recapitista è Poste Italiane, anche i movimenti del tracking di Poste (presa in carico, lavorazione, disponibilità all'ufficio postale, esito), controllati periodicamente quando è in consegna da almeno 15 giorni (se non cambiato in Impostazioni → Postalizzazione) e finché SEND la dà in consegna: prima l'esito arriva di norma da SEND, e se serve c'è **Verifica ora su Poste**. Se SEND fa un secondo tentativo di recapito, il Percorso è diviso in blocchi (primo tentativo, secondo tentativo, esito) e la sezione **Verifica su Poste** del dettaglio ha un riquadro per ogni raccomandata, con il suo esito su Poste: il controllo automatico segue solo l'ultima raccomandata. Il tasto **Verifica ora su Poste** di ogni riquadro forza il controllo di quella raccomandata (al massimo una volta ogni 23 ore) ed è disponibile anche quando la notifica ha già un esito finale. SEND non indica il recapitista: un numero in formato diverso da quello di Poste viene indicato come recapitista diverso da Poste Italiane e non viene cercato su poste.it. Se SEND dichiara il destinatario **irreperibile** (nessun indirizzo valido, anche dopo il secondo tentativo), deposita l'avviso sulla piattaforma e la notifica si perfeziona 10 giorni dopo (art. 26, comma 7, D.L. 76/2020): la data legale è valida, ma il destinatario non l'ha ricevuta, e il dettaglio lo indica sotto lo stato. Quando il recapitista ha comunicato com'è andata ma non ha ancora mandato la scansione della ricevuta, il percorso mostra l'esito con la dicitura **in attesa della ricevuta** (ad esempio «Compiuta giacenza: in attesa della ricevuta»): serve a sapere a che punto è, ma non è ancora un esito valido e non fissa la data legale. Quando la ricevuta arriva, i termini si calcolano dalla data scritta sulla ricevuta, quindi la data legale può risultare già passata. L'esito che conta resta quello di SEND: se Poste dà la raccomandata già consegnata o restituita mentre SEND la dà ancora in consegna, il dettaglio lo segnala come **Esiti diversi**. Vuol dire che il recapitista non ha ancora trasmesso l'esito a SEND: se la situazione resta ferma, apri una segnalazione all'assistenza SEND indicando IUN, numero della raccomandata e la data di consegna di Poste.

Per le raccomandate spedite con la Postalizzazione la **Verifica su Poste** controlla da sola sul tracking di poste.it quelle che GlobalCom dà come non consegnate e quelle che GlobalCom non aggiorna da un certo numero di giorni (30 se non cambiato in Impostazioni → Postalizzazione), fino a 90 giorni dall'invio. Le altre si possono controllare quando serve con **Verifica ora su Poste** nel dettaglio della notifica, che da quel momento entra anche nel controllo automatico. Poste accetta circa 20 controlli ogni mezz'ora: dopo, risponde con un blocco e il controllo si ferma per la pausa indicata in Impostazioni (raddoppia se Poste blocca ancora) e riparte da solo appena finisce. In tutto sono circa 950 controlli al giorno. Ogni raccomandata ancora senza esito si ricontrolla ogni giorno, oppure ogni quanti giorni indicato in **Ricontrolla ogni (giorni)**: se le raccomandate in verifica sono più di quelle che Poste regge, aumenta i giorni. Lo stato si vede nella pagina Motori, riquadro **Verifica su Poste**: **Da controllare adesso** conta solo le raccomandate che il controllo automatico farà davvero; le prime controllate sono quelle mai verificate, poi quelle controllate meno di recente.

Per una notifica SEND, nel dettaglio apri **Documenti SEND** e premi **Carica documenti** per scaricare i documenti dalla piattaforma:

- le **attestazioni opponibili a terzi**: notifica presa in carico, avvenuto accesso (quando il destinatario legge la notifica), notifica digitale, mancato recapito;
- l'**avviso di avvenuta ricezione (AAR)**: nonostante il nome non prova che il destinatario abbia ricevuto la notifica, lo avvisa che c'è una notifica da consultare, con il codice QR per aprirla su SEND;
- per l'invio cartaceo: la **copia conforme dell'avviso spedito**, prodotta quando la raccomandata viene stampata e non è una prova di consegna; la **cartolina AR firmata**, che prova la consegna; il **plico restituito**, se il destinatario è irreperibile.

Il perfezionamento per decorrenza dei termini non genera un documento: la data compare nel percorso della notifica.

Nel portale cittadini una notifica SEND mostra solo lo stato e il link per aprirla su SEND (lo stesso del codice QR dell'avviso, o la pagina di accesso di SEND se il codice non è leggibile): documenti e attestazioni con valore legale si consultano solo lì. SEND mostra i documenti per 120 giorni dalla data in cui la notifica assume valore legale (avviso e attestazioni per 10 anni): passato quel periodo il portale cittadini offre la copia del documento inviato, indicata come copia di cortesia senza valore legale, con la data da cui decorrono i termini.

### Annullare una notifica SEND

Nel dettaglio di una notifica SEND già accettata (con IUN), chi ha creato la campagna o un amministratore trova **Annulla notifica su SEND** nella sezione «Documenti SEND». Serve, ad esempio, per una notifica partita per errore o con un documento sbagliato: non serve più entrare nel portale SEND. L'annullamento è possibile solo finché la raccomandata non è partita, la PEC non è stata consegnata e il destinatario non ha aperto la notifica (da App IO, dal sito SEND o a un punto di ritiro): dopo il bottone non c'è più e al suo posto compare il motivo. SEND lo permetterebbe anche dopo, ComunicaPA no: a quel punto la notifica ha già prodotto effetti.

SEND prende in carico la richiesta e completa l'annullamento da sola: finché non arriva la conferma il dettaglio mostra «Annullamento richiesto a SEND il …», poi lo stato diventa **Annullata**. L'annullamento non si può revocare. Se SEND rifiuta la richiesta (ad esempio perché la notifica è già annullata), il messaggio riporta il motivo. Una notifica annullata non conta come doppio invio: puoi rimandare lo stesso documento corretto. La richiesta resta nel registro attività.

### Cercare una notifica SEND dal numero di protocollo

Apri **Ricerca IUN SEND** per trovare una notifica SEND conoscendo solo il numero di protocollo, anche se è stata inviata dal portale SEND o da un altro gestionale e quindi non compare in **Ricerca Notifiche**. La voce di menu c'è solo se l'amministratore ha configurato la chiave di ricerca in Impostazioni → SEND.

Scrivi il protocollo **esattamente** come è stato inserito nella notifica: SEND non fa ricerche parziali, quindi `1234`, `1234/2026` e `1234-2026` sono protocolli diversi. Prova prima nel formato numero/anno; se non trovi niente, chi ha inviato la notifica potrebbe averlo scritto come numero-anno o con il solo numero: prova anche quelle forme. Il risultato mostra lo IUN, lo stato, l'oggetto e i destinatari; **Apri notifica** mostra per ogni destinatario il percorso e i suoi documenti (avviso di avvenuta ricezione, attestazioni), più gli atti notificati e le attestazioni comuni. Gli atti notificati (la comunicazione inviata) si scaricano finché SEND li rende disponibili (120 giorni dal perfezionamento) e **solo dagli amministratori**: gli altri operatori ne vedono il titolo, il percorso, l'avviso di avvenuta ricezione e le attestazioni. Ogni ricerca, apertura e download resta nel registro attività.

Una notifica inviata con più destinatari ha un solo IUN: la trovi con un'unica ricerca.

### Gestire le notifiche senza esito legale

In **Dashboard** il riquadro **Notifiche senza esito legale** elenca, per campagna, le notifiche SEND senza perfezionamento per il destinatario e le raccomandate con ricevuta di ritorno (o atti giudiziari) senza data legale di notifica: quelle con esito bloccante non l'avranno mai, le altre sono ferme senza esito da almeno 45 giorni. Ogni operatore vede le campagne che ha creato; gli amministratori le vedono tutte. Le notifiche già **Rimandate** con una campagna di reinvio partita (vedi [Reinviare i non consegnati con indirizzi aggiornati](#reinviare-i-non-consegnati-con-indirizzi-aggiornati)) escono da sole dal riquadro, anche se il reinvio è fallito: in quel caso compare nel riquadro la notifica della campagna di reinvio, da gestire da lì.

Nello stesso riquadro la riga **Solleciti SEND** conta le notifiche che SEND dà ancora in consegna anche se l'esito è noto da almeno 15, 30 o 45 giorni (a scelta): o l'ha comunicato il recapitista senza che SEND lo abbia confermato, o risulta dal tracking di Poste. **Scarica CSV** prepara l'elenco da allegare alla segnalazione all'assistenza SEND, con IUN, numero di raccomandata, ultimo evento, esito su Poste e motivo; non contiene nomi né codici fiscali. Le notifiche escono da sole dall'elenco appena SEND conferma l'esito.

Le notifiche segnalate sono di due tipi:

- **Esito bloccante**: la notifica non andrà a buon fine, ad esempio destinatario deceduto o sconosciuto, indirizzo errato, notifica rifiutata o annullata da SEND. Compare subito.
- **Ferma da almeno 45 giorni**: dopo 45 giorni dal primo invio non c'è ancora una data legale. Per SEND il motivo distingue due casi:
  - **notificata per l'ente, non perfezionata per il destinatario**: il Comune è a posto (niente decadenza, prescrizione interrotta), ma per il cittadino i termini di pagamento e ricorso non sono partiti, quindi l'atto non può diventare definitivo né passare alla riscossione coattiva. Di solito il recapitista non ha trasmesso l'esito: apri una segnalazione all'assistenza SEND;
  - **non ancora messa a disposizione su SEND**: manca anche la data legale per l'ente, va verificata subito.

Per un esito bloccante (destinatario sconosciuto, trasferito, irreperibile, notifica rifiutata o restituita) vedi [Notifica non consegnata o destinatario irreperibile](#notifica-non-consegnata-o-destinatario-irreperibile).

1. Premi sulla campagna per aprire l'elenco delle notifiche.
2. Seleziona le notifiche e scegli:
   - **Presa visione**, per confermare di averle viste: escono dall'elenco;
   - **Posticipa**, solo per le notifiche ferme, di 15, 30 o 45 giorni o fino a una data a scelta: ricompaiono alla scadenza se sono ancora senza esito.
3. Puoi aggiungere una nota, ad esempio come hai proceduto. Ogni azione resta registrata con nome e data.

Se una notifica già presa in visione come ferma riceve in seguito un esito bloccante, ricompare. Premi sul nome del destinatario per aprire il dettaglio della notifica.

### Verificare i domicili digitali di un elenco

**Verifica Domicili Digitali** controlla un elenco intero senza inviare nulla.

1. Carica un file CSV e indica se ha una riga di intestazione.
2. Scegli la colonna **Codice Fiscale / Partita IVA** e il servizio App IO da usare per la verifica.
3. Se servono, spunta le verifiche ANPR facoltative (vedi sotto).
4. Premi **Avvia verifica**. Al termine vedi quanti soggetti sono su INAD, App IO e Registro Imprese.

Prima di interrogare i servizi nazionali il sistema controlla che ogni codice fiscale e partita IVA sia scritto correttamente (carattere di controllo). I valori errati non vengono interrogati.

Il file **aggregato** è il CSV che hai caricato, con tutte le righe nello stesso ordine e le stesse colonne, più tre colonne in fondo:

- **domicilio_digitale**: PEC dal Registro Imprese o, se manca, domicilio digitale INAD;
- **app_io**: `attivo` se il cittadino riceve messaggi App IO dal servizio scelto;
- **errori**: perché la riga non è utilizzabile o va controllata, ad esempio codice fiscale non valido, partita IVA con meno di 11 cifre (zeri iniziali persi aprendo il file con Excel), partita IVA non trovata nel Registro Imprese, impresa cessata nel Registro Imprese (con stato, data e causale della cessazione), codice fiscale non presente in ANPR, soggetto deceduto.

Una partita IVA non trovata nel Registro Imprese non è per forza inesistente: professionisti e alcuni enti non sono iscritti.

Un'impresa cessata da meno di un anno può avere ancora la PEC in **domicilio_digitale**, insieme all'errore: decidi tu se usarla. Oltre l'anno la PEC non viene riportata. L'errore riguarda solo le partite IVA, non i codici fiscali delle persone fisiche.

Le verifiche ANPR facoltative compaiono solo se l'amministratore le ha attivate in **Impostazioni → ANPR**:

- **Verifica che i codici fiscali siano presenti in ANPR**: segnala i codici fiscali mai iscritti in anagrafe o cancellati;
- **Verifica esistenza in vita**: segnala anche i soggetti deceduti e comprende già il controllo precedente.

Riguardano solo i codici fiscali di persone fisiche. ANPR elabora l'elenco in modo massivo e può impiegare **fino a 3 giorni**: il risultato della verifica arriva solo alla fine. ANPR comprende i residenti in Italia e gli iscritti AIRE: un codice fiscale valido di uno straniero mai residente risulta comunque «non presente». Un amministratore può interrompere l'attesa con **Salta verifica ANPR**: i codici fiscali non ancora verificati restano senza esito ANPR.

Mentre una verifica è in coda o in corso puoi caricarne un'altra con **Accoda un'altra verifica**: quella in corso continua in background e la ritrovi nello storico. Le interrogazioni della nuova verifica si mettono in coda dietro quelle già avviate, quindi può partire più lentamente. Una verifica in corso si può fermare con **Annulla verifica**: le interrogazioni ancora in coda non partono e non viene prodotto nessun risultato. Le elaborazioni ANPR già prese in carico da ANPR proseguono lato ANPR, ma il risultato non viene più scaricato. Una verifica annullata resta nello storico come **Annullato** e si può eliminare.

Nello **Storico verifiche** vedi solo le verifiche che hai caricato tu (un amministratore le vede tutte, con la colonna **Operatore**). Con il cestino elimini una verifica conclusa: il file caricato e i risultati vengono cancellati definitivamente. Una verifica ancora in corso non si può eliminare.

### Gestire i template

Dalla voce **Template** salvi oggetti e testi da riusare negli invii. Un template email può essere collegato a un template App IO «gemello», usato per la notifica App IO abbinata.

### Firmare gli allegati SEND

Per SEND tutti gli allegati sono notificati come documenti dell'atto: non c'è un allegato «principale», vanno firmati tutti. Il conteggio della verifica è per destinatario (una riga va firmata se almeno uno dei suoi allegati non è valido); sotto il conteggio compare l'elenco dei file non validi con il motivo.

Se la verifica firma segnala allegati non firmati validamente:

- **Invio massivo, Passo 6:** nel riquadro arancione scegli
  - **Firma con Aruba**: inserisci utente e password della firma remota, genera l'OTP e premi **Firma**. Un solo OTP firma tutti i file. Appena la firma parte la finestra si chiude: l'avanzamento compare come barra nel riquadro, anche a chi apre la campagna dopo di te (il creatore, gli amministratori, il firmatario). Non serve restare sulla pagina: la firma prosegue anche se la chiudi. Al termine la verifica riparte da sola.
  - **Scarica ZIP da firmare**: firma i PDF con il tuo programma (firma PAdES, il file resta un PDF), poi **Carica firmati** con lo ZIP o il singolo PDF. I nomi possono restare uguali o avere il suffisso `-signed` / `_firmato`.
- **Invio Manuale:** se l'allegato non è firmato compare la scelta **Firma con Aruba**, **Invia comunque** o **Annulla**. Durante la firma vedi la barra di avanzamento; al termine l'invio prosegue da solo se la finestra è ancora aperta. Se la chiudi la firma finisce comunque, ma l'invio va rilanciato.

La firma con Aruba compare solo se attivata in **Impostazioni → Firma remota (Aruba)**.

Se l'amministratore ha attivato **Firma digitale obbligatoria sugli allegati** in **Impostazioni → SEND**, un allegato senza firma valida blocca sempre l'avvio: nell'invio massivo non c'è più la conferma per procedere comunque, nell'Invio Manuale manca **Invia comunque**, e anche gli invii dalle API esterne vengono rifiutati. Firma gli allegati e riprova.

Gli allegati li firma chi ha creato la campagna, un amministratore o il **firmatario indicato** (ad esempio il dirigente che firma la campagna preparata dall'ufficio). Avviare la campagna, inviare il test, annullarla o eliminarla resta invece a chi l'ha creata o a un amministratore.

### Indicare il firmatario di una campagna SEND

Se gli allegati li firma un collega (di solito il dirigente), chi ha creato la campagna lo indica prima di chiedergli la firma:

1. Apri la bozza SEND e vai al **Passo 6**.
2. Nel riquadro della verifica firma scegli il collega nel campo **Firmatario**. La scelta si salva subito.
3. Il firmatario trova la bozza nella sua **Lista Campagne** e può aprire gli allegati, scaricare lo ZIP, firmare con Aruba e caricare i firmati.

In **Lista Campagne** lo stato di una bozza SEND segue la verifica firma: **In attesa di firma** finché ci sono allegati non firmati validamente o è in corso una firma con Aruba, **Firmata, pronta** quando tutti gli allegati risultano firmati e la campagna si può avviare. Prima della verifica (o mentre riparte dopo una modifica) resta **Bozza**. Il filtro **Stato** permette di vedere solo le campagne in attesa di firma.

Il firmatario si può cambiare o togliere (**Nessun firmatario**) finché la campagna è in bozza, ma non mentre è in corso una firma con Aruba. Lo possono scegliere solo chi ha creato la campagna e gli amministratori: gli altri vedono solo il nome del firmatario.

Nell'elenco compaiono solo gli operatori che hanno già fatto accesso a ComunicaPA almeno una volta.

### Usare indirizzi, Indietro e link

Ogni pagina del portale ha il suo indirizzo (ad esempio `/campagne`, `/statistiche`, `/notifiche`, `/impostazioni`; la Guida è su `/aiuto`). Per questo:

- **Indietro e Avanti** del browser passano da una pagina all'altra, come su un normale sito. Dopo aver avviato una campagna, **Indietro** non riapre il wizard. Se esci dal wizard mentre un invio multicanale sta partendo, il canale successivo resta come bozza in **Lista Campagne** (se nel frattempo non apri un altro invio): riprendila da lì. Se esci mentre la bozza viene salvata la prima volta, **Avanti** riapre la bozza salvata.
- **Aggiorna** (F5) resta sulla pagina in cui sei. Una bozza già salvata si riapre dal suo indirizzo (`/campagne/<id>/bozza`), senza perderla; le modifiche non ancora salvate si perdono, come prima.
- **Link da mandare ai colleghi**: copia l'indirizzo dalla barra del browser. Chi lo apre vede solo ciò che il suo profilo consente: un operatore che apre una pagina riservata agli amministratori (ad esempio Impostazioni) torna alla Dashboard, e se non può accedere a una campagna compare il consueto messaggio e si torna a **Lista Campagne**. Chi non ha ancora fatto l'accesso, dopo il login arriva direttamente alla pagina richiesta.
- **Nuova scheda**: **Ctrl+clic** (o clic con la rotella) su una voce del menu o sui link a una campagna (ad esempio in Ricerca Notifiche o nel Registro Attività) la apre in una nuova scheda.

### Conferme, esiti e finestre

- **Azioni irreversibili** (eliminare, annullare, avviare una campagna SEND con allegati non firmati, revocare una chiave…): il primo clic non esegue nulla. Il bottone cambia scritta in una domanda (ad esempio «Confermi l'eliminazione?»), che compare in rosso sopra il bottone stesso senza spostare gli altri bottoni, e sotto compare un avviso con le conseguenze. Dopo una breve pausa (circa mezzo secondo) premi **di nuovo lo stesso bottone** per confermare: conta solo il clic dentro lo spazio del bottone originale. Per lasciar perdere premi **Esc**, clicca altrove o aspetta qualche secondo: il bottone torna com'era. Anche un clic sulla parte della scritta rossa che sporge sopra i bottoni vicini annulla, non conferma. Finché tieni il puntatore sopra il bottone (o ci sei arrivato con il tasto Tab) l'attesa si ferma, così hai il tempo di leggere l'avviso. Un doppio clic veloce non conferma mai.
- **Esito delle azioni**: quando l'azione riesce compare una spunta sul bottone stesso; se fallisce il bottone vibra. I messaggi compaiono in basso a destra: quelli informativi spariscono da soli dopo qualche secondo, gli **errori restano 10 secondi**, o meno se li chiudi con la ×, passi a un'altra pagina o risolvi il problema (ad esempio scrivi il nome mancante). Con il puntatore sopra un messaggio il conto si ferma e riprende quando lo sposti. Con una finestra aperta i messaggi compaiono in alto a destra, per non coprire i suoi bottoni. Anche gli esiti di **Salva Impostazioni** (salvato o errore) compaiono qui.
- **Finestre** (ad esempio il dettaglio di una notifica): si aprono dal punto in cui hai cliccato e si chiudono con **Esc**, con la **×** o cliccando fuori. Mentre un'operazione è in corso (ad esempio la scrittura degli OCR o la firma con Aruba) la finestra non si chiude finché non ha finito. Se dentro una finestra c'è un bottone in attesa di conferma, il primo Esc annulla solo la conferma, il secondo chiude la finestra.
- **Bottoni sempre a portata**: nel wizard **Indietro**, **Salva bozza** e **Avanti** restano fissi in fondo alla finestra mentre scorri; in Impostazioni lo stesso vale per **Salva Impostazioni** (tranne le schede che si salvano con i loro bottoni, vedi [Impostazioni](#impostazioni-solo-amministratori)). In ogni area un solo bottone è pieno: è l'azione principale; gli altri sono a contorno.

## Regole e riferimenti

### Quale canale scegliere

Se l'invio deve avere valore legale, il canale è **SEND**. È l'unico con ricevute opponibili a norma di legge e raggiunge da solo anche chi non ha un domicilio digitale, spedendo su carta se serve. Sugli altri canali sappiamo se una comunicazione è stata consegnata o letta, ma non ha lo stesso valore.

| Canale | Uso |
| --- | --- |
| Email | Comunicazioni senza valore legale. |
| PEC | Comunicazioni verso un indirizzo PEC noto. Resta necessaria la protocollazione ordinaria dell'Ente. |
| App IO | Notifica sull'app IO, da sola o abbinata a un altro canale. |
| SEND | Piattaforma nazionale Notifiche Digitali: pieno valore legale. Richiede la protocollazione, integrata nell'invio. |
| Posta | Raccomandata o lettera, pensata per invii massivi. Riservata ad amministratori e operatori abilitati. |

### Regole per canale

Se il wizard blocca **Avanti** o rifiuta un campo, quasi sempre è per una di queste regole.

| Canale | Allegato | Oggetto e testo | App IO abbinata | Protocollo |
| --- | --- | --- | --- | --- |
| Email | Facoltativo | Entrambi obbligatori | Nessuna, parallela o esclusiva | Facoltativo |
| PEC | Facoltativo | Entrambi obbligatori | Nessuna, parallela o esclusiva | Facoltativo |
| App IO | Facoltativo | Oggetto 10–120 caratteri, testo 80–10.000 | — | Facoltativo |
| SEND | Obbligatorio | Solo oggetto, al massimo 134 caratteri | — | Obbligatorio |
| Posta | Obbligatorio | Solo oggetto: il contenuto è l'allegato | Nessuna, parallela o esclusiva | Facoltativo |

Se la co-consegna App IO è parallela o esclusiva, **Avanti** resta bloccato finché non scegli il servizio App IO (il campo lo ricorda sotto); se non ti serve, imposta la co-consegna su «Disabilitata». Senza alcun servizio App IO configurato la co-consegna è disabilitata e non selezionabile.

App IO «esclusiva» significa solo App IO, senza il canale principale. Se quel destinatario viene dirottato su PEC per il domicilio digitale, per lui l'App IO diventa automaticamente «parallela».

### Dirottamento automatico su domicilio digitale

Nelle campagne **massive** su Email, App IO o Posta il sistema controlla su INAD se ogni destinatario ha un domicilio digitale. Se lo trova, quel destinatario riceve una PEC invece del canale della campagna: a chi ha un domicilio digitale non viene spedita nessuna lettera.

Il controllo non si applica a SEND, che risolve da sé il domicilio, né all'Invio Manuale. Per sapere cosa ha ricevuto davvero un cittadino guarda il canale effettivo nel dettaglio della campagna.

### Date di notifica e termini

Ogni notifica ha **due date**, una per ciascuna parte (scissione degli effetti):

- **Notificata per l'ente**: conta per il Comune. Da quel giorno l'ente non incorre in decadenze e la prescrizione è interrotta. Per SEND è la messa a disposizione sulla piattaforma ([art. 26 D.L. 76/2020](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2020-07-16;76~art26), comma 9, lett. a, e comma 10); per una raccomandata è la consegna del plico per la spedizione ([art. 149 c.p.c.](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:regio.decreto:1940-10-28;1443~art149), ultimo comma), ma solo in via provvisoria (vedi sotto).
- **Notificata per il destinatario**: conta per il cittadino o l'impresa. **Da questa data decorrono i suoi termini**: pagamento, ricorso, adempimento. Per SEND è la data del comma 9, lett. b (tabella sotto); per una raccomandata è la consegna, il ritiro o la compiuta giacenza.

Per contare un termine del destinatario usa sempre la **data per il destinatario**, mai quella per l'ente: tra le due possono passare una o due settimane. Un atto non può diventare definitivo, né passare alla riscossione coattiva o all'esecuzione d'ufficio, prima che i termini del destinatario siano scaduti.

**Con la raccomandata la data per l'ente è provvisoria.** La consegna del plico alle Poste salva l'ente solo se la notifica poi si chiude regolarmente: consegna, ritiro, rifiuto o compiuta giacenza. Se la raccomandata torna indietro (sconosciuto, trasferito, indirizzo inesatto o insufficiente) l'effetto cade e l'atto si considera mai notificato: se nel frattempo il termine è scaduto, l'ente perde il diritto (decadenza, prescrizione del tributo). La data del primo invio resta valida solo se:

- la mancata consegna non dipende dall'ente, che deve poter dimostrare di aver usato l'ordinaria diligenza (per esempio indirizzo verificato in **Verifica Anagrafica** poco prima dell'invio);
- l'ente riprende subito la notifica (nuovo indirizzo o messo comunale, vedi [Notifica non consegnata o destinatario irreperibile](#notifica-non-consegnata-o-destinatario-irreperibile)) e questa va a buon fine (Cassazione, Sezioni Unite, sentenza 14594/2016).

Se l'indirizzo era sbagliato per un errore dell'ente (residenza non verificata, dato vecchio), la nuova notifica vale solo dalla sua data. Per gli atti in scadenza verifica quindi l'indirizzo prima di spedire, oppure usa **SEND**: lì la data per l'ente è definitiva dalla messa a disposizione e l'irreperibilità la gestisce la piattaforma ([art. 26 D.L. 76/2020](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2020-07-16;76~art26), commi 7 e 10), salvo rifiuto o annullamento da parte di SEND.

**Quando una notifica SEND si perfeziona per il destinatario** ([art. 26 D.L. 76/2020](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2020-07-16;76~art26), comma 9, lett. b)

| Come arriva | Notificata per il destinatario |
| --- | --- |
| Aperta su SEND, anche dall'app IO | il giorno dell'apertura, se viene prima delle date sotto |
| PEC o domicilio digitale | il 7° giorno dopo la consegna nella casella (se consegnata dopo le 21, dal giorno successivo) |
| PEC piena, non valida o non attiva | il 15° giorno dopo il deposito dell'avviso di mancato recapito |
| Avviso cartaceo (raccomandata) | il 10° giorno dopo il perfezionamento della notifica cartacea: consegna, ritiro o compiuta giacenza |
| Destinatario irreperibile | 10 giorni dopo il deposito dell'avviso su SEND ([art. 26, comma 7](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2020-07-16;76~art26)); prima se accede a SEND |

Nel dettaglio di una notifica SEND una timeline mostra le tappe fino alla data di notifica per il destinatario: le date passate, quelle previste o stimate e, finché la notifica non è perfezionata per il destinatario, la data di oggi. Vale sempre la data indicata da SEND quando arriva. Passando sopra una data (o toccandola) si apre la spiegazione di quella tappa con il riferimento di legge.

La data esatta la calcola SEND ed è quella riportata nel dettaglio della notifica.

**Raccomandata non ritirata (compiuta giacenza).** Se il destinatario è assente il plico va in giacenza e gli viene spedito un avviso di deposito: la notifica si ha per eseguita 10 giorni dopo la spedizione dell'avviso, o prima se ritira il plico ([art. 8 L. 890/1982](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1982-11-20;890~art8)).

**Esempio 1: avviso di accertamento TARI su SEND**, accettato da SEND il 01/10, PEC consegnata il 02/10:

- notificata per l'ente il **01/10**: il Comune ha notificato in tempo, anche se era l'ultimo giorno utile;
- notificata per il destinatario il **09/10** (7° giorno dopo la PEC): i 60 giorni per pagare o fare ricorso scadono l'**08/12**. Solo dopo l'atto diventa definitivo e si può passare alla riscossione coattiva.

**Esempio 2: ordinanza di demolizione firmata e inviata il 01/10.** Il destinatario ha 90 giorni per demolire ([art. 31 D.P.R. 380/2001](https://www.normattiva.it/uri-res/N2Ls?urn:nir:presidente.repubblica:decreto:2001-06-06;380~art31), comma 3) e 60 giorni per il ricorso al TAR ([art. 29 c.p.a.](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2010-07-02;104:2~art29)), entrambi dalla notifica per lui:

| Come viene notificata | Per l'ente | Per il destinatario | Ricorso TAR entro | Demolizione entro |
| --- | --- | --- | --- | --- |
| SEND, aperta dall'app IO il 08/10 | 01/10 | 08/10 | 07/12 | 06/01 |
| SEND, PEC consegnata il 02/10 | 01/10 | 09/10 | 08/12 | 07/01 |
| SEND cartacea, consegnata il 06/10 | 01/10 | 16/10 | 15/12 | 14/01 |
| Raccomandata A/R consegnata il 06/10 | 01/10 | 06/10 | 05/12 | 04/01 |
| Raccomandata A/R non ritirata, avviso di deposito spedito il 06/10 | 01/10 | 16/10 | 15/12 | 14/01 |

Per l'ordinanza conta la data per il destinatario: se i 90 giorni si contano dalla data per l'ente, il Comune rischia di acquisire il bene prima del tempo e l'acquisizione diventa impugnabile. Se l'atto ha più destinatari (proprietario, responsabile dell'abuso) ognuno ha la sua data, nell'elenco destinatari della campagna.

I termini per i ricorsi in giudizio, compreso il TAR, restano sospesi dal 1° al 31 agosto ([art. 1 L. 742/1969](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1969-10-07;742~art1)): un ricorso che scadrebbe in quel periodo slitta di conseguenza. I 90 giorni per demolire non sono un termine processuale e non si sospendono.

Le date si trovano nel dettaglio della notifica, nell'elenco destinatari della campagna (colonne **Notificata per l'ente** e **Notificata per il destinatario**) e nei report CSV.

### Notifica non consegnata o destinatario irreperibile

Cosa fare dipende dal canale.

**SEND.** Se il destinatario è irreperibile, SEND deposita l'avviso sulla piattaforma e la notifica **si perfeziona da sola 10 giorni dopo** ([art. 26 D.L. 76/2020](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2020-07-16;76~art26), comma 7). Il dettaglio della notifica lo segnala con «nessuna consegna». Nel **Percorso**, ogni spedizione cartacea mostra l'indirizzo a cui è stata inviata, compreso quello del secondo tentativo trovato da SEND. La notifica è valida, ma il destinatario può chiedere di essere rimesso in termini se dimostra di non averne avuto conoscenza senza sua colpa. Per atti pesanti (ordinanze, sanzioni rilevanti, iscrizioni a ruolo):

1. verifica la residenza in **Verifica Anagrafica** (ANPR) e il domicilio digitale (INAD, Registro Imprese);
2. se trovi un indirizzo nuovo e valido, valuta con il responsabile del procedimento una nuova notifica, anche se la prima è perfezionata;
3. annota quanto fatto, ad esempio con **Presa visione** e una nota se la notifica era tra le segnalazioni.

Se SEND **rifiuta** o **annulla** la notifica, o la **restituisce al mittente**, non c'è nessuna data legale: correggi i dati (indirizzo, codice fiscale, allegati) e invia una nuova notifica.

**Raccomandata (Posta).** Una raccomandata tornata indietro non notifica niente e fa cadere anche la data per l'ente: se il termine è vicino agisci subito ([Date di notifica e termini](#date-di-notifica-e-termini)). Il motivo è nel dettaglio della notifica:

- **sconosciuto, trasferito, indirizzo inesatto o insufficiente**: verifica l'indirizzo in **Verifica Anagrafica** (ANPR); se è sbagliato correggilo con **Correggi indirizzo e rimetti in coda**. Se ANPR conferma un indirizzo dove il destinatario non si trova, serve la notifica tramite **messo comunale**;
- **destinatario assente e raccomandata non ritirata**: non serve fare nulla, vale la **compiuta giacenza** e la notifica è perfezionata ([art. 8 L. 890/1982](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1982-11-20;890~art8));
- **rifiutata dal destinatario**: il rifiuto vale come consegna in mani proprie, la notifica è perfezionata ([art. 138 c.p.c.](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:regio.decreto:1940-10-28;1443~art138)).

Con il messo comunale le procedure per gli irreperibili sono due:

| Situazione | Procedura | Notificata per il destinatario |
| --- | --- | --- |
| Indirizzo giusto, ma nessuno in casa né persone che possano ricevere l'atto (irreperibilità relativa) | [art. 140 c.p.c.](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:regio.decreto:1940-10-28;1443~art140): deposito in casa comunale, avviso affisso alla porta, raccomandata informativa | quando arriva la raccomandata informativa, al più tardi 10 giorni dopo la spedizione (Corte costituzionale, sentenza 3/2010) |
| Residenza, dimora e domicilio sconosciuti (irreperibilità assoluta) | [art. 143 c.p.c.](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:regio.decreto:1940-10-28;1443~art143): deposito nella casa comunale dell'ultima residenza, dopo le ricerche anagrafiche | il 20° giorno dopo il deposito |

Esempio: ordinanza di demolizione con raccomandata tornata per «sconosciuto»; ricerche ANPR senza esito, deposito ex art. 143 il 15/10. La notifica per il destinatario è il **04/11**: ricorso al TAR entro il 03/01, demolizione entro il 02/02.

Per atti con valore legale, se possibile, preferisci **SEND**: gestisce da sola l'irreperibilità senza passaggi dal messo.

### Protocollo e sigillo elettronico

ComunicaPA **non sostituisce il protocollo generale dell'Ente**: per gli invii PEC resta valido l'iter di protocollazione ordinario.

Per i canali che la richiedono (SEND) ComunicaPA protocolla in automatico, ma senza apporre il sigillo elettronico. Non va quindi usata al posto del protocollo ufficiale per ogni comunicazione.

### Costi degli invii

Email, PEC e App IO non costano nulla per notifica. SEND e Posta sì:

- **SEND**: un costo base per notifica, circa 1 euro, indipendente da contenuto e numero di pagine. Il costo compare nel dettaglio entro 7 giorni.
- **Posta**: il costo reale del fornitore (tipo, peso, ricevuta di ritorno), che arriva circa 24–48 ore dopo la spedizione.

Prima del lancio il riepilogo del wizard stima il costo di una campagna di Posta o SEND dagli invii simili degli ultimi 6 mesi (escluse le prove): è una fascia indicativa, non un preventivo. Per la Posta contano anche le opzioni scelte (ricevuta di ritorno, colori, fronte-retro): se con quelle opzioni gli invii sono meno di 20, la stima usa tutte le spedizioni dello stesso tipo e lo scrive sotto la cifra. Per SEND il minimo vale se tutti ricevono in digitale, il massimo se tutti ricevono la raccomandata; se negli ultimi 6 mesi ci sono stati solo recapiti digitali compare solo il minimo («da …»). Con meno di 20 invii simili nello storico compare «Stima non disponibile: pochi invii simili negli ultimi 6 mesi»; se il calcolo non risponde entro 10 secondi o non riesce compare solo «Stima non disponibile». In nessun caso la stima blocca il lancio.

Un destinatario dirottato su PEC non costa nulla in più. Il dettaglio della campagna mostra anche il risparmio stimato rispetto alla posta.

### Chi vede allegati e bozze

- **Bozze:** una campagna in bozza la vedono solo chi l'ha creata, gli amministratori e il firmatario indicato. Gli altri operatori non la trovano in **Lista Campagne**, nella ricerca notifiche, nelle statistiche dei costi né tra i job dei motori di invio. Lo stesso vale per gli invii di prova.
- **Allegati:** anteprima, download, ZIP da firmare e firma degli allegati sono riservati a chi ha creato la campagna, agli amministratori e al firmatario indicato, anche dopo l'avvio. Per gli altri i tasti sono disattivati e, nel dettaglio di una notifica, i link agli allegati nel testo del messaggio non si aprono.
- **Campagne avviate:** stato, destinatari ed esiti restano visibili a tutti gli operatori.
- **Arricchimento Tracciati:** lo ZIP con i PDF e la creazione della bozza sono riservati a chi ha caricato il tracciato e agli amministratori.

Ogni tentativo di aprire un allegato riservato resta registrato nel registro attività.

### Impostazioni (solo amministratori)

Da **Impostazioni** gli amministratori configurano server Email e PEC, App IO, SEND, Postalizzazione (fornitore e utenti abilitati), verifica INAD e aspetto del portale. Le modifiche valgono subito, senza riavvii. Il bottone **Salva Impostazioni** resta fisso in fondo alla finestra: visibile mentre scorri la sezione. Nelle schede E-Mail Server, PEC Server, App IO e Motori di Invio non compare: lì ogni server o servizio si salva con i bottoni della scheda stessa (**Salva**, **Crea Servizio**, **Salva Modifiche**).

Nei moduli di server Email e PEC, servizi App IO e fornitore di Postalizzazione, un campo obbligatorio vuoto (o un mittente non valido) è segnalato in rosso con il messaggio sotto il campo, quando lo lasci o premi **Salva**: il salvataggio non parte finché non lo completi.

In Impostazioni → SEND il campo **API Key ricerca IUN** abilita il menu **Ricerca IUN SEND**: va creata nel portale self-care di SEND come chiave separata e **senza gruppi**, così vede le notifiche di tutti gli uffici. Non usare né modificare la chiave di invio: se le si aggiungono gruppi, SEND inizia a chiedere il gruppo in ogni invio. Lasciando il campo vuoto la funzione scompare dal menu.

Sempre in Impostazioni → SEND, l'interruttore **Firma digitale obbligatoria sugli allegati** impedisce di inviare su SEND allegati senza firma digitale valida, in ogni caso: invio massivo (senza possibilità di forzare), Invio Manuale e API esterne. Spento, l'invio massivo chiede conferma e gli altri mostrano solo un avviso.

## Problemi frequenti

### Il wizard non va avanti dopo la mappatura

**Causa:** manca una colonna obbligatoria per il canale scelto. I messaggi più comuni sono «La colonna Codice Fiscale / P.IVA deve essere mappata», «La colonna Email deve essere mappata per il canale EMAIL» e «La colonna PEC deve essere mappata per il canale PEC».

**Soluzione:**

1. Torna a **Mappatura & Validazione**.
2. Collega la colonna indicata nel messaggio.
3. Correggi nel file le righe segnalate come non valide (formato del CF, indirizzo email) e ricaricalo, oppure prosegui solo con le righe valide.

**Apri un ticket se:** il file è corretto e la colonna è collegata, ma l'errore resta.

### Il wizard rifiuta oggetto, testo o allegati

**Causa:** il canale ha regole proprie (vedi «Regole per canale»). Le più frequenti:

- su App IO, oggetto sotto i 10 caratteri o testo sotto gli 80;
- un segnaposto degli allegati (`%%elenco_allegati%%`, `%%allegatoN%%`) scritto nell'oggetto invece che nel testo;
- su SEND, oggetto oltre i 134 caratteri, anche in una sola riga della colonna CSV dell'oggetto;
- su SEND e Posta, allegato mancante;
- testo senza `%%elenco_allegati%%` (o senza tutti gli `%%allegatoN%%`) quando la campagna ha allegati;
- testo con `%%elenco_allegati%%` o `%%allegatoN%%` quando la campagna non ha allegati (o ne ha meno di N), per esempio dopo aver caricato un template pensato per una campagna con allegati.

**Soluzione:** correggi il campo indicato, seguendo la tabella «Regole per canale».

Un oggetto SEND che supera i 134 caratteri solo dopo la sostituzione dei segnaposto fa fallire l'invio con «Oggetto SEND troppo lungo»: accorcia l'oggetto e rimetti in coda la notifica.

**Apri un ticket se:** il contenuto rispetta le regole ma il wizard lo rifiuta.

### SEND: «Invio bloccato: … già ricevuto lo stesso documento»

**Causa:** su SEND lo stesso documento non può essere notificato due volte alla stessa persona o impresa entro 30 giorni. All'avvio, e quando rimetti in coda un destinatario fallito, il sistema confronta gli allegati di ogni destinatario (contenuto del file, non il nome) con le notifiche SEND partite negli ultimi 30 giorni per lo stesso codice fiscale o Partita IVA. Basta un solo file in comune: anche rimandare uno solo degli allegati di una notifica precedente viene bloccato. Il messaggio elenca i destinatari coinvolti, la campagna precedente e la data. All'avvio la campagna torna in bozza e nessuna notifica parte; con **Rimetti in coda** il destinatario resta fallito e il messaggio compare come motivo. Non contano gli invii di test, i destinatari con invio fallito o annullato e le notifiche annullate o rifiutate da SEND (anche quando l'annullamento è solo stato richiesto).

**Soluzione:** apri la campagna indicata e controlla se la notifica è già arrivata. Se è così, togli il destinatario dalla nuova campagna, oppure non rimettere in coda quello fallito; se nessun invio della vecchia campagna è riuscito puoi eliminarla. Se il documento va davvero rinotificato, allega un documento diverso (ad esempio con nuovo protocollo o data).

**Apri un ticket se:** il blocco cita un documento diverso da quello che stai inviando.

### SEND: «Invio bloccato: … codice avviso pagoPA già usato»

**Causa:** SEND accetta un avviso pagoPA (codice avviso con il codice fiscale dell'ente creditore) in una sola notifica: una seconda notifica con lo stesso avviso viene rifiutata come duplicata («Duplicated notification for creditorTaxId##noticeCode»). All'avvio, e quando rimetti in coda un destinatario fallito, il sistema controlla i codici avviso della colonna scelta nei dati di pagamento, senza limite di tempo, contro le notifiche SEND già partite o in coda di qualunque campagna, e contro gli altri destinatari della stessa campagna. Il messaggio elenca i destinatari coinvolti, il codice avviso e la campagna che lo usa già. All'avvio la campagna torna in bozza e nessuna notifica parte; con **Rimetti in coda** il destinatario resta fallito e il messaggio compare come motivo. Non contano gli invii di test, i destinatari con invio fallito o annullato e le notifiche annullate o rifiutate da SEND.

**Soluzione:** di solito è un errore nel file: correggi il codice avviso del destinatario (ogni avviso deve avere il suo) oppure toglilo dalla campagna se la notifica è già partita con l'altra campagna.

**Apri un ticket se:** il codice avviso indicato non compare nella campagna citata.

### SEND: «Impossibile avviare: … senza indirizzo fisico completo»

**Causa:** SEND spedisce la raccomandata all'indirizzo fisico quando il destinatario non ha un domicilio digitale, quindi ogni destinatario deve avere via, comune e provincia (per l'estero via, comune e stato). All'avvio il sistema controlla tutti i destinatari: se ne manca anche uno, la campagna torna in bozza e nessuna notifica parte. Il messaggio dice quanti sono e ne elenca alcuni. Se le colonne indirizzo non sono mappate, il messaggio chiede di mapparle.

**Soluzione:** al Passo 3 controlla che le colonne indirizzo siano mappate. Se mancano i dati nel file, completali nel CSV e ricaricalo. Se il CSV viene da **Arricchimento Tracciati**, correggi gli indirizzi segnalati negli avvisi del lavoro, premi **Rigenera CSV** e crea una nuova bozza.

**Apri un ticket se:** il blocco riguarda destinatari che nel CSV hanno via, comune e provincia.

### Non vedo il canale Posta nel wizard

**Causa:** il canale Posta è riservato agli amministratori e agli operatori abilitati, perché ogni spedizione ha un costo reale.

**Soluzione:** chiedi a un amministratore di abilitarti da **Impostazioni → Postalizzazione**, sezione «Utenti abilitati all'invio Postalizzazione».

**Apri un ticket se:** risulti abilitato ma il canale non compare. Esci e rientra prima di aprirlo.

### La ricerca per Partita IVA non trova l'impresa

**Causa:** per le imprese la ricerca usa il Codice Fiscale, che a volte è diverso dalla Partita IVA (enti pubblici, cooperative sociali).

**Soluzione:**

1. Riprova con il Codice Fiscale dell'impresa.
2. Se non lo conosci, usa **Non hai il codice fiscale?** e cerca per denominazione.
3. Se è un'impresa individuale e trovi una persona, spunta **Forza ricerca come impresa**.

**Apri un ticket se:** l'impresa esiste nel Registro Imprese ma non compare in nessuno dei tre modi.

### La ricerca ANPR per anagrafica viene rifiutata

**Causa:** ANPR non ammette ricerche parziali. Il messaggio è «Cognome, nome, sesso, data di nascita, comune di nascita e motivo della ricerca sono tutti obbligatori — ANPR non ammette ricerche parziali per anagrafica.»

**Soluzione:** compila tutti i campi, compreso il motivo della ricerca.

**Apri un ticket se:** tutti i campi sono compilati e la ricerca fallisce comunque.

### La campagna resta in «Verifica INAD»

**Causa:** prima dell'invio il sistema controlla il domicilio digitale di ogni destinatario su INAD e Registro Imprese. Con molti destinatari, o con i servizi nazionali lenti, il controllo può durare a lungo.

**Soluzione:**

1. Nel dettaglio della campagna premi **Aggiorna stato live** e guarda quanti blocchi sono completati.
2. Se il controllo è fermo, premi **Riprova verifica**.
3. Se serve inviare subito, premi **Salta verifica e procedi** e conferma: si procede con i canali configurati nella campagna, senza dirottamento su PEC.
4. Per fermare tutto premi **Annulla campagna**.

**Apri un ticket se:** dopo **Riprova verifica** il conteggio non avanza per più di 30 minuti.

### All'avvio compare «Verifica dei domicili digitali non avviata»

**Causa:** al momento del lancio INAD o il Registro Imprese non rispondevano. La campagna non parte e torna in bozza, senza nessun invio.

**Soluzione:** attendi qualche minuto e premi di nuovo **Lancia Campagna**. I dati della campagna restano quelli già inseriti.

**Apri un ticket se:** il messaggio si ripete per più di un'ora.

### Alcuni destinatari sono «PEC da verificare»

**Causa:** in una campagna PEC verso imprese la PEC del file è diversa da quella del Registro Imprese. Il sistema non sceglie da solo e blocca l'invio per quei destinatari. Due PEC che differiscono solo per maiuscole e minuscole (es. `NOME@PEC.IT` e `nome@pec.it`) sono considerate uguali e non vengono bloccate.

**Soluzione:** nel dettaglio della campagna, riquadro «PEC difformi da verificare», confronta per ciascun destinatario la PEC su file con quella trovata e premi **Mantieni PEC su file** oppure **Usa PEC trovata**. Dopo la scelta l'invio a quel destinatario parte. Finché resta una PEC da verificare la campagna rimane «In corso» e compare nel riquadro **Da attenzionare** della Dashboard. Se annulli la campagna, anche questi destinatari vengono annullati.

**Apri un ticket se:** dopo la scelta il destinatario resta bloccato.

### Alcuni destinatari risultano «Fallito»

**Causa:** l'invio a quei destinatari non è riuscito. Il dettaglio della campagna li raggruppa per motivo, nella tabella «Destinatari con invio fallito». Gli errori restituiti da SEND sono raggruppati per codice e descrizione dell'errore, senza i dati che cambiano a ogni invio (identificativo della richiesta, ora).

**Soluzione:**

1. Leggi il motivo dell'errore.
2. Se il problema era temporaneo (server non raggiungibile, limite di invio) o è stato corretto, premi **Rimetti in coda tutti** su quel gruppo. Per rimettere in coda tutti i destinatari falliti, qualunque sia il motivo, premi **Rimetti in coda tutti i falliti** sopra la tabella.
3. Se il problema è un indirizzo postale, correggilo con **Correggi indirizzo e rimetti in coda**.
4. Se è un indirizzo email o PEC errato: sul destinatario non si può correggere. Verifica il recapito giusto con **Verifica Anagrafica** e invialo con un **Invio Manuale**.
5. Se il motivo inizia con «Rifiutata da SEND»: SEND ha scartato la notifica in fase di controllo, prima di crearla, quindi non ha uno IUN e non costa nulla. Il motivo riporta il codice di errore di SEND e il campo interessato (ad esempio indirizzo estero senza Stato, allegato PDF non valido). Correggi il dato e rimetti in coda; se il destinatario era l'unico della campagna, la campagna risulta «Fallita». Con «NOT_VALID_ADDRESS» SEND non riconosce l'indirizzo come spedibile: per un indirizzo estero compila anche CAP e provincia (o stato/regione del paese), che per SEND vengono inviati anche all'estero.

I destinatari di una campagna annullata non si possono rimettere in coda.

Rimessi in coda, i loro vecchi errori escono dai **job falliti** dei motori di invio (pagina Motori e riquadro **Da attenzionare** della Dashboard): restano solo quelli dei destinatari il cui ultimo tentativo è fallito. La Dashboard segnala solo i job falliti negli ultimi 30 giorni; i più vecchi si vedono ancora nella pagina Motori.

**Apri un ticket se:** dopo la nuova messa in coda tutto il gruppo fallisce di nuovo con lo stesso motivo.

### Un indirizzo postale viene rifiutato

**Causa:** il fornitore della posta accetta solo indirizzi completi e nei limiti di lunghezza. I messaggi sono «Indirizzo e Comune sono obbligatori», «La provincia è obbligatoria per gli indirizzi italiani» e «La città non può superare i 30 caratteri».

**Soluzione:** completa l'indirizzo con indirizzo, comune e provincia; abbrevia il nome della città se supera 30 caratteri. Poi premi **Correggi indirizzo e rimetti in coda**.

**Apri un ticket se:** l'indirizzo è completo e corretto ma viene rifiutato.

### Il costo di posta o SEND risulta zero

**Causa:** il costo reale arriva dopo la spedizione: circa 24–48 ore per la posta, fino a 7 giorni per SEND. Fino ad allora il widget **Costo Campagna** mostra 0 €.

**Soluzione:** nessuna, non è un errore. Ricontrolla il dettaglio della campagna nei giorni successivi.

**Apri un ticket se:** il costo è ancora 0 € dopo 48 ore per la posta o dopo 7 giorni per SEND.

### SEND: «allegato/i non firmati validamente» al Passo 6

**Causa:** per le campagne SEND massive ComunicaPA verifica la firma digitale di ogni allegato. Il messaggio compare quando uno o più PDF non hanno una firma digitale valida (per esempio documenti con firma autografa a stampa). Il numero indica i destinatari con almeno un allegato da firmare; l'elenco sotto il messaggio dice quali file e perché.

**Soluzione:** firma gli allegati dal riquadro (vedi [Firmare gli allegati SEND](#firmare-gli-allegati-send)). Se devi inviare comunque, premi **Conferma ed Avvia Campagna**, leggi l'avviso e, dopo un attimo, premi di nuovo lo stesso bottone («Confermi il lancio?»): l'invio parte sotto la tua responsabilità e la forzatura resta registrata nel registro attività. Senza firma valida la notifica può essere contestata. Con la firma obbligatoria attiva (Impostazioni → SEND) l'avvio forzato non è possibile: l'unica strada è firmare gli allegati.

**Apri un ticket se:** il messaggio «Verifica firma digitale allegati in corso…» resta visibile per più di qualche minuto.

### Una notifica SEND irreperibile non compare tra le segnalazioni

**Causa:** per SEND il destinatario irreperibile non blocca la notifica: la piattaforma la perfeziona comunque e assegna la data di perfezionamento per il destinatario. Non è quindi una notifica senza esito.

**Soluzione:** nessuna sul sistema. Le date legali si leggono nel dettaglio della notifica. Per atti importanti valuta se rintracciare il destinatario e notificare di nuovo: vedi [Notifica non consegnata o destinatario irreperibile](#notifica-non-consegnata-o-destinatario-irreperibile).

**Apri un ticket se:** la notifica risulta irreperibile e dopo 45 giorni non è ancora perfezionata per il destinatario.

### Firma con Aruba: «Sessione scaduta dopo X file»

**Causa:** la sessione di firma Aruba ha una durata limitata; con molti file può scadere prima della fine.

**Soluzione:** quando la barra di avanzamento mostra l'interruzione, premi di nuovo **Firma con Aruba** e inserisci un nuovo OTP: vengono firmati solo i file rimasti.

**Apri un ticket se:** la sessione scade sempre entro i primi file.

### Firma con Aruba: «Credenziali o OTP non validi» o «Dominio non abilitato»

**Causa:** utente, password o OTP errati (l'OTP scade in pochi secondi), oppure il dominio in Impostazioni non corrisponde alla tua firma.

**Soluzione:** genera l'OTP subito prima di premere **Firma**. Per il dominio chiedi all'amministratore di verificare **Impostazioni → Firma remota** con **Prova firma**.

**Apri un ticket se:** la **Prova firma** fallisce con credenziali corrette.

### Reinvio: «Verifica ANPR C002 non configurata»

**Causa:** tra i destinatari filtrati ci sono persone fisiche, ma il servizio ANPR C002 (residenza) non è configurato. Senza di esso le persone non si possono riverificare e la verifica non parte.

**Soluzione:** chiedi a un amministratore di configurare ANPR in **Impostazioni → ANPR**. Nel frattempo puoi reinviare solo le imprese, filtrando la tabella.

**Apri un ticket se:** ANPR risulta configurato e funziona in **Verifica Anagrafica**, ma il messaggio compare comunque.

### Reinvio: righe «Documento mancante»

**Causa:** il documento della notifica (allegato o PDF personalizzato) non è più tra i file della campagna originale. Senza documento la riga non si può reinviare, quindi resta esclusa e la scelta non si può cambiare. Lo stesso accade se il file sparisce dopo la verifica: alla creazione della bozza la riga viene esclusa e il messaggio indica quante righe sono state tolte.

**Soluzione:** per quei destinatari prepara una campagna a parte caricando di nuovo i documenti.

**Apri un ticket se:** il documento risulta presente aprendolo dal dettaglio della notifica originale.

### Non riesco a modificare o eliminare una campagna

**Causa:** dipende dal messaggio.

- «Non puoi modificare una campagna creata da un altro operatore»: solo chi l'ha creata (o un amministratore) può avviarla, inviare il test, annullarla o eliminarla. La firma degli allegati è aperta anche al firmatario indicato (vedi [Indicare il firmatario di una campagna SEND](#indicare-il-firmatario-di-una-campagna-send)).
- «Solo le campagne in bozza possono essere modificate»: la campagna è già partita.
- «Campagna a valore legale: eliminazione non consentita per campagne avviate»: una campagna con valore legale già avviata resta per sempre nello storico. Fa eccezione la campagna conclusa in cui tutti gli invii sono falliti prima di arrivare a SEND o alla posta (nessuno IUN, nessuna raccomandata accettata): non è stato notificato nulla e si può eliminare. Nel dettaglio il riquadro «Valore legale» lo indica con «nessun invio riuscito, eliminabile». Si può eliminare anche la campagna ancora in coda senza invii riusciti: **Elimina** prima la annulla (nessun altro invio parte) e poi la cancella. Se nel frattempo un invio era già in elaborazione la campagna resta annullata e compare «riprova a eliminarla tra qualche minuto»: se quell'invio arriva a destinazione la campagna resta nello storico.

**Soluzione:** per una campagna di un collega chiedi a lui. Per una campagna già partita crea una nuova campagna. Per fermare una campagna in corso o in verifica INAD usa **Annulla campagna**.

**Apri un ticket se:** devi intervenire su una campagna di un collega assente.

### Non riesco ad aprire un allegato o non vedo una bozza

**Causa:** allegati e bozze sono riservati a chi ha creato la campagna, agli amministratori e al firmatario indicato (vedi [Chi vede allegati e bozze](#chi-vede-allegati-e-bozze)). Il tasto è disattivato e mostra «Allegato visibile solo a chi ha creato la campagna, agli amministratori e al firmatario indicato»; una bozza aperta da un link dà «Campagna non trovata o non accessibile».

**Soluzione:** se devi firmare gli allegati, chiedi a chi ha creato la campagna di indicarti come firmatario. Per gli allegati di una campagna già avviata rivolgiti a chi l'ha creata o a un amministratore.

**Apri un ticket se:** sei il creatore, un amministratore o il firmatario indicato e l'allegato resta comunque bloccato.

### Il firmatario non compare nell'elenco

**Causa:** l'elenco dei firmatari contiene solo gli operatori che hanno già fatto accesso a ComunicaPA.

**Soluzione:** chiedi al collega di accedere una volta a ComunicaPA con le sue credenziali, poi riapri il Passo 6 e sceglilo.

**Apri un ticket se:** il collega ha già fatto accesso e non compare ancora.

### Il dirigente non riesce più a firmare una bozza SEND già pronta

**Causa:** le bozze SEND create prima di questa modifica non hanno un firmatario indicato, quindi il dirigente non le vede più.

**Soluzione:** chi ha creato la campagna (o un amministratore) apre la bozza al Passo 6 e indica il dirigente come **Firmatario**. Vedi [Indicare il firmatario di una campagna SEND](#indicare-il-firmatario-di-una-campagna-send).

**Apri un ticket se:** chi ha creato la bozza non è più in servizio e non c'è un amministratore disponibile.

### App IO: «Nessun servizio App IO configurato»

**Causa:** manca un servizio App IO predefinito nelle impostazioni. Il messaggio è «Nessun servizio App IO configurato o abilitato come predefinito».

**Soluzione:** chiedi a un amministratore di configurarlo in **Impostazioni**.

**Apri un ticket se:** non c'è un amministratore disponibile o il servizio risulta già configurato.

### Un bottone non esegue l'azione al primo clic

**Causa:** è un'azione irreversibile (eliminare, annullare, avviare con allegati non firmati…): il primo clic chiede conferma e cambia la scritta del bottone in una domanda, per esempio «Confermi l'eliminazione?». Per circa mezzo secondo i clic vengono ignorati, così un doppio clic non conferma per sbaglio; se non confermi entro qualche secondo, il bottone torna com'era.

**Soluzione:** leggi l'avviso sotto il bottone e premi di nuovo lo stesso bottone. Se lo hai premuto per sbaglio premi **Esc** o clicca altrove.

**Apri un ticket se:** dopo il secondo clic non compare né la spunta né un messaggio di errore in basso a destra.

### Non riesco ad accedere

**Causa:** il messaggio «Credenziali non valide o servizio LDAP non disponibile.» compare con utente o password sbagliati, con password scaduta o se il server di dominio non risponde.

**Soluzione:**

1. Controlla di usare utente e password del PC (non quelli di SPID o della posta, se diversi).
2. Se la password del PC è scaduta, cambiala e riprova.
3. Se anche i colleghi non riescono ad accedere, il problema è del server, non tuo.

**Apri un ticket se:** le credenziali funzionano sul PC ma non qui, oppure nessuno riesce ad accedere.

### Accesso: «Troppi tentativi falliti»

**Causa:** dopo 10 tentativi con la password sbagliata, l'accesso a ComunicaPA con quell'utente è sospeso per 15 minuti. Il blocco riguarda solo ComunicaPA: il PC e gli altri servizi continuano a funzionare.

**Soluzione:**

1. Aspetta i minuti indicati nel messaggio. Riprovare prima non allunga l'attesa, ma non serve.
2. Verifica la password accedendo al PC, poi riprova una volta sola.
3. Controlla che il browser non inserisca da solo una vecchia password salvata.

**Apri un ticket se:** il messaggio compare senza che tu abbia provato ad accedere: qualcun altro potrebbe usare il tuo utente.

## Contatti

Per problemi non risolti con questa guida apri un ticket dalla plancia dei dipendenti (CruscottoPA), scegliendo ComunicaPA. Indica il nome della campagna o il codice fiscale interessato e il messaggio di errore esatto.
