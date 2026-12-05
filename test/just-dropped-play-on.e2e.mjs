// jad30 (JAD-23: "I dropped Guest Room and it was not listed on the play-on menu"). Groups to play on is empty, so Play on is
// every player and group Music Assistant shows (SOW Part 2; MA helpers/players.ts playerVisible: not a member of a group), live
// from its feed, with a check on the selected one and nobody listed twice. A speaker just dropped from a group is no longer a
// member and shows at once. Music Assistant's server derives a member's synced_to / active_group from the group
// (models/player_state.py), but the feed delivers the group's update and the speaker's own as separate events, so the speaker
// can still name its old group or leader for a moment (or for good when its event is missed). Shapes, fed to the card the way
// the live feed does (player_updated events), mock only, generic names (many-rooms mock, Test Group led by Office):
//   clean            the group drops it, the speaker reports active_group null and synced_to null
//   lag-active_group the group drops it; the speaker still names the group in active_group
//   lag-synced_to    the group drops it; the speaker still names the leader in synced_to
//   lag-both         the group drops it; the speaker still names both
//   idle-group       the group drops it, but another powered-on, idle group still lists it: Music Assistant's server stamps
//                    active_group on it (models/player_state.py _active_group needs the group powered or in an active session, not
//                    playing), so Music Assistant's own list keeps it out and so does the card (it copies playerVisible exactly)
//   still-member     the group still lists it (not dropped): it stays off the list
// 1024x600, touch. Usage: node test/just-dropped-play-on.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const ROOMS = [['Office', 'office'], ['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']];
const CFG = { library_view: 'rows', rooms: ROOMS.map(([name, e]) => ({ name, entity: `media_player.${e}` })) };
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`, SH = `${HR}.querySelector('.sh')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, BR = `${SV}.querySelector('jb-browse').shadowRoot`;
const G = 'syncgroup_test_group', GU = 'wiim_mock_guest', OF = 'wiim_mock_office', LV = 'wiim_mock_living', KT = 'wiim_mock_kitchen';

async function page() {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (e) => { const r = await ctr(e); if (r) await p.touchscreen.tap(r.x, r.y); return !!r; };
  const hold = async (e) => { const r = await ctr(e); if (!r) return false; await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); await sleep(300); return ev(`!!${HS}.open`); };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&ma=rooms&tab=now&cfg=${encodeURIComponent(J(CFG))}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget'); await sleep(400);
  return { p, ev, wait, tap, hold };
}
const push = async (t, pid, d) => { await t.ev(`window.__live.push(${J(pid)}, ${J(d)})`); await sleep(350); };
async function playOn(t) {
  await t.tap(`__card.shadowRoot.querySelector('.tab[data-tab="browse"]')`); await sleep(400);
  await t.tap(`[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks')`); await sleep(200);
  await t.wait(`${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  await t.hold(`${BR}.querySelector('.list .row[data-type="track"] .rt')`);
  await t.wait(`!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
  await t.tap(`${SH}.querySelector('.po')`); await t.wait(`!!${SH}?.querySelector('.its.list')`, 2000); await sleep(250);
  return t.ev(`({ po: ${SH}.querySelector('.po').innerText.replace(/\\s+/g, ' ').trim(), list: [...${SH}.querySelectorAll('.its.list .it')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? ' ✓' : '')), last: [...${SH}.children].filter((x) => x.getBoundingClientRect().height > 0).at(-1)?.dataset.action })`);
}
const FIVE = ['Guest Room', 'Indoor', 'Master Bedroom', 'Outdoor', 'Test Group ✓'];
const IN = 'syncgroup_mock_indoor';
for (const shape of ['clean', 'lag-active_group', 'lag-synced_to', 'lag-both', 'idle-group', 'still-member']) {
  const t = await page();
  // Guest Room joins Test Group, as Music Assistant reports it
  await push(t, G, { group_members: [OF, LV, KT, GU] });
  await push(t, GU, { active_group: G, synced_to: OF, playback_state: 'playing' });
  const joined = (await t.ev(`__card.allowedTargets.map((x) => x.name)`)).includes('Guest Room');
  // ... and is dropped: the group's update first, then (maybe) the speaker's own
  if (shape === 'idle-group') await push(t, IN, { group_members: [OF, GU], playback_state: 'idle', powered: true });
  if (shape !== 'still-member') await push(t, G, { group_members: [OF, LV, KT] });
  const own = { clean: { active_group: null, synced_to: null }, 'lag-active_group': { active_group: G, synced_to: null }, 'lag-synced_to': { active_group: null, synced_to: OF }, 'lag-both': {}, 'idle-group': { active_group: IN, synced_to: null }, 'still-member': {} }[shape];
  await push(t, GU, { ...own, playback_state: 'idle' });
  const s = await playOn(t);
  const listed = s.list.map((n) => n.replace(' ✓', ''));
  if (shape === 'still-member') {
    check(`D5 (${shape}) a speaker the group still lists is a member: it is not on Play on`, !joined && !listed.includes('Guest Room'), J({ joined, s }));
    check(`D6 (${shape}) it was off the list while it joined, and Play on lists the others: ${J(s.list)}`, s.list.length === 4 && s.last === 'cancel');
  } else if (shape === 'idle-group') {
    check(`D7 (${shape}) an idle, powered-on group still lists the speaker and MA stamps active_group: it stays off Play on, as in Music Assistant`, !joined && !listed.includes('Guest Room'), J({ joined, s }));
    check(`D8 (${shape}) nobody is listed twice, the selected player (Test Group) keeps its check and the row names it, Cancel is the bottom row`,
      new Set(listed).size === listed.length && J(s.list) === J(['Indoor', 'Master Bedroom', 'Outdoor', 'Test Group ✓']) && s.po === 'Play on: Test Group' && s.last === 'cancel', J(s));
  } else {
    check(`D1 (${shape}) Groups to play on empty: the speaker just dropped from Test Group is on Play on at once`, !joined && listed.includes('Guest Room'), J({ joined, s }));
    check(`D2 (${shape}) nobody is listed twice, the selected player (Test Group) has its check, and the row names it`, new Set(listed).size === listed.length && J(s.list) === J(FIVE) && s.po === 'Play on: Test Group', J(s));
    check(`D3 (${shape}) Cancel stays the bottom row`, s.last === 'cancel', J(s));
  }
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
