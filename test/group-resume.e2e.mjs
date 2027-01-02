// Play on a paused Music Assistant speaker group resumes the group's own queue (player_queues/resume) instead of
// media_player.media_play, from the Now Playing Play button and from the Speakers tab (Undo after "pause instead",
// and the play after a leader drop, which only runs when the group is idle and so stays media_play). A single
// speaker, and a group that is idle, still get media_play. Touch tap, mouse click and keyboard Enter, 1024x600.
// Mock only, generic names.
// Usage: node test/group-resume.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
import { hooksBuild } from './hooks-build.mjs';

hooksBuild(); // always test the current source, not a hooks build left by an earlier run

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = (x) => JSON.stringify(x);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

const IN = 'media_player.indoor', LIV = 'media_player.living_room', KIT = 'media_player.kitchen', ZONE = 'media_player.zone_c';
const NOW = `__card.shadowRoot.querySelector('jb-now')`;
const NP = `${NOW}.shadowRoot`;
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`;
const SR = `${SPK}.shadowRoot`;
const PP = `${NP}.querySelector('.pp')`;
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`;
const HSR = `${HS}?.shadowRoot`;
const row = (e) => `${SR}.querySelector('[data-room="${e}"]')`;

async function open(query) {
  const page = await browser.newPage();
  await hermetic(page);
  await page.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await page.goto(`${BASE}?fresh=1&latency=20&kiosk=1&hooks=1&legacy=0&tab=now&admin=1&gap=400${query}`);
  await page.waitForFunction('window.__ready === true');
  await sleep(500);
  return page;
}
const ev = (p, expr) => p.evaluate((e) => eval(e), expr);
const wait = (p, fn, timeout = 8000) => p.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);
async function rectOf(page, expr) {
  return page.evaluate((expr) => {
    const el = eval(expr);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }, expr);
}
async function pointer(page, expr, how) {
  await page.evaluate((expr) => eval(expr)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' }), expr);
  const r = await rectOf(page, expr);
  if (!r || !r.w) throw new Error(`no element to ${how}: ${expr}`);
  if (how === 'touch') await page.touchscreen.tap(r.x, r.y);
  else await page.mouse.click(r.x, r.y);
  await sleep(300);
}
async function key(page, expr, k = 'Enter') {
  await ev(page, `${expr}.focus()`);
  await page.keyboard.press(k);
  await sleep(300);
}
const act = (p, expr, how) => (how === 'keyboard' ? key(p, expr) : pointer(p, expr, how));
const since = (p, n) => p.evaluate((n) => window.__calls.slice(n).filter((c) =>
  (c.domain === 'media_player' && /^media_(play|pause)$/.test(c.service)) ||
  (c.domain === 'ma' && c.service === 'send_command' && c.data?.command === 'player_queues/resume')
).map((c) => c.domain === 'ma'
  ? { cmd: 'resume', queue_id: c.data.data?.queue_id }
  : { cmd: c.service, entity: [c.data?.entity_id, c.target?.entity_id].flat().filter(Boolean)[0] }), n);
const ncalls = (p) => p.evaluate(() => window.__calls.length);
const state = (p, e) => p.evaluate((e) => window.__hass.states[e]?.state, e);
async function setState(p, e, s) {
  await p.evaluate((e, s) => window.__setAttrs(e, {}, s), e, s);
  await sleep(200);
}
const ready = (p) => wait(p, `${PP} && __card.speakers?.loaded && __card.speakers?.live?.ready && __card.speakers.ids.size > 0`);
const GROUP = '&spk=dyn&ma=split&target=' + IN;

// ---------- Now Playing ----------
for (const how of ['touch', 'mouse', 'keyboard']) {
  const p = await open(GROUP);
  const ok = await ready(p);
  await pointer(p, PP, 'mouse'); // pause the playing group
  const paused = await wait(p, `window.__hass.states['${IN}'].state === 'paused' && ${PP}?.getAttribute('aria-label') === 'Play'`);
  const n = await ncalls(p);
  await act(p, PP, how);
  await wait(p, `window.__hass.states['${IN}'].state === 'playing'`, 4000);
  const c = await since(p, n);
  check(`NP ${how}: Play on the paused group Indoor resumes the group's own queue (player_queues/resume syncgroup_mock_indoor), no media_play`,
    ok && paused && c.length === 1 && c[0].cmd === 'resume' && c[0].queue_id === 'syncgroup_mock_indoor' && (await state(p, IN)) === 'playing', J({ ok, paused, c, st: await state(p, IN) }));
  await p.close();
}
{
  const p = await open(GROUP);
  await ready(p);
  await setState(p, IN, 'idle');
  await wait(p, `${PP}?.getAttribute('aria-label') === 'Play'`);
  const n = await ncalls(p);
  await pointer(p, PP, 'touch');
  await sleep(500);
  const c = await since(p, n);
  check('NP touch: Play on the idle group Indoor still sends media_play to the group', c.length === 1 && c[0].cmd === 'media_play' && c[0].entity === IN, J(c));
  await p.close();
}
for (const how of ['touch', 'mouse', 'keyboard']) {
  const p = await open('&ma=many&cfg=' + encodeURIComponent(J({ entity: ZONE })));
  const ok = await ready(p);
  const tgt = await ev(p, `${NOW}.config.entity`);
  const paused = (await state(p, ZONE)) === 'paused';
  const n = await ncalls(p);
  await act(p, PP, how);
  await sleep(500);
  const c = await since(p, n);
  check(`NP ${how}: Play on the paused single speaker Zone C still sends media_play`, ok && tgt === ZONE && paused && c.length === 1 && c[0].cmd === 'media_play' && c[0].entity === ZONE, J({ ok, tgt, paused, c }));
  await p.close();
}
{
  const p = await open(GROUP);
  await ready(p);
  await pointer(p, PP, 'mouse');
  await wait(p, `window.__hass.states['${IN}'].state === 'paused'`);
  await p.evaluate(() => { window.__resumeFail = true; });
  const n = await ncalls(p);
  await pointer(p, PP, 'touch');
  await sleep(600);
  const c = await since(p, n);
  check('NP touch: a refused resume falls back to media_play on the group', c.length === 2 && c[0].cmd === 'resume' && c[1].cmd === 'media_play' && c[1].entity === IN, J(c));
  await p.close();
}

// ---------- Now Playing: only a resume that definitely didn't run falls back to play ----------
for (const how of ['touch', 'mouse', 'keyboard']) {
  for (const code of ['resume_failed', 'timeout', 'ma_error', 'unauthorized']) {
    const p = await open(GROUP);
    await ready(p);
    await pointer(p, PP, 'mouse');
    await wait(p, 'window.__hass.states["' + IN + '"].state === "paused" && ' + PP + '?.getAttribute("aria-label") === "Play"');
    await p.evaluate((e, a, code) => {
      window.__setAttrs(e, { friendly_name: 'Test Group' });
      window.__setAttrs(a, { friendly_name: 'Test Speaker' });
      window.__resumeFail = code;
    }, IN, LIV, code);
    await sleep(200);
    const n = await ncalls(p);
    await act(p, PP, how);
    await sleep(500);
    const c = await since(p, n);
    const nowText = await p.evaluate(() => window.__card.shadowRoot.querySelector('jb-now').shadowRoot.textContent);
    const shown = nowText.includes('That did not work. Check the player.');
    const fallback = code === 'resume_failed';
    const ok = fallback
      ? c.length === 2 && c[0].cmd === 'resume' && c[1].cmd === 'media_play' && c[1].entity === IN
      : c.length === 1 && c[0].cmd === 'resume' && c[0].queue_id === 'syncgroup_mock_indoor' && shown;
    check('NP ' + how + ': Test Group resume error ' + code + (fallback ? ' falls back to one media_play' : ' shows the existing error and sends no second play'),
      ok, J({ c, shown }));
    await p.close();
  }
}

// ---------- Speakers tab: Undo after "pause instead" ----------
async function openSpeakers(p) {
  await pointer(p, `__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`, 'mouse');
  await wait(p, `${SPK}.open && !!${SR}.querySelector('[data-room]')`);
  await sleep(300);
}
async function holdDrop(p, e) {
  await ev(p, `${row(e)}?.scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
  const r = await rectOf(p, `${row(e)}?.querySelector('.vn')`);
  if (!r || !r.w) throw new Error('no row to hold: ' + e);
  await p.mouse.move(r.x, r.y);
  await p.mouse.down();
  const opened = await wait(p, `${HS}?.open === true`, 3000);
  await p.mouse.up();
  if (!opened) throw new Error('hold sheet did not open for ' + e);
  await sleep(80);
  const btn = `${HSR}?.querySelector('.it[data-action="drop"]:not(.off)')`;
  if (!(await ev(p, `!!${btn}`))) throw new Error('no enabled Drop for ' + e);
  await pointer(p, btn, 'mouse');
}
const ASK = `${SR}.querySelector('.sp-ask, .st.ask')`;
for (const how of ['touch', 'mouse', 'keyboard']) {
  const p = await open(GROUP);
  await ready(p);
  await openSpeakers(p);
  // drop Kitchen: Living Room is the last speaker left in Indoor
  await holdDrop(p, KIT);
  if (await wait(p, `!!${ASK}`, 800)) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, 'mouse');
  const oneLeft = await wait(p, `!window.__ma.G.syncgroup_mock_indoor.members.includes('wiim_mock_kitchen')`, 6000);
  await sleep(1500);
  // the last speaker's Drop is greyed in the hold sheet, so the "pause instead" path is started through the Speakers
  // element's own drop(), the method that path lives in
  await p.evaluate((liv, sel) => { const s = eval(sel); const room = s.ctx().rooms.find((r) => r.entity === liv); void s.drop(room); }, LIV, SPK);
  const asked = await wait(p, `!!${ASK} && /Pause/.test(${ASK}.textContent)`, 4000);
  if (asked) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, how === 'keyboard' ? 'mouse' : how);
  const paused = await wait(p, `window.__hass.states['${IN}'].state === 'paused'`, 4000);
  const undoSel = `${SR}.querySelector('.st [data-action="undo"]')`;
  const undo = await wait(p, `!!${undoSel}`, 4000);
  const n = await ncalls(p);
  if (undo) await act(p, undoSel, how);
  await wait(p, `window.__hass.states['${IN}'].state === 'playing'`, 4000);
  const c = await since(p, n);
  check(`SP ${how}: Undo after "pause instead" on the paused group Indoor resumes the group's own queue, no media_play`,
    oneLeft && asked && paused && undo && c.length === 1 && c[0].cmd === 'resume' && c[0].queue_id === 'syncgroup_mock_indoor' && (await state(p, IN)) === 'playing',
    J({ oneLeft, asked, paused, undo, c, st: await state(p, IN), chip: await ev(p, `${SR}.querySelector('.st')?.textContent?.trim() ?? ''`) }));
  await p.close();
}

// ---------- Speakers tab: resume errors ----------
for (const how of ['touch', 'mouse', 'keyboard']) {
  const p = await open(GROUP);
  await ready(p);
  await p.evaluate((e, a) => { window.__jbUndoMs = 30000; window.__setAttrs(e, { friendly_name: 'Test Group' }); window.__setAttrs(a, { friendly_name: 'Test Speaker' }); }, IN, LIV);
  await openSpeakers(p);
  // drop Kitchen: Living Room is the last speaker left in Indoor
  await holdDrop(p, KIT);
  if (await wait(p, `!!${ASK}`, 800)) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, 'mouse');
  const oneLeft = await wait(p, `!window.__ma.G.syncgroup_mock_indoor.members.includes('wiim_mock_kitchen')`, 6000);
  await sleep(1500);
  // the last speaker's Drop is greyed in the hold sheet, so the "pause instead" path is started through the Speakers
  // element's own drop(), the method that path lives in
  await p.evaluate((liv, sel) => { const s = eval(sel); const room = s.ctx().rooms.find((r) => r.entity === liv); void s.drop(room); }, LIV, SPK);
  const asked = await wait(p, `!!${ASK} && /Pause/.test(${ASK}.textContent)`, 4000);
  if (asked) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, how === 'keyboard' ? 'mouse' : how);
  const paused = await wait(p, `window.__hass.states['${IN}'].state === 'paused'`, 4000);
  const code = how === 'mouse' ? 'resume_failed' : how === 'touch' ? 'timeout' : 'ma_error';
  await p.evaluate((code) => { window.__resumeFail = code; }, code);
  const undoSel = `${SR}.querySelector('.st [data-action="undo"]')`;
  const undo = await wait(p, `!!${undoSel}`, 4000);
  const n = await ncalls(p);
  if (undo) await act(p, undoSel, how);
  await sleep(800);
  const c = await since(p, n);
  const chip = await ev(p, SR + ".querySelector('.st')?.textContent?.trim() ?? ''");
  const fallback = code === 'resume_failed';
  const ok = fallback
    ? c.length === 2 && c[0].cmd === 'resume' && c[1].cmd === 'media_play' && c[1].entity === IN
    : c.length === 1 && c[0].cmd === 'resume' && chip.includes('Undo did not work:');
  check('SP ' + how + ': Test Group undo with resume error ' + code + (fallback ? ' falls back to one media_play' : ' shows the existing error and sends no second play'),
    oneLeft && asked && paused && undo && ok, J({ oneLeft, asked, paused, undo, c, chip }));
  await p.close();
}

