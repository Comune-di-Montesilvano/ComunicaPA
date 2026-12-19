// Annuncio "educato" per gli screen reader, fuori da ogni bottone: il contenuto di un
// <button> è presentazionale e una live region lì dentro non viene letta in modo affidabile.
// Una sola regione nel body, creata al primo uso.
let region: HTMLElement | null = null;

export function announce(text: string): void {
  if (typeof document === 'undefined') return;
  if (!region || !region.isConnected) {
    region = document.createElement('div');
    region.className = 'visually-hidden';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  const r = region;
  // Svuota e riscrive al frame dopo: lo stesso testo ripetuto viene annunciato di nuovo
  r.textContent = '';
  requestAnimationFrame(() => {
    r.textContent = text;
  });
}
