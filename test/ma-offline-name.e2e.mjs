// Music Assistant offline: a one-speaker card keeps its own player's Music Assistant name (#181).
// When Music Assistant goes offline the live feed is not ready, but the last player list stays. The card used to drop
// Music Assistant's name then and show Home Assistant's friendly_name for the same player instead (mock: "<name> (HA)").
// Checked on the header pill, Now Playing's "Playing on" line and volume row, the Speakers / Zones tab, and the
// compact narrow layout, with Music Assistant online, offline and back, using touch (tap, hold, swipe), mouse and the
// physical keyboard. A card that loads while Music Assistant is already offline never got a Music Assistant name, so it
// still shows Home Assistant's name until Music Assistant is back (unchanged).
// Mock only (ma=many). The mock's "Zone A" is renamed "Test Speaker" (public-card naming rule). 1024x600.
// Usage: node test/ma-offline-name.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

const ZA = 'media_player.zone_a';
const MA_NAME = 'Test Speaker', HA_NAME = 'Test Speaker (HA)';
const R = '__card.shadowRoot', NOW = `${R}.querySelector('jb-now').shadowRoot`, SPK = `${R}.querySelector('jb-speakers').shadowRoot`;

async function open(cfg, extra = '') {
  const p = await browser.newPage();
  await p.setRequestInterception(true);
  p.on('request', async (req) => {
    if (/mock-ma\.js/.test(req.url())) {
      const t = await (await fetch(req.url())).text();
      return req.respond({ status: 200, contentType: 'application/javascript', body: t.replace("'Zone A'", `'${MA_NAME}'`) });
    }
    req.continue();
  });
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&admin=1&ma=many&tab=now${extra}&cfg=${encodeURIComponent(J({ now_playing_show_playing_on: true, ...cfg }))}`);
  await p.waitForFunction('window.__ready === true');
  await sleep(1500);
  return p;
}
const ev = (p, s) => p.evaluate(s);
const names = (p) => ev(p, `(() => {
  const txt = (el) => el?.textContent?.replace(/\\s+/g, ' ').trim() ?? '';
  const pill = [...${R}.querySelectorAll('.top .pill')].find((b) => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true') ?? ${R}.querySelector('.top .pill');
  const spk = ${SPK};
  return {
    entity: __card._config?.entity,
    pill: txt(pill).replace(/\\s*·.*$/, ''),
    where: txt(${NOW}.querySelector('.where')).replace(/^(Playing|Paused|Ready) on\\s*/, ''),
    vol: [...${NOW}.querySelectorAll('.vr.main .vn')].map((e) => txt(e).replace(/\\s*offline$/, '')),
    spkMain: txt(spk?.querySelector('.rooms .vr.main .vn, .rooms .main .vn')) || (txt(spk).startsWith(${J(MA_NAME)}) ? ${J(MA_NAME)} : txt(spk).startsWith(${J(HA_NAME)}) ? ${J(HA_NAME)} : txt(spk).slice(0, 40)),
    offlineNotice: !!${R}.querySelector('.top [data-status="ma-offline"]'),
  };
})()`);
const center = (p, sel) => ev(p, `(() => { const e = ${sel}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
async function tab(p, id, how) {
  const c = await center(p, `${R}.querySelector('.tab[data-tab="${id}"]')`);
  if (!c) return false;
  if (how === 'touch') await p.touchscreen.tap(c.x, c.y);
  else if (how === 'mouse') await p.mouse.click(c.x, c.y);
  else { await ev(p, `${R}.querySelector('.tab[data-tab="${id}"]').focus()`); await p.keyboard.press('Enter'); }
  await sleep(700);
  return (await ev(p, '__card._tab')) === id;
}
async function holdAndSwipe(p) {
  // hold on the Now Playing art / title area, then swipe the Speakers list up and back down
  const c = await center(p, `${NOW}.querySelector('.art, .cv, img')`) ?? { x: 300, y: 300 };
  await p.touchscreen.touchStart(c.x, c.y); await sleep(800); await p.touchscreen.touchEnd(); await sleep(400);
  await p.keyboard.press('Escape'); await sleep(300);
  const l = await center(p, `${SPK}.querySelector('.rooms')`);
  if (l) {
    await p.touchscreen.touchStart(l.x, l.y + 60);
    for (let i = 1; i <= 6; i++) { await p.touchscreen.touchMove(l.x, l.y + 60 - i * 15); await sleep(20); }
    await p.touchscreen.touchEnd(); await sleep(300);
    await p.mouse.move(l.x, l.y); await p.mouse.wheel({ deltaY: 80 }); await sleep(300);
  }
}
const keeps = (n) => n.entity === ZA && n.pill === MA_NAME && (n.where === MA_NAME || n.where === '') && n.vol.length > 0 && n.vol.every((v) => v === MA_NAME);
const keepsSpk = (n) => n.spkMain === MA_NAME;

async function run(label, cfg, extra = '') {
  const p = await open(cfg, extra);
  const on = await names(p);
  check(`${label} online: header pill, Playing on line and volume row show Music Assistant's name`, keeps(on) && !on.offlineNotice, J(on));
  await p.evaluate(() => window.__maOffline(true)); await sleep(1200);
  const off = await names(p);
  check(`${label} offline: Now Playing keeps Music Assistant's name (not Home Assistant's "${HA_NAME}")`, keeps(off) && off.offlineNotice, J(off));
  check(`${label} offline: touch tap opens the Speakers / Zones tab, which keeps Music Assistant's name`, await tab(p, 'speakers', 'touch') && keepsSpk(await names(p)), J(await names(p)));
  await holdAndSwipe(p);
  check(`${label} offline: after a touch hold and a swipe, the Speakers / Zones tab still keeps Music Assistant's name`, keepsSpk(await names(p)) && (await names(p)).pill === MA_NAME, J(await names(p)));
  check(`${label} offline: mouse click back to Now Playing keeps Music Assistant's name`, await tab(p, 'now', 'mouse') && keeps(await names(p)), J(await names(p)));
  check(`${label} offline: keyboard Enter on the Speakers / Zones tab keeps Music Assistant's name`, await tab(p, 'speakers', 'key') && keepsSpk(await names(p)), J(await names(p)));
  await tab(p, 'now', 'touch');
  await p.evaluate(() => window.__maOffline(false)); await sleep(1800);
  const back = await names(p);
  check(`${label} back online: Music Assistant's name stays`, keeps(back) && !back.offlineNotice, J(back));
  await p.close();
}

await run('A one speaker in Groups to play on:', { entity: ZA, targets: [ZA] });
await run('B Player only (every player Music Assistant shows):', { entity: ZA });
await run('C compact narrow layout:', { entity: ZA, targets: [ZA], now_playing_layout: 'compact_narrow' });

{
  // loads while Music Assistant is already offline: no Music Assistant name was ever received, Home Assistant's name is shown (unchanged)
  const p = await open({ entity: ZA, targets: [ZA] }, '&maoff=1');
  const n = await names(p);
  check('D loaded while offline: Home Assistant\'s name until Music Assistant is back (unchanged)', n.pill === HA_NAME && n.offlineNotice, J(n));
  await p.evaluate(() => window.__maOffline(false)); await sleep(1800);
  const b = await names(p);
  check('D Music Assistant back: Music Assistant\'s name shows', keeps(b), J(b));
  await p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} ma-offline-name checks passed`);
process.exit(failures ? 1 : 0);
