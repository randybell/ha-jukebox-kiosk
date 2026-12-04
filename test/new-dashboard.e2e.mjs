// #106: adding the Jukebox card to a new dashboard never hard-codes media_player.test_group.
// A new card uses Home Assistant's stub config, which has no player (#99, Randy Nov 19): the player is picked in the editor.
// With no entity, setConfig throws the same error as HA's media-control card, and no service
// is sent to the test group. Usage: node test/new-dashboard.e2e.mjs (starts its own dev server).
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
const pageErrors = [];
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const EV = 'media_player.test_group';
const GARAGE = 'media_player.garage';
const ev = (p, e) => p.evaluate((e) => eval(e), e);
const wait = (p, fn, timeout = 5000) => p.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);
const VP = { width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true };
// N7b, run in Chromium and WebKit: a card whose Player setting is a media_player that is not a Music Assistant player (jad26: with
// Groups to play on empty the Player is the configured speaker, so the card reads "Not Available" and does not switch to another player)
const NOT_MA = `(() => {
  const n0 = window.__ws.length, c0 = window.__calls.length;
  const el = document.createElement('jukebox-card');
  el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.tv', rooms: ['media_player.kitchen'] });
  const h = __card.hass;
  el.hass = { ...h, states: { ...h.states, 'media_player.tv': { entity_id: 'media_player.tv', state: 'playing', attributes: { friendly_name: 'TV', active_queue: 'tv_queue' } } },
    entities: { ...h.entities, 'media_player.tv': { entity_id: 'media_player.tv', platform: 'cast' } },
    localize: (k, a, b) => k === 'ui.panel.lovelace.warning.entity_not_found' ? 'Entity not available: ' + ((a && a.entity) || b) : k };
  document.body.append(el);
  return el.updateComplete.then(() => new Promise((r) => setTimeout(r, 600))).then(() => {
    const allowed = el.allowedTargets.map((t) => t.entity);
    const out = { hasWarning: !!el.shadowRoot.querySelector('hui-warning'), warning: (el.shadowRoot.querySelector('hui-warning')?.textContent ?? '').replace(/\\s+/g, ' ').trim(), pill: !!el.shadowRoot.querySelector('.pill'),
      entity: el._config.entity, selected: el.selectedTarget, allowed,
      ws: window.__ws.slice(n0).filter((m) => JSON.stringify(m).includes('media_player.tv')).map((m) => m.type),
      calls: window.__calls.slice(c0).filter((c) => JSON.stringify(c).includes('media_player.tv')).length };
    el.remove();
    return out;
  });
})()`;
const notMaOk = (r) => !!r && r.hasWarning && r.warning === 'Not Available' && !r.pill && r.allowed.length > 0 && !r.allowed.includes('media_player.tv')
  && r.entity === 'media_player.tv' && r.selected === '' && r.ws.length === 0 && r.calls === 0;

async function open(q = '', page = 'index.html') {
  const p = await browser.newPage();
  await hermetic(p);
  p.on('pageerror', (e) => pageErrors.push(e.message));
  await p.setViewport(VP);
  const url = page === 'index.html' ? `${BASE}?fresh=1&latency=30${q}` : `${ROOT}${page}?fresh=1&latency=30${q}`;
  await p.goto(url);
  await p.waitForFunction(page === 'index.html' ? 'window.__ready === true' : '!!window.__editor?.shadowRoot?.querySelector("ha-form")');
  await sleep(200);
  return p;
}

