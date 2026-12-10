import { failureReasonKey, UNKNOWN_FAILURE_REASON } from './failure-reason.util.js';

const sendError = (traceId: string, timestamp: string) =>
  `SEND API error: HTTP 400 — {"type":"GENERIC_ERROR","status":400,"title":"Handled error","detail":"See logs for details in PN-DELIVERY","traceId":"${traceId}","timestamp":"${timestamp}","errors":[{"code":"PN_GENERIC_INVALIDPARAMETER","detail":"PagoPA applyCostFlg must not be valorized for any payment"}]}`;

describe('failureReasonKey', () => {
  it('errori SEND uguali con traceId e timestamp diversi → stesso motivo', () => {
    const a = failureReasonKey(sendError('Self=1-aaa;Root=1-bbb', '2026-12-10T13:52:01.689993784Z'));
    const b = failureReasonKey(sendError('Self=1-ccc;Root=1-ddd', '2026-12-10T13:46:01.610186523Z'));
    expect(a).toBe(b);
    expect(a).toBe('SEND API error: HTTP 400 — PN_GENERIC_INVALIDPARAMETER: PagoPA applyCostFlg must not be valorized for any payment');
  });

  it('errori SEND con dettaglio diverso → motivi diversi', () => {
    const other = sendError('x', '2026-12-10T13:52:01Z').replace('PagoPA applyCostFlg must not be valorized for any payment', 'PhysicalAddress cannot be null');
    expect(failureReasonKey(other)).not.toBe(failureReasonKey(sendError('x', '2026-12-10T13:52:01Z')));
  });

  it('messaggio senza JSON: tolti UUID e date, resto invariato', () => {
    expect(failureReasonKey('Timeout su 3fa85f64-5717-4562-b3fc-2c963f66afa6 alle 2026-12-10T13:52:01Z'))
      .toBe('Timeout su … alle …');
    expect(failureReasonKey('Casella PEC piena')).toBe('Casella PEC piena');
  });

  it('JSON senza errors[]: tolti traceId e timestamp', () => {
    const a = failureReasonKey('HTTP 500 — {"title":"Errore","traceId":"t1","timestamp":"2026-12-10T13:00:00Z"}');
    const b = failureReasonKey('HTTP 500 — {"title":"Errore","traceId":"t2","timestamp":"2026-12-10T14:00:00Z"}');
    expect(a).toBe(b);
  });

  it('vuoto o null → Errore sconosciuto', () => {
    expect(failureReasonKey(null)).toBe(UNKNOWN_FAILURE_REASON);
    expect(failureReasonKey('   ')).toBe(UNKNOWN_FAILURE_REASON);
  });
});
