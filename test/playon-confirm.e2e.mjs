// Play on confirm (30 Nov 2026: "We need a confirmation dialog that starts play so the menu exits and the playback starts").
// A pick in the Play on list asks first with the card's shared confirm (Cancel / Play now, no close X). Play now selects that
// player, closes the pop-up and plays the item there the same way the item's Play now does (the station question still asks);
// Cancel, Esc or a tap outside the confirm plays nothing and keeps the selected player.
// Mock only (ma=many: seven players). 1024x600 only; touch (tap, hold, swipe), mouse and the physical keyboard. Chromium.
// Usage: node test/playon-confirm.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = (x) => JSON.stringify(x);
const VP = { width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

const ev = (p, s) => p.evaluate(s);
async function wait(p, s, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(60); } return false; }
async function open(q) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport(VP);
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&ma=many${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0 && !!__card.selectedTarget`, 6000);
  return p;
}
const ctr = (p, e) => ev(p, `(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
async function press(p, e, how) {
  // wait until the element is there and laid out; if it never is, fail loudly instead of silently doing nothing
  let r = null; const t0 = Date.now();
  while (Date.now() - t0 < 5000) { r = await ctr(p, e); if (r && r.w > 0 && r.h > 0) break; r = null; await sleep(60); }
  if (!r) throw new Error(`press(${how}): element not ready after 5 s: ${e}`);
  if (how === 'touch') await p.touchscreen.tap(r.x, r.y);
  else if (how === 'hold') { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); }
  else if (how === 'touchhold') { await p.touchscreen.touchStart(r.x, r.y); await sleep(650); await p.touchscreen.touchEnd(); }
  else await p.mouse.click(r.x, r.y);
  return true;
}
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`, SH = `${HR}.querySelector('.sh')`;
const CF = `${HR}.querySelector('.confirm')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, BR = `${SV}.querySelector('jb-browse').shadowRoot`;
const SC = `__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot`;
const plays = (p) => ev(p, `(window.__calls || []).filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').map((c) => [c.data.enqueue, c.target?.entity_id ?? c.data.entity_id])`);
const selName = (p) => ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`);
const entOf = (p, n) => ev(p, `__card.allowedTargets.find((t) => t.name === ${J(n)})?.entity`);
/** the confirm as shown */
const confirm = (p) => ev(p, `(() => { const c = ${CF}; if (!c) return null; const r = c.getBoundingClientRect(), s = ${SH}?.getBoundingClientRect();
  return { kind: c.dataset.kind, role: c.getAttribute('role'), q: c.querySelector('#cf-q')?.textContent.trim(), sub: c.querySelector('.cf-h small')?.textContent.trim(), body: c.querySelector('#cf-b')?.textContent.trim(),
    btns: [...c.querySelectorAll('button')].map((b) => b.textContent.trim()), closeX: [...c.querySelectorAll('button')].filter((b) => b.dataset.action === 'close' || /^close$/i.test(b.getAttribute('aria-label') ?? '')).length,
    minH: Math.min(...[...c.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)), inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    onTop: document.elementsFromPoint ? (() => { const hit = ${HR}.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && c.contains(hit); })() : true,
    sheetUnder: !!s, maxH: getComputedStyle(c).maxHeight,
    // one pop-up at a time: the options pop-up (its list and its X Cancel) is hidden while the confirm asks; one dim, from the pop-up
    sheetShown: !!${SH} && getComputedStyle(${SH}).visibility !== 'hidden', xShown: [...${HR}.querySelectorAll('.sh .it.cancel')].some((b) => b.checkVisibility({ visibilityProperty: true })),
    dims: [...${HR}.querySelectorAll('.bk, .scrim.dim')].filter((d) => { const cs = getComputedStyle(d), b = cs.backgroundColor; return (b !== "rgba(0, 0, 0, 0)" && b !== "transparent") || (cs.backdropFilter && cs.backdropFilter !== "none"); }).length,
    bg: getComputedStyle(c).backgroundColor, sheetBg: getComputedStyle(${SH}).backgroundColor, w: r.width, okW: c.querySelector('.cbtn.ok')?.getBoundingClientRect().width ?? 0, inside: [...c.querySelectorAll('button')].every((b) => { const q = b.getBoundingClientRect(); return q.left >= r.left && q.right <= r.right; }) }; })()`);
/** any other confirm on the screens (the view's own Replace the current queue?, the station question) */
const otherConfirms = (p) => ev(p, `[${BR}, ${SV}].flatMap((r) => [...r.querySelectorAll('.confirm')]).map((c) => c.dataset.kind)`);
const pickRow = (n) => `[...${SH}.querySelectorAll('.its.list .it')].find((b) => b.textContent.trim() === ${J(n)})`;

async function libTrackSheet(p, how) {
  const tr = await ctr(p, `[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks')`);
  if (tr) { await p.mouse.click(tr.x, tr.y); await sleep(200); }
  await wait(p, `${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  await press(p, `${BR}.querySelector('.list .row[data-type="track"] .rt')`, how);
  await wait(p, `!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
}
async function openList(p, how) { await press(p, `${SH}.querySelector('.po')`, how); await wait(p, `!!${SH}?.querySelector('.its.list')`, 2000); await sleep(200); }

const ROWS = encodeURIComponent(J({ library_view: 'rows' }));

// ---------------- Library song: tap, click, mouse hold and touch hold all open the pop-up; a pick asks, Cancel changes nothing, Play now plays there and closes ----------------
for (const how of ['touch', 'mouse', 'hold', 'touchhold']) {
  const p = await open(`&tab=browse&cfg=${ROWS}`);
  await libTrackSheet(p, how);
  const tap = how === 'mouse' || how === 'hold' ? 'mouse' : 'touch';
  const start = await selName(p), all = await ev(p, `__card.allowedTargets.map((t) => t.name)`);
  const item = await ev(p, `${HS}.state?.item?.name`);
  const pick = all.find((n) => n !== start);
  await openList(p, tap);
  await ev(p, `window.__calls = []`);
  await press(p, pickRow(pick), tap); await sleep(400);
  let c = await confirm(p);
  check(`C1 (${how}) a pick in Play on asks first: the shared confirm "Play “${item}”?", Cancel and "Play on ${pick}", no close X`,
    !!c && c.kind === 'playon' && c.role === 'alertdialog' && c.q === `Play “${item}”?` && c.sub === '' && c.body === 'This replaces the current queue for everyone.'
      && J(c.btns) === J(['Cancel', `Play on ${pick}`]) && c.closeX === 0 && c.sheetUnder && c.onTop, J(c));
  check(`C1b (${how}) only the confirm shows: the pop-up with its list and X Cancel is hidden under it, one dim, the same themed surface`,
    !!c && !c.sheetShown && !c.xShown && c.dims <= 1 && c.bg === c.sheetBg && c.inside, J(c));
  check(`C2 (${how}) the confirm fits the 1024x600 screen, buttons at least 48px`, !!c && c.inView && c.minH >= 48, J(c));
  check(`C3 (${how}) while it asks nothing plays and the selected player does not change`, (await plays(p)).length === 0 && (await selName(p)) === start);
  await press(p, `${CF}.querySelector('[data-action="cancel"]')`, tap);
  await wait(p, `!${CF} && !!${SH}?.querySelector('.its.list') && getComputedStyle(${SH}).visibility === 'visible'`, 4000);
  check(`C4 (${how}) Cancel closes the confirm only: nothing plays, the selected player stays, the Play on list shows again`,
    !(await confirm(p)) && (await plays(p)).length === 0 && (await selName(p)) === start && !!(await ev(p, `!!${SH}?.querySelector('.its.list') && getComputedStyle(${SH}).visibility === 'visible'`)));
  await press(p, pickRow(pick), tap); await sleep(400);
  await press(p, `${CF}.querySelector('[data-action="confirm"]')`, tap);
  await wait(p, `(window.__calls || []).some((c) => c.service === 'play_media')`, 3000); await sleep(300);
  const pl = await plays(p), ent = await entOf(p, pick);
  check(`C5 (${how}) Play now selects the picked player, the pop-up and the confirm close, and the item plays there now (replace), with no second question`,
    !(await ev(p, `!!${HS}.state`)) && !(await confirm(p)) && (await selName(p)) === pick && J(pl) === J([['replace', ent]]) && (await otherConfirms(p)).length === 0, J({ pl, ent, other: await otherConfirms(p) }));
  await p.close();
}

// ---------------- a long player name: the button shortens it and stays inside the confirm, at least 48px ----------------
{
  const p = await open(`&tab=browse&cfg=${ROWS}`);
  await libTrackSheet(p, 'mouse');
  const start = await selName(p), all = await ev(p, `__card.allowedTargets.map((t) => t.name)`), pick = all.find((n) => n !== start);
  await openList(p, 'mouse');
  await ev(p, `(() => { const t = __card.allowedTargets.find((x) => x.name === ${J(pick)}); t.name = 'Upstairs Hallway and Guest Bedroom Speakers Together Group'; ${HS}.allowedTargets = [...__card.allowedTargets]; })()`); await sleep(200);
  await press(p, pickRow('Upstairs Hallway and Guest Bedroom Speakers Together Group'), 'mouse'); await sleep(300);
  const c = await confirm(p);
  check('W1 a long player name stays inside the confirm (shortened with …), buttons at least 48px', !!c && c.inside && c.inView && c.minH >= 48 && c.okW <= c.w, J(c));
  await p.close();
}

// ---------------- every pick asks: also when the item's Play now has no no-question shortcut, or there is no Play now ----------------
// (1 Dec 2026: a pick moved the check and the pill, no confirm showed, and the list stayed open over Play now)
for (const mode of ['no-shortcut', 'no-play-now']) {
  const p = await open(`&tab=browse&cfg=${ROWS}`);
  await libTrackSheet(p, 'touch');
  // change the open sheet's own state in place: swapping in a new state object makes the sheet treat it as a new pop-up and close the Play on list
  if (mode === 'no-shortcut') await ev(p, `(() => { for (const a of ${HS}.state.actions) delete a.now; })()`);
  else await ev(p, `(() => { const acts = ${HS}.state.actions; const i = acts.findIndex((a) => a.id === 'replace'); if (i >= 0) acts.splice(i, 1); })()`);
  await ev(p, `${HS}.requestUpdate()`); await sleep(200);
  const start = await selName(p), all = await ev(p, `__card.allowedTargets.map((t) => t.name)`), pick = all.find((n) => n !== start);
  await openList(p, 'touch');
  await ev(p, `window.__calls = []`);
  await press(p, pickRow(pick), 'touch'); await sleep(400);
  const c = await confirm(p);
  check(`P1 (${mode}) a pick asks first: the confirm shows, the list is hidden under it, nothing is selected and nothing plays`,
    !!c && J(c.btns) === J(['Cancel', `Play on ${pick}`]) && !c.sheetShown && (await selName(p)) === start && (await plays(p)).length === 0, J({ c, sel: await selName(p) }));
  await press(p, `${CF}.querySelector('[data-action="cancel"]')`, 'touch');
  await wait(p, `!${CF} && !!${SH}?.querySelector('.its.list')`, 4000);
  check(`P2 (${mode}) Cancel goes back to the list without selecting`, !(await confirm(p)) && (await selName(p)) === start && !!(await ev(p, `!!${SH}?.querySelector('.its.list')`)));
  await press(p, pickRow(pick), 'touch');
  await wait(p, `!!${CF}?.querySelector('[data-action="confirm"]')`, 2000);
  await press(p, `${CF}.querySelector('[data-action="confirm"]')`, 'touch');
  await wait(p, `!${HS}.state && __card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name === ${J(pick)}`, 4000);
  check(`P3 (${mode}) Confirm selects the player and the pop-up closes completely`, !(await ev(p, `!!${HS}.state`)) && !(await confirm(p)) && (await selName(p)) === pick, J({ sel: await selName(p) }));
  await p.close();
}

// ---------------- the keyboard (Esc) and a tap outside: the confirm first, then the pop-up; the already selected player asks too ----------------
{
  const p = await open(`&tab=browse&cfg=${ROWS}`);
  await libTrackSheet(p, 'mouse');
  const start = await selName(p);
  await openList(p, 'mouse');
  await ev(p, `window.__calls = []`);
  await press(p, pickRow(start), 'mouse'); await sleep(300);
  const c = await confirm(p);
  check('K1 a click on the player already selected asks too (Play on that player)', !!c && J(c.btns) === J(['Cancel', `Play on ${start}`]), J(c));
  await p.keyboard.press('Escape'); await sleep(250);
  check('K2 Esc closes the confirm only; the pop-up and its Play on list stay and show again', !(await confirm(p)) && !!(await ev(p, `!!${SH}?.querySelector('.its.list') && getComputedStyle(${SH}).visibility === 'visible'`)));
  await p.keyboard.press('Escape'); await sleep(250);
  check('K3 Esc again closes the pop-up; nothing played, the selected player stayed', !(await ev(p, `!!${HS}.state`)) && (await plays(p)).length === 0 && (await selName(p)) === start);
  await libTrackSheet(p, 'mouse');
  const all = await ev(p, `__card.allowedTargets.map((t) => t.name)`), pick = all.find((n) => n !== start);
  await openList(p, 'touch');
  await press(p, pickRow(pick), 'touch'); await sleep(300);
  await p.touchscreen.tap(20, 300); await sleep(300);
  check('K4 a tap outside the confirm closes it like Cancel: nothing plays, the selected player stays', !(await confirm(p)) && (await plays(p)).length === 0 && (await selName(p)) === start);
  await p.close();
}

// ---------------- a swipe on the Play on list scrolls it and never asks ----------------
{
  const p = await open(`&tab=browse&cfg=${ROWS}`);
  await libTrackSheet(p, 'touch');
  await openList(p, 'touch');
  const L = `${SH}.querySelector('.its.list')`;
  const r = await ctr(p, L);
  await p.touchscreen.touchStart(r.x, r.y + r.h / 3);
  for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(r.x, r.y + r.h / 3 - i * 12); await sleep(16); }
  await p.touchscreen.touchEnd(); await sleep(400);
  check('S1 a swipe on the Play on list does not ask or play', !(await confirm(p)) && (await plays(p)).length === 0 && !!(await ev(p, `!!${L}`)));
  await p.close();
}

// ---------------- Search: a playlist's hold pop-up (Play on from playlists) ----------------
{
  const p = await open('&tab=browse');
  const qb = await ctr(p, `${SV}.querySelector('.qbar')`); await p.mouse.click(qb.x, qb.y); await sleep(300);
  await p.keyboard.type('EAG', { delay: 50 });
  await wait(p, `!!${SV}.querySelector('.row[data-type="playlist"]')`, 6000);
  await press(p, `${SV}.querySelector('.row[data-type="playlist"] .rt')`, 'touchhold');
  await wait(p, `!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
  const start = await selName(p), all = await ev(p, `__card.allowedTargets.map((t) => t.name)`), pick = all.find((n) => n !== start);
  const item = await ev(p, `${HS}.state?.item?.name`);
  await openList(p, 'touch');
  await ev(p, `window.__calls = []`);
  await press(p, pickRow(pick), 'touch'); await sleep(300);
  const c = await confirm(p);
  check('L1 a playlist (Search, touch hold): the pick asks "Play “<playlist>”?" with "Play on <player>", the pop-up hidden under it', !!c && c.q === `Play “${item}”?` && J(c.btns) === J(['Cancel', `Play on ${pick}`]) && !c.sheetShown && !c.xShown, J(c));
  await press(p, `${CF}.querySelector('[data-action="confirm"]')`, 'touch');
  await wait(p, `(window.__calls || []).some((c) => c.service === 'play_media')`, 3000); await sleep(300);
  const pl = await plays(p), ent = await entOf(p, pick);
  check('L2 Play now plays the playlist on the picked player (replace) and the pop-up closes', !(await ev(p, `!!${HS}.state`)) && J(pl) === J([['replace', ent]]) && (await selName(p)) === pick, J({ pl, ent }));
  await p.close();
}

// ---------------- a station: Play now keeps the station question (Replace / Cancel) when the queue has songs ----------------
{
  const p = await open('&layout=separate&tab=browse&lhome=0&radio=lib');
  const B = `__card.shadowRoot.querySelector('jb-browse').shadowRoot`;
  await p.evaluate((b) => [...eval(b).querySelectorAll('[data-cat="radio"]')][0]?.click(), B);
  await wait(p, `!!${B}.querySelector('.tile[data-type="radio"]')`, 5000); await sleep(300);
  const tile = `${B}.querySelector('.tile[data-type="radio"]')`;
  await wait(p, `__card.queue.snap.items.length > 0`, 6000);
  const start = await selName(p), all = await ev(p, `__card.allowedTargets.map((t) => t.name)`), pick = all.find((n) => n !== start);
  for (const answer of ['cancel', 'confirm']) {
    await press(p, tile, 'touch');
    await wait(p, `!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
    await openList(p, 'touch');
    await ev(p, `window.__calls = []`);
    await press(p, pickRow(pick), 'touch'); await sleep(300);
    const c = await confirm(p);
    await press(p, `${CF}.querySelector('[data-action="confirm"]')`, 'touch');
    const asked = await wait(p, `!!${SC}.querySelector('.confirm')`, 3000); await sleep(200);
    const closed = !(await ev(p, `!!${HS}.state`));
    await press(p, `${SC}.querySelector('.confirm [data-action="${answer}"]')`, 'touch');
    if (answer === 'confirm') await wait(p, `(window.__calls || []).some((c) => c.service === 'play_media')`, 3000);
    await sleep(300);
    const pl = await plays(p), ent = await entOf(p, pick);
    if (answer === 'cancel')
      check('R1 a station (tap): Play on asks, Play now closes the pop-up, then the station question asks (queue has songs); its Cancel plays nothing',
        !!c && J(c.btns) === J(['Cancel', `Play on ${pick}`]) && asked && closed && pl.length === 0, J({ c, asked, closed, pl }));
    else
      check('R2 the station question\'s Play then plays the station on the picked player (replace)', asked && closed && J(pl) === J([['replace', ent]]), J({ asked, closed, pl, ent }));
  }
  await p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
