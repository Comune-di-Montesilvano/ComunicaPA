import { expect, test as base } from '@playwright/test';
import { ADMIN_URL, CITIZEN_URL } from './env';

const OWN_HOSTS = new Set([ADMIN_URL, CITIZEN_URL].map((u) => new URL(u).host));

/**
 * `test` di tutta la suite: ogni test fallisce se una pagina viola la CSP o contatta un host
 * diverso dai due portali. Agisce sul context, quindi copre anche le schede aperte dai test
 * (non quelle di un context creato a mano con `browser.newContext()`).
 */
export const test = base.extend<{ pageGuard: void }>({
  pageGuard: [
    async ({ context }, use) => {
      const cspViolations: string[] = [];
      const thirdPartyRequests: string[] = [];
      context.on('console', (msg) => {
        if (msg.text().includes('Content Security Policy')) cspViolations.push(msg.text());
      });
      context.on('request', (req) => {
        const url = new URL(req.url());
        if (/^https?:$/.test(url.protocol) && !OWN_HOSTS.has(url.host)) thirdPartyRequests.push(req.url());
      });
      await use();
      expect(cspViolations, 'violazioni CSP').toEqual([]);
      expect(thirdPartyRequests, 'richieste a terze parti').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
