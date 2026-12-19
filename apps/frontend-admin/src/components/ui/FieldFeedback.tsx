// Messaggio d'errore sotto un campo (Bootstrap invalid-feedback). d-block: il
// messaggio compare anche quando il campo non è il fratello diretto (es. SearchableSelect).

export function FieldFeedback({ text }: { text?: string }) {
  return text ? <div className="invalid-feedback d-block">{text}</div> : null;
}
