// An unavailable speaker's "Not Available" state keeps theme text colours and is not faded with
// opacity, on the Speakers / Zones row and on the matching header pill (4 Dec 2026: "The offline
// speaker's row is so faint you'd struggle to read 'Not Available' from across the room. The font
// needs to follow the theme."). The name follows the same in-group / out-of-group colour as any
// other speaker name (it is never brighter than its neighbours). "Not Available" uses the theme
// secondary text colour (as an entities-row secondary line does). Icons and disabled speaker
// controls use the theme disabled text colour, like HA's ha-control-button when disabled. Other
// rows and pills are unchanged.
// Default card setup, mock only. 1024x600; Chromium and WebKit.
// Usage: node test/offline-speaker-row.e2e.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = (x) => JSON.stringify(x);
const VP = { width: 1024, height: 600 };
const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
let webkit = null;
if (existsSync(`${PW_DIR}/node_modules/playwright`)) ({ webkit } = createRequire(`${PW_DIR}/`)('playwright'));

async function chromium() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return { name: 'Chromium', close: () => b.close(), async page(q) {
    const p = await b.newPage(); await hermetic(p);
    await p.setViewport({ ...VP, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(BASE + q); return p;
  } };
}
async function wk() {
  const b = await webkit.launch();
  return { name: 'WebKit', close: () => b.close(), async page(q) {
    const ctx = await b.newContext({ viewport: VP, hasTouch: true });
    const p = await ctx.newPage();
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(BASE + q); p.close = () => ctx.close(); return p;
  } };
}

const ev = (p, s, ...a) => p.evaluate(s, ...a);
async function wait(p, s, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(60); } return false; }

const Q = '?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&spk=dyn&ma=dynout';
const same = (a, b) => a === b;
const opaque = (op) => Number(op) === 1;


