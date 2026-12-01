// Single speaker selected (Randy, 1 Dec 2026: "The card should work like music assistant"): Speakers / Zones offers Join and Drop
// the way Music Assistant's own app does for a player (frontend helpers/players.ts canEditPlayerGroup; PlayerBarGroupControl.vue
// groupCandidates; server controllers/players.py cmd_set_members): a hold on a speaker the selected one can group with joins it
// (players/cmd/set_members on the selected speaker, which leads the sync); a hold on a synced speaker drops it. A speaker that
// is in another active group is not offered (MA lists only players with no active_group): its pop-up opens with Join grayed.
// A speaker synced to another leader can join (MA ungroups it from that leader first). Before this, a single speaker had no
// grouping at all: a hold opened nothing (speakers-view.ts grouping needed a dynamic group).
// Mock only (ma=many: Zone A..D are single players MA shows; living + kitchen play in Indoor, garage plays alone). Touch, 1180x820.
// Usage: node test/single-speaker-group.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const CFG = encodeURIComponent(J({ grouping: 'everyone' }));
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`;
const ZA = 'mock_solo_zone_a', ZB = 'mock_solo_zone_b', GAR = 'media_player.garage', LIV = 'media_player.living_room', GARMA = 'wiim_mock_garage';

async function page() {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1180, height: 820, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (e) => { const r = await ctr(e); if (r) await p.touchscreen.tap(r.x, r.y); return !!r; };
  const hold = async (e) => { const r = await ctr(e); if (!r) return false; await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); await sleep(300); return ev(`${HS}.open`); };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&ma=many&tab=now&cfg=${CFG}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  return { p, ev, wait, tap, hold };
}
const row = (e) => `${SR}.querySelector('[data-room="${e}"]')`;
// Join and Drop only: Clear queue (JAD-19) has its own test, clear-queue.e2e.mjs
const sheet = (ev) => ev(`(() => { const h = ${HS}; if (!h.open) return null; return { name: h.state?.item?.name, sub: h.state?.sub, on: [...${HR}.querySelectorAll('.it')].filter((b) => !b.classList.contains('off') && b.dataset.action !== 'cancel' && b.dataset.action !== 'clear' && b.dataset.action !== 'stop').map((b) => b.dataset.action) }; })()`);
const setMembers = (ev) => ev(`(window.__calls || []).filter((c) => c.service === 'send_command' || c.domain === 'ma').map((c) => c.data ?? c).filter((d) => d.command === 'players/cmd/set_members').map((d) => d.args ?? d.data ?? d)`);

async function selectZoneA(t) {
  const id = await t.ev(`__card.allowedTargets.find((x) => x.name === 'Zone A')?.id`);
  await t.ev(`__card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: ${J(id)} } }))`); await sleep(300);
  await t.tap(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`);
  await t.wait(`${SPK}.store?.loaded && !!${SR}.querySelector('[data-room] .where')`); await sleep(400);
  return t.ev(`__card.allowedTargets.find((x) => x.id === __card.selectedTarget)?.name`);
}

