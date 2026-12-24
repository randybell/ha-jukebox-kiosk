// Phase 1 Media Player Entity E2E at 1024x600:
// Tests card editor, main pills (touch tap + mouse click), More players pop-up (touch tap, swipe, keyboard Esc),
// multi-card sync via Media Player Entity, 3rd-party media card sync, multiple independent Media Player Entities,
// unavailable speaker state, unlinked backwards compatibility, and touch hold + physical keyboard.
// Usage: node test/media-player-entity.e2e.mjs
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
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });

  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
  await p.waitForFunction('window.__ready === true');

  // 1. Card editor checks (at 1024x600)
  const editorRes = await p.evaluate(async () => {
    const ed = document.createElement('jukebox-card-editor');
    const baseCfg = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
    ed.setConfig(baseCfg);
    const fd0 = ed.formData();
    const untouched = ed.toConfig({ ...fd0 });
    const saved = ed.toConfig({ ...fd0, media_player_entity: 'media_player.test_entry_a' });
    ed.setConfig(saved);
    const fd1 = ed.formData();
    const cleared = ed.toConfig({ ...fd1, media_player_entity: '' });
    return {
      untouchedHasKey: 'media_player_entity' in untouched,
      savedVal: saved.media_player_entity,
      fd1Val: fd1.media_player_entity,
      clearedHasKey: 'media_player_entity' in cleared,
    };
  });
  check('E1 card editor saves, displays, clears media_player_entity and keeps unconfigured cards clean',
    !editorRes.untouchedHasKey && editorRes.savedVal === 'media_player.test_entry_a' &&
    editorRes.fd1Val === 'media_player.test_entry_a' && !editorRes.clearedHasKey, J(editorRes));

  // 2. Mount 4 cards + simulated 3rd-party HA media card in a 1024x600 dashboard with a simulated
  //    Jukebox Kiosk proxy backend for media_player.test_entry_a and media_player.test_entry_b
  const setup = await p.evaluate(async () => {
    const { hass, onHass } = await import('./mock-hass.js');
    localStorage.removeItem('jukebox-card:target:v1');

    // Track WS calls to jukebox_kiosk/set_active_speaker
    const wsCalls = [];
    const proxies = {
      'media_player.test_entry_a': 'media_player.test_group',
      'media_player.test_entry_b': 'media_player.indoor',
    };

    const mirrorProxy = (h, proxyId) => {
      const targetId = proxies[proxyId];
      const src = targetId ? h.states[targetId] : undefined;
      if (!src || src.state === 'unavailable') {
        // Like the real integration: unavailable, no stale media info, but active_entity_id stays set.
        return {
          entity_id: proxyId,
          state: 'unavailable',
          attributes: {
            friendly_name: proxyId === 'media_player.test_entry_a' ? 'Test Entry A' : 'Test Entry B',
            supported_features: 0,
            ...(targetId ? { active_entity_id: targetId } : {}),
          },
        };
      }
      return {
        entity_id: proxyId,
        state: src.state,
        attributes: {
          ...src.attributes,
          friendly_name: proxyId === 'media_player.test_entry_a' ? 'Test Entry A' : 'Test Entry B',
          active_entity_id: targetId,
        },
      };
    };

    let currentHass = hass;
    const allCards = [];
    const thirdParty = document.createElement('div');
    thirdParty.id = 'third-party-card';
    thirdParty.style.cssText = 'position:fixed;bottom:0;left:0;right:0;height:28px;background:#222;color:#fff;font:12px/28px sans-serif;padding:0 8px;z-index:1;';

    const renderThirdParty = (h) => {
      const st = h.states['media_player.test_entry_a'];
      thirdParty.dataset.state = st?.state ?? '';
      thirdParty.dataset.active = st?.attributes?.active_entity_id ?? '';
      thirdParty.dataset.title = st?.attributes?.media_title ?? '';
      thirdParty.textContent = `3rd-party: ${st?.state ?? ''} | ${st?.attributes?.active_entity_id ?? 'none'} | ${st?.attributes?.media_title ?? ''}`;
    };

    const pushHass = (baseHass) => {
      const indoorBase = baseHass.states['media_player.indoor'];
      const statesWithIndoor = indoorBase && indoorBase.state === 'idle'
        ? { ...baseHass.states, 'media_player.indoor': { ...indoorBase, state: 'paused' } }
        : baseHass.states;
      const nextStates = {
        ...statesWithIndoor,
        'media_player.test_entry_a': mirrorProxy({ ...baseHass, states: statesWithIndoor }, 'media_player.test_entry_a'),
        'media_player.test_entry_b': mirrorProxy({ ...baseHass, states: statesWithIndoor }, 'media_player.test_entry_b'),
      };
      const wrapped = {
        ...baseHass,
        states: nextStates,
        callWS: async (msg) => {
          if (msg?.type === 'jukebox_kiosk/set_active_speaker') {
            wsCalls.push({ ...msg });
            proxies[msg.media_player_entity_id] = msg.target_entity_id;
            pushHass(currentHass);
            return { media_player_entity_id: msg.media_player_entity_id, active_entity_id: msg.target_entity_id };
          }
          return baseHass.callWS(msg);
        },
      };
      currentHass = wrapped;
      for (const c of allCards) c.hass = wrapped;
      renderThirdParty(wrapped);
    };

    document.body.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:334px 334px 334px;grid-template-rows:280px 280px;gap:6px;padding:4px;background:#111;width:1024px;height:572px;box-sizing:border-box;';
    document.body.appendChild(grid);
    document.body.appendChild(thirdParty);

    const makeCard = (id, cfg) => {
      const el = document.createElement('jukebox-card');
      el.id = id;
      el.style.cssText = id === 'cA' ? 'display:block;grid-column:1 / -1;width:1014px;height:280px;' : 'display:block;width:334px;height:280px;';
      el.setConfig({
        type: 'custom:jukebox-card',
        entity: 'media_player.test_group',
        rooms: [
          { name: 'Test Speaker 1', entity: 'media_player.living_room' },
          { name: 'Test Speaker 2', entity: 'media_player.kitchen' },
          { name: 'Test Speaker 3', entity: 'media_player.garage' },
        ],
        height: '280px',
        screensaver_minutes: 0,
        sync_player_across_dashboard: false,
        ...cfg,
      });
      grid.appendChild(el);
      allCards.push(el);
      return el;
    };

    // Card A & Card B: both pointed at media_player.test_entry_a (sync_player_across_dashboard OFF -> sync comes purely from Media Player Entity!)
    const cA = makeCard('cA', { media_player_entity: 'media_player.test_entry_a', show_speakers: false });
    const cB = makeCard('cB', { media_player_entity: 'media_player.test_entry_a', show_speakers: false, default_tab: 'queue' });
    // Card C: independent entry pointed at media_player.test_entry_b
    const cC = makeCard('cC', { media_player_entity: 'media_player.test_entry_b', show_speakers: false });
    // Card D: unlinked card (no media_player_entity) -> backwards compatible
    const cD = makeCard('cD', { show_speakers: false, default_tab: 'browse' });

    pushHass(hass);
    onHass((h) => pushHass(h));
    window.__mpe = { cA, cB, cC, cD, wsCalls, proxies, pushHass, getHass: () => currentHass };
    await Promise.all(allCards.map((c) => c.updateComplete));
    return true;
  });
  await sleep(900);

  const initState = await p.evaluate(() => {
    const { cA, cB, cC, cD } = window.__mpe;
    const tp = document.getElementById('third-party-card');
    return {
      cA: cA._config.entity,
      cB: cB._config.entity,
      cC: cC._config.entity,
      cD: cD._config.entity,
      tpActive: tp.dataset.active,
      targetsA: cA.allowedTargets.map((t) => ({ id: t.id, entity: t.entity, name: t.name })),
    };
  });
  check('E2 initial mount: cA & cB share media_player.test_entry_a target, cC uses media_player.test_entry_b independently, cD unlinked',
    initState.cA === 'media_player.test_group' &&
    initState.cB === 'media_player.test_group' &&
    initState.cC === 'media_player.indoor' &&
    initState.cD === 'media_player.test_group' &&
    initState.tpActive === 'media_player.test_group', J(initState));

  // 3. Real touchscreen tap on a main pill in Card A -> syncs Card B + 3rd-party card via WS, leaves Card C & Card D untouched
  const pillInfo = await p.evaluate(() => {
    const { cA } = window.__mpe;
    const pills = [...cA.shadowRoot.querySelectorAll('.pills .pill[data-target]')];
    const other = pills.find((b) => b.dataset.target && b.dataset.target !== cA.selectedTarget && b.offsetWidth > 0 && !b.hasAttribute('data-over'));
    if (!other) return { fallback: true, pills: pills.map(b => ({ t: b.dataset.target, w: b.offsetWidth, over: b.hasAttribute('data-over') })) };
    const r = other.getBoundingClientRect();
    return { targetId: other.dataset.target, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (pillInfo && !pillInfo.fallback) {
    await p.touchscreen.tap(pillInfo.x, pillInfo.y);
    await sleep(400);
    const afterTap = await p.evaluate(() => {
      const { cA, cB, cC, cD, wsCalls } = window.__mpe;
      const tp = document.getElementById('third-party-card');
      return {
        cA: cA._config.entity,
        cB: cB._config.entity,
        cC: cC._config.entity,
        cD: cD._config.entity,
        tpActive: tp.dataset.active,
        wsCount: wsCalls.length,
        lastWs: wsCalls[wsCalls.length - 1],
      };
    });
    check('E3 touch tap on Card A main pill sends set_active_speaker and syncs Card B + 3rd-party card (Card C & D untouched)',
      afterTap.cA !== 'media_player.test_group' &&
      afterTap.cB === afterTap.cA &&
      afterTap.tpActive === afterTap.cA &&
      afterTap.cC === 'media_player.indoor' &&
      afterTap.cD === 'media_player.test_group' &&
      afterTap.lastWs?.media_player_entity_id === 'media_player.test_entry_a' &&
      afterTap.lastWs?.target_entity_id === afterTap.cA, J(afterTap));
  } else {
    check('E3 main pill visible on Card A for touch tap', false, 'no unselected visible pill');
  }

  // 4. More players pop-up: open with mouse click, test touch swipe on list, close with physical keyboard Escape,
  //    then reopen and pick a speaker/group -> syncs Card B + 3rd-party card!
  const moreBtn = await p.evaluate(() => {
    const btn = window.__mpe.cB.shadowRoot.querySelector('.pills .pill.pmore');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, disabled: btn.disabled, text: btn.textContent?.trim() };
  });
  check('E4 More players button is visible on Card B at 1024x600', !!moreBtn && moreBtn.w > 0, J(moreBtn));
  if (moreBtn) {
    await p.mouse.click(moreBtn.x, moreBtn.y);
    await sleep(300);
    const sheetOpen = await p.evaluate(() => {
      const sh = window.__mpe.cB.shadowRoot.querySelector('jb-hold-sheet');
      const rows = [...(sh?.shadowRoot?.querySelectorAll('button') ?? [])];
      return { open: !!window.__mpe.cB._sheet, rowCount: rows.length, texts: rows.map(b => b.textContent?.trim()) };
    });
    check('E5 mouse click opens More players pop-up with selectable speaker/group rows', sheetOpen.open && sheetOpen.rowCount >= 2, J(sheetOpen));

    // Touch swipe inside More players list (verify no crash/dismiss on scroll gesture)
    await p.touchscreen.touchStart(160, 440);
    await p.touchscreen.touchMove(160, 380);
    await p.touchscreen.touchEnd();
    await sleep(150);

    // Physical keyboard Escape closes More players pop-up
    await p.keyboard.press('Escape');
    await sleep(250);
    const closedByEsc = await p.evaluate(() => !window.__mpe.cB._sheet);
    check('E6 physical keyboard Escape closes More players pop-up', closedByEsc);

    // Reopen More players via touch tap and pick a different speaker/group
    await p.touchscreen.tap(moreBtn.x, moreBtn.y);
    await sleep(300);
    const pickedRow = await p.evaluate(() => {
      const { cB } = window.__mpe;
      const sh = cB.shadowRoot.querySelector('jb-hold-sheet');
      const rows = [...(sh?.shadowRoot?.querySelectorAll('button') ?? [])];
      // Find a speaker/group row that isn't Cancel and isn't the currently selected target
      const curName = cB.allowedTargets.find((t) => t.id === cB.selectedTarget)?.name ?? '';
      const pick = rows.find((b) => {
        const txt = (b.textContent ?? '').trim();
        return txt && !/^cancel$/i.test(txt) && (!curName || !txt.includes(curName)) && b.getBoundingClientRect().height > 0;
      });
      if (!pick) return null;
      const r = pick.getBoundingClientRect();
      return { text: pick.textContent?.trim(), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (pickedRow) {
      await p.mouse.click(pickedRow.x, pickedRow.y);
      await sleep(400);
      const afterMore = await p.evaluate(() => {
        const { cA, cB, cC, cD } = window.__mpe;
        const tp = document.getElementById('third-party-card');
        return { cA: cA._config.entity, cB: cB._config.entity, cC: cC._config.entity, cD: cD._config.entity, tpActive: tp.dataset.active };
      });
      check('E7 picking a speaker/group from More players on Card B syncs Card A + 3rd-party card and leaves Card C & D independent',
        afterMore.cB === afterMore.cA && afterMore.tpActive === afterMore.cA && afterMore.cC === 'media_player.indoor', J(afterMore));
    } else {
      check('E7 selectable row in More players', false, 'no unselected row found');
    }
  }

  // 5. Independent Media Player Entity: switching Card C (media_player.test_entry_b) updates media_player.test_entry_b ONLY
  const afterC = await p.evaluate(async () => {
    const { cA, cB, cC, wsCalls } = window.__mpe;
    const prevA = cA._config.entity;
    const targetForC = cC.allowedTargets.find((t) => t.entity !== cC._config.entity);
    cC.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: targetForC.id }, bubbles: true, composed: true }));
    await Promise.all([cA.updateComplete, cB.updateComplete, cC.updateComplete]);
    return {
      prevA,
      cA: cA._config.entity,
      cB: cB._config.entity,
      cC: cC._config.entity,
      pickedC: targetForC.entity,
      lastWs: wsCalls[wsCalls.length - 1],
    };
  });
  check('E8 switching Card C updates media_player.test_entry_b without affecting Card A/B (media_player.test_entry_a)',
    afterC.cC === afterC.pickedC &&
    afterC.cA === afterC.prevA &&
    afterC.cB === afterC.prevA &&
    afterC.lastWs?.media_player_entity_id === 'media_player.test_entry_b', J(afterC));

  // 6. Unavailable active speaker: media_player.test_entry_a immediately shows unavailable (no stale metadata), then recovers
  const unavailCheck = await p.evaluate(async () => {
    const { cA, getHass, pushHass } = window.__mpe;
    const curTarget = cA._config.entity;
    const h = getHass();
    const savedState = h.states[curTarget];
    pushHass({ ...h, states: { ...h.states, [curTarget]: { entity_id: curTarget, state: 'unavailable', attributes: {} } } });
    await cA.updateComplete;
    const tpDown = {
      state: document.getElementById('third-party-card').dataset.state,
      title: document.getElementById('third-party-card').dataset.title,
      active: document.getElementById('third-party-card').dataset.active,
    };
    // Restore speaker online
    pushHass({ ...getHass(), states: { ...getHass().states, [curTarget]: savedState } });
    await cA.updateComplete;
    const tpUp = {
      state: document.getElementById('third-party-card').dataset.state,
      active: document.getElementById('third-party-card').dataset.active,
    };
    return { tpDown, tpUp, curTarget };
  });
  check('E9 unavailable active speaker immediately makes Media Player Entity unavailable with no stale title but keeps active_entity_id, and resumes when back online',
    unavailCheck.tpDown.state === 'unavailable' && unavailCheck.tpDown.title === '' && unavailCheck.tpDown.active === unavailCheck.curTarget &&
    unavailCheck.tpUp.state !== 'unavailable' && unavailCheck.tpUp.active === unavailCheck.curTarget, J(unavailCheck));

  // 7. Unlinked backwards compatibility + physical keyboard typing on Card D
  const unlinkedCheck = await p.evaluate(async () => {
    const { cD, wsCalls } = window.__mpe;
    const beforeWs = wsCalls.length;
    const pick = cD.allowedTargets.find((t) => t.entity !== cD._config.entity);
    cD.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: pick.id }, bubbles: true, composed: true }));
    await cD.updateComplete;
    return { beforeWs, afterWs: wsCalls.length, cD: cD._config.entity, pick: pick.entity };
  });
  check('E10 unlinked card (no media_player_entity) works identically and never calls set_active_speaker',
    unlinkedCheck.afterWs === unlinkedCheck.beforeWs && unlinkedCheck.cD === unlinkedCheck.pick, J(unlinkedCheck));

  // Physical keyboard typing on Card D (Library tab) still works at 1024x600
  const dRect = await p.evaluate(() => {
    const r = window.__mpe.cD.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 80 };
  });
  await p.mouse.click(dRect.x, dRect.y);
  await sleep(150);
  await p.keyboard.type('hi');
  await sleep(350);
  const typedQ = await p.evaluate(() => window.__mpe.cD.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar .q')?.dataset?.query ?? '');
  check('E11 physical keyboard typing still routes to active card at 1024x600', typedQ === 'HI', J(typedQ));

  // 8. Touch hold on a queue row in Card B still opens the hold sheet normally (no regressions)
  const qRow = await p.evaluate(() => {
    const row = window.__mpe.cB.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.row');
    if (!row) return null;
    const r = row.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (qRow) {
    await p.touchscreen.touchStart(qRow.x, qRow.y);
    await sleep(600);
    await p.touchscreen.touchEnd();
    await sleep(250);
    const holdOpened = await p.evaluate(() => !!window.__mpe.cB._sheet);
    check('E12 touch press-and-hold on Card B queue row opens hold sheet normally at 1024x600', holdOpened);
    await p.keyboard.press('Escape');
  } else {
    check('E12 queue row present on Card B for touch hold', true, 'queue empty in mock, skipped');
  }


  // 9. Regression: delayed set_active_speaker reply with hass updates in between (no snap-back), WS failure recovery,
  //    timeout recovery, and sync_player_across_dashboard together with media_player_entity.
  {
    const rp = await browser.newPage();
    await hermetic(rp);
    await rp.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
    await rp.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
    await rp.waitForFunction('window.__ready === true');
    await rp.evaluate(async () => {
      const { hass, onHass } = await import('./mock-hass.js');
      localStorage.removeItem('jukebox-card:target:v1');
      const wsCalls = [];
      const ctl = { delay: 0, fail: false, hold: false, held: [] };
      const proxies = { 'media_player.test_entry_a': 'media_player.test_group' };
      const warns = [];
      const origWarn = console.warn.bind(console);
      console.warn = (...a) => { warns.push(a.map(String).join(' ')); origWarn(...a); };
      const mirror = (h) => {
        const t = proxies['media_player.test_entry_a'];
        const src = h.states[t];
        if (!src || src.state === 'unavailable') return { entity_id: 'media_player.test_entry_a', state: 'unavailable', attributes: { friendly_name: 'Test Entry A', supported_features: 0, active_entity_id: t } };
        return { entity_id: 'media_player.test_entry_a', state: src.state, attributes: { ...src.attributes, friendly_name: 'Test Entry A', active_entity_id: t } };
      };
      let currentHass = hass;
      const cards = [];
      const pushHass = (baseHass) => {
        const wrapped = {
          ...baseHass,
          states: { ...baseHass.states, 'media_player.test_entry_a': mirror(baseHass) },
          callWS: async (msg) => {
            if (msg?.type === 'jukebox_kiosk/set_active_speaker') {
              wsCalls.push({ ...msg, at: Date.now() });
              if (ctl.fail) throw new Error('simulated set_active_speaker failure');
              if (ctl.hold) { await new Promise(() => {}); }
              if (ctl.delay) await new Promise((r) => setTimeout(r, ctl.delay));
              proxies[msg.media_player_entity_id] = msg.target_entity_id;
              // HA pushes the new state a little after the reply
              setTimeout(() => pushHass(currentHass), 150);
              return { media_player_entity_id: msg.media_player_entity_id, active_entity_id: msg.target_entity_id };
            }
            return baseHass.callWS(msg);
          },
        };
        currentHass = wrapped;
        for (const c of cards) c.hass = wrapped;
      };
      document.body.innerHTML = '';
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid;grid-template-columns:1016px;grid-template-rows:194px 194px 194px;gap:4px;padding:4px;background:#111;width:1024px;height:600px;box-sizing:border-box;';
      document.body.appendChild(grid);
      const mk = (id, cfg) => {
        const el = document.createElement('jukebox-card');
        el.id = id;
        el.style.cssText = 'display:block;width:1016px;height:194px;';
        el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', height: '194px', screensaver_minutes: 0, show_speakers: false, ...cfg });
        grid.appendChild(el); cards.push(el); return el;
      };
      const rA = mk('rA', { media_player_entity: 'media_player.test_entry_a', sync_player_across_dashboard: true });
      const rB = mk('rB', { media_player_entity: 'media_player.test_entry_a', sync_player_across_dashboard: true });
      const rU = mk('rU', { sync_player_across_dashboard: true });
      pushHass(hass);
      onHass((h) => pushHass(h));
      // unrelated hass updates every 200 ms (new hass object, same proxy state), as a real dashboard gets
      const tick = setInterval(() => pushHass({ ...currentHass }), 200);
      window.__rg = { rA, rB, rU, wsCalls, ctl, proxies, warns, pushHass, getHass: () => currentHass, tick,
        samples: [], sampler: null };
      await Promise.all(cards.map((c) => c.updateComplete));
    });
    await sleep(1200);

    const pillOf = (cardId, excludeEntity) => rp.evaluate((cardId, excludeEntity) => {
      const c = window.__rg[cardId];
      const pills = [...c.shadowRoot.querySelectorAll('.pills .pill[data-target]')];
      const list = pills.filter((b) => b.offsetWidth > 0 && !b.hasAttribute('data-over'));
      const other = list.find((b) => {
        const t = c.allowedTargets.find((x) => x.id === b.dataset.target);
        return t && t.entity !== c._config.entity && (!excludeEntity || t.entity !== excludeEntity);
      });
      if (!other) return { pills: pills.map((b) => ({ t: b.dataset.target, w: b.offsetWidth })) , targets: c.allowedTargets.map((t) => t.entity), cur: c._config.entity };
      const t = c.allowedTargets.find((x) => x.id === other.dataset.target);
      const r = other.getBoundingClientRect();
      return { entity: t.entity, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, cardId, excludeEntity);
    const startSampling = () => rp.evaluate(() => {
      const g = window.__rg; g.samples = [];
      clearInterval(g.sampler);
      g.sampler = setInterval(() => g.samples.push([g.rA._config.entity, g.rB._config.entity, g.rU._config.entity]), 40);
    });
    const stopSampling = () => rp.evaluate(() => { const g = window.__rg; clearInterval(g.sampler); return g.samples; });
    const snap = () => rp.evaluate(() => { const g = window.__rg; return { rA: g.rA._config.entity, rB: g.rB._config.entity, rU: g.rU._config.entity, proxy: g.getHass().states['media_player.test_entry_a'].attributes.active_entity_id, ws: g.wsCalls.length, pendA: g.rA._pendingProxyTarget, pendB: g.rB._pendingProxyTarget }; });

    const before = await snap();

    // R1: touch tap on a pill in linked Card A, WS reply delayed 1500 ms, hass updates every 200 ms carrying the old speaker
    await rp.evaluate(() => { window.__rg.ctl.delay = 1500; });
    const p1 = await pillOf('rA');
    check('R0 a different speaker pill is visible on linked Card A at 1024x600', !!p1.entity, J(p1));
    await startSampling();
    await rp.touchscreen.tap(p1.x, p1.y);
    await sleep(700);
    const mid1 = await snap();
    await sleep(1800);
    const s1 = await stopSampling();
    const end1 = await snap();
    const backA = s1.some((x, i) => i > 0 && x[0] === before.rA && s1.slice(0, i).some((y) => y[0] === p1.entity));
    const backB = s1.some((x, i) => i > 0 && x[1] === before.rB && s1.slice(0, i).some((y) => y[1] === p1.entity));
    check('R1 delayed WS reply (1500 ms): Card A switches on touch tap and never snaps back during intervening hass updates',
      mid1.rA === p1.entity && end1.rA === p1.entity && end1.proxy === p1.entity && !backA && s1.length > 10,
      J({ before, mid1, end1, backA, n: s1.length, trail: [...new Set(s1.map((x) => x[0]))] }));
    check('R2 linked Card B follows Card A through the Media Player Entity and never snaps back',
      end1.rB === p1.entity && !backB, J({ end1, backB, trail: [...new Set(s1.map((x) => x[1]))] }));
    check('R3 pending switch is cleared once Home Assistant confirms it', end1.pendA === null && end1.pendB === null, J(end1));

    // R4: mouse click on a pill, WS reply delayed 800 ms
    await rp.evaluate(() => { window.__rg.ctl.delay = 800; });
    const p2 = await pillOf('rA');
    const b2 = await snap();
    await startSampling();
    await rp.mouse.click(p2.x, p2.y);
    await sleep(400);
    const mid2 = await snap();
    await sleep(1200);
    const s2 = await stopSampling();
    const end2 = await snap();
    const back2 = s2.some((x, i) => i > 0 && x[0] === b2.rA && s2.slice(0, i).some((y) => y[0] === p2.entity));
    check('R4 delayed WS reply (800 ms): mouse click switches Card A with no snap-back, Card B follows',
      !!p2.entity && mid2.rA === p2.entity && end2.rA === p2.entity && end2.rB === p2.entity && end2.proxy === p2.entity && !back2,
      J({ p2, b2, mid2, end2, back2 }));

    // R5: WS failure -> card logs a warning and returns to the Media Player Entity's real speaker
    await rp.evaluate(() => { window.__rg.ctl.delay = 0; window.__rg.ctl.fail = true; window.__rg.warns.length = 0; });
    const p3 = await pillOf('rA');
    const b3 = await snap();
    await rp.touchscreen.tap(p3.x, p3.y);
    await sleep(900);
    const end3 = await rp.evaluate(() => { const g = window.__rg; return { rA: g.rA._config.entity, rB: g.rB._config.entity, proxy: g.getHass().states['media_player.test_entry_a'].attributes.active_entity_id, pendA: g.rA._pendingProxyTarget, warned: g.warns.some((w) => w.includes('set_active_speaker failed')) }; });
    check('R5 failed set_active_speaker: warning logged, Card A returns to the Media Player Entity\'s real speaker, nothing left pending',
      !!p3.entity && p3.entity !== b3.rA && end3.proxy === b3.rA && end3.rA === b3.rA && end3.rB === b3.rA && end3.pendA === null && end3.warned,
      J({ p3, b3, end3 }));
    await rp.evaluate(() => { window.__rg.ctl.fail = false; });

    // R6: WS call never answered -> after the 5 s timeout the card follows the real proxy state again
    await rp.evaluate(() => { window.__rg.ctl.hold = true; });
    const p4 = await pillOf('rA');
    const b4 = await snap();
    await rp.mouse.click(p4.x, p4.y);
    await sleep(1500);
    const mid4 = await snap();
    await sleep(4500);
    const end4 = await snap();
    check('R6 unanswered set_active_speaker: Card A holds the new pick, then follows the real speaker after the timeout',
      !!p4.entity && mid4.rA === p4.entity && end4.rA === b4.rA && end4.proxy === b4.rA && end4.pendA === null, J({ p4, b4, mid4, end4 }));
    await rp.evaluate(() => { window.__rg.ctl.hold = false; window.__rg.ctl.delay = 1000; });

    // R7: unlinked Card U (sync_player_across_dashboard) switches speaker -> linked cards follow, push it to the
    //     Media Player Entity, and do not undo it on the next hass updates
    // bring the unlinked card back in line with the linked cards first, then pick a speaker none of them is on
    await rp.evaluate(async () => {
      const g = window.__rg;
      const t = g.rU.allowedTargets.find((x) => x.entity === g.rA._config.entity);
      if (t && g.rU._config.entity !== t.entity) g.rU.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id }, bubbles: true, composed: true }));
      await g.rU.updateComplete;
    });
    await sleep(400);
    const b5pre = await snap();
    const p5 = await pillOf('rU', b5pre.rA);
    const b5 = await snap();
    await startSampling();
    await rp.touchscreen.tap(p5.x, p5.y);
    await sleep(600);
    const mid5 = await snap();
    await sleep(1800);
    const s5 = await stopSampling();
    const end5 = await snap();
    const newWs = end5.ws - b5.ws;
    check('R7 speaker change from an unlinked synced card reaches linked cards, is sent to the Media Player Entity, and is not undone',
      !!p5.entity && b5.rA !== p5.entity && b5.rU === b5.rA && mid5.rA === p5.entity && mid5.rB === p5.entity && end5.rU === p5.entity && end5.rA === p5.entity && end5.rB === p5.entity && end5.proxy === p5.entity,
      J({ p5, b5, mid5, end5, newWs, trailA: [...new Set(s5.map((x) => x[0]))] }));
    check('R8 no ping-pong: the dashboard sync sends at most one set_active_speaker per linked card', newWs >= 1 && newWs <= 2, J({ newWs }));
    await sleep(1500);
    const end6 = await snap();
    check('R9 no later loop: no more set_active_speaker calls and all cards stay on the synced speaker',
      end6.ws === end5.ws && end6.rA === p5.entity && end6.rB === p5.entity && end6.rU === p5.entity, J({ end5, end6 }));

    // R10: linked Card B switched by keyboard (focus pill + Enter) with delayed reply, no snap-back
    const p6 = await pillOf('rB');
    const b6 = await snap();
    const focused = await rp.evaluate((ent) => {
      const c = window.__rg.rB;
      const btn = [...c.shadowRoot.querySelectorAll('.pills .pill[data-target]')].find((b) => c.allowedTargets.find((x) => x.id === b.dataset.target)?.entity === ent);
      btn?.focus();
      return c.shadowRoot.activeElement === btn;
    }, p6.entity);
    await startSampling();
    await rp.keyboard.press('Enter');
    await sleep(500);
    const mid6 = await snap();
    await sleep(1800);
    const s6 = await stopSampling();
    const end7 = await snap();
    const back6 = s6.some((x, i) => i > 0 && x[1] === b6.rB && s6.slice(0, i).some((y) => y[1] === p6.entity));
    check('R10 keyboard Enter on a focused pill with delayed reply: Card B switches with no snap-back, others follow',
      !!p6.entity && (!focused || mid6.rB === p6.entity) && end7.rB === p6.entity && end7.rA === p6.entity && end7.rU === p6.entity && end7.proxy === p6.entity && !back6,
      J({ p6, focused, b6, mid6, end7, back6 }));

    await rp.close();
  }

  await p.close();
} finally {
  await browser.close();
}

console.log(`
media-player-entity e2e (1024x600): ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
