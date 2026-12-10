import { provinciaDaCodiceCatastale } from './belfiore-provincia.js';

describe('provinciaDaCodiceCatastale', () => {
  it.each([
    ['F646', 'PE'],
    ['C316', 'TE'],
    ['C298', 'CH'],
    [' g482 ', 'PE'],
  ])('%s → %s', (codice, sigla) => {
    expect(provinciaDaCodiceCatastale(codice)).toBe(sigla);
  });

  it.each(['', 'Z999', 'XXXX', 'F64'])('codice assente o sconosciuto "%s" → stringa vuota', (codice) => {
    expect(provinciaDaCodiceCatastale(codice)).toBe('');
  });
});