// ---------- Speakers tab: the play after a leader drop (group idle) stays media_play ----------
{
  const p = await open('&spk=dyn&reform=fail&cfg=' + encodeURIComponent(J({ leader_drop: 'allow' })));
  await p.evaluate(() => { window.__jbResumeMs = 1500; window.__jbResumeGraceMs = 500; window.__jbRegroupMs = 2000; });
  await ready(p);
  await openSpeakers(p);
  // Indoor plays Test Group's queue (Move = transfer), so it has songs in Up next
  await ev(p, `void ${SPK}.move(` + J({ entity: IN, name: 'Indoor' }) + `)`);
  if (await wait(p, `!!${ASK}`, 1500)) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, 'mouse');
  await wait(p, `window.__hass.states['${IN}'].state === 'playing'`, 5000);
  await sleep(800);
  const lead = await p.evaluate(() => window.__ma.G.syncgroup_mock_indoor.members[0]);
  const leadRoom = lead === 'wiim_mock_kitchen' ? KIT : LIV;
  await wait(p, `${row(leadRoom)}?.dataset.act === 'drop'`, 4000);
  const n = await ncalls(p);
  await holdDrop(p, leadRoom);
  if (await wait(p, `!!${ASK}`, 800)) await pointer(p, `${ASK}.querySelector('[data-action="confirm"]')`, 'mouse');
  const failed = await wait(p, `(window.__maEvents ?? []).some((e) => e.ev === 'reform-failed')`, 4000);
  await sleep(4500);
  const c = await since(p, n);
  check('SP leader dropped and the restart fails (group idle): the card still sends one media_play, no resume',
    failed && c.length === 1 && c[0].cmd === 'media_play' && c[0].entity === IN, J({ failed, c, lead }));
  await p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
