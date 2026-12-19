# Wizard: campagne senza allegati — design (v1.40.1)

Data: 2026-12-19. Stato: approvato dall'utente.

## Perché
Una campagna senza allegati (nessuna colonna allegato al Passo 3) oggi può usare un template con
`%%elenco_allegati%%` / `%%allegatoN%%` e arrivare all'invio: il cittadino riceve un punto vuoto.
Esiste solo il controllo opposto (allegati configurati senza segnaposto), nel wizard e in
`campaigns.service.ts` all'avvio. Il Passo 5 "Upload Allegati" compare anche quando non serve.

## Approcci
- A. Blocco esplicito con messaggio (scelto dall'utente): chiaro, nessuna modifica nascosta al testo.
- B. Rimozione automatica dei segnaposto: comodo ma cambia il testo senza che l'operatore lo scriva.
- C. Lasciare com'è: il cittadino riceve il segnaposto vuoto. Scartato.

## Design
1. Passo 4: se gli allegati configurati (righe con colonna valorizzata) sono N, oggetto/corpo
   e testo App IO differenziato non possono contenere `%%elenco_allegati%%` quando N = 0, né
   `%%allegatoK%%` con K > N. Messaggio: "Il template contiene segnaposto degli allegati, ma la
   campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo 3." (variante per K > N
   che nomina il segnaposto). Avanti disattivato.
2. Server: stesso controllo all'avvio della campagna (stessa forma `blocked: true, message`),
   così bozze vecchie e API non lo aggirano. Funzione pura condivisa per la regola.
3. Passo 5 nascosto dalla barra dei passi e saltato (4 → 6, Indietro da 6 → 4) quando N = 0.
   SEND/POSTAL non cambiano: lì almeno un allegato resta obbligatorio al Passo 3.
4. Passo 4: pulsanti "Elenco Allegati"/"Link: …" solo con N > 0 (righe vuote non contano).
5. Vista Template invariata.
6. Test unitari wizard + backend (entrambi i fusi), guida operatori, note v1.40.1, publiccode.

## Lasciato al costruttore
Dove mettere la funzione pura (shared-types o duplicata front/back con test di parità);
copy esatta della variante K > N.
