import { cleanFullName } from './full-name.util.js';

describe('cleanFullName', () => {
  it('escape letterali e a capo reali diventano uno spazio', () => {
    expect(cleanFullName('EREDI DI\\nROSSI MARIO')).toBe('EREDI DI ROSSI MARIO');
    expect(cleanFullName('EREDI DI \\r\\n ROSSI\tMARIO')).toBe('EREDI DI ROSSI MARIO');
    expect(cleanFullName('ACME SRL\r\nIN LIQUIDAZIONE')).toBe('ACME SRL IN LIQUIDAZIONE');
  });

  it('null/undefined/vuoto → stringa vuota; nome normale invariato', () => {
    expect(cleanFullName(null)).toBe('');
    expect(cleanFullName(undefined)).toBe('');
    expect(cleanFullName('  ')).toBe('');
    expect(cleanFullName("D'ANGELO DAVIDE")).toBe("D'ANGELO DAVIDE");
  });
});
