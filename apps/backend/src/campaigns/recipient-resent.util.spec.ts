import { describe, expect, it } from 'vitest';
import { RESENT_EXISTS_SQL } from './recipient-resent.util.js';

describe('RESENT_EXISTS_SQL', () => {
  it('ripete il predicato dell\'indice parziale idx_recipients_rif_reinvio (senza, Postgres non lo usa)', () => {
    expect(RESENT_EXISTS_SQL).toContain("rr.extra_data ? 'rif_reinvio'");
  });
});