async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  const p = await eng.page(Q);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0 && __card.speakers?.loaded`, 8000);
  await ev(p, () => window.__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')?.click());
  await wait(p, `__card.shadowRoot.querySelector('jb-speakers')?.open === true`, 5000);
  await wait(p, `(__card.shadowRoot.querySelector('jb-speakers')?.shadowRoot?.querySelectorAll('.vr.room').length ?? 0) >= 3`, 8000);
  await ev(p, () => window.__live.push('wiim_mock_kitchen', { available: false }));
  const ready = await wait(p, `!!__card.shadowRoot.querySelector('jb-speakers')?.shadowRoot?.querySelector('.vr.room[data-room="media_player.kitchen"].off')`, 6000);
  await sleep(200);
  const st = await ev(p, () => {
    const host = window.__card?.shadowRoot?.querySelector('jb-speakers');
    const root = host?.shadowRoot;
    if (!host || !root) return null;
    const tok = (name) => {
      const s = document.createElement('span');
      s.style.color = `var(${name})`;
      root.appendChild(s);
      const c = getComputedStyle(s).color;
      s.remove();
      return c;
    };
    const fg = tok('--_fg'), muted = tok('--_muted'), disabled = tok('--_disabled'), active = tok('--_active');
    const rows = [...root.querySelectorAll('.vr.room')].map((r) => {
      const name = r.querySelector('.vn b');
      const where = r.querySelector('.vn small, .vn .where');
      const mute = r.querySelector('.vm');
      const vol = r.querySelector('.vv');
      const slider = r.querySelector('jb-slider');
      return {
        entity: r.dataset.room,
        name: name?.textContent.trim() ?? '',
        where: where?.textContent.trim() ?? '',
        off: r.classList.contains('off'),
        inn: r.classList.contains('in'),
        opacity: getComputedStyle(r).opacity,
        nameColor: name ? getComputedStyle(name).color : null,
        whereColor: where ? getComputedStyle(where).color : null,
        muteColor: mute ? getComputedStyle(mute).color : null,
        muteDisabled: !!mute?.disabled,
        volColor: vol ? getComputedStyle(vol).color : null,
        sliderDisabled: !!slider?.disabled,
      };
    });
    return { fg, muted, disabled, active, rows };
  });
  check(T('K0 Kitchen is the unavailable Speakers row and reads "Not Available"'),
    ready && !!st && st.rows.some((r) => r.entity === 'media_player.kitchen' && r.off && r.name === 'Kitchen' && r.where === 'Not Available'), J(st));
  const kit = st?.rows.find((r) => r.entity === 'media_player.kitchen');
  const others = (st?.rows ?? []).filter((r) => r.entity !== 'media_player.kitchen');
  check(T('K1 the Kitchen row is not faded: its opacity stays 1'),
    !!kit && opaque(kit.opacity), J(kit));
  const nameTok = kit?.inn ? st.active : st.muted;
  const nameNeighbours = others.filter((r) => r.inn === kit?.inn);
  check(T("K2 the unavailable speaker's name follows the same in-group or out-of-group colour as the other names"),
    !!kit && same(kit.nameColor, nameTok) && nameNeighbours.length > 0 && nameNeighbours.every((r) => same(r.nameColor, kit.nameColor)),
    J({ nameColor: kit?.nameColor, expected: nameTok, inn: kit?.inn, neighbours: nameNeighbours.map((r) => ({ name: r.name, inn: r.inn, nameColor: r.nameColor })) }));
  check(T('K3 "Not Available" uses the theme secondary text colour'),
    !!kit && same(kit.whereColor, st.muted), J({ whereColor: kit?.whereColor, muted: st?.muted }));
  check(T('K4 the Kitchen mute control uses the theme disabled text colour and stays disabled'),
    !!kit && kit.muteDisabled && same(kit.muteColor, st.disabled), J({ muteColor: kit?.muteColor, disabled: st?.disabled, muteDisabled: kit?.muteDisabled }));
  check(T('K5 the Kitchen volume figure uses the theme disabled text colour, and its slider stays disabled'),
    !!kit && kit.sliderDisabled && same(kit.volColor, st.disabled), J({ volColor: kit?.volColor, disabled: st?.disabled, sliderDisabled: kit?.sliderDisabled }));
  check(T('K6 every other speaker row stays fully opaque and is not marked unavailable'),
    others.length > 0 && others.every((r) => !r.off && opaque(r.opacity) && r.where !== 'Not Available'), J(others.map((r) => ({ entity: r.entity, name: r.name, where: r.where, off: r.off, opacity: r.opacity }))));
  await p.close();

  // Header pill for the same Not Available state (Outdoor is a default Play-on target)
  const p2 = await eng.page(Q);
  await wait(p2, 'window.__ready === true', 8000);
  await wait(p2, `__card.allowedTargets?.length > 0 && __card.speakers?.loaded`, 8000);
  await ev(p2, () => window.__live.push('syncgroup_mock_outdoor', { available: false }));
  const pillReady = await wait(p2, `!!__card.shadowRoot.querySelector('.pill.na')`, 6000);
  await sleep(200);
  const pill = await ev(p2, () => {
    const root = window.__card?.shadowRoot;
    if (!root) return null;
    const tok = (name) => {
      const s = document.createElement('span');
      s.style.color = `var(${name})`;
      (root.querySelector('.app') ?? root).appendChild(s);
      const c = getComputedStyle(s).color;
      s.remove();
      return c;
    };
    const fg = tok('--_fg'), muted = tok('--_muted'), disabled = tok('--_disabled');
    const pills = [...root.querySelectorAll('.pills .pill[data-target], .pills .pill[data-na]')].map((b) => {
      const name = b.querySelector('.pn');
      const where = b.querySelector('b');
      const ic = b.querySelector('.i');
      return {
        text: b.textContent.replace(/\s+/g, ' ').trim(),
        name: name?.textContent.trim() ?? '',
        where: where?.textContent.trim() ?? '',
        na: b.classList.contains('na'),
        sel: b.classList.contains('sel'),
        entity: b.getAttribute('data-na') ?? '',
        opacity: getComputedStyle(b).opacity,
        filter: getComputedStyle(b).filter,
        nameColor: name ? getComputedStyle(name).color : null,
        whereColor: where ? getComputedStyle(where).color : null,
        iconColor: ic ? getComputedStyle(ic).color : null,
        disabled: !!b.disabled,
      };
    });
    return { fg, muted, disabled, pills };
  });
  const na = pill?.pills.find((x) => x.na);
  const otherPills = (pill?.pills ?? []).filter((x) => !x.na);
  check(T('P0 Outdoor keeps a header pill that reads "Not Available" and stays disabled'),
    pillReady && !!na && na.name === 'Outdoor' && /Not Available/.test(na.where || na.text) && na.disabled && na.entity === 'media_player.outdoor', J(pill));
  check(T('P1 the Not Available pill is not faded: its opacity stays 1 and it is not grey-scaled'),
    !!na && opaque(na.opacity) && !/grayscale/i.test(na.filter) && (na.filter === 'none' || na.filter === ''), J(na));
  const unselected = otherPills.filter((x) => !x.sel);
  check(T("P2 the unavailable pill's name uses the same colour as the other unselected pills"),
    !!na && same(na.nameColor, pill.fg) && unselected.length > 0 && unselected.every((x) => same(x.nameColor, na.nameColor)),
    J({ nameColor: na?.nameColor, fg: pill?.fg, unselected: unselected.map((x) => ({ name: x.name, sel: x.sel, nameColor: x.nameColor })) }));
  check(T('P3 "Not Available" on the pill uses the theme secondary text colour'),
    !!na && same(na.whereColor, pill.muted), J({ whereColor: na?.whereColor, muted: pill?.muted }));
  check(T('P4 the pill icon uses the theme disabled text colour'),
    !!na && same(na.iconColor, pill.disabled), J({ iconColor: na?.iconColor, disabled: pill?.disabled }));
  check(T('P5 every other header pill stays fully opaque and is not marked Not Available'),
    otherPills.length > 0 && otherPills.every((x) => !x.na && opaque(x.opacity) && !/Not Available/.test(x.text)), J(otherPills.map((x) => ({ text: x.text, na: x.na, opacity: x.opacity }))));
  await p2.close();
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
