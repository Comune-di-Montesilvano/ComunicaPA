import { describe, expect, it } from 'vitest';
import { stripHtmlTags } from '../src/html-text';
import { isWizBodyEmpty, wizPlainTextLength } from '../src/wizard-rules';

describe('stripHtmlTags', () => {
  it('toglie i tag lasciando il testo', () => {
    expect(stripHtmlTags('<p>Gentile <strong>ROSSI MARIO</strong></p>')).toBe('Gentile ROSSI MARIO');
  });

  it('non lascia tag ricomposti da tag annidati', () => {
    expect(stripHtmlTags('<scr<script>ipt>alert(1)</script>')).not.toMatch(/<script/i);
    expect(stripHtmlTags('<<script>script>alert(1)')).not.toMatch(/<script/i);
  });

  it('lascia invariato il testo senza tag', () => {
    expect(stripHtmlTags('importo 10 > 5')).toBe('importo 10 > 5');
  });
});

describe('testo visibile del corpo', () => {
  it('corpo vuoto di Tiptap è vuoto', () => {
    expect(isWizBodyEmpty('<p></p>')).toBe(true);
    expect(isWizBodyEmpty('<p>&nbsp;</p>')).toBe(true);
  });

  it('lunghezza conta solo il testo visibile', () => {
    expect(wizPlainTextLength('<p>ttr</p>')).toBe(3);
  });
});
