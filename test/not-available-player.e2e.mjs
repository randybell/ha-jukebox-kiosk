// "Not Available" when the configured speaker is gone (2 Dec 2026, jad26): "When any speaker is configured on the backend
// but not available the card should read 'Not Available'. If no media players are configured it would be a configuration error."
// Groups to play on EMPTY: the Player setting is the configured speaker. Once Music Assistant's live feed is in, the card reads
// Not Available (the same <hui-warning> as before) when that Player is missing from Home Assistant, not an MA player, not in MA's
// list, available:false, hide_in_ui:true (even when busy in a group), enabled:false or type 'source'. It never switches to another player.
// Music Assistant's flags decide; Home Assistant's state 'unavailable' is not used. synced_to / active_group alone = busy, not gone.
// Groups set (jad26 ruling, per speaker): a configured speaker that is not available keeps a pill that reads "Not Available"; it
// can't be selected, auto-picked or played on; every other speaker works. All unavailable: the whole card reads Not Available. Mocks only (dev/mock-hass.js, dev/mock-ma.js). 1024x600.
// Groups empty: option A: a saved or tapped pick on another player never keeps the card working.
// Usage: node test/not-available-player.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + JSON.stringify(info) : ''}`); }

const ZA = 'media_player.zone_a', ZA_ID = 'mock_solo_zone_a', EV = 'media_player.test_group', CAST = 'media_player.kitchen_2';
const OFFICE = 'media_player.office';
const MISSING = 'media_player.does_not_exist';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

// first-load snapshot patches for window.__ma.players (applied before the card mounts)
const PATCH = {
  hidden: "return orig().map((p) => p.player_id === 'mock_solo_zone_a' ? { ...p, hide_in_ui: true } : p);",
  unavail: "return orig().map((p) => p.player_id === 'mock_solo_zone_a' ? { ...p, available: false } : p);",
  disabled: "return orig().map((p) => p.player_id === 'mock_solo_zone_a' ? { ...p, enabled: false } : p);",
  source: "return orig().map((p) => p.player_id === 'mock_solo_zone_a' ? { ...p, type: 'source' } : p);",
  absent: "return orig().filter((p) => p.player_id !== 'mock_solo_zone_a');",
  'only-hidden': "return orig().filter((p) => p.player_id === 'mock_solo_zone_a').map((p) => ({ ...p, hide_in_ui: true }));",
  'only-unavail': "return orig().filter((p) => p.player_id === 'mock_solo_zone_a').map((p) => ({ ...p, available: false }));",
  'only-disabled': "return orig().filter((p) => p.player_id === 'mock_solo_zone_a').map((p) => ({ ...p, enabled: false }));",
  'only-source': "return orig().filter((p) => p.player_id === 'mock_solo_zone_a').map((p) => ({ ...p, type: 'source' }));",
};

