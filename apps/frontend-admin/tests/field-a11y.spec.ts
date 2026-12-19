import { describe, it, expect } from 'vitest';
import { fieldA11y, invalidClass } from '../src/components/ui/use-field-errors';

describe('fieldA11y: classe e attributi ARIA di un campo con errore', () => {
  it('senza messaggio: solo la classe base, niente aria-invalid né aria-describedby', () => {
    expect(fieldA11y('form-control', 'mail-name-err')).toEqual({
      className: 'form-control',
      'aria-invalid': undefined,
      'aria-describedby': undefined,
    });
    expect(fieldA11y('form-control', 'mail-name-err', '')).toEqual({
      className: 'form-control',
      'aria-invalid': undefined,
      'aria-describedby': undefined,
    });
  });

  it('con messaggio mostrato: is-invalid, aria-invalid e collegamento al messaggio', () => {
    expect(fieldA11y('form-control form-control-sm', 'mail-name-err', 'Obbligatorio')).toEqual({
      className: 'form-control form-control-sm is-invalid',
      'aria-invalid': true,
      'aria-describedby': 'mail-name-err',
    });
  });

  it('classe coerente con invalidClass', () => {
    expect(fieldA11y('form-select', 'x', 'Errore').className).toBe(invalidClass('form-select', 'Errore'));
  });
});
