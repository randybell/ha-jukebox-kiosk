// JAD-19 screenshots: the hold pop-up of three speakers in Randy's real setup (mock ma=randy), card defaults (legacy=0), HA's
// default light theme, 1024x600. Usage: OUT=shots/before node tools/screenshots/shots-clear-queue.mjs
import fs from 'node:fs';
import { hermetic } from '../../test/intercept.mjs';
import { devIndex } from '../../test/serve.mjs';
import { launch, openPage, sleep } from '../../test/themes-lib.mjs';
const OUT = process.env.OUT ?? 'shots';
const THEME = process.env.THEME ?? 'light';
fs.mkdirSync(OUT, { recursive: true });
const BASE = await devIndex();
const browser = await launch();
const ROOMS = [['Office', 'office'], ['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']];
const CFG = encodeURIComponent(JSON.stringify({ rooms: ROOMS.map(([name, e]) => ({ name, entity: `media_player.${e}` })) }));
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`;
const SHOTS = [['guest-room-alone', 'guest_room'], ['kitchen-grouped-member', 'kitchen'], ['master-bedroom', 'master_bedroom']];
let bad = 0;
for (const [file, ent] of SHOTS) {
  const p = await openPage(browser, hermetic, BASE, THEME, `&ma=randy&admin=1&legacy=0&cfg=${CFG}`, { width: 1024, height: 600 });
  try {
    await p.evaluate(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]').click()`);
    await p.waitForFunction(`${SPK}.store?.loaded && ${SR}.querySelectorAll('[data-room] .where').length === 6`, { timeout: 15000 });
    await sleep(500);
    const r = await p.evaluate(`(() => { const el = ${SR}.querySelector('[data-room="media_player.${ent}"] .vn'); el.scrollIntoView({ block: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await p.mouse.move(r.x, r.y); await p.mouse.down();
    await p.waitForFunction(`${HS}?.open === true`, { timeout: 4000 });
    await p.mouse.up(); await sleep(500);
    await p.screenshot({ path: `${OUT}/${file}.png`, clip: { x: 0, y: 0, width: 1024, height: 600 } });
    console.log('ok', file);
  } catch (e) { bad++; console.log('FAIL', file, String(e.message).slice(0, 160)); await p.screenshot({ path: `${OUT}/${file}-FAILED.png` }).catch(() => {}); }
  await p.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
