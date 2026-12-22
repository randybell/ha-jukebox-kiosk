// Phase 1.2: multi-card isolation (3 cards on one page + unsynced fixed card + restricted-targets synced card),
// hardware keyboard routing to only the active/last-interacted card, and dashboard speaker sync.
// Usage: node test/multi-card.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 500) : ''}`); };
const J = JSON.stringify;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

try {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, hasTouch: true });

  // Load dev/index.html just to get origin + hermetic mock-hass, then build a clean 4-card dashboard page
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1`);
  await p.waitForFunction('window.__ready === true');

  const mounted = await p.evaluate(async () => {
    const { hass, onHass } = await import('./mock-hass.js');
    localStorage.removeItem('jukebox-card:target:v1');
    // Remove default single card
    document.body.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,620px);grid-template-rows:repeat(2,390px);gap:8px;padding:8px;background:#111;';
    document.body.appendChild(grid);

    const makeCard = (id, cfg) => {
      const el = document.createElement('jukebox-card');
      el.id = id;
      el.style.cssText = 'display:block;width:620px;height:390px;';
      el.setConfig({
        type: 'custom:jukebox-card',
        entity: 'media_player.test_group',
        rooms: [
          { name: 'Test Speaker 1', entity: 'media_player.living_room' },
          { name: 'Test Speaker 2', entity: 'media_player.kitchen' },
          { name: 'Test Speaker 3', entity: 'media_player.garage' },
        ],
        height: '390px',
        screensaver_minutes: 0,
        ...cfg,
      });
      el.hass = hass;
      grid.appendChild(el);
      return el;
    };

    // Card 1: Now Playing only, synced
    const cNow = makeCard('c-now', {
      show_speakers: false, show_library: false, show_search: false, show_queue: false,
      sync_player_across_dashboard: true,
    });
    // Card 2: Library only, synced
    const cLib = makeCard('c-lib', {
      show_now_playing: false, show_speakers: false, show_queue: false,
      sync_player_across_dashboard: true,
    });
    // Card 3: Queue only, synced
    const cQueue = makeCard('c-queue', {
      show_now_playing: false, show_speakers: false, show_library: false, show_search: false,
      sync_player_across_dashboard: true,
    });
    // Card 4: Library + Now Playing, UNSYNCED (independent fixed card)
    const cUnsync = makeCard('c-unsync', {
      show_speakers: false, show_queue: false,
      default_tab: 'browse',
      sync_player_across_dashboard: false,
    });
    // Card 5 (off-grid hidden or small): synced, but restricted targets (only test_group, NOT indoor)
    const cRestrict = makeCard('c-restrict', {
      show_speakers: false, show_library: false, show_search: false, show_queue: false,
      targets: ['media_player.test_group'],
      sync_player_across_dashboard: true,
    });
    cRestrict.style.display = 'none';

    const all = [cNow, cLib, cQueue, cUnsync, cRestrict];
    onHass((h) => { for (const c of all) c.hass = h; });
    window.__cards = { cNow, cLib, cQueue, cUnsync, cRestrict };
    await Promise.all(all.map((c) => c.updateComplete));
    return all.map((c) => ({ id: c.id, tab: c._tab, entity: c._config?.entity }));
  });
  await sleep(900);

  check('M1 all 5 cards mounted with independent active tabs',
    mounted.find((x) => x.id === 'c-now')?.tab === 'now' &&
    mounted.find((x) => x.id === 'c-lib')?.tab === 'browse' &&
    mounted.find((x) => x.id === 'c-queue')?.tab === 'queue' &&
    mounted.find((x) => x.id === 'c-unsync')?.tab === 'browse', J(mounted));

  // 2. Hardware keyboard isolation: click cLib, type "AB", verify ONLY cLib gets "AB" and cUnsync stays ""
  const libRect = await p.evaluate(() => {
    const r = window.__cards.cLib.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 80 };
  });
  await p.mouse.click(libRect.x, libRect.y);
  await sleep(200);
  await p.keyboard.type('ab');
  await sleep(500);

  const qAfterLib = await p.evaluate(() => {
    const qOf = (c) => c.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar .q')?.dataset?.query ?? '';
    return { cLib: qOf(window.__cards.cLib), cUnsync: qOf(window.__cards.cUnsync) };
  });
  check('M2 hardware keyboard routes only to clicked Library card (cLib="AB", cUnsync="")',
    qAfterLib.cLib === 'AB' && qAfterLib.cUnsync === '', J(qAfterLib));

  // Now click cUnsync, type "Z", verify ONLY cUnsync gets "Z" and cLib stays "AB"
  const unsyncRect = await p.evaluate(() => {
    const r = window.__cards.cUnsync.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 80 };
  });
  await p.mouse.click(unsyncRect.x, unsyncRect.y);
  await sleep(200);
  await p.keyboard.type('z');
  await sleep(500);

  const qAfterUnsync = await p.evaluate(() => {
    const qOf = (c) => c.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar .q')?.dataset?.query ?? '';
    return { cLib: qOf(window.__cards.cLib), cUnsync: qOf(window.__cards.cUnsync) };
  });
  check('M3 clicking another card shifts hardware keyboard to it (cLib="AB", cUnsync="Z")',
    qAfterUnsync.cLib === 'AB' && qAfterUnsync.cUnsync === 'Z', J(qAfterUnsync));

  // 3. Dashboard speaker sync: pick another player on cNow (synced) -> cLib & cQueue follow, cUnsync & cRestrict stay on original!
  const beforeSync = await p.evaluate(() => {
    const { cNow, cLib, cQueue, cUnsync, cRestrict } = window.__cards;
    const targets = cNow.allowedTargets.map((t) => ({ id: t.id, entity: t.entity, name: t.name }));
    const initial = {
      cNow: cNow._config.entity,
      cLib: cLib._config.entity,
      cQueue: cQueue._config.entity,
      cUnsync: cUnsync._config.entity,
      cRestrict: cRestrict._config.entity,
    };
    const other = targets.find((t) => t.entity !== initial.cNow);
    return { targets, initial, other };
  });
  check('M4 test harness has at least 2 playable MA targets', beforeSync.targets.length >= 2 && !!beforeSync.other, J(beforeSync));

  // Track how many sync events fire (must be exactly 1 — no echo/loop!)
  const afterSync = await p.evaluate(async (otherId) => {
    let syncEvents = 0;
    const onSync = () => { syncEvents++; };
    window.addEventListener('jukebox-card-speaker-sync', onSync);
    const { cNow, cLib, cQueue, cUnsync, cRestrict } = window.__cards;
    cNow.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: otherId }, bubbles: true, composed: true }));
    await Promise.all([cNow, cLib, cQueue, cUnsync, cRestrict].map((c) => c.updateComplete));
    window.removeEventListener('jukebox-card-speaker-sync', onSync);
    return {
      syncEvents,
      cNow: cNow._config.entity,
      cLib: cLib._config.entity,
      cQueue: cQueue._config.entity,
      cQueueModel: cQueue.queue.entity,
      cUnsync: cUnsync._config.entity,
      cRestrict: cRestrict._config.entity,
    };
  }, beforeSync.other.id);

  check('M5 synced cards (cNow, cLib, cQueue) all switch to the picked speaker',
    afterSync.cNow === beforeSync.other.entity &&
    afterSync.cLib === beforeSync.other.entity &&
    afterSync.cQueue === beforeSync.other.entity &&
    afterSync.cQueueModel === beforeSync.other.entity, J(afterSync));
  check('M6 exactly 1 speaker-sync event fired (no infinite loop / re-broadcast)', afterSync.syncEvents === 1, J(afterSync));
  check('M7 unsynced card stays on its own speaker', afterSync.cUnsync === beforeSync.initial.cUnsync, J(afterSync));
  check('M8 synced card without that speaker in its allowed list ignores it safely',
    afterSync.cRestrict === beforeSync.initial.cRestrict, J(afterSync));

  // 4. Selecting a speaker on the UNSYNCED card does NOT broadcast to synced cards
  const afterUnsyncPick = await p.evaluate(async (otherId) => {
    let syncEvents = 0;
    const onSync = () => { syncEvents++; };
    window.addEventListener('jukebox-card-speaker-sync', onSync);
    const { cNow, cUnsync } = window.__cards;
    const prevNow = cNow._config.entity;
    const pick = cUnsync.allowedTargets.find((t) => t.entity !== cUnsync._config.entity);
    cUnsync.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: pick.id }, bubbles: true, composed: true }));
    await Promise.all([cNow.updateComplete, cUnsync.updateComplete]);
    window.removeEventListener('jukebox-card-speaker-sync', onSync);
    return { syncEvents, cUnsync: cUnsync._config.entity, pick: pick.entity, cNow: cNow._config.entity, prevNow };
  }, beforeSync.other.id);
  check('M9 unsynced card neither broadcasts nor affects synced cards',
    afterUnsyncPick.syncEvents === 0 && afterUnsyncPick.cUnsync === afterUnsyncPick.pick && afterUnsyncPick.cNow === afterUnsyncPick.prevNow, J(afterUnsyncPick));

  await p.close();

  // 5. Phase 1.5: remembered speaker after a page reload, sync OFF and sync ON (two identically configured cards)
  {
    const rp = await browser.newPage();
    await hermetic(rp);
    await rp.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, hasTouch: true });
    const URL = `${BASE}?latency=20&legacy=0&kiosk=1`;
    await rp.goto(URL);
    await rp.waitForFunction('window.__ready === true');
    const build = async (sync) => rp.evaluate(async (sync) => {
      const { hass, onHass } = await import('./mock-hass.js');
      document.body.innerHTML = '';
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,620px);gap:8px;padding:8px;';
      document.body.appendChild(grid);
      const mk = (id) => {
        const el = document.createElement('jukebox-card');
        el.id = id;
        el.style.cssText = 'display:block;width:620px;height:390px;';
        el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, height: '390px',
          rooms: [ { name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.kitchen' } ],
          sync_player_across_dashboard: sync });
        el.hass = hass;
        grid.appendChild(el);
        return el;
      };
      const a = mk('ra'), b = mk('rb');
      onHass((h) => { a.hass = h; b.hass = h; });
      window.__rc = { a, b };
      await Promise.all([a.updateComplete, b.updateComplete]);
      await new Promise((r) => setTimeout(r, 900));
      return { a: a._config.entity, b: b._config.entity, targets: a.allowedTargets.map((t) => ({ id: t.id, entity: t.entity })) };
    }, sync);
    const pickOnA = async () => rp.evaluate(async () => {
      const { a, b } = window.__rc;
      const t = a.allowedTargets.find((x) => x.entity !== a._config.entity);
      a.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true }));
      await Promise.all([a.updateComplete, b.updateComplete]);
      return { pick: t.entity, a: a._config.entity, b: b._config.entity };
    });
    const ents = async () => rp.evaluate(() => ({ a: window.__rc.a._config.entity, b: window.__rc.b._config.entity }));

    await rp.evaluate(() => localStorage.clear());
    await rp.goto(URL); await rp.waitForFunction('window.__ready === true');
    const off0 = await build(false);
    const offPick = await pickOnA();
    check('R1 sync OFF: pick on Card A does not move Card B during the session',
      offPick.a === offPick.pick && offPick.b === off0.b && off0.b !== offPick.pick, J({ off0, offPick }));
    await rp.reload(); await rp.waitForFunction('window.__ready === true');
    await build(false);
    const offReload = await ents();
    check('R2 sync OFF: after reload Card A remembers its own pick and Card B does not switch to it',
      offReload.a === offPick.pick && offReload.b === off0.b, J({ offReload, pick: offPick.pick, bBefore: off0.b }));

    await rp.evaluate(() => localStorage.clear());
    await rp.goto(URL); await rp.waitForFunction('window.__ready === true');
    const on0 = await build(true);
    const onPick = await pickOnA();
    await rp.reload(); await rp.waitForFunction('window.__ready === true');
    await build(true);
    const onReload = await ents();
    check('R3 sync ON: after reload both cards stay on the picked speaker',
      onPick.b === onPick.pick && onReload.a === onPick.pick && onReload.b === onPick.pick, J({ on0, onPick, onReload }));

    // single card on the page still remembers its speaker across reloads (sync OFF)
    await rp.evaluate(() => localStorage.clear());
    await rp.goto(URL); await rp.waitForFunction('window.__ready === true');
    await rp.evaluate(async () => { const { hass } = await import('./mock-hass.js'); document.body.innerHTML = '';
      const el = document.createElement('jukebox-card'); el.style.cssText = 'display:block;width:620px;height:390px;';
      el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, height: '390px',
        rooms: [ { name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.kitchen' } ] });
      el.hass = hass; document.body.appendChild(el); window.__rc = { a: el, b: el }; await el.updateComplete; await new Promise((r) => setTimeout(r, 900)); });
    const single = await pickOnA();
    await rp.reload(); await rp.waitForFunction('window.__ready === true');
    await rp.evaluate(async () => { const { hass } = await import('./mock-hass.js'); document.body.innerHTML = '';
      const el = document.createElement('jukebox-card'); el.style.cssText = 'display:block;width:620px;height:390px;';
      el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, height: '390px',
        rooms: [ { name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.kitchen' } ] });
      el.hass = hass; document.body.appendChild(el); window.__rc = { a: el, b: el }; await el.updateComplete; await new Promise((r) => setTimeout(r, 900)); });
    const singleReload = await ents();
    check('R4 single card (sync OFF) remembers its selected speaker across reload', singleReload.a === single.pick, J({ single, singleReload }));
    await rp.close();
  }
} finally {
  await browser.close();
}

console.log(`
${total - failures}/${total} checks passed`);
process.exit(failures ? 1 : 0);
