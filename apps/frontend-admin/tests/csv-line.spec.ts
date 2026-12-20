import { describe, expect, it } from 'vitest';
import { detectCsvDelimiter, parseCsvLine } from '../src/csv-line';

describe('detectCsvDelimiter', () => {
  it('";" quando l\'intestazione usa il punto e virgola', () => {
    expect(detectCsvDelimiter('codice_fiscale;nominativo;importo')).toBe(';');
  });

  it('"," quando l\'intestazione usa la virgola', () => {
    expect(detectCsvDelimiter('codice_fiscale,nominativo,importo')).toBe(',');
  });

  it('ignora i separatori tra virgolette', () => {
    expect(detectCsvDelimiter('"a,b,c";"d"')).toBe(';');
  });

  it('una sola colonna → ","', () => {
    expect(detectCsvDelimiter('codice_fiscale')).toBe(',');
  });

  it('ignora il BOM iniziale', () => {
    expect(detectCsvDelimiter('\uFEFFcf;nome')).toBe(';');
  });
});

describe('parseCsvLine', () => {
  it('Excel italiano: importo con virgola non quotato resta in una colonna', () => {
    expect(parseCsvLine('RSSMRA80A01H501U;ROSSI MARIO;187,72', ';'))
      .toEqual(['RSSMRA80A01H501U', 'ROSSI MARIO', '187,72']);
  });

  it('CSV con virgola: il punto e virgola non quotato non separa', () => {
    expect(parseCsvLine('RSSMRA80A01H501U,ROSSI; MARIO,10', ','))
      .toEqual(['RSSMRA80A01H501U', 'ROSSI; MARIO', '10']);
  });

  it('campo tra virgolette con separatore dentro', () => {
    expect(parseCsvLine('"ACME SRL, SEDE";10', ';')).toEqual(['ACME SRL, SEDE', '10']);
  });

  it('"" dentro le virgolette diventa una virgoletta', () => {
    expect(parseCsvLine('"Via ""Roma"" 1";x', ';')).toEqual(['Via "Roma" 1', 'x']);
  });

  it('campi vuoti e spazi', () => {
    expect(parseCsvLine(' a ;;  c ', ';')).toEqual(['a', '', 'c']);
  });

  it('virgoletta interna a un campo non quotato resta', () => {
    expect(parseCsvLine('5" pollici;x', ';')).toEqual(['5" pollici', 'x']);
  });

  it('BOM in testa alla riga tolto', () => {
    expect(parseCsvLine('\uFEFFcf;nome', ';')).toEqual(['cf', 'nome']);
  });
});
