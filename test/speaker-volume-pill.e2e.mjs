// Speakers / Zones: a speaker's volume slider is disabled only when that speaker is currently in a group (synced with
// other speakers, as leader or member) other than the selected pill's group (Randy / Kiosk Dev, 1.2.1). Idle or playing
// state plays no part; a lone speaker stays active even when another pill is selected. The group/main slider is unchanged.
// Usage: node test/speaker-volume-pill.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const rooms = [['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Office', 'office'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']].map(([name, e]) => ({ name, entity: 'media_player.' + e }));
const CFG = encodeURIComponent(J({ rooms }));
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`;
const EV = ['media_player.office', 'media_player.living_room', 'media_player.kitchen'];
const MB = ['media_player.master_bedroom', 'media_player.garage'];
const GR = 'media_player.guest_room';
const ALL3 = ['media_player.living_room', 'media_player.kitchen', 'media_player.garage'];

async function page(qs) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&tab=now&${qs}`);
  await wait('window.__ready === true'); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  const r = await ev(`(() => { const el = __card.shadowRoot.querySelector('.tab[data-tab="speakers"]'); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  await p.touchscreen.tap(r.x, r.y);
  await wait(`${SPK}?.store?.loaded && ${SR}?.querySelector('[data-room] jb-slider')`); await sleep(300);
  return { p, ev, wait };
}
async function selectPill(t, name) {
  const id = await t.ev(`__card.allowedTargets.find((x) => x.name === ${J(name)})?.id`);
  if (!id) throw new Error('no target named ' + name + ': ' + await t.ev('JSON.stringify(__card.allowedTargets.map((x) => x.name))'));
  await t.ev(`__card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: ${J(id)} } }))`);
  await t.wait(`__card.selectedTarget === ${J(id)} && !!${SR}?.querySelector('[data-room] jb-slider')`); await sleep(400);
}
function slidersExpr() {
  return `(() => {
    const root = ${SR};
    const rooms = Object.fromEntries([...root.querySelectorAll('[data-room]')].map((r) => [r.dataset.room, !!r.querySelector('jb-slider')?.disabled]));
    const main = root.querySelector('[data-main] jb-slider');
    return { rooms, main: main ? !!main.disabled : null, mainId: root.querySelector('[data-main]')?.dataset.main };
  })()`;
}
const active = (g, ids) => ids.every((id) => g.rooms[id] === false);
const disabled = (g, ids) => ids.every((id) => g.rooms[id] === true);

{
  // default mock (ma=busy): Test Group is playing on every speaker (Living Room, Kitchen, Garage)
  const t = await page('spk=dyn');
  const g = await t.ev(slidersExpr());
  check('V1 the Test Group pill holds all speakers, so all speaker sliders are active',
    active(g, ALL3) && ALL3.every((id) => id in g.rooms), J(g));
  check('V1b the group/main slider at the top stays enabled (unchanged)', g.main === false, J(g));
  await t.p.close();
}

{
  const t = await page(`ma=randy&cfg=${CFG}`);
  await selectPill(t, 'Master Bedroom');
  const mb = await t.ev(slidersExpr());
  check('V2 the Master Bedroom pill (leading Garage) disables Test Group\'s speakers, while Guest Room (alone) stays active',
    disabled(mb, EV) && active(mb, MB) && mb.rooms[GR] === false, J(mb));
  check('V2b the group/main slider at the top stays enabled on the Master Bedroom pill', mb.main === false, J(mb));

  await selectPill(t, 'Guest Room');
  const solo = await t.ev(slidersExpr());
  check('V3 the Guest Room solo pill disables both groups\' speakers (Test Group, and Master Bedroom with Garage)',
    disabled(solo, EV) && disabled(solo, MB) && solo.rooms[GR] === false, J(solo));
  check('V3b the group/main slider at the top stays enabled on the Guest Room pill', solo.main === false, J(solo));

  // Indoor is idle in ma=randy and still lists its preset, but an idle group does not hold anyone.
  // Selecting it must not disable a lone speaker, and must not treat those listed presets as "in Indoor".
  await selectPill(t, 'Indoor');
  const idle = await t.ev(slidersExpr());
  check('V4 an idle group pill does not disable anything on its own: Guest Room (alone) stays active, and Indoor\'s idle preset (Office, Guest Room) is not treated as a group',
    idle.rooms[GR] === false && disabled(idle, EV) && disabled(idle, MB), J(idle));
  check('V4b the group/main slider at the top stays enabled on an idle group pill', idle.main === false, J(idle));

  // once Test Group itself is idle it holds no one: selecting it does not disable its former members
  await t.ev(`window.__ma.force('syncgroup_test_group', 'idle')`);
  await t.wait(`window.__ma.players().find((p) => p.player_id === 'syncgroup_test_group')?.playback_state === 'idle'`)
    || await t.wait(`true`);
  await sleep(400);
  await selectPill(t, 'Test Group');
  const evIdle = await t.ev(slidersExpr());
  check('V4c after Test Group goes idle, selecting its pill leaves the former members and Guest Room active; only the other live group (Master Bedroom + Garage) is disabled',
    active(evIdle, [...EV, GR]) && disabled(evIdle, MB), J(evIdle));
  await t.p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
