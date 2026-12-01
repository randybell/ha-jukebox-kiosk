// Speakers / Zones: the name of a row in the selected group, or synced with the selected speaker, uses the same
// active color as the icon and the header pill (Randy, 1 Dec 2026: Option 1). A row not in the group stays as it is
// (muted name, muted icon). Mock only. 1024x600; Chromium and WebKit.
// Usage: node test/speakers-name-color.e2e.mjs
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
async function wait(p, s, ms = 5000, ...a) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await ev(p, s, ...a).catch(() => false)) return true; await sleep(60); }
  return false;
}

async function setup(p) {
  await ev(p, () => {
    const SP = window.__ma.SP, G = window.__ma.G;
    window.__ma.addMaRooms([
      { entity: 'media_player.office', name: 'Office' },
      { entity: 'media_player.master_bedroom', name: 'Master Bedroom', solo: { state: 'playing', title: 'Dreams', artist: 'Fleetwood Mac' } },
      { entity: 'media_player.guest_room', name: 'Guest Room', solo: { state: 'playing', title: 'The Chain', artist: 'Fleetwood Mac' } },
    ]);
    const orig = window.__ma.players.bind(window.__ma);
    const show = new Set([SP.master_bedroom, SP.guest_room]);
    window.__ma.players = () => orig().map((pl) => show.has(pl.player_id) ? { ...pl, hide_in_ui: false } : pl);
    G.syncgroup_everywhere.members = [SP.living, SP.kitchen, SP.office];
    G.syncgroup_everywhere.preset = [SP.living, SP.kitchen, SP.office];
    window.__ma.force('syncgroup_everywhere', 'playing');
    window.__ma.force('syncgroup_mock_indoor', 'idle');
    window.__ma.force('syncgroup_mock_outdoor', 'idle');
    window.__ma.sync(SP.master_bedroom, [SP.garage]);
    const rooms = [
      { name: 'Living Room', entity: 'media_player.living_room' },
      { name: 'Kitchen', entity: 'media_player.kitchen' },
      { name: 'Garage', entity: 'media_player.garage' },
      { name: 'Office', entity: 'media_player.office' },
      { name: 'Master Bedroom', entity: 'media_player.master_bedroom' },
      { name: 'Guest Room', entity: 'media_player.guest_room' },
    ];
    window.__card.setConfig({ ...window.__card._base, rooms });
  });
  await wait(p, () => {
    const names = (window.__card.allowedTargets ?? []).map((t) => t.name);
    return names.includes('Everywhere') && names.includes('Master Bedroom') && names.includes('Guest Room');
  }, 8000);
}

async function selectPill(p, name) {
  await ev(p, (n) => {
    const t = window.__card.allowedTargets.find((x) => x.name === n);
    if (t) window.__card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true }));
  }, name);
  await wait(p, (n) => window.__card.allowedTargets.find((t) => t.id === window.__card.selectedTarget)?.name === n, 4000, name);
  await sleep(250);
}

async function openSpeakers(p) {
  await ev(p, () => window.__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')?.click());
  await wait(p, () => window.__card.shadowRoot.querySelector('jb-speakers')?.open === true, 5000);
  await wait(p, () => (window.__card.shadowRoot.querySelector('jb-speakers')?.shadowRoot?.querySelectorAll('.vr.room').length ?? 0) >= 6, 8000);
  await sleep(250);
}

const rows = (p) => ev(p, () => {
  const card = window.__card.shadowRoot;
  const app = card.querySelector('.app');
  const probe = document.createElement('i');
  probe.style.color = 'var(--_active)';
  app.appendChild(probe);
  const active = getComputedStyle(probe).color;
  probe.remove();
  const spk = card.querySelector('jb-speakers').shadowRoot;
  const list = [...spk.querySelectorAll('.vr.room')].map((row) => {
    const name = row.querySelector('.vn b')?.textContent.trim();
    const where = row.querySelector('.vn small')?.textContent.trim() ?? '';
    const icon = row.querySelector('.vm');
    const nb = row.querySelector('.vn b');
    const sm = row.querySelector('.vn small');
    return {
      name, where, in: row.classList.contains('in'),
      icon: icon ? getComputedStyle(icon).color : '',
      nameColor: nb ? getComputedStyle(nb).color : '',
      statusColor: sm ? getComputedStyle(sm).color : '',
    };
  });
  return { active, list, sel: window.__card.allowedTargets.find((t) => t.id === window.__card.selectedTarget)?.name };
});

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  const p = await eng.page('?fresh=1&latency=20&kiosk=1&legacy=0&admin=1');
  await wait(p, () => window.__ready === true, 8000);
  await wait(p, () => window.__card.allowedTargets?.length > 0 && window.__card.speakers?.loaded, 8000);
  await setup(p);
  await selectPill(p, 'Everywhere');
  await openSpeakers(p);

  let info = await rows(p);
  const inEv = info.list.filter((r) => r.in).map((r) => r.name);
  const outEv = info.list.filter((r) => !r.in).map((r) => r.name);
  check(T('E1 Everywhere selected: Living Room, Kitchen and Office are in the group; Garage, Master Bedroom and Guest Room are not'),
    J(inEv) === J(['Living Room', 'Kitchen', 'Office']) && J(outEv) === J(['Garage', 'Master Bedroom', 'Guest Room']), J({ inEv, outEv }));
  const evIn = info.list.filter((r) => r.in);
  const evOut = info.list.filter((r) => !r.in);
  check(T('E2 in-group names use the pill\'s active color, same as the icon'),
    evIn.length === 3 && evIn.every((r) => r.nameColor === info.active && r.icon === info.active), J({ active: info.active, evIn }));
  check(T('E3 a row not in the group stays muted: grey name and grey icon, not the active color'),
    evOut.length === 3 && evOut.every((r) => r.nameColor !== info.active && r.icon !== info.active && r.nameColor === evOut[0].nameColor), J({ evOut }));
  check(T('E4 the line under the name (In / Leads / Playing alone) is not recolored'),
    info.list.every((r) => r.statusColor !== info.active && r.statusColor === info.list[0].statusColor), J(info.list.map((r) => [r.name, r.statusColor])));

  await selectPill(p, 'Master Bedroom');
  info = await rows(p);
  const inMb = info.list.filter((r) => r.in);
  const outMb = info.list.filter((r) => !r.in);
  check(T('M1 Master Bedroom selected: Master Bedroom and Garage (synced) are marked; the others are not'),
    J(inMb.map((r) => r.name).sort()) === J(['Garage', 'Master Bedroom']) && outMb.every((r) => !['Garage', 'Master Bedroom'].includes(r.name)), J({ in: inMb.map((r) => r.name), out: outMb.map((r) => r.name) }));
  check(T('M2 their names use the pill\'s active color, same as the icon'),
    inMb.length === 2 && inMb.every((r) => r.nameColor === info.active && r.icon === info.active), J({ active: info.active, inMb }));
  check(T('M3 a row not in that group (Guest Room, Living Room) stays muted, unchanged'),
    outMb.some((r) => r.name === 'Guest Room') && outMb.every((r) => r.nameColor !== info.active && r.icon !== info.active), J({ outMb }));
  await p.close();
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
