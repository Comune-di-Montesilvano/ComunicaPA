// Tema chiaro/scuro applicato prima del primo paint (niente lampo chiaro in tema
// scuro). Caricato in modo sincrono da index.html prima del bundle; file esterno e
// non inline, per restare compatibile con una futura CSP. ES5 apposta.
// Stessa logica di readThemeMode/resolveTheme in src/lib/theme.ts, duplicata a mano:
// se cambi l'una cambia l'altra (test: tests/theme.spec.ts).
(function () {
  var theme = 'light';
  try {
    var mode = 'auto';
    try {
      var saved = localStorage.getItem('comunicapa:theme');
      if (saved === 'auto' || saved === 'light' || saved === 'dark') mode = saved;
    } catch (e) { /* storage bloccato: Automatico */ }
    if (mode === 'auto') {
      try {
        theme = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
      } catch (e) { /* niente matchMedia: chiaro */ }
    } else {
      theme = mode;
    }
  } catch (e) { /* in ogni caso: chiaro */ }
  try {
    var root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
  } catch (e) { /* il bundle lo riapplica */ }
})();
