import { describe, expect, it } from 'vitest';
import { createBackdropCloser } from '../src/backdrop-close';

const backdrop = {};
const content = {};
const onBackdrop = { target: backdrop, currentTarget: backdrop };
const onContent = { target: content, currentTarget: backdrop };

describe('createBackdropCloser', () => {
  it('chiude con un click sullo sfondo', () => {
    const c = createBackdropCloser();
    c.mouseDown(onBackdrop);
    expect(c.click(onBackdrop)).toBe(true);
  });

  it('non chiude se la selezione parte nella scheda e il tasto è rilasciato sullo sfondo', () => {
    const c = createBackdropCloser();
    c.mouseDown(onContent);
    expect(c.click(onBackdrop)).toBe(false);
  });

  it('non chiude con un click nella scheda', () => {
    const c = createBackdropCloser();
    c.mouseDown(onContent);
    expect(c.click(onContent)).toBe(false);
  });

  it('non chiude se lo sfondo riceve un click senza mousedown (es. tastiera)', () => {
    expect(createBackdropCloser().click(onBackdrop)).toBe(false);
  });

  it('il mousedown vale per un solo click', () => {
    const c = createBackdropCloser();
    c.mouseDown(onBackdrop);
    expect(c.click(onBackdrop)).toBe(true);
    expect(c.click(onBackdrop)).toBe(false);
  });
});
