// Overlap audit — the owner's rule is "none of the pages can have overlapping
// designs." This walks every route at desktop and phone widths and reports
// any pair of visible elements (cards/panels/sections/rx-* blocks/tables,
// plus every button/link) that geometrically intersect without one being an
// ancestor of the other. Dev-time only; never imported by the Worker.
//   node scripts/overlap-check.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.HQ_BASE || 'http://localhost:8787';

function password() {
  const line = readFileSync(resolve(root, '.dev.vars'), 'utf8')
    .split('\n').find((l) => l.startsWith('HQ_PASSWORD='));
  return line.slice('HQ_PASSWORD='.length).trim().replace(/^["']|["']$/g, '');
}

async function sessionCookie() {
  const body = new URLSearchParams({ password: password() });
  const res = await fetch(`${BASE}/login`, {
    method: 'POST', body, redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const raw = res.headers.get('set-cookie') || '';
  const value = /hq_session=([^;]+)/.exec(raw)?.[1];
  if (!value) throw new Error(`login failed (${res.status})`);
  return { name: 'hq_session', value, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' };
}

const ROUTES = [
  '/', '/projects', '/p/andyssarchives', '/p/marc-aubin',
  '/missions', '/leads', '/finance', '/finance/1', '/admin',
];
const WIDTHS = [1280, 390];

// Runs in the page. Collects boxes for the target selector set, then reports
// every intersecting pair where neither box's element is an ancestor of the
// other's (a card containing a button is expected to "contain" it, not
// overlap it — only siblings/cousins actually overlapping are a bug).
const AUDIT = `(() => {
  const sel = (n) => n.tagName.toLowerCase()
    + (n.id ? '#' + n.id : '')
    + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\\s+/).join('.') : '');

  const matches = (n) => {
    if (n.matches('.card, .panel, .section, table, button, a')) return true;
    if (typeof n.className === 'string' && /(^|\\s)rx-[\\w-]+/.test(n.className)) return true;
    return false;
  };

  // A popover/dropdown/dialog (position: absolute|fixed, or an ancestor that
  // is) is meant to float over whatever sits beneath it — that is what makes
  // it a popover. Flagging that as a layout bug would just make every open
  // filter menu or modal "overlap" the page behind it, which is not the
  // owner's complaint (two things in normal flow landing on top of each
  // other). Skip any node inside such a floating container.
  const floats = (n) => {
    for (let cur = n; cur && cur !== document.body; cur = cur.parentElement) {
      const p = getComputedStyle(cur).position;
      if (p === 'absolute' || p === 'fixed') return true;
    }
    return false;
  };

  const nodes = [...document.querySelectorAll('body *')].filter((n) => {
    if (!matches(n)) return false;
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (floats(n)) return false;
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  const boxes = nodes.map((n) => ({ n, sel: sel(n), r: n.getBoundingClientRect() }));
  const findings = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j];
      if (a.n.contains(b.n) || b.n.contains(a.n)) continue;
      const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (ix > 1 && iy > 1) {
        findings.push({
          a: a.sel, b: b.sel,
          aBox: { x: Math.round(a.r.left), y: Math.round(a.r.top), w: Math.round(a.r.width), h: Math.round(a.r.height) },
          bBox: { x: Math.round(b.r.left), y: Math.round(b.r.top), w: Math.round(b.r.width), h: Math.round(b.r.height) },
        });
      }
    }
  }

  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    findings,
  };
})()`;

const browser = await chromium.launch();
const cookie = await sessionCookie();
let failed = false;

for (const route of ROUTES) {
  for (const w of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width: w, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      isMobile: w <= 480,
      hasTouch: w <= 480,
    });
    await context.addCookies([cookie]);
    const page = await context.newPage();
    await page.goto(BASE + route, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);

    const result = await page.evaluate(AUDIT);

    if (result.scrollWidth > result.innerWidth + 1) {
      failed = true;
      console.log(`\n== ${route} @${w}  horizontal overflow: scrollWidth=${result.scrollWidth} > innerWidth=${result.innerWidth}`);
    }

    if (result.findings.length) {
      failed = true;
      console.log(`\n== ${route} @${w}  ${result.findings.length} overlap(s)`);
      for (const f of result.findings) {
        console.log(`   ${f.a}  <->  ${f.b}`);
        console.log(`     a: ${JSON.stringify(f.aBox)}`);
        console.log(`     b: ${JSON.stringify(f.bBox)}`);
      }
    }

    await context.close();
  }
}

await browser.close();

if (failed) {
  console.log('\noverlap-check: FAILED');
  process.exit(1);
} else {
  console.log('\noverlap-check: clean across every route/width');
}
