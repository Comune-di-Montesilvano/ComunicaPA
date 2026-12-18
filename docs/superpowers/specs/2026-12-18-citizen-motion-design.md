# Portale cittadini — animazioni e micro-interazioni (design)

Data: 2026-12-18 · Stato: approvato

## Intento

Modernizzare la UI di ComunicaPA in generale. Si parte dal portale cittadini
(`apps/frontend-citizen`, app piccola: login, elenco webmail + dettaglio,
profilo) applicando 10 regole di micro-interazione (pulse di conferma, shared
layout, crossfade icone, masked reveal, frequenza d'uso, Fitts, Doherty...).
L'admin e il dark mode verranno dopo, in lavori separati.

## Obiettivi / non-obiettivi

- Obiettivi: animazioni coerenti e sobrie, feedback immediato, nessuna
  regressione funzionale, rispetto di `prefers-reduced-motion` (WCAG 2.3.3).
- Non-obiettivi: dark mode (escluso esplicitamente per il portale cittadini),
  admin, nuove funzioni (es. "copia IUN"), cambio set icone Font Awesome.
- Anti-obiettivi: animazioni che rallentano azioni frequenti (hover,
  selezione, paginazione); dipendenze nuove; rottura su browser senza View
  Transitions.

## Approcci considerati

- **A. Solo CSS + View Transitions API (scelto).** Zero dipendenze, bundle
  invariato, reduced-motion in un punto, riusabile sull'admin. Niente spring
  physics reale: curve CSS `cubic-bezier` approssimano.
- B. Libreria `motion`: layout/spring/exit più comodi, ma ~35 KB, una
  dipendenza da tenere aggiornata, refactor dei componenti; non sostenibile
  sull'admin da 20k righe.
- C. Ibrido CSS + `motion` solo per lo shared layout: due modi di fare la
  stessa cosa.

## Design

### Base
- Token motion in `src/assets/css/tokens.css`: durate (`--motion-fast` 120ms,
  `--motion-base` 220ms, `--motion-enter` 320ms) e curve (`--ease-out`,
  `--ease-spring` con lieve overshoot).
- Blocco unico `@media (prefers-reduced-motion: reduce)` che azzera
  animazioni/transizioni e le view transition.
- Helper `withViewTransition(update)` in `src/lib/`: usa
  `document.startViewTransition` + `flushSync` se disponibile e motion non
  ridotto, altrimenti esegue `update()` subito.

### Regole → portale
| # | Applicazione |
|---|---|
| 1 Pulse | Bottone Scarica → stato "✓ Scaricato" con check SVG disegnato (stroke-dashoffset) + pulse scala; torna normale dopo 2s |
| 2 Shared layout | Selezione comunicazione: `view-transition-name` sull'oggetto della riga selezionata e sul titolo del dettaglio → morph. Mobile: dettaglio entra slide laterale |
| 3 Crossfade | Icone download→check, chevron menu utente, icona filtri: crossfade con blur + scale |
| 4 Rubber band | Rimbalzo elastico JS (rotella e touch) su elenco e dettaglio: formula rubber band, ritorno a molla; rimbalzo nativo spento (`overscroll-behavior: none`) per un effetto uguale ovunque. *Rivisto su richiesta dell'utente (era: solo nativo).* |
| 5 Masked reveal | Card login, contenuto dettaglio, righe elenco (stagger solo al primo caricamento) con `clip-path` |
| 6 Stage focus | Nessun modale: menu utente e pannello filtri si espandono dall'angolo del bottone (clip-path) con voci scaglionate |
| 7 Frequenza | Hover/selezione istantanei o ≤120ms, nessuno stagger su cambio pagina/filtro. Cambio pagina e cambio scheda (Notifiche ↔ Profilo) scorrono in direzione (320ms), con indicatore della scheda che scivola. *Rivisto su richiesta dell'utente (era: paginazione istantanea).* |
| 8 Fitts | Mobile: bottone grande "← Torna all'elenco"; target touch ≥44px |
| 9 Hick | Non applicabile |
| 10 Doherty | Download: contatore aggiornato ottimisticamente in stato locale, niente refetch dell'intero elenco; skeleton shimmer al posto dello spinner nel caricamento elenco |

## Verifica
- Unit test (vitest, ambiente node) per `withViewTransition` (fallback,
  reduced-motion) e per l'aggiornamento ottimistico del contatore.
- Playwright manuale: desktop e mobile, con `reducedMotion: 'reduce'`.
- Type-check e suite frontend-citizen verdi, entrambi i fusi.
- Rilascio patch.

## Lasciato al builder
Curve e durate esatte, ordine dei file, nomi delle classi CSS.