async function open(qs) {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s, a) => p.evaluate(s, a);
  const wait = async (s, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&tab=now&${qs}`);
  await wait('window.__ready === true && __card.speakers?.live?.ready === true');
  await ev(() => { window.__naRestore = []; });
  return { p, ev, wait };
}

const SNAP = (tag) => `(() => {
  const el = document.querySelector('jukebox-card[data-na="${tag}"]'); if (!el) return { missing: true };
  const w = el.shadowRoot?.querySelector('hui-warning');
  const all = (el.shadowRoot?.textContent ?? '').replace(/\\s+/g, ' ').trim();
  return { hasWarning: !!w, warning: (w?.textContent ?? '').replace(/\\s+/g, ' ').trim(), all, pills: !!el.shadowRoot?.querySelector('.pill'),
    entity: el._config?.entity ?? '', ready: !!el.speakers?.live?.ready, player: el.player(), sel: el.selectedTarget,
    na: [...(el.shadowRoot?.querySelectorAll('.pill[data-na]') ?? [])].map((b) => ({ e: b.dataset.na, t: b.textContent.replace(/\\s+/g, ' ').trim(), dis: b.disabled, grey: b.classList.contains('ma-off') })),
    sheetTargets: (el.shadowRoot?.querySelector('jb-hold-sheet')?.allowedTargets ?? []).map((t) => t.entity), allowed: (el.allowedTargets ?? []).map((t) => t.entity), vp: [innerWidth, innerHeight] };
})()`;

/** mount a fresh card. patch = key of PATCH (first load). hassMut = JS body run on a copy of hass. */
async function mount(t, { cfg, patch, hassMut, waitLive = true, tag, keepSaved = false }) {
  await t.ev(async ({ cfg, patchFn, hassMut, waitLive, tag, keepSaved }) => {
    for (const fn of window.__naRestore.splice(0).reverse()) fn();
    document.querySelectorAll('jukebox-card[data-na]').forEach((e) => e.remove());
    if (!keepSaved) try { localStorage.removeItem('jukebox-card:target:v1'); } catch (e) {}
    if (patchFn) {
      const orig = window.__ma.players.bind(window.__ma);
      window.__ma.players = () => (new Function('orig', patchFn))(orig);
      window.__naRestore.push(() => { window.__ma.players = orig; });
    }
    const el = document.createElement('jukebox-card');
    el.setAttribute('data-na', tag);
    el.style.cssText = 'display:block;position:fixed;left:0;top:0;width:1024px;height:600px;z-index:9999;background:var(--card-background-color,#111)';
    el.setConfig({ type: 'custom:jukebox-card', ...cfg });
    let hass = window.__hass;
    if (hassMut) { hass = { ...window.__hass, states: { ...window.__hass.states }, entities: { ...window.__hass.entities } }; (new Function('hass', hassMut))(hass); }
    el.hass = hass;
    document.body.append(el);
    await el.updateComplete;
    if (waitLive) {
      const s = Date.now();
      while (Date.now() - s < 8000 && !el.speakers?.live?.ready) { await new Promise((r) => setTimeout(r, 50)); el.hass = el.hass; await el.updateComplete; }
    }
    if (waitLive) await new Promise((r) => setTimeout(r, 150));
  }, { cfg, patchFn: patch ? PATCH[patch] : null, hassMut: hassMut ?? null, waitLive, tag, keepSaved });
}
const snap = (t, tag) => t.ev(SNAP(tag));
/** edit the card's own hass: JS body gets (hass) copies */
const editHass = (t, tag, body) => t.ev(async ({ tag, body }) => {
  const el = document.querySelector(`jukebox-card[data-na="${tag}"]`);
  const hass = { ...el.hass, states: { ...el.hass.states }, entities: { ...el.hass.entities } };
  (new Function('hass', body))(hass);
  el.hass = hass; await el.updateComplete; await new Promise((r) => setTimeout(r, 300));
}, { tag, body });
const push = async (t, id, patch) => { await t.ev(({ id, patch }) => window.__live.push(id, patch), { id, patch }); await sleep(400); };

const isNA = (s) => s.hasWarning && s.warning === 'Not Available' && !s.pills && !/media_player|Entity not available/i.test(s.all);
const isCard = (s) => !s.hasWarning && s.pills;
const stayed = (s, eid) => s.entity === eid && s.player === ''; // never switched to another player

// ================= page 1: ma=many&nonma=1 (Zone A..D, Test Group, a non-MA media_player.kitchen_2) =================
const T = await open('ma=many&nonma=1');
const fresh = (t, n, o) => mount(t, { ...o, tag: n });

// ---- E: hidden in MA ----
await fresh(T, 'e6', { cfg: { entity: ZA, targets: [] }, patch: 'only-hidden' });
let s = await snap(T, 'e6');
check('E6 first load: Groups empty, the Player is the only MA player and hidden in MA: Not Available', isNA(s) && stayed(s, ZA) && s.vp[0] === 1024 && s.vp[1] === 600, s);

await fresh(T, 'e1', { cfg: { entity: ZA, targets: [] } });
const e1before = await snap(T, 'e1');
await push(T, ZA_ID, { hide_in_ui: true });
s = await snap(T, 'e1');
check('E1 later: Groups empty, the Player becomes hidden in MA (other players remain): Not Available, no switch to another player', isCard(e1before) && isNA(s) && stayed(s, ZA) && s.allowed.length > 0, { e1before, s });

await fresh(T, 'e5', { cfg: { entity: ZA, targets: [] }, patch: 'hidden' });
s = await snap(T, 'e5');
check('E5 first load: Groups empty, the Player hidden in MA, other players shown: Not Available, no switch', isNA(s) && stayed(s, ZA) && s.allowed.length > 0 && !s.allowed.includes(ZA), s);

// ---- D: unavailable in MA ----
await fresh(T, 'd6', { cfg: { entity: ZA, targets: [] }, patch: 'only-unavail' });
s = await snap(T, 'd6');
check('D6 first load: Groups empty, the Player is the only MA player and available:false: Not Available', isNA(s) && stayed(s, ZA), s);

await fresh(T, 'd1', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { available: false });
s = await snap(T, 'd1');
check('D1 later: Groups empty, the Player becomes available:false (other players remain): Not Available, no switch', isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);

await fresh(T, 'd5', { cfg: { entity: ZA, targets: [] }, patch: 'unavail' });
s = await snap(T, 'd5');
check('D5 first load: Groups empty, the Player available:false, other players available: Not Available, no switch', isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);

// ---- enabled:false, type 'source', not in MA's list ----
await fresh(T, 'en1', { cfg: { entity: ZA, targets: [] }, patch: 'only-disabled' });
s = await snap(T, 'en1');
check("EN1 first load: Groups empty, the Player is the only MA player and enabled:false: Not Available", isNA(s) && stayed(s, ZA), s);
await fresh(T, 'en2', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { enabled: false });
s = await snap(T, 'en2');
check('EN2 later: Groups empty, the Player becomes enabled:false (others remain): Not Available, no switch', isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);
await fresh(T, 'en3', { cfg: { entity: ZA, targets: [] }, patch: 'disabled' });
s = await snap(T, 'en3');
check('EN3 first load: Groups empty, the Player enabled:false, others shown: Not Available, no switch', isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);

await fresh(T, 'so1', { cfg: { entity: ZA, targets: [] }, patch: 'only-source' });
s = await snap(T, 'so1');
check("SO1 first load: Groups empty, the Player is the only MA player and type 'source': Not Available", isNA(s) && stayed(s, ZA), s);
await fresh(T, 'so2', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { type: 'source' });
s = await snap(T, 'so2');
check("SO2 later: Groups empty, the Player becomes type 'source' (others remain): Not Available, no switch", isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);
await fresh(T, 'so3', { cfg: { entity: ZA, targets: [] }, patch: 'source' });
s = await snap(T, 'so3');
check("SO3 first load: Groups empty, the Player type 'source', others shown: Not Available, no switch", isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);

await fresh(T, 'ab1', { cfg: { entity: ZA, targets: [] }, patch: 'absent' });
s = await snap(T, 'ab1');
check("AB1 first load: Groups empty, the Player (an MA player in HA) is not in MA's list, others shown: Not Available, no switch", isNA(s) && stayed(s, ZA) && s.allowed.length > 0, s);

// ---- F / N7b: not an MA player ----
await fresh(T, 'f1', { cfg: { entity: CAST, targets: [] } });
s = await snap(T, 'f1');
check('F1/N7b Groups empty, the Player is not a Music Assistant player, other MA players exist: Not Available, no switch', isNA(s) && stayed(s, CAST) && s.allowed.length > 0 && !s.allowed.includes(CAST), s);

// ---- B2: missing from HA ----
await fresh(T, 'b2', { cfg: { entity: MISSING, targets: [] }, hassMut: `delete hass.states['${MISSING}'];` });
s = await snap(T, 'b2');
check('B2 Groups empty, the Player is missing from Home Assistant, live list arrives (other MA players): Not Available, no switch', isNA(s) && stayed(s, MISSING) && s.allowed.length > 0, s);
await fresh(T, 'b2i', { cfg: { entity: MISSING, targets: [] }, hassMut: `delete hass.states['${MISSING}'];`, waitLive: false });
s = await snap(T, 'b2i');
check('B1 Groups empty, the Player is missing from Home Assistant, before the live list: Not Available (as before)', isNA(s), s);
await fresh(T, 'b6', { cfg: { entity: ZA, targets: [] } });
await editHass(T, 'b6', `delete hass.states['${ZA}'];`);
s = await snap(T, 'b6');
check('B6 later: Groups empty, the Player disappears from Home Assistant (other players remain): Not Available, no switch', isNA(s) && stayed(s, ZA), s);

// ---- Q2/Q4b: HA state "unavailable" is never used ----
await fresh(T, 'c1', { cfg: { entity: ZA, targets: [] }, hassMut: `hass.states['${ZA}'] = { ...hass.states['${ZA}'], state: 'unavailable' };` });
s = await snap(T, 'c1');
check("C1 Groups empty, HA state 'unavailable' but Music Assistant says it is fine: the card still works (HA state is not used)", isCard(s) && s.entity === ZA, s);
await fresh(T, 'c2', { cfg: { entity: ZA, targets: [ZA] }, hassMut: `hass.states['${ZA}'] = { ...hass.states['${ZA}'], state: 'unavailable' };` });
s = await snap(T, 'c2');
check("C2 Groups set to the Player, HA state 'unavailable', MA fine: unchanged, the card works", isCard(s) && s.entity === ZA, s);

// ---- Q4a: nothing new before the feed loads ----
await fresh(T, 'q4a', { cfg: { entity: ZA, targets: [] }, patch: 'only-hidden', waitLive: false });
s = await snap(T, 'q4a');
check('Q4a before MA\'s feed loads, a Player hidden in MA renders as before (no Not Available yet, no loading state)', !s.ready && !s.hasWarning && s.entity === ZA, s);

// ---- Groups set: all unavailable = whole card Not Available; some = per-speaker pills ----
await fresh(T, 'g1', { cfg: { entity: ZA, targets: [ZA] } });
await push(T, ZA_ID, { hide_in_ui: true });
s = await snap(T, 'g1');
check('G1 Groups set to only the Player, then hidden in MA: Not Available (as before)', isNA(s) && s.entity === ZA, s);
await fresh(T, 'g2', { cfg: { entity: ZA, targets: [ZA, EV] } });
await push(T, ZA_ID, { hide_in_ui: true });
s = await snap(T, 'g2');
check('G2 Groups set to Player + Test Group, Player hidden: the card renders on the usable one, and the hidden one keeps a pill reading Not Available', isCard(s) && s.allowed.includes(EV) && !s.allowed.includes(ZA) && s.na.some((x) => x.e === ZA && /Not Available/.test(x.t) && x.dis), s);
await fresh(T, 'g3', { cfg: { entity: CAST, targets: [CAST] } });
s = await snap(T, 'g3');
check('G3 Groups set to only a non-MA player: Not Available (as before)', isNA(s) && s.entity === CAST, s);
await fresh(T, 'g4', { cfg: { entity: CAST, targets: [CAST, EV] } });
s = await snap(T, 'g4');
check('G4 Groups set to a non-MA player + Test Group: the card renders on Test Group, the non-MA one keeps a pill reading Not Available', isCard(s) && s.allowed.includes(EV) && s.na.some((x) => x.e === CAST && /Not Available/.test(x.t) && x.dis), s);
await fresh(T, 'g5', { cfg: { entity: ZA, targets: [ZA, EV] }, patch: 'hidden' });
s = await snap(T, 'g5');
check('G5 Groups set, Player hidden at first load, Test Group usable: renders, the hidden one keeps a pill reading Not Available', isCard(s) && s.allowed.includes(EV) && s.na.some((x) => x.e === ZA && /Not Available/.test(x.t)), s);

// ---- the Player works: no change ----
await fresh(T, 'ok1', { cfg: { entity: ZA, targets: [] } });
s = await snap(T, 'ok1');
check('OK1 Groups empty, the Player is usable: the card works on the Player', isCard(s) && s.entity === ZA && s.player === ZA, s);

// ---- recovery (Groups empty): the Player comes back, the card is back ----
await fresh(T, 'r1', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { hide_in_ui: true });
const r1na = await snap(T, 'r1');
await push(T, ZA_ID, { hide_in_ui: false });
s = await snap(T, 'r1');
check('R1 recovery: hidden in MA -> Not Available -> shown again: the card works again on the Player', isNA(r1na) && isCard(s) && s.entity === ZA && s.player === ZA && s.allowed.includes(ZA), { r1na, s });
await fresh(T, 'r2', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { available: false });
const r2na = await snap(T, 'r2');
await push(T, ZA_ID, { available: true });
s = await snap(T, 'r2');
check('R2 recovery: available:false -> Not Available -> available:true: the card works again on the Player', isNA(r2na) && isCard(s) && s.player === ZA, { r2na, s });
await fresh(T, 'r3', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { enabled: false });
const r3na = await snap(T, 'r3');
await push(T, ZA_ID, { enabled: true });
s = await snap(T, 'r3');
check('R3 recovery: enabled:false -> Not Available -> enabled:true: the card works again on the Player', isNA(r3na) && isCard(s) && s.player === ZA, { r3na, s });
await fresh(T, 'r4', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { type: 'source' });
const r4na = await snap(T, 'r4');
await push(T, ZA_ID, { type: 'player' });
s = await snap(T, 'r4');
check("R4 recovery: type 'source' -> Not Available -> 'player': the card works again on the Player", isNA(r4na) && isCard(s) && s.player === ZA, { r4na, s });
await fresh(T, 'r5', { cfg: { entity: ZA, targets: [] } });
const za = await T.ev((ZA) => structuredClone(window.__hass.states[ZA]), ZA);
await editHass(T, 'r5', `delete hass.states['${ZA}'];`);
const r5na = await snap(T, 'r5');
await T.ev(async ({ ZA, za }) => {
  const el = document.querySelector('jukebox-card[data-na="r5"]');
  el.hass = { ...el.hass, states: { ...el.hass.states, [ZA]: za }, entities: { ...el.hass.entities } }; await el.updateComplete; await new Promise((r) => setTimeout(r, 400));
}, { ZA, za });
s = await snap(T, 'r5');
check('R5 recovery: missing from Home Assistant -> Not Available -> back in Home Assistant: the card works again on the Player', isNA(r5na) && isCard(s) && s.player === ZA, { r5na, s });
await fresh(T, 'r6', { cfg: { entity: CAST, targets: [] } });
const r6na = await snap(T, 'r6');
await T.ev(async (CAST) => {
  const el = document.querySelector('jukebox-card[data-na="r6"]');
  el.hass = { ...el.hass, entities: { ...el.hass.entities, [CAST]: { ...(el.hass.entities[CAST] ?? {}), entity_id: CAST, platform: 'music_assistant' } } };
  await el.updateComplete; await new Promise((r) => setTimeout(r, 400));
}, CAST);
s = await snap(T, 'r6');
check('R6 recovery: not an MA player -> Not Available -> Home Assistant\'s registry now says Music Assistant: no longer judged by the registry, the card works again', isNA(r6na) && isCard(s), { r6na, s });

// ---- Groups empty, option A: a saved or tapped pick never keeps the card working ----
await fresh(T, 'q1', { cfg: { entity: ZA, targets: [] } });
await T.ev(() => { localStorage.setItem('jukebox-card:target:v1', 'media_player.test_group'); });
// Phase 1.5: a card alone on its page reads the shared saved key. The dev page also holds its own demo card, which would
// make the card under test one of two cards (each with its own key), so take the demo card off the page for this reload.
await T.ev(() => { window.__qa1Others = [...document.querySelectorAll('jukebox-card')].filter((e) => !e.hasAttribute('data-na')).map((e) => [e, e.parentNode, e.nextSibling]); for (const [e] of window.__qa1Others) e.remove(); });
await fresh(T, 'q1', { cfg: { entity: ZA, targets: [] }, keepSaved: true });
const q1before = await snap(T, 'q1');
await push(T, ZA_ID, { hide_in_ui: true });
s = await snap(T, 'q1');
await T.ev(() => { for (const [e, par, next] of window.__qa1Others ?? []) par?.insertBefore(e, next && next.parentNode === par ? next : null); });
check('QA1 Groups empty, saved pick on Test Group, then the Player is hidden in MA: Not Available (option A), no switch', q1before.entity === EV && isNA(s) && stayed(s, ZA), { q1before, s });
await fresh(T, 'q2', { cfg: { entity: ZA, targets: [] } });
await T.ev(() => { const el = document.querySelector('jukebox-card[data-na="q2"]'); const t = el.allowedTargets.find((x) => x.entity === 'media_player.test_group'); el.shadowRoot.querySelector('.np')?.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true })); });
await sleep(300);
const q2before = await snap(T, 'q2');
await push(T, ZA_ID, { available: false });
s = await snap(T, 'q2');
check('QA2 Groups empty, tapped pick on Test Group, then the Player is unavailable: Not Available (option A), no switch', q2before.entity === EV && isNA(s) && stayed(s, ZA), { q2before, s });
await fresh(T, 'q3', { cfg: { entity: ZA, targets: [] }, patch: 'hidden', keepSaved: true });
s = await snap(T, 'q3');
check('QA3 Groups empty, first load with a saved pick (Test Group) and the Player already hidden: Not Available', isNA(s) && stayed(s, ZA), s);

// ---- no media players configured: Home Assistant's configuration error ----
{
  const errs = await T.ev(() => { const el = document.createElement('jukebox-card'); const out = [];
    for (const cfg of [{}, { entity: '' }, { targets: [] }, { entity: null, targets: [] }]) { try { el.setConfig({ type: 'custom:jukebox-card', ...cfg }); out.push('ok'); } catch (e) { out.push(e.message); } }
    return out; });
  check('CE1 no media players configured: setConfig throws the configuration error, never a card', errs.every((e) => e === 'Specify an entity from within the media_player domain'), errs);
}

// ---- Groups set: per speaker ----
const GS = [ZA, EV, 'media_player.zone_b'];
const naOf = (s, e) => s.na.find((x) => x.e === e);
const naOk = (s, e) => { const n = naOf(s, e); return !!n && /Not Available/.test(n.t) && n.dis && n.grey && !s.allowed.includes(e) && !s.sheetTargets.includes(e); };
await fresh(T, 'ps1', { cfg: { entity: EV, targets: GS } });
const ps1b = await snap(T, 'ps1');
await push(T, ZA_ID, { hide_in_ui: true });
s = await snap(T, 'ps1');
check('PS1 Groups set, one speaker becomes hidden: its pill stays and reads "Not Available" (disabled, greyed); the others keep working', !naOf(ps1b, ZA) && naOk(s, ZA) && isCard(s) && !s.hasWarning && s.allowed.includes(EV) && s.allowed.includes('media_player.zone_b') && /Zone A/.test(naOf(s, ZA).t), { ps1b, s });
await T.ev(() => { const el = document.querySelector('jukebox-card[data-na="ps1"]'); el.shadowRoot.querySelector('.pill[data-na]')?.click(); el.shadowRoot.querySelector('.np')?.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: 'mock_solo_zone_a' }, bubbles: true, composed: true })); });
await sleep(300);
const ps2 = await snap(T, 'ps1');
check('PS2 the Not Available pill can\'t be selected: a tap does nothing and selecting its id is ignored', ps2.sel === s.sel && ps2.entity === s.entity && ps2.entity !== ZA, { before: s.sel, after: ps2.sel });
await T.ev(() => { const el = document.querySelector('jukebox-card[data-na="ps1"]'); const t = el.allowedTargets.find((x) => x.entity === 'media_player.zone_b'); el.shadowRoot.querySelector('.np')?.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true })); });
await sleep(300);
s = await snap(T, 'ps1');
check('PS3 another speaker on the list is still selectable while one reads Not Available', s.entity === 'media_player.zone_b' && naOk(s, ZA), s);
await push(T, ZA_ID, { hide_in_ui: false });
s = await snap(T, 'ps1');
check('PS4 recovery: the speaker is shown again: its pill no longer reads Not Available and it is on the list again', !naOf(s, ZA) && s.allowed.includes(ZA) && isCard(s), s);
await T.ev(() => { localStorage.setItem('jukebox-card:target:v1', 'media_player.zone_a'); });
await fresh(T, 'ps5', { cfg: { entity: ZA, targets: GS }, patch: 'unavail', keepSaved: true });
s = await snap(T, 'ps5');
check('PS5 never auto-picked: saved pick and Player setting are the unavailable speaker, first load: another speaker is selected, its pill reads Not Available', s.entity !== ZA && s.sel && naOk(s, ZA) && isCard(s), s);
for (const [tag, patch, why] of [['ps6', 'disabled', 'enabled:false'], ['ps7', 'source', "type 'source'"], ['ps8', 'absent', "not in MA's list"], ['ps9', 'hidden', 'hidden']]) {
  await fresh(T, tag, { cfg: { entity: EV, targets: GS }, patch });
  s = await snap(T, tag);
  check(`${tag.toUpperCase()} Groups set, first load, one speaker ${why}: its pill reads Not Available; the card works`, naOk(s, ZA) && isCard(s), s);
}
await fresh(T, 'ps10', { cfg: { entity: EV, targets: [MISSING, EV] }, hassMut: `delete hass.states['${MISSING}'];` });
s = await snap(T, 'ps10');
check('PS10 Groups set, one entry missing from Home Assistant: its pill reads Not Available (no entity id shown); the card works', naOk(s, MISSING) && !/media_player/.test(naOf(s, MISSING).t) && isCard(s), s);
await fresh(T, 'ps11', { cfg: { entity: EV, targets: [CAST, EV] } });
s = await snap(T, 'ps11');
check('PS11 Groups set, one entry not a Music Assistant player: its pill reads Not Available; the card works on Test Group', naOk(s, CAST) && isCard(s) && s.entity === EV, s);
await fresh(T, 'ps12', { cfg: { entity: EV, targets: GS } });
await push(T, ZA_ID, { synced_to: 'syncgroup_test_group', hide_in_ui: false });
s = await snap(T, 'ps12');
check('PS12 Groups set, a speaker busy (synced_to) and not hidden is available: no Not Available pill', !naOf(s, ZA) && isCard(s), s);
await fresh(T, 'ps13', { cfg: { entity: EV, targets: GS } });
await push(T, ZA_ID, { active_group: 'syncgroup_test_group', hide_in_ui: true });
s = await snap(T, 'ps13');
check('PS13 Groups set, a speaker hidden and busy (active_group): its pill reads Not Available', naOk(s, ZA) && isCard(s), s);
await fresh(T, 'ps14', { cfg: { entity: EV, targets: GS }, hassMut: `hass.states['${ZA}'] = { ...hass.states['${ZA}'], state: 'unavailable' };` });
s = await snap(T, 'ps14');
check("PS14 Groups set, HA state 'unavailable' but MA says fine: no Not Available pill (HA state is not used)", !naOf(s, ZA) && s.allowed.includes(ZA) && isCard(s), s);
await fresh(T, 'ps15', { cfg: { entity: EV, targets: GS }, patch: 'hidden', waitLive: false });
s = await snap(T, 'ps15');
check('PS15 before Music Assistant\'s feed loads: no Not Available pill and no new loading state (as today)', !s.ready && !s.na.length && !s.hasWarning, s);
await fresh(T, 'ps16', { cfg: { entity: ZA, targets: [ZA, CAST] }, patch: 'hidden' });
s = await snap(T, 'ps16');
check('PS16 Groups set, every configured speaker unavailable: the whole card reads Not Available', isNA(s), s);

// ---- busy (synced_to / active_group) is not gone; hidden always is, even when busy ----
await fresh(T, 'bz0', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { synced_to: 'mock_group_test_group', hide_in_ui: false });
s = await snap(T, 'bz0');
check('BZ0 Groups empty, the Player is busy (synced_to) and not hidden: never Not Available (the card stays usable; the busy Player is off the list so another player may be picked)', isCard(s) && s.player !== '', s);
await fresh(T, 'bz0b', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { active_group: 'mock_group_test_group', hide_in_ui: false });
s = await snap(T, 'bz0b');
check('BZ0b Groups empty, the Player is busy (active_group) and not hidden: never Not Available (the card stays usable; the busy Player is off the list so another player may be picked)', isCard(s) && s.player !== '', s);
await fresh(T, 'hb1', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { hide_in_ui: true, synced_to: 'mock_group_test_group' });
s = await snap(T, 'hb1');
check('HB1 Groups empty, the Player is hidden in MA and busy (synced_to): Not Available (hidden always, even when busy)', isNA(s) && stayed(s, ZA), s);
await fresh(T, 'hb2', { cfg: { entity: ZA, targets: [] } });
await push(T, ZA_ID, { hide_in_ui: true, active_group: 'mock_group_test_group' });
s = await snap(T, 'hb2');
check('HB2 Groups empty, the Player is hidden in MA and busy (active_group): Not Available (hidden always, even when busy)', isNA(s) && stayed(s, ZA), s);

await T.p.close();

// ================= page 2: ma=rooms (Office leads a playing Test Group; Office is hidden in MA by default) =================
const R = await open('ma=rooms');
await fresh(R, 'bz1', { cfg: { entity: OFFICE, targets: [] } });
const bz = await R.ev(() => { const o = [...__card.speakers.players.values()].find((p) => p.player_id.includes('office')); return o && { id: o.player_id, hide: o.hide_in_ui, grp: o.active_group, sync: o.synced_to, state: o.playback_state }; });
s = await snap(R, 'bz1');
check('BZ1 Groups empty, the Player (Office, hidden in MA) is busy inside a playing Test Group: Not Available (hidden always, even when busy)', isNA(s) && stayed(s, OFFICE), { bz, s });
await R.ev(({ id }) => {
  const orig = window.__ma.players.bind(window.__ma);
  window.__ma.players = () => orig().map((p) => p.player_id === id ? { ...p, hide_in_ui: false } : p);
  window.__live.push(id, { hide_in_ui: false });
}, { id: bz.id });
await fresh(R, 'bz2', { cfg: { entity: OFFICE, targets: [] } });
s = await snap(R, 'bz2');
const bz2 = await R.ev(() => { const o = [...__card.speakers.players.values()].find((p) => p.player_id.includes('office')); return o && { id: o.player_id, hide: o.hide_in_ui, grp: o.active_group, sync: o.synced_to, state: o.playback_state }; });
check('BZ2 Groups empty, the Player (Office, not hidden) is busy inside a playing Test Group: never Not Available (the card stays usable)', isCard(s) && s.player !== '' && bz2 && !bz2.hide && !!(bz2.grp || bz2.sync), { bz2, s });
await R.p.close();

// ================= page 3: Speakers tab rows (dynamic mode, ma=dynout, configured rooms) =================
{
  const ROOMS = { rooms: ['media_player.living_room', 'media_player.kitchen', 'media_player.garage', 'media_player.office', 'media_player.guest_room'] };
  const W = await open(`spk=dyn&ma=dynout&cfg=${encodeURIComponent(JSON.stringify(ROOMS))}`);
  const SR = `__card.shadowRoot.querySelector('jb-speakers').shadowRoot`;
  await W.ev(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]').click()`);
  await W.wait(`!!${SR}?.querySelector('.vr.room[data-room="media_player.kitchen"]')`);
  await sleep(400);
  const row = (e) => W.ev(`(() => { const r = ${SR}.querySelector('.vr.room[data-room="${e}"]'); if (!r) return null;
    return { where: r.querySelector('.where')?.textContent.trim(), act: r.dataset.act, off: r.classList.contains('off'), slider: !r.querySelector('jb-slider')?.disabled, mute: !r.querySelector('.vm')?.disabled }; })()`);
  const rows0 = await W.ev(`[...${SR}.querySelectorAll('.vr.room')].map((r) => r.querySelector('.where')?.textContent.trim())`);
  check('RW0 rooms Music Assistant hides inside its groups (hide_in_ui) do not read Not Available on the Speakers tab', rows0.length >= 4 && !rows0.includes('Not Available'), rows0);
  const k0 = await row('media_player.kitchen');
  await W.ev(`window.__live.push('wiim_mock_kitchen', { available: false })`);
  await W.wait(`${SR}.querySelector('.vr.room[data-room="media_player.kitchen"] .where')?.textContent.trim() === 'Not Available'`, 4000);
  const k1 = await row('media_player.kitchen');
  const g1 = await row('media_player.garage');
  check('RW1 a room speaker that becomes unavailable reads "Not Available" on its row, greyed, with no Join / Drop, no slider and no mute', k1?.where === 'Not Available' && k1.act === '' && k1.off && !k1.slider && !k1.mute, { k0, k1 });
  check('RW2 the other rows keep working', !!g1 && g1.where !== 'Not Available', g1);
  await W.ev(`(() => { const r = ${SR}.querySelector('.vr.room[data-room="media_player.kitchen"]'); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true })); })()`);
  await sleep(300);
  const sheet = await W.ev(`!!__card._sheet`);
  check('RW3 holding (context menu) an unavailable row opens nothing: it can\'t be joined or acted on', !sheet, sheet);
  await W.ev(`window.__live.push('wiim_mock_kitchen', { available: true })`);
  await W.wait(`${SR}.querySelector('.vr.room[data-room="media_player.kitchen"] .where')?.textContent.trim() !== 'Not Available'`, 4000);
  const k2 = await row('media_player.kitchen');
  check('RW4 recovery: the speaker is available again: its row is back to normal', k2?.where !== 'Not Available' && !k2.off, k2);
  await W.ev(`window.__live.push('wiim_mock_garage', { enabled: false })`);
  await W.wait(`${SR}.querySelector('.vr.room[data-room="media_player.garage"] .where')?.textContent.trim() === 'Not Available'`, 4000);
  const g2 = await row('media_player.garage');
  check('RW5 a room speaker that is disabled in Music Assistant (enabled:false) reads Not Available', g2?.where === 'Not Available' && g2.act === '', g2);
  await W.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
