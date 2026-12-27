// #184: Repeat on (repeat one or all, by Music Assistant's queue repeat_mode) + a tap on an Autoplay button
// shows "Turn off Repeat to use Autoplay." in that button's own toast (the same toast the Shuffle "nothing to
// shuffle" message uses on Now Playing) and does not toggle Autoplay. The Autoplay button keeps its normal look
// (no greyed / disabled / locked look). A hold still opens the "Autoplay from" pop-up and shows no message.
// With Repeat off, Autoplay toggles as before. Surfaces: Header, Now Playing, Queue, plus Header-only, Now Playing-only
// and Queue-only cards. Touch tap, touch hold, swipe, mouse and physical keyboard (Enter / Space) at 1024x600 only,
// plain page, masonry and sections dashboard views. Generic names only. Mock only.
// Usage: node test/autoplay-repeat-msg.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 700) : ''}`); };
const J = JSON.stringify;
const MSG = 'Turn off Repeat to use Autoplay.';
const APM = encodeURIComponent(J({ autoplay: true, autoplay_mode: true }));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

const HDR_AP = { header_show_autoplay: true };
const ONLY_HEADER = { ...HDR_AP, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const ONLY_NOW = { show_header: false, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const ONLY_QUEUE = { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false };

const open = async (cfg = {}, extra = '', tab = 'now') => {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&tab=${tab}&kcaps=${APM}${extra}&cfg=${encodeURIComponent(J(cfg))}`);
  await p.waitForFunction('window.__ready === true');
  await p.waitForFunction('__card.queue.snap.at > 0', { timeout: 8000 }).catch(() => {});
  await sleep(900);
  return p;
};
const tab = async (p, id) => { await p.evaluate((id) => __card.shadowRoot.querySelector(`.tab[data-tab="${id}"]`)?.click(), id); await sleep(700); };

/** the Autoplay button of one surface, and the toast that belongs to it */
const SEL = {
  header: `[__card.shadowRoot.querySelector('[data-header-autoplay]'), __card.shadowRoot.querySelector('.ap-toast')]`,
  now: `(() => { const n = __card.shadowRoot.querySelector('jb-now')?.shadowRoot; return [n?.querySelector('[data-now-autoplay]'), n?.querySelector('.toast')]; })()`,
  queue: `(() => { const q = __card.shadowRoot.querySelector('jb-queue')?.shadowRoot; return [q?.querySelector('[data-action="autoplay"]'), q?.querySelector('.toast')]; })()`,
};
const st = (p, surf) => p.evaluate((sel) => {
  const [b, t] = eval(sel);
  const look = (e) => {
    if (!e) return null;
    const c = getComputedStyle(e);
    return { cls: e.className, disabled: e.disabled, ariaDisabled: e.getAttribute('aria-disabled'), pressed: e.getAttribute('aria-pressed'), state: e.getAttribute('data-state'),
      inert: e.hasAttribute('inert'), title: e.getAttribute('title'), opacity: c.opacity, color: c.color, bg: c.backgroundColor, border: c.borderColor, filter: c.filter, cursor: c.cursor, pointer: c.pointerEvents };
  };
  const r = b?.getBoundingClientRect();
  const sheets = [...__card.shadowRoot.querySelectorAll('jb-autoplay-sheet')].some((s) => !!s.shadowRoot.querySelector('.aps'))
    || !!__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.aps');
  const toasts = [...__card.shadowRoot.querySelectorAll('.toast, .ap-toast')].map((x) => x.textContent.trim());
  for (const v of ['jb-now', 'jb-queue']) { const root = __card.shadowRoot.querySelector(v)?.shadowRoot; for (const x of root?.querySelectorAll('.toast') ?? []) toasts.push(x.textContent.trim()); }
  return {
    has: !!b, look: look(b), x: r ? r.left + r.width / 2 : 0, y: r ? r.top + r.height / 2 : 0,
    toast: t?.textContent?.trim() ?? null, role: t?.getAttribute('role') ?? null, toasts,
    snapRepeat: __card.queue.snap.repeat, autoplay: __card.queue.snap.autoplay === true, sheets,
    sets: (window.__ws || []).filter((m) => m.type === 'set_autoplay' || m.type === 'jukebox_kiosk/set_autoplay').length,
  };
}, SEL[surf]);

async function act(p, surf, how) {
  const s = await st(p, surf);
  if (how === 'touch') await p.touchscreen.tap(s.x, s.y);
  else if (how === 'mouse') await p.mouse.click(s.x, s.y);
  else if (how === 'hold') { const t = await p.touchscreen.touchStart(s.x, s.y); await sleep(850); await t.end(); }
  else if (how === 'mousehold') { await p.mouse.move(s.x, s.y); await p.mouse.down(); await sleep(850); await p.mouse.up(); }
  else if (how === 'Enter' || how === ' ') {
    await p.evaluate((sel) => eval(sel)[0].focus(), SEL[surf]);
    await p.keyboard.press(how === ' ' ? 'Space' : 'Enter');
  }
  await sleep(how.includes('hold') ? 900 : 600);
}
const HOW = { touch: 'touch tap', mouse: 'mouse click', Enter: 'keyboard Enter', ' ': 'keyboard Space' };
async function closeSheets(p) {
  await p.keyboard.press('Escape'); await sleep(500);
}
async function clearToasts(p) { await sleep(2600); }

/** change Repeat at run time through the player's repeat attribute (the mock reports it as MA's queue repeat_mode) */
async function setRepeat(p, v) {
  await p.evaluate((v) => { window.__setAttrs('media_player.test_group', { repeat: v }); window.__kioskPush?.(); __card.queue.refresh(); }, v);
  await p.waitForFunction((v) => __card.queue.snap.repeat === v, { timeout: 6000 }, v).catch(() => {});
  await sleep(400);
}

async function surfaceSuite(label, cfg, surf, view, tabId) {
  const p = await open(cfg, view, tabId ?? 'now');
  if (surf === 'queue' && !tabId) await tab(p, 'queue');
  const tag = `${label}${view ? ' ' + view.slice(4) : ''}`;
  let s = await st(p, surf);
  check(`${tag}: Autoplay button is shown, off, Repeat off`, s.has && !s.look.cls.split(/\s+/).includes('on') && (s.snapRepeat ?? 'off') === 'off', J(s));
  const lookOff = s.look;

  // Repeat on (one): look unchanged
  await setRepeat(p, 'one');
  s = await st(p, surf);
  check(`${tag}: Repeat one: button look is unchanged (same classes, colours, opacity; not disabled, not aria-disabled)`,
    s.snapRepeat === 'one' && J(s.look) === J(lookOff) && s.look.disabled === false && s.look.ariaDisabled === null, J({ lookOff, now: s.look, rep: s.snapRepeat }));

  for (const how of ['touch', 'mouse', 'Enter', ' ']) {
    await clearToasts(p);
    const b = await st(p, surf);
    await act(p, surf, how);
    s = await st(p, surf);
    check(`${tag}: Repeat one: ${HOW[how]} shows "${MSG}" in this button's toast and sends no set_autoplay; Autoplay stays off`,
      s.toast === MSG && s.role === 'status' && s.sets === b.sets && !s.autoplay && !s.look.cls.split(/\s+/).includes('on') && s.sheets === false, J({ b: b.sets, s }));
  }
  // look still unchanged after the taps
  await clearToasts(p);
  s = await st(p, surf);
  check(`${tag}: Repeat one: after taps the button look is still unchanged`, J(s.look) === J(lookOff), J({ lookOff, now: s.look }));

  // Repeat all
  await setRepeat(p, 'all');
  const bA = await st(p, surf);
  await act(p, surf, 'touch');
  s = await st(p, surf);
  check(`${tag}: Repeat all: touch tap shows "${MSG}" and sends no set_autoplay`,
    s.snapRepeat === 'all' && s.toast === MSG && s.sets === bA.sets && !s.autoplay, J({ bA, s }));

  // hold: the Autoplay from pop-up still opens, no toggle, no message
  for (const how of ['hold', 'mousehold']) {
    await clearToasts(p);
    const b = await st(p, surf);
    await act(p, surf, how);
    s = await st(p, surf);
    check(`${tag}: Repeat all: ${how === 'hold' ? 'touch' : 'mouse'} hold still opens "Autoplay from", no toggle, no message`,
      s.sheets === true && s.sets === b.sets && !s.toasts.includes(MSG), J({ b, s }));
    await closeSheets(p);
    s = await st(p, surf);
    check(`${tag}: Repeat all: pop-up closed again after ${how}`, s.sheets === false, J(s));
  }

  // swipe starting on the button: no message, no toggle
  await clearToasts(p);
  {
    const b = await st(p, surf);
    const t = await p.touchscreen.touchStart(b.x, b.y);
    for (let i = 1; i <= 6; i++) await t.move(b.x + i * 25, b.y);
    await t.end();
    await sleep(500);
    s = await st(p, surf);
    check(`${tag}: Repeat all: a swipe across the Autoplay button sends nothing and shows no message`, s.sets === b.sets && !s.toasts.includes(MSG), J({ b, s }));
    if (s.sheets) await closeSheets(p);
  }

  // Repeat off again: toggles as before
  await setRepeat(p, 'off');
  await clearToasts(p);
  for (const how of ['touch', 'mouse', 'Enter', ' ']) {
    const b = await st(p, surf);
    await act(p, surf, how);
    s = await st(p, surf);
    check(`${tag}: Repeat off: ${HOW[how]} toggles Autoplay as before (${b.autoplay ? 'off' : 'on'}), no Repeat message`,
      s.sets === b.sets + 1 && s.autoplay === !b.autoplay && !s.toasts.includes(MSG), J({ b, s }));
  }
  await p.close();
}

