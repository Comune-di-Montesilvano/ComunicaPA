// Messaggio d'errore sotto un campo (Bootstrap invalid-feedback). d-block: il
// messaggio compare anche quando il campo non è il fratello diretto (es. SearchableSelect).
// `id`: lo stesso passato a fieldA11y, per l'aria-describedby del campo.

export function FieldFeedback({ id, text }: { id?: string; text?: string }) {
  return text ? <div id={id} className="invalid-feedback d-block">{text}</div> : null;
}
