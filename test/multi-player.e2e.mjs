// More than one player and queue (SOW 30 Nov 2026), back end: the card's player list, the active ones, the selected one,
// and every tab following it. Mock only (ma=many: five players playing or paused at once, each on its own queue).
// 1024x600 only, with touch, mouse and keyboard; Chromium and WebKit (WebKit through Playwright: PW_DIR, default
// /tmp/pw; without it the WebKit run is reported as skipped). Every id is a placeholder; no rule names a player.
// Usage: node test/multi-player.e2e.mjs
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

// ---- engines: Chromium (puppeteer-core, like every other test) and WebKit (Playwright) ----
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

const ev = (p, s) => p.evaluate(s);
async function wait(p, s, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(60); } return false; }
const names = (p, k) => ev(p, `(__card.${k} ?? []).map((t) => t.name)`);
const ALL = ['Everywhere', 'Indoor', 'Outdoor', 'Zone A', 'Zone B', 'Zone C', 'Zone D'];
const DYN = { targets: ['media_player.everywhere', 'media_player.indoor', 'media_player.zone_c'] };

async function open(eng, q = '') {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0&tab=now&ma=many${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0`, 6000);
  return p;
}

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  // ---------------- the card's player list ----------------
  {
    const p = await open(eng);
    const a = await names(p, 'allowedTargets');
    check(T('L1 an empty Groups to play on lists every player Music Assistant shows, groups and single players, by name'), J(a) === J(ALL), J(a));
    const ids = await ev(p, `(__card.allowedTargets ?? []).map((t) => t.id + '>' + t.entity)`);
    check(T('L2 each entry is a Music Assistant player id with the Home Assistant entity it plays through'),
      ids.includes('syncgroup_mock_indoor>media_player.indoor') && ids.includes('mock_solo_zone_a>media_player.zone_a'), J(ids));
    check(T('L3 hidden players (speakers Music Assistant hides) are not listed'), !(await ev(p, `!__card.allowedTargets || __card.allowedTargets.some((t) => /wiim_mock/.test(t.id))`)));
    check(T('L4 names are Music Assistant\'s, not Home Assistant\'s'), a.length > 0 && !a.some((n) => /\(HA\)/.test(n)));
    // live: Music Assistant hides one, turns one off, makes one unavailable, joins one into a group
    await ev(p, `window.__live.push('mock_solo_zone_a', { hide_in_ui: true })`);
    await ev(p, `window.__live.push('mock_solo_zone_b', { enabled: false })`);
    await ev(p, `window.__live.push('mock_solo_zone_c', { available: false })`);
    await ev(p, `window.__live.push('mock_solo_zone_d', { synced_to: 'syncgroup_mock_indoor' })`);
    await ev(p, `window.__live.push('syncgroup_mock_outdoor', { active_group: 'syncgroup_everywhere' })`);
    await wait(p, `__card.allowedTargets?.length === 2`);
    check(T('L5 a player hidden, off, unavailable, synced to another or part of an active group leaves the list at once'), J(await names(p, 'allowedTargets')) === J(['Everywhere', 'Indoor']), J(await names(p, 'allowedTargets')));
    await ev(p, `window.__live.push('mock_solo_zone_a', { hide_in_ui: false, name: 'Aardvark Room' })`);
    await wait(p, `__card.allowedTargets?.length === 3`);
    check(T('L6 a player shown again comes back, under its new Music Assistant name, in name order'), J(await names(p, 'allowedTargets')) === J(['Aardvark Room', 'Everywhere', 'Indoor']), J(await names(p, 'allowedTargets')));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J(DYN))}`);
    const a = await names(p, 'allowedTargets');
    check(T('L7 Groups to play on limits the card to those players (a one-zone card never sees the others)'), J(a) === J(['Everywhere', 'Indoor', 'Zone C']), J(a));
    await p.close();
  }
  // ---------------- the active players ----------------
  {
    const p = await open(eng);
    const a = await names(p, 'activeTargets');
    check(T('A1 the active players: playing or paused, on the card\'s list, by name (five at once: enough to need More)'), J(a) === J(['Indoor', 'Zone A', 'Zone B', 'Zone C', 'Zone D']), J(a));
    await ev(p, `window.__live.push('mock_solo_zone_b', { playback_state: 'idle' })`);
    await ev(p, `window.__live.push('syncgroup_everywhere', { playback_state: 'paused' })`);
    await wait(p, `(__card.activeTargets ?? []).length === 5 && __card.activeTargets[0].name === 'Everywhere'`);
    check(T('A2 live: a player that stops leaves, one that is paused joins'), J(await names(p, 'activeTargets')) === J(['Everywhere', 'Indoor', 'Zone A', 'Zone C', 'Zone D']), J(await names(p, 'activeTargets')));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J(DYN))}`);
    check(T('A3 only players on the card\'s list can be active pills'), J(await names(p, 'activeTargets')) === J(['Indoor', 'Zone C']), J(await names(p, 'activeTargets')));
    await p.close();
  }
  // ---------------- the selected player ----------------
  const sel = (p) => ev(p, `[__card.selectedTarget, __card._config?.entity, (() => { try { return localStorage.getItem('jukebox-card:target:v1'); } catch { return 'x'; } })()]`);
  const npTitle = (p) => ev(p, `__card.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelector('.ti, .title, h1, h2')?.textContent?.trim() ?? ''`);
  {
    const p = await open(eng);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    const [id, ent, saved] = await sel(p);
    check(T('S1 nothing saved: the card starts on the first playing or paused player, and every tab follows it (config entity)'), id === 'syncgroup_mock_indoor' && ent === 'media_player.indoor', J({ id, ent }));
    check(T('S2 a pick the card made by itself is not remembered'), id === 'syncgroup_mock_indoor' && ent === 'media_player.indoor' && saved === null, J({ id, ent, saved }));
    await p.close();
  }
  {
    const p = await open(eng, '&target=media_player.zone_c');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_c'`);
    check(T('S3 this screen\'s last pick wins when it is on the card\'s list'), J((await sel(p)).slice(0, 2)) === J(['mock_solo_zone_c', 'media_player.zone_c']), J(await sel(p)));
    await ev(p, `window.__live.push('mock_solo_zone_c', { playback_state: 'idle' })`);
    await sleep(500);
    check(T('S4 the selected player stops: it stays selected (and the tabs stay on it)'), J((await sel(p)).slice(0, 2)) === J(['mock_solo_zone_c', 'media_player.zone_c']), J(await sel(p)));
    await ev(p, `window.__live.push('mock_solo_zone_c', { synced_to: 'syncgroup_mock_indoor' })`);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    check(T('S5 the selected player leaves the list (joined into a group): the card picks again, first playing or paused'), J((await sel(p)).slice(0, 2)) === J(['syncgroup_mock_indoor', 'media_player.indoor']), J(await sel(p)));
    await p.close();
  }
  {
    const p = await open(eng, `&target=media_player.zone_a&cfg=${encodeURIComponent(J(DYN))}`);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    check(T('S6 a last pick that is not on the card\'s list is skipped'), (await sel(p))[0] === 'syncgroup_mock_indoor', J(await sel(p)));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J({ targets: ['media_player.outdoor'] }))}`);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_outdoor'`);
    check(T('S7 nothing on the list is playing or paused: the first one on the list'), J((await sel(p)).slice(0, 2)) === J(['syncgroup_mock_outdoor', 'media_player.outdoor']), J(await sel(p)));
    await p.close();
  }
  // @@NEXT@@
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} multi-player checks passed`);
process.exit(failures ? 1 : 0);