for (const view of ['', '&ha=masonry', '&ha=sections']) {
  await surfaceSuite('Header', HDR_AP, 'header', view);
  await surfaceSuite('Now Playing', HDR_AP, 'now', view);
  await surfaceSuite('Queue', HDR_AP, 'queue', view);
}
await surfaceSuite('Header-only card', ONLY_HEADER, 'header', '');
await surfaceSuite('Now Playing-only card', ONLY_NOW, 'now', '');
await surfaceSuite('Queue-only card', ONLY_QUEUE, 'queue', '', 'queue');

// Repeat state comes from MA's queue repeat_mode, not the Home Assistant player attribute
for (const [surf, cfg] of [['header', HDR_AP], ['now', {}], ['queue', {}]]) {
  {
    const p = await open(cfg, '&repeat=off&qrepeat=one');
    if (surf === 'queue') await tab(p, 'queue');
    const b = await st(p, surf);
    await act(p, surf, 'touch');
    const s = await st(p, surf);
    check(`${surf}: HA repeat off but MA queue repeat_mode one: tap shows the message, no set_autoplay`,
      b.snapRepeat === 'one' && s.toast === MSG && s.sets === b.sets && !s.autoplay, J({ b, s }));
    await p.close();
  }
  {
    const p = await open(cfg, '&repeat=one&qrepeat=off');
    if (surf === 'queue') await tab(p, 'queue');
    const b = await st(p, surf);
    await act(p, surf, 'touch');
    const s = await st(p, surf);
    check(`${surf}: HA repeat one but MA queue repeat_mode off: tap toggles Autoplay as before, no message`,
      b.snapRepeat === 'off' && s.sets === b.sets + 1 && s.autoplay && !s.toasts.includes(MSG), J({ b, s }));
    await p.close();
  }
}

// Autoplay already on, then Repeat turned on: a tap does not toggle (nothing is sent), message shown, button keeps its look
for (const [surf, cfg] of [['header', HDR_AP], ['now', {}], ['queue', {}]]) {
  const p = await open(cfg);
  if (surf === 'queue') await tab(p, 'queue');
  let s = await st(p, surf);
  await act(p, surf, 'touch');
  s = await st(p, surf);
  const onLook = s.look;
  const wasOn = s.autoplay;
  await setRepeat(p, 'one');
  await clearToasts(p);
  const b = await st(p, surf);
  await act(p, surf, 'touch');
  s = await st(p, surf);
  check(`${surf}: Autoplay on, then Repeat one: tap sends nothing and shows "${MSG}"; button look unchanged`,
    wasOn && s.sets === b.sets && s.toast === MSG && J(s.look) === J(b.look), J({ wasOn, onLook, b, s }));
  await p.close();
}

await browser.close();
console.log(`\nautoplay-repeat-msg: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
