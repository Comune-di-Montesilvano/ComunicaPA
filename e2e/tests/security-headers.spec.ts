import type { APIRequestContext } from '@playwright/test';
import { ADMIN_URL, CITIZEN_URL } from '../fixtures/env';
import { expect, test } from '../fixtures/test';

const HEADERS = [
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'strict-transport-security',
  'content-security-policy',
];

async function expectHeaders(request: APIRequestContext, url: string): Promise<void> {
  const res = await request.get(url);
  expect(res.status(), url).toBe(200);
  const names = res.headersArray().map((h) => h.name.toLowerCase());
  for (const header of HEADERS) {
    expect(names.filter((n) => n === header), `${header} su ${url}`).toHaveLength(1);
  }
}

for (const [portal, base] of [['admin', ADMIN_URL], ['cittadini', CITIZEN_URL]] as const) {
  test(`portale ${portal}: header di sicurezza su ogni tipo di risposta`, async ({ request }) => {
    const html = await (await request.get(`${base}/`)).text();
    const asset = /\/assets\/[^"]+\.js/.exec(html)?.[0];
    expect(asset).toBeTruthy();
    const paths = ['/', asset!, '/config.js', '/api/version', '/percorso-della-spa'];
    if (portal === 'admin') paths.push('/guida/guida.md', '/theme-init.js');
    for (const path of paths) await expectHeaders(request, `${base}${path}`);
  });

  test(`portale ${portal}: font serviti dal portale`, async ({ page }) => {
    await page.goto(base);
    const loaded = (family: string) =>
      page.evaluate((f) => [...document.fonts].some((x) => x.family.includes(f) && x.status === 'loaded'), family);
    await expect.poll(() => loaded('Titillium Web')).toBe(true);
    if (portal === 'cittadini') await expect.poll(() => loaded('Font Awesome 6 Free')).toBe(true);
  });
}

// Il controllo di fixtures/test.ts deve accorgersi dei problemi: questi due test sono attesi in errore.
test('il controllo segnala uno script inline', async ({ page }) => {
  test.fail();
  await page.goto(CITIZEN_URL);
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.name = "inline"';
    document.head.append(script);
  });
  // La violazione arriva in console in modo asincrono.
  await page.waitForTimeout(500);
});

test('il controllo segnala una richiesta a terzi', async ({ page }) => {
  test.fail();
  await page.goto(CITIZEN_URL);
  const request = page.waitForRequest('https://esterno.invalid/x.png');
  await page.evaluate(() => {
    new Image().src = 'https://esterno.invalid/x.png';
  });
  await request;
});
