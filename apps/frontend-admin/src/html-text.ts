// Testo visibile di un frammento HTML dell'editor (conteggi, markdown App IO).
// Non è un sanificatore per HTML da renderizzare: toglie i tag ripetendo la
// sostituzione finché il testo non cambia più, così un tag annidato
// ("<scr<script>ipt>") non si ricompone dopo il primo passaggio.
export function stripHtmlTags(html: string): string {
  let text = html;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return text;
}
