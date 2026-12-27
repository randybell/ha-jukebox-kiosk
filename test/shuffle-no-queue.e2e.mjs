// Shuffle with no active queue: the Now Playing Shuffle button says "Nothing to shuffle. Play something first."
// in the Now Playing toast instead of doing nothing (Home Assistant ignores shuffle_set with no active queue).
// With an active queue (also an empty one, idle player) Shuffle still toggles as before.
// Touch tap, touch hold, swipe, mouse and physical keyboard (Enter / Space), at 1024x600 only, in the plain page,
// a masonry dashboard view and a sections dashboard view. Card's default config, generic names only. Mock only.
// Usage: node test/shuffle-no-queue.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;
const MSG = 'Nothing to shuffle. Play something first.';
const PID = 'syncgroup_test_group';
const NP = "__card.shadowRoot.querySelector('jb-now').shadowRoot";
const SH = `${NP}.querySelector('.tb.sh')`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const ev = (p, e) => p.evaluate((x) => eval(x), e);
const wait = (p, fn, timeout = 6000) => p.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);

async function open(query = '') {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&legacy=0&latency=20&tab=now${query}`);
  await p.waitForFunction('window.__ready === true');
  await wait(p, `__card.queue.snap.at > 0 && !!${SH}`);
  await sleep(300);
  return p;
}
async function center(p) {
  return ev(p, `(() => { const r = ${SH}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
}
async function act(p, how) {
  const c = await center(p);
  if (how === 'touch') await p.touchscreen.tap(c.x, c.y);
  else if (how === 'mouse') await p.mouse.click(c.x, c.y);
  else if (how === 'hold') { const t = await p.touchscreen.touchStart(c.x, c.y); await sleep(900); await t.end(); }
  else if (how === 'Enter' || how === ' ') { await ev(p, `${SH}.focus()`); await p.keyboard.press(how === ' ' ? 'Space' : 'Enter'); }
  await sleep(350);
}
const state = (p) => ev(p, `(() => ({
  toast: ${NP}.querySelector('.toast')?.textContent?.trim() ?? null,
  role: ${NP}.querySelector('.toast')?.getAttribute('role') ?? null,
  on: ${SH}.classList.contains('on'), pressed: ${SH}.getAttribute('aria-pressed'),
  shuffle: !!window.__hass.states['media_player.test_group'].attributes.shuffle,
  calls: window.__calls.filter((c) => c.service === 'shuffle_set').length,
  noQueue: __card.queue.snap.noQueue === true,
  sheets: __card.shadowRoot.querySelectorAll('jb-hold-sheet[open]').length,
}))()`);
async function noQueue(p, on) {
  await ev(p, on ? `window.__setActiveSource('${PID}', 'spotify_connect')` : `window.__setActiveSource('${PID}', undefined)`);
  await wait(p, on ? '__card.queue.snap.noQueue === true' : '__card.queue.snap.noQueue !== true && !!__card.queue.snap.queueId');
  await sleep(200);
}
async function clearToast(p) { await wait(p, `!${NP}.querySelector('.toast')`, 4000); }

for (const view of ['', '&ha=masonry', '&ha=sections']) {
  const tag = view ? view.slice(4) : 'plain';
  const p = await open(view);

  // with an active queue: Shuffle toggles on and off, no message
  let s0 = await state(p);
  await act(p, 'touch');
  let s = await state(p);
  check(`${tag} 1 active queue: touch tap on Shuffle turns it on, no message`, !s0.noQueue && s.calls === s0.calls + 1 && s.on && s.toast === null, J(s));
  await act(p, 'mouse');
  s = await state(p);
  check(`${tag} 2 active queue: mouse click turns Shuffle off again, no message`, s.calls === s0.calls + 2 && !s.on && s.toast === null, J(s));

  // no active queue
  await noQueue(p, true);
  for (const how of ['touch', 'mouse', 'hold', 'Enter', ' ']) {
    await clearToast(p);
    const b = await state(p);
    await act(p, how);
    s = await state(p);
    const label = { touch: 'touch tap', mouse: 'mouse click', hold: 'touch hold', Enter: 'keyboard Enter', ' ': 'keyboard Space' }[how];
    check(`${tag} 3 no active queue: ${label} on Shuffle shows "${MSG}" and sends nothing; the button stays off`,
      b.noQueue && s.toast === MSG && s.role === 'status' && s.calls === b.calls && !s.on && s.pressed === 'false' && !s.shuffle && s.sheets === 0, J({ b, s }));
  }

  // the message goes away by itself, like the other Now Playing messages (2.4 s)
  await clearToast(p);
  await act(p, 'touch');
  const shown = (await state(p)).toast === MSG;
  await sleep(2000);
  const still = (await state(p)).toast === MSG;
  const gone = await wait(p, `!${NP}.querySelector('.toast')`, 1500);
  check(`${tag} 4 the message clears by itself after the usual toast time`, shown && still && gone, J({ shown, still, gone }));

  // a swipe across Now Playing does not press Shuffle
  const c = await center(p);
  const before = await state(p);
  const t = await p.touchscreen.touchStart(c.x, c.y + 120);
  for (let i = 1; i <= 6; i++) await t.move(c.x, c.y + 120 - i * 30);
  await t.end();
  await sleep(300);
  s = await state(p);
  check(`${tag} 5 a swipe on Now Playing sends no shuffle and shows no message`, s.calls === before.calls && s.toast === null, J({ before, s }));

  // queue is back: Shuffle works again
  await noQueue(p, false);
  const b = await state(p);
  await act(p, 'touch');
  s = await state(p);
  check(`${tag} 6 active queue back: Shuffle toggles again and shows no message`, !s.noQueue && s.calls === b.calls + 1 && s.on !== b.on && s.toast === null, J(s));
  await p.close();
}

// idle player whose (empty) queue is still active: not "no active queue", Shuffle still toggles
{
  const p = await open('&idle=1');
  const b = await state(p);
  await act(p, 'touch');
  const s = await state(p);
  check('idle 7 idle player with an active (empty) queue: Shuffle still toggles, no message', !b.noQueue && s.calls === b.calls + 1 && s.on && s.toast === null, J({ b, s }));
  await p.close();
}

// without the Jukebox Kiosk integration (native backend): the queue read's "no active queue" answer
{
  const p = await open('&kiosk=0');
  const b = await state(p);
  await act(p, 'touch');
  let s = await state(p);
  check('native 8 active queue: Shuffle toggles, no message', s.calls === b.calls + 1 && s.on && s.toast === null, J(s));
  await ev(p, `(() => { const h = window.__hass; const orig = h.callService.bind(h); h.callService = (d, sv, data, t, ...rest) => (d === 'music_assistant' && sv === 'get_queue') ? Promise.reject(new Error('No active queue found')) : orig(d, sv, data, t, ...rest); __card.queue.refresh(); })()`);
  const nq = await wait(p, '__card.queue.snap.noQueue === true');
  await sleep(200);
  const b2 = await state(p);
  await act(p, 'touch');
  s = await state(p);
  check('native 9 no active queue: touch tap on Shuffle shows the message and sends nothing', nq && s.toast === MSG && s.calls === b2.calls, J({ nq, b2, s }));
  await p.close();
}

await browser.close();
console.log(`\nshuffle-no-queue: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
