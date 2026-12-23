// Autoplay pill is a toggle on every section that shows it: Header, Now Playing and Queue.
// Tap turns Autoplay on or off (same toast as Queue); hold opens the "Autoplay from" pop-up (Cancel at the bottom).
// Covers default card, Header-only, Now Playing-only and Queue-only cards, dynamic queue, Music Assistant offline,
// the Queue settings switch queue_show_autoplay, and synced cards. Touch, mouse and physical keyboard at 1024x600
// with the real HA default dark theme. Usage: node test/autoplay-toggle.e2e.mjs (SHOTS=<dir> writes screenshots)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 600) : ''}`); };
const J = JSON.stringify;
const APM = encodeURIComponent(J({ autoplay: true, autoplay_mode: true }));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const TD = new URL('../dev/themes/', import.meta.url).pathname;
const THEME = fs.readFileSync(TD + 'ha-default-dark.css', 'utf8') + '\n' + fs.readFileSync(TD + 'ha-card.css', 'utf8');

const HDR_AP = { header_show_autoplay: true };
const ONLY_HEADER = { ...HDR_AP, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const ONLY_NOW = { show_header: false, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const ONLY_QUEUE = { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false };

const open = async (cfg = {}, extra = '', tab = 'now') => {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&tab=${tab}&kcaps=${APM}${extra}&cfg=${encodeURIComponent(J(cfg))}`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEME });
  await sleep(1300);
  return p;
};
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };

/** state of the three pills, toasts, pop-ups and commands */
const st = (p) => p.evaluate(() => {
  const cards = [...document.querySelectorAll('jukebox-card')];
  return cards.map((card) => {
    const sr = card.shadowRoot, q = sr.querySelector('jb-queue')?.shadowRoot, n = sr.querySelector('jb-now')?.shadowRoot;
    const pill = (e) => {
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { tag: e.tagName, on: e.classList.contains('on'), state: e.getAttribute('data-state'), aria: e.getAttribute('aria-disabled'), pressed: e.getAttribute('aria-pressed'),
        x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    };
    const sheetOf = (root) => {
      const s = root?.querySelector('.aps'); if (!s) return null;
      const r = s.getBoundingClientRect();
      const last = [...s.querySelectorAll(':scope > button')].pop();
      return { title: s.querySelector('.aps-h b')?.textContent, last: last?.textContent?.replace(/\s+/g, ' ').trim(), h: Math.round(r.height), w: Math.round(r.width),
        modes: [...s.querySelectorAll('.apo[data-mode]')].map((b) => b.dataset.mode), visible: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 };
    };
    const cardSheet = [...sr.querySelectorAll('jb-autoplay-sheet')].map((s) => sheetOf(s.shadowRoot)).find(Boolean) ?? null;
    return {
      h: pill(sr.querySelector('[data-header-autoplay]')), n: pill(n?.querySelector('.apb')), q: pill(q?.querySelector('.ap')),
      qSheet: sheetOf(q), cardSheet,
      toast: sr.querySelector('.ap-toast')?.textContent ?? null, nToast: n?.querySelector('.toast')?.textContent ?? null, qToast: q?.querySelector('.toast')?.textContent ?? null,
    };
  });
});
const cmds = (p, type = 'set_autoplay') => p.evaluate((t) => (window.__ws || []).slice(window.__mark || 0).filter((m) => m.type === t).map((m) => m.enabled ?? m.mode), type);
const mark = (p) => p.evaluate(() => { window.__mark = (window.__ws || []).length; });
const tab = async (p, id) => { await p.evaluate((id) => __card.shadowRoot.querySelector(`.tab[data-tab="${id}"]`)?.click(), id); await sleep(700); };
const touchTap = async (p, b) => { await p.touchscreen.tap(b.x, b.y); await sleep(700); };
const mouseClick = async (p, b) => { await p.mouse.click(b.x, b.y); await sleep(700); };
const touchHold = async (p, b) => { await p.touchscreen.touchStart(b.x, b.y); await sleep(800); await p.touchscreen.touchEnd(); await sleep(900); };
const mouseHold = async (p, b) => { await p.mouse.move(b.x, b.y); await p.mouse.down(); await sleep(800); await p.mouse.up(); await sleep(900); };

// ---------- 1. Header pill on the default card ----------
{
  const p = await open(HDR_AP);
  let s = (await st(p))[0];
  check('T0a Header Autoplay button is at least 48px tall (touch target)', s.h?.h >= 48, J(s.h));
  check('T0b Now Playing Autoplay button is at least 48px tall (touch target)', s.n?.h >= 48, J(s.n));
  check('T1 Header Autoplay is a button, off at start; Now Playing pill is a button too', s.h?.tag === 'BUTTON' && s.h.on === false && s.n?.tag === 'BUTTON', J(s));
  await mark(p);
  await touchTap(p, s.h);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T2 touch tap on Header Autoplay turns it on: set_autoplay true, Header + Now Playing pills on, toast "Autoplay on"', c.length === 1 && c[0] === true && s.h.on && s.n.on && s.toast === 'Autoplay on', J({ c, s }));
  await shot(p, 'header-on');
  await mouseClick(p, s.h);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T3 mouse click on Header Autoplay turns it off: set_autoplay false, pills off, toast "Autoplay off"', c.length === 2 && c[1] === false && !s.h.on && !s.n.on && s.toast === 'Autoplay off', J({ c, s }));
  await p.evaluate(() => __card.shadowRoot.querySelector('[data-header-autoplay]').focus());
  await p.keyboard.press('Enter'); await sleep(700);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T4 keyboard Enter on the focused Header Autoplay turns it on', c.length === 3 && c[2] === true && s.h.on, J({ c, s }));
  await p.evaluate(() => __card.shadowRoot.querySelector('[data-header-autoplay]').focus());
  await p.keyboard.press('Space'); await sleep(700);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T5 keyboard Space on the focused Header Autoplay turns it off', c.length === 4 && c[3] === false && !s.h.on, J({ c, s }));
  await mark(p);
  await touchHold(p, s.h);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T6 touch hold on Header Autoplay opens "Autoplay from" with Cancel as the bottom row, no toggle', s.cardSheet?.title === 'Autoplay from' && /Cancel$/.test(s.cardSheet?.last ?? '') && s.cardSheet.visible && c.length === 0 && !s.h.on, J({ c, s }));
  await shot(p, 'header-sheet');
  const headerSheet = s.cardSheet;
  await p.evaluate(() => __card.shadowRoot.querySelector('jb-autoplay-sheet').shadowRoot.querySelector('.apo[data-mode="library"]').click()); await sleep(800);
  s = (await st(p))[0];
  const m = await cmds(p, 'set_autoplay_mode');
  check('T7 picking My library in the Header pop-up saves it, closes the pop-up, toast "Autoplay from: My library"', m.length === 1 && m[0] === 'library' && !s.cardSheet && s.toast === 'Autoplay from: My library', J({ m, s }));
  await mouseHold(p, s.h);
  s = (await st(p))[0];
  check('T8 mouse hold on Header Autoplay opens the pop-up too', s.cardSheet?.title === 'Autoplay from', J(s));
  await p.keyboard.press('Escape'); await sleep(500);
  s = (await st(p))[0];
  check('T9 Escape closes the Header Autoplay pop-up', !s.cardSheet, J(s));
  // compare with the Queue pop-up look
  await tab(p, 'queue');
  s = (await st(p))[0];
  check('T10a Queue Autoplay button is at least 48px tall (touch target)', s.q?.h >= 48, J(s.q));
  await touchHold(p, s.q);
  s = (await st(p))[0];
  check('T10 hold on Queue Autoplay still opens the same pop-up (same width and look, Cancel at the bottom)', s.qSheet?.title === 'Autoplay from' && /Cancel$/.test(s.qSheet?.last ?? '') && s.qSheet.w === headerSheet.w && s.qSheet.h <= headerSheet.h && J(s.qSheet.modes) === J(headerSheet.modes), J({ headerSheet, q: s.qSheet }));
  await shot(p, 'queue-sheet');
  await p.close();
}

// ---------- 2. Header-only card ----------
{
  const p = await open(ONLY_HEADER);
  let s = (await st(p))[0];
  check('T11 Header-only card shows the Header Autoplay button', s.h?.tag === 'BUTTON' && !s.n && !s.q, J(s));
  check('T11a Header-only: Header Autoplay button is at least 48px tall (touch target)', s.h?.h >= 48, J(s.h));
  await mark(p);
  await touchTap(p, s.h);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T12 Header-only: touch tap turns Autoplay on, toast shown', c.length === 1 && c[0] === true && s.h.on && s.toast === 'Autoplay on', J({ c, s }));
  await mouseClick(p, s.h);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T13 Header-only: mouse click turns Autoplay off', c.length === 2 && c[1] === false && !s.h.on, J({ c, s }));
  await touchHold(p, s.h);
  s = (await st(p))[0];
  check('T14 Header-only: hold opens "Autoplay from" fully on screen, Cancel at the bottom', s.cardSheet?.title === 'Autoplay from' && s.cardSheet.visible && /Cancel$/.test(s.cardSheet?.last ?? ''), J(s));
  await shot(p, 'header-only-sheet');
  await p.evaluate(() => __card.shadowRoot.querySelector('jb-autoplay-sheet').shadowRoot.querySelector('[data-action="ap-close"]').click()); await sleep(500);
  s = (await st(p))[0];
  check('T15 Header-only: Cancel closes the pop-up', !s.cardSheet, J(s));
  await p.close();
}

// ---------- 3. Now Playing ----------
{
  const p = await open({});
  let s = (await st(p))[0];
  await mark(p);
  await touchTap(p, s.n);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T16 touch tap on Now Playing Autoplay turns it on, toast "Autoplay on"', c.length === 1 && c[0] === true && s.n.on && s.nToast === 'Autoplay on', J({ c, s }));
  await tab(p, 'queue');
  s = (await st(p))[0];
  check('T17 Queue pill follows the Now Playing change (on)', s.q?.on === true, J(s));
  await touchTap(p, s.q);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T18 touch tap on Queue Autoplay still turns it off', c.length === 2 && c[1] === false && !s.q.on && s.qToast === 'Autoplay off', J({ c, s }));
  await tab(p, 'now');
  s = (await st(p))[0];
  check('T19 Now Playing pill follows the Queue change (off)', s.n?.on === false, J(s));
  await mouseClick(p, s.n);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T20 mouse click on Now Playing Autoplay turns it on', c.length === 3 && c[2] === true && s.n.on, J({ c, s }));
  await p.evaluate(() => __card.shadowRoot.querySelector('jb-now').shadowRoot.querySelector('.apb').focus());
  await p.keyboard.press('Enter'); await sleep(700);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T21 keyboard Enter on the focused Now Playing Autoplay turns it off', c.length === 4 && c[3] === false && !s.n.on, J({ c, s }));
  await p.evaluate(() => __card.shadowRoot.querySelector('jb-now').shadowRoot.querySelector('.apb').focus());
  await p.keyboard.press('Space'); await sleep(700);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T22 keyboard Space on the focused Now Playing Autoplay turns it on', c.length === 5 && c[4] === true && s.n.on, J({ c, s }));
  await mark(p);
  await touchHold(p, s.n);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T23 touch hold on Now Playing Autoplay opens "Autoplay from" with Cancel at the bottom, no toggle', s.cardSheet?.title === 'Autoplay from' && /Cancel$/.test(s.cardSheet?.last ?? '') && c.length === 0 && s.n.on, J({ c, s }));
  await shot(p, 'now-sheet');
  await p.evaluate(() => __card.shadowRoot.querySelector('jb-autoplay-sheet').shadowRoot.querySelector('.apo[data-mode="similar"]').click()); await sleep(800);
  s = (await st(p))[0];
  const m = await cmds(p, 'set_autoplay_mode');
  check('T24 picking Similar music in the Now Playing pop-up saves it and closes the pop-up', m.length === 1 && m[0] === 'similar' && !s.cardSheet, J({ m, s }));
  await p.close();
}

// ---------- 4. Now Playing-only card ----------
{
  const p = await open(ONLY_NOW);
  let s = (await st(p))[0];
  check('T25 Now Playing-only card shows the Now Playing Autoplay button', s.n?.tag === 'BUTTON' && !s.h && !s.q, J(s));
  check('T25a Now Playing-only: Now Playing Autoplay button is at least 48px tall (touch target)', s.n?.h >= 48, J(s.n));
  await mark(p);
  await touchTap(p, s.n);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T26 Now Playing-only: touch tap turns Autoplay on', c.length === 1 && c[0] === true && s.n.on && s.nToast === 'Autoplay on', J({ c, s }));
  await mouseClick(p, s.n);
  s = (await st(p))[0];
  c = await cmds(p);
  check('T27 Now Playing-only: mouse click turns Autoplay off', c.length === 2 && c[1] === false && !s.n.on, J({ c, s }));
  await touchHold(p, s.n);
  s = (await st(p))[0];
  check('T28 Now Playing-only: hold opens "Autoplay from", Cancel at the bottom', s.cardSheet?.title === 'Autoplay from' && s.cardSheet.visible && /Cancel$/.test(s.cardSheet?.last ?? ''), J(s));
  await shot(p, 'now-only-sheet');
  await p.close();
}

// ---------- 5. Queue-only card and the Queue settings switch ----------
{
  const p = await open(ONLY_QUEUE, '', 'queue');
  let s = (await st(p))[0];
  check('T29 Queue-only card shows the Queue Autoplay button (queue_show_autoplay default on)', s.q?.tag === 'BUTTON', J(s));
  check('T29a Queue-only: Queue Autoplay button is at least 48px tall (touch target)', s.q?.h >= 48, J(s.q));
  await mark(p);
  await touchTap(p, s.q);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T30 Queue-only: touch tap turns Autoplay on', c.length === 1 && c[0] === true && s.q.on && s.qToast === 'Autoplay on', J({ c, s }));
  await touchHold(p, s.q);
  s = (await st(p))[0];
  check('T31 Queue-only: hold opens "Autoplay from", Cancel at the bottom', s.qSheet?.title === 'Autoplay from' && /Cancel$/.test(s.qSheet?.last ?? ''), J(s));
  await p.close();
}
{
  const p = await open({ ...HDR_AP, queue_show_autoplay: false }, '', 'queue');
  let s = (await st(p))[0];
  check('T32 queue_show_autoplay off: Queue pill hidden, Header and Now Playing pills still shown', !s.q && s.h?.tag === 'BUTTON' && s.n?.tag === 'BUTTON', J(s));
  await shot(p, 'queue-switch-off');
  await p.close();
  const p2 = await open({ ...HDR_AP, queue_show_autoplay: true }, '', 'queue');
  s = (await st(p2))[0];
  check('T33 queue_show_autoplay on: Queue pill shown', s.q?.tag === 'BUTTON', J(s));
  await p2.close();
}

// ---------- 6. Dynamic queue and Music Assistant offline ----------
{
  const p = await open(HDR_AP, '&qdyn=1');
  let s = (await st(p))[0];
  await mark(p);
  check('T34 dynamic queue: Header and Now Playing pills show on and aria-disabled', s.h?.on && s.h.aria === 'true' && s.n?.on && s.n.aria === 'true', J(s));
  await touchTap(p, s.h); await touchTap(p, s.n);
  await touchHold(p, s.h);
  s = (await st(p))[0];
  let c = await cmds(p);
  check('T35 dynamic queue: tap/hold on Header and Now Playing do nothing, no pop-up', c.length === 0 && !s.cardSheet && s.h.on && s.n.on, J({ c, s }));
  await tab(p, 'queue');
  s = (await st(p))[0];
  await touchTap(p, s.q);
  c = await cmds(p);
  s = (await st(p))[0];
  check('T36 dynamic queue: Queue pill on, aria-disabled, tap does nothing', s.q?.on && s.q.aria === 'true' && c.length === 0 && !s.qSheet, J({ c, s }));
  await p.close();
}
{
  const p = await open(HDR_AP, '&maoff=1');
  let s = (await st(p))[0];
  await mark(p);
  if (s.h?.w) await touchTap(p, s.h);
  if (s.n?.w) await touchTap(p, s.n);
  const c = await cmds(p);
  check('T37 Music Assistant offline: Header / Now Playing Autoplay send no command', c.length === 0, J({ c, s }));
  await p.close();
}

// ---------- 7. Synced cards ----------
{
  const p = await open(HDR_AP);
  const added = await p.evaluate(async () => {
    const a = document.querySelector('jukebox-card');
    const b = document.createElement('jukebox-card');
    b.setConfig({ ...a._config, sync_player_across_dashboard: true });
    a.setConfig({ ...a._config, sync_player_across_dashboard: true });
    b.hass = a.hass;
    b.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:300px;visibility:hidden';
    document.body.appendChild(b);
    return true;
  });
  await sleep(1500);
  let s = await st(p);
  await mark(p);
  await touchTap(p, s[0].h);
  await sleep(1500);
  s = await st(p);
  const c = await cmds(p);
  check('T38 synced cards: Header tap on one card turns Autoplay on there', added && c.length === 1 && s[0].h?.on === true, J({ c, s }));
  console.log('INFO synced second card pills: ' + J(s[1] ? { h: s[1].h?.on, n: s[1].n?.on } : null));
  await p.close();
}

// ---------- 8. Autoplay from pop-up closes when the active speaker changes ----------
{
  const p = await open(HDR_AP, '&spk=dyn');
  const sheetOpen = () => p.evaluate(() => [...document.querySelector('jukebox-card').shadowRoot.querySelectorAll('jb-autoplay-sheet')].some((s) => !!s.shadowRoot.querySelector('.aps')));
  const select = (name) => p.evaluate((name) => { const c = document.querySelector('jukebox-card'); const t = c.allowedTargets.find((x) => x.name === name); c.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true })); }, name);
  let s = (await st(p))[0];
  await touchHold(p, s.h);
  const opened = await sheetOpen();
  await select('Indoor'); await sleep(1500);
  const afterSwitch = await sheetOpen();
  check('T39 Header: Autoplay from pop-up closes when the active speaker changes', opened && !afterSwitch, J({ opened, afterSwitch }));
  s = (await st(p))[0];
  await touchHold(p, s.n);
  const openedN = await sheetOpen();
  await select('Test Group'); await sleep(1500);
  const afterSwitchN = await sheetOpen();
  check('T40 Now Playing: Autoplay from pop-up closes when the active speaker changes', openedN && !afterSwitchN, J({ openedN, afterSwitchN }));
  // the pop-up still opens and stays open while the speaker does not change
  s = (await st(p))[0];
  await touchHold(p, s.h);
  const stays = await sheetOpen();
  await p.keyboard.press('Escape'); await sleep(500);
  check('T41 Autoplay from pop-up stays open while the active speaker does not change', stays && !(await sheetOpen()), J({ stays }));
  await p.close();
}

// ---------- 9. A hold still counting down when the card leaves the page does not open the pop-up ----------
{
  const p = await open(HDR_AP);
  const b = (await st(p))[0].h;
  await p.mouse.move(b.x, b.y); await p.mouse.down();
  await p.evaluate(() => { window.__c = document.querySelector('jukebox-card'); window.__c.remove(); });
  await sleep(1200); await p.mouse.up();
  const opened = await p.evaluate(() => [...window.__c.shadowRoot.querySelectorAll('jb-autoplay-sheet')].some((s) => !!s.shadowRoot.querySelector('.aps')));
  check('T42 card removed during a Header Autoplay hold: the pop-up does not open', !opened, J({ opened }));
  await p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} autoplay-toggle checks passed`);
process.exit(failures ? 1 : 0);
