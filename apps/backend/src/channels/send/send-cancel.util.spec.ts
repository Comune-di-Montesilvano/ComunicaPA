import { SEND_CANCEL_ANALOG_MESSAGE, SEND_CANCEL_DIGITAL_MESSAGE, SEND_CANCEL_VIEWED_MESSAGE, sendCancelBlockReason } from './send-cancel.util.js';

describe('sendCancelBlockReason', () => {
  it('PEC consegnata o notifica perfezionata → bloccato', () => {
    expect(sendCancelBlockReason(['SEND_DIGITAL_DOMICILE', 'SEND_DIGITAL_FEEDBACK', 'DIGITAL_SUCCESS_WORKFLOW'])).toBe(SEND_CANCEL_DIGITAL_MESSAGE);
    expect(sendCancelBlockReason(['REFINEMENT'])).toBe(SEND_CANCEL_DIGITAL_MESSAGE);
    expect(sendCancelBlockReason([], 'EFFECTIVE_DATE')).toBe(SEND_CANCEL_DIGITAL_MESSAGE);
  });

  it('appena accettata o solo tentativo digitale/IO senza accesso → consentito', () => {
    expect(sendCancelBlockReason([])).toBeNull();
    expect(sendCancelBlockReason(['REQUEST_ACCEPTED', 'AAR_GENERATION', 'SEND_COURTESY_MESSAGE', 'SEND_DIGITAL_DOMICILE', 'PREPARE_ANALOG_DOMICILE'], 'DELIVERING')).toBeNull();
  });

  it('accesso alla notifica (IO, web, RADD) → bloccato', () => {
    expect(sendCancelBlockReason(['REQUEST_ACCEPTED', 'NOTIFICATION_VIEWED'])).toBe(SEND_CANCEL_VIEWED_MESSAGE);
    expect(sendCancelBlockReason([], 'VIEWED')).toBe(SEND_CANCEL_VIEWED_MESSAGE);
  });

  it('raccomandata partita (AR o semplice dopo fallimento digitale) → bloccato', () => {
    expect(sendCancelBlockReason(['PREPARE_ANALOG_DOMICILE', 'SEND_ANALOG_DOMICILE'])).toBe(SEND_CANCEL_ANALOG_MESSAGE);
    expect(sendCancelBlockReason(['SEND_SIMPLE_REGISTERED_LETTER'])).toBe(SEND_CANCEL_ANALOG_MESSAGE);
    expect(sendCancelBlockReason([null, undefined, 'SEND_ANALOG_PROGRESS'])).toBe(SEND_CANCEL_ANALOG_MESSAGE);
  });
});
