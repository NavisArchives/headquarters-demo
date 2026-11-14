// The phone frame (audit P6; Andy's rule: no page scroll, only the list
// scrolls). For every screen that has opted in (.phone-frame), at an iPhone 13
// and an iPhone SE, and in every segment it offers:
//   - the page does not scroll, and nothing goes sideways;
//   - only a .scroll-region scrolls;
//   - every button is at least 44 px tall, every field at least 16 px;
//   - a segment's count equals what its list shows (no second count source).
// Dev-time only; runs inside `npm run gates`, against the demo.
//   node scripts/phone-frame-check.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_BASE, assertDemoConfigIsLocal, assertDemoServer, offlineFonts } from './gate-target.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.HQ_BASE || DEMO_BASE;

// The screens converted so far; each block of P6 adds its own.
export const FRAMED = ['/missions'];
const SIZES = [{ width: 390, height: 844 }, { width: 375, height: 667 }];

function password() {
  const line = readFileSync(resolve(root, '.dev.vars'), 'utf8').split('\n').find((l) => l.startsWith('HQ_PASSWORD='));
  return line.slice('HQ_PASSWORD='.length).trim().replace(/^["']|["']$/g, '');
}
async function sessionCookie() {
  const res = await fetch(`${BASE}/login`, {
    method: 'POST', body: new URLSearchParams({ password: password() }), redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const value = /hq_session=([^;]+)/.exec(res.headers.get('set-cookie') || '')?.[1];
  if (!value) throw new Error(`login failed (${res.status})`);
  return { name: 'hq_session', value, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' };
}

// Runs in the page: everything the rule asks, for the segment on screen.
const AUDIT = `(() => {
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const name = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
  const problems = [];
  const doc = document.scrollingElement;
  if (doc.scrollHeight > innerHeight + 1) problems.push('the page scrolls: ' + doc.scrollHeight + ' > ' + innerHeight);
  if (doc.scrollWidth > innerWidth + 1) problems.push('sideways: ' + doc.scrollWidth + ' > ' + innerWidth);
  if (!document.querySelector('#main > .phone-frame')) problems.push('no .phone-frame');
  const scrollers = [...document.querySelectorAll('#main *')].filter((e) => visible(e)
    && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
  for (const e of scrollers) if (!e.classList.contains('scroll-region')) problems.push('scrolls but is not the region: ' + name(e));
  if (scrollers.length > 1) problems.push(scrollers.length + ' regions scroll at once');
  const regions = [...document.querySelectorAll('#main .scroll-region')].filter(visible);
  if (regions.length !== 1) problems.push(regions.length + ' visible scroll regions (want 1)');
  for (const b of [...document.querySelectorAll('#main button, #main .btn')].filter(visible)) {
    const h = b.getBoundingClientRect().height;
    if (h < 43.5) problems.push('button under 44 px: ' + name(b) + ' "' + (b.textContent || '').trim().slice(0, 20) + '" ' + Math.round(h));
  }
  for (const f of [...document.querySelectorAll('#main input:not([type=checkbox]):not([type=radio]):not([type=hidden]), #main select, #main textarea')].filter(visible)) {
    if (parseFloat(getComputedStyle(f).fontSize) < 16) problems.push('field under 16 px: ' + name(f));
  }
  return problems;
})()`;

// Missions: each tab's number is the cards its list shows (plus « Show older · n »).
const MISSIONS_COUNTS = `(() => [...document.querySelectorAll('.ms-seg [role=tab]')].map((tab) => {
  const said = Number((tab.textContent.match(/(\\d+)\\s*$/) || [])[1]);
  const list = document.querySelector('.ms-col-' + tab.dataset.seg + ' .ms-list');
  const cards = list ? list.querySelectorAll(':scope > .ms-card:not(.is-editing)').length : NaN;
  const older = list ? Number(((list.querySelector('.ms-older') || {}).textContent || '').match(/(\\d+)\\s*$/)?.[1] || 0) : 0;
  return { seg: tab.dataset.seg, said, shown: cards + older };
}))()`;

const browser = await chromium.launch();
assertDemoConfigIsLocal(root);
const cookie = await sessionCookie();
await assertDemoServer(BASE, cookie.value);
let failed = false;
let checked = 0;

for (const route of FRAMED) {
  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: 'dark', isMobile: true, hasTouch: true });
    await context.addCookies([cookie]);
    await offlineFonts(context);
    const page = await context.newPage();
    await page.goto(BASE + route, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);
    const segments = await page.$$eval('#main [role=tablist] [role=tab]', (tabs) => tabs.map((t, i) => i));
    for (const i of segments.length ? segments : [null]) {
      if (i !== null) {
        await page.locator('#main [role=tablist] [role=tab]').nth(i).click();
        await page.waitForTimeout(250);
      }
      const where = `${route} @${size.width}×${size.height}${i === null ? '' : ` segment ${i + 1}`}`;
      const problems = await page.evaluate(AUDIT);
      if (route === '/missions') {
        for (const c of await page.evaluate(MISSIONS_COUNTS)) {
          if (c.said !== c.shown) problems.push(`segment « ${c.seg} » says ${c.said}, its list shows ${c.shown}`);
        }
      }
      checked += 1;
      if (problems.length) {
        failed = true;
        console.log(`\n== ${where}`);
        for (const p of [...new Set(problems)]) console.log(`   ${p}`);
      }
    }
    await context.close();
  }
}

await browser.close();
if (failed) {
  console.log('\nphone-frame: FAILED');
  process.exit(1);
}
console.log(`phone-frame: clean (${FRAMED.join(', ')}; ${checked} screen/segment/size checks)`);
