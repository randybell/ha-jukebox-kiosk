// Speakers tab: dynamic group members that are playing elsewhere (Randy / Kiosk Dev, jad25).
// With the Test Group pill selected, a configured member playing alone and one synced to another group
// are treated as outside the group (MA's live members only). The card does not add them back.
// Mocks only (dev/mock-ma.js ma=dynout, dev/mock-hass.js). 1024x600.
// Usage: node test/dynamic-members.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`;
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot`;
const OFF = 'media_player.office', KIT = 'media_player.kitchen', LIV = 'media_player.living_room';
const GAR = 'media_player.garage', GST = 'media_player.guest_room', EVERY = 'media_player.test_group';

const CFG = {
  rooms: [
    { entity: LIV, name: 'Lounge' },
    'media_player.kitchen',
    'media_player.garage',
    'media_player.office',
    'media_player.guest_room',
  ],
  library_view: 'rows',
};

async function page() {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&tab=now&spk=dyn&ma=dynout&cfg=${encodeURIComponent(J(CFG))}`);
  await wait('window.__ready === true');
  await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  return { p, ev, wait };
}
const haNames = (t) => t.ev(`for (const [id, s] of Object.entries(__card.hass.states)) if (id.startsWith('media_player.') && !s.attributes.friendly_name.startsWith('HA ')) window.__setAttrs(id, { friendly_name: 'HA ' + s.attributes.friendly_name })`);
async function openSpeakers(t) {
  const r = await t.ev(`(() => { const el = __card.shadowRoot.querySelector('.tab[data-tab="speakers"]'); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  await t.p.touchscreen.tap(r.x, r.y);
  await t.wait(`${SPK}?.store?.loaded && !!${SR}?.querySelector('[data-room] .where')`); await sleep(400);
}
const rowsOf = (t) => t.ev(`(() => {
  const root = ${SR};
  const rows = Object.fromEntries([...root.querySelectorAll('[data-room]')].map((r) => [r.dataset.room, {
    title: r.querySelector('.vn b')?.textContent.trim() ?? '',
    where: r.querySelector('.where')?.textContent.trim() ?? '',
    in: r.classList.contains('in'),
    out: r.classList.contains('out'),
    slideOff: !!r.querySelector('jb-slider')?.disabled,
    muteOff: !!r.querySelector('.vm')?.disabled,
  }]));
  const pill = __card.shadowRoot.querySelector('.pill.sel')?.textContent.replace(/\\s+/g, ' ').trim() ?? '';
  const members = window.__ma.G.syncgroup_test_group.members.slice();
  return { rows, pill, members };
})()`);
const vols = (t) => t.ev(`(() => {
  const s = window.__hass.states;
  const ids = ${J([EVERY, OFF, KIT, LIV, GAR, GST])};
  return Object.fromEntries(ids.map((id) => [id, s[id]?.attributes?.volume_level]));
})()`);
async function sliderTo(t, expr, frac) {
  const r = await t.ev(`(() => { const el = ${expr}; if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, w: b.width, y: b.top + b.height / 2 }; })()`);
  if (!r) throw new Error('no slider: ' + expr);
  const x = r.l + r.w * frac;
  const x0 = x + (frac > 0.5 ? -30 : 30);
  await t.p.mouse.move(x0, r.y); await t.p.mouse.down(); await t.p.mouse.move(x, r.y, { steps: 4 }); await t.p.mouse.up(); await sleep(250);
}
const setMembersCalls = (t, since = 0) => t.ev(`(window.__calls || []).slice(${since}).filter((c) =>
  (c.domain === 'ma' && c.service === 'send_command' && c.data?.command === 'players/cmd/set_members')
  || (typeof c.command === 'string' && c.command === 'players/cmd/set_members')
).length`);
const maSetMembersLog = (t, since = 0) => t.ev(`(window.__maLog || []).slice(${since}).filter((c) => c.command === 'players/cmd/set_members').length`);

{
  const t = await page();
  await haNames(t);
  await openSpeakers(t);

  const snap = await rowsOf(t);
  check('C1 with Test Group selected, the pill count is only the speakers playing in that group now (Office), not the configured members playing elsewhere',
    /· 1 speaker\b/.test(snap.pill) && !/· [23] speakers\b/.test(snap.pill) && J(snap.members) === J(['wiim_mock_office']),
    J({ pill: snap.pill, members: snap.members }));
  check('C2 Office is in the selected group; Kitchen (playing alone) and Living Room (in Indoor) are outside it',
    snap.rows[OFF]?.in === true && snap.rows[OFF]?.out === false
    && snap.rows[KIT]?.out === true && snap.rows[KIT]?.in === false
    && snap.rows[LIV]?.out === true && snap.rows[LIV]?.in === false,
    J({ office: snap.rows[OFF], kitchen: snap.rows[KIT], living: snap.rows[LIV] }));

  check('W1 Kitchen, a dynamic member playing alone, reads "Playing alone · Teardrop"',
    snap.rows[KIT]?.where === 'Playing alone · Teardrop', J(snap.rows[KIT]));
  check('W2 Living Room, a dynamic member synced to Indoor, reads "In Indoor · Dreams"',
    snap.rows[LIV]?.where === 'In Indoor · Dreams', J(snap.rows[LIV]));
  check('W3 Office, the group\'s live member, reads "Leads Test Group" plus the song, not a Home Assistant name',
    /^Leads Test Group · /.test(snap.rows[OFF]?.where ?? '') && !/\bHA\b/.test(snap.rows[OFF]?.where ?? ''), J(snap.rows[OFF]));
  check('W4 no In / Leads / Playing alone line carries a Home Assistant name',
    !Object.values(snap.rows).some((r) => /\bHA\b/.test(r.where ?? '')), J(Object.fromEntries(Object.entries(snap.rows).map(([k, r]) => [k, r.where]))));

  check('N1 Living Room keeps its configured name "Lounge"; the other rows use Music Assistant\'s names, never Home Assistant\'s',
    snap.rows[LIV]?.title === 'Lounge'
    && snap.rows[KIT]?.title === 'Kitchen Speaker'
    && snap.rows[OFF]?.title === 'Office Speaker'
    && snap.rows[GST]?.title === 'Guest Room Speaker'
    && snap.rows[GAR]?.title === 'Garage Speaker'
    && !Object.values(snap.rows).some((r) => /\bHA\b/.test(r.title ?? '')),
    J(Object.fromEntries(Object.entries(snap.rows).map(([k, r]) => [k, r.title]))));

  check('S1 slider rule (dc22af1): Office (in the selected group) and Kitchen (playing alone) and Garage (idle) stay active; Living Room and Guest Room (in Indoor, another group) are greyed out',
    snap.rows[OFF]?.slideOff === false && snap.rows[KIT]?.slideOff === false && snap.rows[GAR]?.slideOff === false
    && snap.rows[LIV]?.slideOff === true && snap.rows[GST]?.slideOff === true,
    J(Object.fromEntries(Object.entries(snap.rows).map(([k, r]) => [k, r.slideOff]))));
  check('S2 mute stays active for a member playing alone and for one synced to another group (and for every other row)',
    snap.rows[KIT]?.muteOff === false && snap.rows[LIV]?.muteOff === false
    && Object.values(snap.rows).every((r) => r.muteOff === false),
    J(Object.fromEntries(Object.entries(snap.rows).map(([k, r]) => [k, r.muteOff]))));

  const v0 = await vols(t);
  const nCalls = await t.ev('(window.__calls || []).length');
  await sliderTo(t, `${SR}.querySelector('[data-main] jb-slider')`, 0.8);
  await t.wait(`Math.abs((window.__hass.states['${EVERY}'].attributes.volume_level ?? 0) - 0.8) < 0.08`);
  const v1 = await vols(t);
  const volCalls = await t.ev(`(window.__calls || []).slice(${nCalls}).filter((c) => c.service === 'volume_set').map((c) => [c.target?.entity_id ?? c.data?.entity_id, c.data?.volume_level])`);
  const onlyGroup = volCalls.length > 0 && volCalls.every((c) => c[0] === EVERY);
  check('V1 the group\'s top slider sends volume_set only to the group entity, not to rooms',
    onlyGroup, J(volCalls));
  check('V2 after the group slider moves, only the speakers playing in that group change (Office); Kitchen (alone), Living Room (in Indoor), Guest Room and Garage stay at their old volume',
    Math.abs((v1[EVERY] ?? 0) - 0.8) < 0.08
    && Math.abs((v1[OFF] ?? 0) - (v1[EVERY] ?? 0)) < 0.08
    && Math.abs((v1[KIT] ?? 0) - (v0[KIT] ?? 0)) < 0.011
    && Math.abs((v1[LIV] ?? 0) - (v0[LIV] ?? 0)) < 0.011
    && Math.abs((v1[GST] ?? 0) - (v0[GST] ?? 0)) < 0.011
    && Math.abs((v1[GAR] ?? 0) - (v0[GAR] ?? 0)) < 0.011,
    J({ v0, v1 }));

  const muteN = await t.ev('(window.__calls || []).length');
  await t.ev(`${SR}.querySelector('[data-room="${KIT}"] .vm').click()`);
  await t.wait(`window.__hass.states['${KIT}'].attributes.is_volume_muted === true`);
  const kitMute = await t.ev(`(window.__calls || []).slice(${muteN}).filter((c) => c.service === 'volume_mute')`);
  check('M1 Kitchen (playing alone) keeps its own mute: the button works and media_player.volume_mute is sent for that room',
    kitMute.some((c) => (c.target?.entity_id ?? c.data?.entity_id) === KIT && c.data?.is_volume_muted === true),
    J(kitMute));

  const muteN2 = await t.ev('(window.__calls || []).length');
  await t.ev(`${SR}.querySelector('[data-room="${LIV}"] .vm').click()`);
  await t.wait(`window.__hass.states['${LIV}'].attributes.is_volume_muted === true`);
  const livMute = await t.ev(`(window.__calls || []).slice(${muteN2}).filter((c) => c.service === 'volume_mute')`);
  check('M2 Living Room (synced to Indoor) keeps its own mute: the button works and media_player.volume_mute is sent for that room',
    livMute.some((c) => (c.target?.entity_id ?? c.data?.entity_id) === LIV && c.data?.is_volume_muted === true),
    J(livMute));

  // Play now on the already-playing group: the card must not send set_members (it never adds a busy member back).
  const beforePlay = await t.ev('(window.__calls || []).length');
  const beforeLog = await t.ev('(window.__maLog || []).length');
  await t.ev(`__card.shadowRoot.querySelector('.tab[data-tab="browse"]').click()`);
  await t.wait(`${SV} && [...${SV}.querySelectorAll('button')].some((x) => x.textContent.trim() === 'Tracks')`);
  await t.ev(`[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks').click()`);
  const BR = `${SV}.querySelector('jb-browse').shadowRoot`;
  const songsReady = await t.wait(`${BR}?.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  check('P0 the Library Tracks list is ready for Play now', songsReady);
  if (songsReady) {
    await t.ev(`${BR}.querySelectorAll('.list .row[data-type="track"]')[0].scrollIntoView({ block: 'center' })`);
    await sleep(150);
    const c = await t.ev(`(() => { const el = ${BR}.querySelectorAll('.list .row[data-type="track"]')[0].querySelector('.rt') || ${BR}.querySelectorAll('.list .row[data-type="track"]')[0]; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await t.p.mouse.click(c.x, c.y);
    const sheet = await t.wait(`${HS}?.querySelector('.it[data-action="replace"]')`, 4000);
    // Run the same Play now action the button uses (a.now ?? a.run). The group is already playing, so the start confirm is not shown.
    await t.ev(`(() => {
      const host = __card.shadowRoot.querySelector('jb-hold-sheet');
      const a = host?.state?.actions?.find((x) => x.id === 'replace' && !x.disabled);
      if (a) (a.now ?? a.run)();
    })()`);
    const played = await t.wait(`(window.__calls || []).slice(${beforePlay}).some((c) => c.service === 'play_media')`, 4000);
    const smCalls = await setMembersCalls(t, beforePlay);
    const smLog = await maSetMembersLog(t, beforeLog);
    const afterCalls = await t.ev(`(window.__calls || []).slice(${beforePlay}).map((c) => [c.domain, c.service, c.data?.command, c.target?.entity_id])`);
    check('P1 Play now on the playing group sends play_media and no players/cmd/set_members call',
      played && smCalls === 0 && smLog === 0, J({ played, smCalls, smLog, sheet, afterCalls }));
  }

  // Back to Speakers: the busy members are still outside, and the live list is still Office only.
  await t.ev(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]').click()`);
  await t.wait(`${SPK}?.store?.loaded && !!${SR}?.querySelector('[data-room] .where')`); await sleep(300);
  const after = await rowsOf(t);
  check('P2 after Play now, Kitchen is still playing alone, Living Room is still in Indoor, and Test Group still has only Office — the card did not add a busy member back',
    J(after.members) === J(['wiim_mock_office'])
    && after.rows[KIT]?.where === 'Playing alone · Teardrop'
    && after.rows[LIV]?.where === 'In Indoor · Dreams'
    && after.rows[KIT]?.out === true && after.rows[LIV]?.out === true
    && /· 1 speaker\b/.test(after.pill),
    J({ pill: after.pill, members: after.members, kitchen: after.rows[KIT]?.where, living: after.rows[LIV]?.where }));

  await t.p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