{
  const p = await open('&stub=1');
  const stub = await ev(p, `customElements.get('jukebox-card').getStubConfig(__card.hass)`);
  check('N1 #99 the stub picks no player, even with Music Assistant players in the registry', J(stub) === '{}', J(stub));
  const garageFirst = await ev(p, `(() => {
    const h = __card.hass;
    const entities = {};
    for (const id of ['${GARAGE}', '${EV}', 'media_player.living_room', 'media_player.kitchen']) {
      if (h.entities[id]) entities[id] = h.entities[id];
    }
    for (const [id, ent] of Object.entries(h.entities)) if (!(id in entities)) entities[id] = ent;
    return customElements.get('jukebox-card').getStubConfig({ states: h.states, entities });
  })()`);
  check('N2 registry order makes no difference: still no player', J(garageFirst) === '{}', J(garageFirst));
  const none = await ev(p, `J = JSON.stringify, J(customElements.get('jukebox-card').getStubConfig({ states: {}, entities: {} }))`);
  check('N3 no Music Assistant player → empty stub {}', none === '{}', none);
  const nonMa = await ev(p, `customElements.get('jukebox-card').getStubConfig({
    states: { 'media_player.tv': { entity_id: 'media_player.tv', state: 'idle', attributes: {} } },
    entities: { 'media_player.tv': { entity_id: 'media_player.tv', platform: 'cast' } },
  })`);
  check('N4 a non-Music Assistant media_player is not used as the stub', J(nonMa) === '{}', J(nonMa));
  const stubErr = await ev(p, `window.__stubError ?? ''`);
  check('N4b the empty stub gets Home Assistant\'s configuration error from setConfig', stubErr === 'Specify an entity from within the media_player domain', stubErr);

  const thrown = await ev(p, `(() => {
    const el = document.createElement('jukebox-card');
    const out = { errors: [], entity: el._config?.entity ?? null };
    for (const cfg of [{ type: 'custom:jukebox-card' }, { type: 'custom:jukebox-card', entity: '' }, { type: 'custom:jukebox-card', entity: 'light.kitchen' }]) {
      try { el.setConfig(cfg); out.errors.push('ok'); }
      catch (e) { out.errors.push(e.message); }
    }
    out.entityAfter = el._config?.entity ?? null;
    return out;
  })()`);
  const expectMsg = 'Specify an entity from within the media_player domain';
  check('N5 setConfig without a media_player entity throws the Home Assistant media-control error, and never stores the test group',
    thrown.errors.every((e) => e === expectMsg) && thrown.entityAfter == null, J(thrown));

  const noPlayers = await ev(p, `(() => {
    const el = document.createElement('jukebox-card');
    const out = { errors: [] };
    for (const cfg of [{ type: 'custom:jukebox-card', targets: [] }, { type: 'custom:jukebox-card', rooms: [], targets: [] }, { type: 'custom:jukebox-card', entity: null }]) {
      try { el.setConfig(cfg); out.errors.push('ok'); } catch (e) { out.errors.push(e.message); }
    }
    out.entity = el._config?.entity ?? null; out.vp = [innerWidth, innerHeight];
    return out;
  })()`);
  check('N5b no media players configured (no entity, empty Groups to play on) is a configuration error from setConfig, never a card and never the test group, at 1024x600',
    noPlayers.errors.every((e) => e === expectMsg) && noPlayers.entity == null && noPlayers.vp[0] === 1024 && noPlayers.vp[1] === 600, J(noPlayers));

  const noTarget = await ev(p, `(() => {
    const n0 = window.__calls.length;
    const el = document.createElement('jukebox-card');
    let threw = false;
    try { el.setConfig({ type: 'custom:jukebox-card' }); } catch (e) { threw = true; }
    el.hass = __card.hass;
    const after = window.__calls.slice(n0).filter((c) => (c.target?.entity_id ?? c.data?.entity_id) === '${EV}');
    return { threw, after: after.length, entity: el._config?.entity ?? null, extra: window.__calls.length - n0 };
  })()`);
  check('N6 an unconfigured card never sends a service to media_player.test_group',
    noTarget.threw && noTarget.after === 0 && noTarget.entity == null && noTarget.extra === 0, J(noTarget));

  const missing = await ev(p, `(() => {
    const el = document.createElement('jukebox-card');
    el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.does_not_exist' });
    el.hass = { ...__card.hass, states: { ...__card.hass.states }, localize: (k, a, b) => k === 'ui.panel.lovelace.warning.entity_not_found' ? 'Entity not available: ' + ((a && a.entity) || b) : k };
    delete el.hass.states['media_player.does_not_exist'];
    document.body.append(el);
    return el.updateComplete.then(() => {
      const w = el.shadowRoot.querySelector('hui-warning');
      const text = (w?.textContent ?? el.shadowRoot.textContent ?? '').replace(/\\s+/g, ' ').trim();
      const pill = !!el.shadowRoot.querySelector('.pill');
      el.remove();
      return { text, pill, hasWarning: !!w };
    });
  })()`);
  check('N7 a configured entity that is not found reads "Not Available" in the warning spot, not the kiosk and not Test Group, with no entity id',
    missing.hasWarning && missing.text === 'Not Available' && !/media_player|Entity/.test(missing.text) && !missing.pill && !/Test Group/.test(missing.text), J(missing));

  // The card only works on Music Assistant players (the editor offers only those). With Groups to play on empty, the Player setting is
  // the configured speaker: when it is not a Music Assistant player the card reads "Not Available" (no switch to another player),
  // and nothing goes to that entity.
  const notMa = await ev(p, NOT_MA);
  check('N7b a Player setting that is not a Music Assistant player (Groups empty) reads "Not Available", never switches to another player; nothing goes to that entity',
    notMaOk(notMa), J(notMa));

  // New dashboard (stub=1): the stub was refused, then the player picked in the editor (Test Group). Mouse and tap at 1024x600.
  const ent = await ev(p, `__card._config.entity`);
  check('N8 new dashboard (stub=1) runs on the player picked in the editor', ent === EV, ent);
  const pill = await ev(p, `__card.shadowRoot.querySelector('.pill .pn')?.textContent.trim()`);
  check('N9 the header pill uses the player friendly name', pill === 'Test Group', pill);

  const tab = async (how) => {
    const r = await ev(p, `(() => { const el = __card.shadowRoot.querySelector('.tab[data-tab="browse"]'); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (how === 'mouse') await p.mouse.click(r.x, r.y);
    else await p.touchscreen.tap(r.x, r.y);
    await sleep(200);
    return ev(p, `__card._tab`);
  };
  const byMouse = await tab('mouse');
  await ev(p, `__card._tab = 'now'; __card.requestUpdate()`); await sleep(150);
  const byTap = await tab('tap');
  check('N10 at 1024x600 a new card accepts a mouse click and a tap on Library',
    byMouse === 'browse' && byTap === 'browse', J({ byMouse, byTap }));
  await p.close();
}

{
  // Editor: stub=1 with no hass → empty entity, never filled with the test group.
  const p = await open('&stub=1', 'editor.html');
  const cfg = await ev(p, `__editor._config`);
  const field = await ev(p, `__editor.shadowRoot.querySelector('ha-form [data-name=entity] input')?.value`);
  check('N11 editor from an empty stub does not default the player to media_player.test_group',
    cfg && cfg.entity == null && (field === '' || field == null) && J(cfg) === J({ type: 'custom:jukebox-card' }), J({ cfg, field }));
  await p.close();
}

{
  const p = await open(`&cfg=${encodeURIComponent(J({ type: 'custom:jukebox-card', entity: GARAGE }))}`, 'editor.html');
  const cfg = await ev(p, `__editor._config`);
  const field = await ev(p, `__editor.shadowRoot.querySelector('ha-form [data-name=entity] input')?.value`);
  check('N12 editor keeps a stub that picked a non-test-group player',
    cfg.entity === GARAGE && field === GARAGE, J({ cfg, field }));
  await p.close();
}

// N7b again in WebKit (Playwright: PW_DIR, default /tmp/pw), 1024x600
{
  const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
  if (existsSync(`${PW_DIR}/node_modules/playwright`)) {
    const { webkit } = createRequire(`${PW_DIR}/`)('playwright');
    const b = await webkit.launch();
    const ctx = await b.newContext({ viewport: { width: 1024, height: 600 }, hasTouch: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => pageErrors.push('WebKit: ' + e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(`${BASE}?fresh=1&latency=30`);
    await p.waitForFunction('window.__ready === true');
    const r = await p.evaluate((e) => eval(e), NOT_MA);
    check('WebKit: N7b a Player setting that is not a Music Assistant player (Groups empty) reads "Not Available", never switches to another player; nothing goes to that entity', notMaOk(r), J(r));
    await b.close();
  } else console.log('SKIP  WebKit: N7b (no Playwright at PW_DIR)');
}

check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 5).join(' | '));
await browser.close();
console.log(`\n${total - failures}/${total} new-dashboard checks passed`);
process.exit(failures ? 1 : 0);
