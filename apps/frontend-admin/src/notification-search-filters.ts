/**
 * Filtri della Ricerca Notifiche che si escludono a vicenda: le tendine
 * mostrano solo i valori presenti con gli altri filtri attivi (conteggi da
 * GET /admin/notifications-search/filter-options), e i filtri legati a un
 * canale spariscono e si azzerano quando si sceglie un altro canale.
 */

export type SearchFacetOption = { value: string; count: number };

export type SearchFacets = {
  channels: SearchFacetOption[];
  statuses: SearchFacetOption[];
  sendStatuses: SearchFacetOption[];
  taxonomies: SearchFacetOption[];
};

export type ChannelScopedFilters = {
  taxonomyCode: string;
  sendStatus: string;
  posteVerification: string;
};

/** Tassonomia e Stato SEND hanno senso con canale "Tutti" o SEND. */
export function channelAllowsSend(channel: string): boolean {
  return !channel || channel === 'SEND';
}

/** La verifica Poste riguarda le raccomandate della Postalizzazione. */
export function channelAllowsPoste(channel: string): boolean {
  return !channel || channel === 'POSTAL';
}

/** Filtri da azzerare al cambio di canale: solo quelli che il nuovo canale non ammette. */
export function scopedFiltersForChannel(channel: string, current: ChannelScopedFilters): ChannelScopedFilters {
  return {
    taxonomyCode: channelAllowsSend(channel) ? current.taxonomyCode : '',
    sendStatus: channelAllowsSend(channel) ? current.sendStatus : '',
    posteVerification: channelAllowsPoste(channel) ? current.posteVerification : '',
  };
}

/**
 * Opzioni di una tendina: i valori presenti, più quello scelto anche se ora
 * ha 0 risultati (altrimenti la select mostrerebbe un valore che non esiste
 * e non si capirebbe perché la ricerca è vuota).
 */
export function facetOptions(options: SearchFacetOption[] | undefined, selected: string): SearchFacetOption[] {
  const list = (options ?? []).filter((o) => o.value);
  if (selected && !list.some((o) => o.value === selected)) return [...list, { value: selected, count: 0 }];
  return list;
}

/** "Etichetta (n)" per le option delle tendine. */
export function facetLabel(label: string, count: number): string {
  return `${label} (${count.toLocaleString('it-IT')})`;
}