{
  const t = await page();
  const sel = await selectZoneA(t);
  check('Z0 Zone A (a single speaker) is selected', sel === 'Zone A', String(sel));
  const acts = await t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((r) => [r.dataset.room, r.dataset.act]))`);
  check('Z1 garage (playing alone, in Zone A\'s can_group_with) offers Join; living and kitchen (in Indoor, MA does not offer them) are grayed',
    acts[GAR] === 'join' && acts[LIV] === 'blocked' && acts['media_player.kitchen'] === 'blocked', J(acts));
  await t.ev('window.__calls = []');
  let s = await t.hold(`${row(GAR)}.querySelector('.vn')`) ? await sheet(t.ev) : null;
  check('Z2 a hold on garage opens its pop-up with Join enabled', !!s && J(s.on) === J(['join']), J(s));
  await t.tap(`${HR}.querySelector('[data-action="join"]')`);
  const joined = await t.wait(`${row(GAR)}?.classList.contains('in') && ${row(GAR)}.dataset.act === 'drop'`, 6000);
  const p1 = await t.ev(`window.__ma.players().find((x) => x.player_id === ${J(ZA)})`);
  const g1 = await t.ev(`window.__ma.players().find((x) => x.player_id === ${J(GARMA)})`);
  check('Z3 Join syncs garage to Zone A in Music Assistant (Zone A leads: group_members [Zone A, garage]; garage synced_to Zone A) and the row says In Zone A with Drop',
    joined && J(p1.group_members) === J([ZA, GARMA]) && g1.synced_to === ZA && /^In Zone A/.test(await t.ev(`${row(GAR)}.querySelector('.where').textContent.trim()`)),
    J({ joined, gm: p1.group_members, st: g1.synced_to, where: await t.ev(`${row(GAR)}.querySelector('.where').textContent.trim()`) }));
  await t.p.screenshot({ path: 'test/shots/single-speaker-joined.png' }).catch(() => {});
  s = await t.hold(`${row(GAR)}.querySelector('.vn')`) ? await sheet(t.ev) : null;
  check('Z4 a hold on garage (now synced) opens its pop-up with Drop enabled', !!s && J(s.on) === J(['drop']), J(s));
  await t.tap(`${HR}.querySelector('[data-action="drop"]')`);
  const dropped = await t.wait(`!${row(GAR)}?.classList.contains('in') && ${row(GAR)}.dataset.act === 'join'`, 6000);
  const p2 = await t.ev(`window.__ma.players().find((x) => x.player_id === ${J(ZA)})`);
  check('Z5 Drop unsyncs garage (Zone A lists only itself again) and garage offers Join', dropped && p2.group_members.length <= 1, J({ dropped, gm: p2.group_members }));
  await t.ev('window.__calls = []; window.__maEvents.length = 0');
  s = await t.hold(`${row(LIV)}.querySelector('.vn')`) ? await sheet(t.ev) : null;
  const evs = await t.ev('window.__maEvents.filter((e) => e.ev === "sync" || e.ev === "unsync").length');
  check('Z6 a hold on living (in Indoor) opens its pop-up with Join grayed and changes nothing', !!s && s.on.length === 0 && /Indoor/.test(s.sub) && evs === 0, J(s));
  if (s) await t.tap(`${HR}.querySelector('[data-action="cancel"]')`);
  // a speaker synced to another leader (MA: ungrouped from it first, then synced to the selected one)
  await t.ev(`window.__ma.sync(${J(ZB)}, [${J(GARMA)}])`); await sleep(500);
  const w = await t.ev(`${row(GAR)}.querySelector('.where').textContent.trim()`);
  const a = await t.ev(`${row(GAR)}.dataset.act`);
  check('Z7 garage synced to Zone B says In Zone B and offers Join (Add from Zone B)', /^In Zone B/.test(w) && a === 'take', J({ w, a }));
  s = await t.hold(`${row(GAR)}.querySelector('.vn')`) ? await sheet(t.ev) : null;
  if (s) await t.tap(`${HR}.querySelector('[data-action="join"]')`);
  const moved = await t.wait(`${row(GAR)}?.classList.contains('in') && ${row(GAR)}.dataset.act === 'drop'`, 6000);
  const zb = await t.ev(`window.__ma.players().find((x) => x.player_id === ${J(ZB)})`);
  const g2 = await t.ev(`window.__ma.players().find((x) => x.player_id === ${J(GARMA)})`);
  check('Z8 Join takes garage from Zone B: it is synced to Zone A and Zone B no longer lists it', !!s && moved && g2.synced_to === ZA && !zb.group_members.includes(GARMA), J({ s, moved, st: g2.synced_to, zb: zb.group_members }));
  await t.p.close();
}
{
  // a group target is unchanged: Indoor (dynamic, playing) still offers Drop on its speakers
  const t = await page();
  const id = await t.ev(`__card.allowedTargets.find((x) => x.name === 'Indoor')?.id`);
  await t.ev(`__card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: ${J(id)} } }))`); await sleep(300);
  await t.tap(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`);
  await t.wait(`${SPK}.store?.loaded && !!${SR}.querySelector('[data-room] .where')`); await sleep(400);
  const acts = await t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((r) => [r.dataset.room, r.dataset.act]))`);
  check('Z9 a group target is unchanged (Indoor: living and kitchen Drop, garage Join)', acts[LIV] === 'drop' && acts['media_player.kitchen'] === 'drop' && acts[GAR] === 'join', J(acts));
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
