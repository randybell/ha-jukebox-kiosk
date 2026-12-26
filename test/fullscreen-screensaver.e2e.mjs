// 1024x600 browser E2E tests for the full-screen (whole dashboard) screensaver option: the editor switch and the runtime
// behaviour with touch, mouse and a physical keyboard, in the dark and light Home Assistant themes.
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';
import { launch, sleep, THEMES } from './themes-lib.mjs';

const ROOT = await devRoot();
const SIZE = { width: 1024, height: 600 };
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 400) : ''}`); };

const ROOMS = [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }, { name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }];
const BASE_CFG = { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: ROOMS };
const browser = await launch();
const errors = [];
const newPage = async () => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};

try {
  // ---------------- editor ----------------
  for (const theme of ['dark', 'light']) {
    const p = await newPage();
    const openEd = async (cfg) => {
      await p.goto(ROOT + 'editor.html?fresh=1&theme=' + theme + '&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__ready === true', { timeout: 8000 });
      await sleep(300);
    };
    const pt = (sel) => p.evaluate((sel) => {
      const el = window.__editor.shadowRoot.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel);
    const tapOrClick = async (sel, how = 'mouse') => {
      const c = await pt(sel);
      if (!c) throw new Error('missing ' + sel);
      if (how === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
      await sleep(250);
    };
    const SV = '.panel[data-section=screensaver]';
    const ROW = SV + ' [data-name=screensaver_fullscreen]';
    const edState = () => p.evaluate((SV, ROW) => {
      const sr = window.__editor.shadowRoot;
      const row = sr.querySelector(ROW);
      const input = row?.querySelector('input');
      const panel = sr.querySelector(SV);
      return {
        content: !!panel?.querySelector('.content'),
        label: row?.querySelector('span')?.textContent ?? null,
        checked: input ? input.checked : null,
        saved: window.__changes?.at(-1) ?? null,
        cfg: window.__editor._config,
      };
    }, SV, ROW);

    await openEd({ ...BASE_CFG });
    let s = await edState();
    check(`E1 ${theme}: Screensaver section starts collapsed (option not shown until opened)`, !s.content, J(s));
    await tapOrClick(SV + ' .title-btn', 'mouse');
    s = await edState();
    check(`E2 ${theme}: opened Screensaver shows "Cover full screen (whole dashboard)", off by default`, s.content && s.label === 'Cover full screen (whole dashboard)' && s.checked === false, J(s));

    await tapOrClick(ROW + ' input', 'mouse');
    s = await edState();
    check(`E3 ${theme}: mouse click turns it on and saves screensaver_fullscreen: true`, s.checked === true && s.saved?.screensaver_fullscreen === true, J(s));
    await tapOrClick(ROW + ' input', 'touch');
    s = await edState();
    check(`E4 ${theme}: touch tap turns it off and saves false`, s.checked === false && s.saved?.screensaver_fullscreen === false, J(s));
    // keyboard: focus the checkbox and press Space
    await p.evaluate((ROW) => window.__editor.shadowRoot.querySelector(ROW + ' input').focus(), ROW);
    await p.keyboard.press('Space');
    await sleep(250);
    s = await edState();
    check(`E5 ${theme}: keyboard Space turns it on and saves true`, s.checked === true && s.saved?.screensaver_fullscreen === true, J(s));
    await p.evaluate((ROW) => window.__editor.shadowRoot.querySelector(ROW + ' input').focus(), ROW);
    await p.keyboard.press('Space');
    await sleep(250);
    s = await edState();
    check(`E6 ${theme}: keyboard Space turns it off again`, s.checked === false && s.saved?.screensaver_fullscreen === false, J(s));

    // master switch off: section collapses and the option is hidden
    await tapOrClick(SV + ' ha-switch', 'mouse');
    s = await edState();
    check(`E7 ${theme}: turning the Screensaver switch off collapses the section and hides the option`, !s.content && s.saved?.screensaver_minutes === 0, J(s));
    await tapOrClick(SV + ' ha-switch', 'touch');
    await tapOrClick(SV + ' .title-btn', 'mouse');
    s = await edState();
    check(`E8 ${theme}: turning it back on and opening shows the option again, still off`, s.content && s.checked === false, J(s));

    await openEd({ ...BASE_CFG, screensaver_fullscreen: true });
    await tapOrClick(SV + ' .title-btn', 'mouse');
    s = await edState();
    check(`E9 ${theme}: a saved screensaver_fullscreen: true shows the switch on`, s.checked === true, J(s));
    const hard = await p.evaluate(() => {
      const sr = window.__editor.shadowRoot;
      const bad = [];
      for (const el of sr.querySelectorAll('.panel[data-section=screensaver] *')) {
        const st = el.getAttribute?.('style') ?? '';
        if (/#[0-9a-f]{3,8}\b|rgb\(/i.test(st)) bad.push(st);
      }
      return bad;
    });
    check(`E10 ${theme}: no hardcoded colours in the Screensaver section`, hard.length === 0, J(hard));
    await p.close();
  }

  // ---------------- runtime ----------------
  const openCard = async (theme, cfg, layout) => {
    const p = await newPage();
    await p.goto(ROOT + 'index.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)), { waitUntil: 'networkidle0' });
    await p.waitForFunction('window.__ready === true', { timeout: 15000 });
    await p.addStyleTag({ content: THEMES[theme] + '\nbody { margin:0; background-color: var(--primary-background-color); color: var(--primary-text-color); }' });
    await p.evaluate((layout) => {
      // dashboard: the Jukebox card on the left half, another (third-party style) card on the right half
      const card = window.__card;
      document.body.style.overflow = 'hidden';
      const wrap = document.createElement('div');
      wrap.id = 'dash';
      wrap.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;width:1024px;height:600px;padding:8px;box-sizing:border-box;';
      card.remove();
      card.style.height = '100%';
      wrap.appendChild(card);
      const other = document.createElement('div');
      other.id = 'other';
      other.style.cssText = 'background:#345;color:#fff;position:relative;';
      other.innerHTML = '<button id="otherbtn" style="position:absolute;left:40px;top:40px;width:200px;height:80px">Other card</button><input id="otherinput" style="position:absolute;left:40px;top:200px;width:200px;height:40px">';
      window.__otherClicks = 0;
      other.querySelector('#otherbtn').addEventListener('click', () => { window.__otherClicks++; });
      wrap.appendChild(other);
      document.body.appendChild(wrap);
      if (layout === 'preview') {
        const pv = document.createElement('hui-card-preview');
        wrap.replaceChild(pv, card);
        pv.appendChild(card);
      }
      card.hass = card.hass;
    }, layout);
    await sleep(400);
    return p;
  };
  const saverInfo = (p) => p.evaluate(() => {
    const card = window.__card;
    const sr = card.shadowRoot;
    const layer = sr.querySelector('.sv-full-layer');
    const amb = sr.querySelector('.amb.saver');
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const cardBox = box(card);
    const top = amb ? document.elementFromPoint(900, 300) : null;
    return {
      layer: !!layer,
      popoverOpen: layer ? layer.matches(':popover-open') : false,
      amb: !!amb,
      ambBox: box(amb),
      cardBox,
      state: amb?.classList.contains('waking') ? 'waking' : amb ? 'on' : '',
      clock: !!amb?.querySelector('.sv-clock')?.textContent,
      date: !!amb?.querySelector('.sv-date')?.textContent,
      hint: amb?.querySelector('.sv-hint')?.textContent ?? null,
      np: amb?.querySelector('.sv-np')?.textContent ?? null,
      bg: !!amb?.querySelector('.sv-bg'),
      lyrics: !!amb?.querySelector('jb-lyrics, .sv-ly, .sv-lys'),
      topIsCard: top === card,
      otherClicks: window.__otherClicks,
    };
  });
  const waitSaver = (p, on) => p.waitForFunction((on) => !!window.__card.shadowRoot.querySelector('.amb.saver') === on, { timeout: 8000 }, on).catch(() => {});

  for (const theme of ['dark', 'light']) {
    // card-scoped (default): covers only the card
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03 }, null);
      await waitSaver(p, true);
      await sleep(1000);
      const s = await saverInfo(p);
      check(`R1 ${theme}: default (card only) screensaver opens inside the card, no full-screen layer`, s.amb && !s.layer, J(s));
      check(`R2 ${theme}: card-only screensaver matches the card box, not the 1024x600 viewport`, s.ambBox && s.cardBox && Math.abs(s.ambBox.w - s.cardBox.w) <= 2 && Math.abs(s.ambBox.h - s.cardBox.h) <= 2 && s.ambBox.r < 1000, J(s));
      // activity outside the card does not reset the card-only idle timer: close it, click outside, and it still opens after the timeout
      await p.mouse.click(s.ambBox.l + 20, s.ambBox.t + 20);
      await waitSaver(p, false);
      await sleep(1000);
      await p.mouse.click(900, 500);
      await sleep(1100);
      const s2 = await saverInfo(p);
      check(`R3 ${theme}: card only: a click on another card does not reset this card's idle timer`, s2.amb, J(s2));
      await p.close();
    }
    // full screen
    {
      const p = await openCard(theme, { screensaver_minutes: 0.04, screensaver_fullscreen: true }, null);
      // activity outside the card resets the idle timer
      await sleep(1500);
      await p.mouse.click(900, 500);
      await sleep(1500);
      let s = await saverInfo(p);
      check(`R4 ${theme}: full screen: a mouse click on another card resets the idle timer`, !s.amb, J(s));
      await sleep(300);
      await p.touchscreen.tap(900, 520);
      await sleep(1600);
      s = await saverInfo(p);
      check(`R5 ${theme}: full screen: a touch tap on another card resets the idle timer`, !s.amb, J(s));
      await p.evaluate(() => document.getElementById('otherinput').focus());
      await p.keyboard.type('a');
      await sleep(1500);
      s = await saverInfo(p);
      check(`R6 ${theme}: full screen: typing on another card resets the idle timer`, !s.amb, J(s));
      await p.evaluate(() => document.getElementById('otherinput').blur());
      await waitSaver(p, true);
      await sleep(1000);
      s = await saverInfo(p);
      check(`R7 ${theme}: full screen: idle opens the screensaver in a top-layer popover`, s.amb && s.layer && s.popoverOpen, J(s));
      check(`R8 ${theme}: full screen: screensaver covers 0,0 to 1024,600 and is above the other card`,
        s.ambBox && s.ambBox.l <= 0 && s.ambBox.t <= 0 && s.ambBox.r >= 1024 && s.ambBox.b >= 600 && s.topIsCard, J(s));
      check(`R9 ${theme}: full screen: shows clock, date, track info, album art, lyrics area and "Tap to close"`,
        s.clock && s.date && !!s.np && s.bg && s.lyrics && s.hint === 'Tap to close', J(s));

      // mouse click closes without clicking the button underneath
      const rb = await p.evaluate(() => { const r = document.getElementById('otherbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await p.mouse.click(rb.x, rb.y);
      await sleep(150);
      const mid = await saverInfo(p);
      await waitSaver(p, false);
      await sleep(200);
      s = await saverInfo(p);
      const layers = await p.evaluate(() => window.__card.shadowRoot.querySelectorAll('.sv-full-layer').length);
      check(`R10 ${theme}: mouse click on the full-screen screensaver closes it and removes the popover`, !s.amb && layers === 0, J({ mid, s, layers }));
      check(`R11 ${theme}: that click did not reach the other card's button underneath`, s.otherClicks === 0, J(s));

      // touch
      await waitSaver(p, true);
      await sleep(1000);
      s = await saverInfo(p);
      check(`R12 ${theme}: full-screen screensaver opens again after the next idle period`, s.amb && s.popoverOpen, J(s));
      const rb2 = await p.evaluate(() => { const r = document.getElementById('otherbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await p.touchscreen.tap(rb2.x, rb2.y);
      await waitSaver(p, false);
      await sleep(200);
      s = await saverInfo(p);
      check(`R13 ${theme}: touch tap closes the full-screen screensaver without pressing the button underneath`, !s.amb && !s.layer && s.otherClicks === 0, J(s));

      // keyboard
      await waitSaver(p, true);
      await sleep(1000);
      await p.evaluate(() => { window.__keySeen = 0; document.getElementById('otherbtn').addEventListener('keydown', () => { window.__keySeen++; }); });
      s = await saverInfo(p);
      check(`R14 ${theme}: full-screen screensaver opens again before the keyboard check`, s.amb && s.popoverOpen, J(s));
      await p.keyboard.press('a');
      await waitSaver(p, false);
      await sleep(200);
      s = await saverInfo(p);
      check(`R15 ${theme}: a physical key closes the full-screen screensaver and hides the popover`, !s.amb && !s.layer, J(s));

      // disconnect while open
      await waitSaver(p, true);
      await sleep(1000);
      s = await saverInfo(p);
      const before = s.popoverOpen;
      const after = await p.evaluate(async () => {
        const card = window.__card;
        card.remove();
        await new Promise((r) => setTimeout(r, 200));
        const owner = window[Symbol.for('jukebox-card.fullscreen-screensaver')];
        // listeners gone: dispatch activity and confirm nothing throws; count open popovers left in the document
        window.dispatchEvent(new PointerEvent('pointerdown'));
        return { ownerCleared: !owner, layers: document.querySelectorAll('.sv-full-layer').length, connected: card.isConnected };
      });
      check(`R16 ${theme}: removing the card while the full-screen screensaver is open clears the popover and the owner`, before && after.ownerCleared && after.layers === 0 && !after.connected, J({ before, after }));
      // re-add and toggle the option off: window listeners must go (activity outside no longer resets)
      await p.close();
    }
    // toggle off removes window listeners
    {
      const p = await openCard(theme, { screensaver_minutes: 0.04, screensaver_fullscreen: true }, null);
      await p.evaluate(() => { const c = window.__card; c.setConfig({ ...c._config, screensaver_fullscreen: false }); });
      await sleep(1500);
      await p.mouse.click(900, 500);
      await sleep(1200);
      const s = await saverInfo(p);
      check(`R17 ${theme}: turning the option off stops whole-dashboard activity from resetting the idle timer`, s.amb && !s.layer, J(s));
      await p.close();
    }
    // ---------- QA edge cases ----------
    const ownerOf = (p) => p.evaluate(() => { const o = window[Symbol.for('jukebox-card.fullscreen-screensaver')]; return !o ? null : o === window.__card ? 'card' : o.id || 'other'; });
    const btnCenter = (p) => p.evaluate(() => { const r = document.getElementById('otherbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });

    // 1. keyboard wake over the combined Library/Search view
    for (const key of ['z', 'Backspace']) {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true, default_tab: 'browse' }, null);
      await p.evaluate(() => { const c = window.__card; c._tab = 'browse'; c.requestUpdate(); });
      await sleep(300);
      // type one letter first so a leaked Backspace would also be visible
      await p.keyboard.press('a');
      await sleep(600);
      const typed = await p.evaluate(() => window.__card.shadowRoot.querySelector('jb-search')?._query ?? null);
      await waitSaver(p, true);
      await sleep(800);
      let s = await saverInfo(p);
      const before = await p.evaluate(() => ({ q: window.__card.shadowRoot.querySelector('jb-search')?._query ?? null, calls: window.__calls.length, tab: window.__card._tab }));
      await p.keyboard.press(key);
      await waitSaver(p, false);
      await sleep(700);
      const after = await p.evaluate((n0) => ({ q: window.__card.shadowRoot.querySelector('jb-search')?._query ?? null, calls: window.__calls.slice(n0).filter((c) => JSON.stringify(c).includes('search')), saver: !!window.__card.shadowRoot.querySelector('.amb.saver') }), before.calls);
      check(`K1 ${theme}: setup: combined Library/Search shows the typed letter and the full-screen screensaver opens`, s.amb && s.layer && before.tab === 'browse' && typed === 'A', J({ s, typed, before }));
      check(`K2 ${theme}: pressing ${key} closes the full-screen screensaver and leaves Search unchanged with no search request`, !after.saver && after.q === before.q && after.calls.length === 0, J({ before, after }));
      await p.close();
    }
    // fresh Search: z must leave it empty
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true, default_tab: 'browse' }, null);
      await p.evaluate(() => { const c = window.__card; c._tab = 'browse'; c.requestUpdate(); });
      await waitSaver(p, true);
      await sleep(800);
      const n0 = await p.evaluate(() => window.__calls.length);
      const s0 = await saverInfo(p);
      await p.keyboard.press('z');
      await waitSaver(p, false);
      await sleep(700);
      const a = await p.evaluate((n0) => ({ q: window.__card.shadowRoot.querySelector('jb-search')?._query ?? null, calls: window.__calls.slice(n0).filter((c) => JSON.stringify(c).includes('search')), saver: !!window.__card.shadowRoot.querySelector('.amb.saver'), owner: !!window[Symbol.for('jukebox-card.fullscreen-screensaver')] }), n0);
      check(`K3 ${theme}: pressing z over an empty combined Library/Search closes the screensaver, Search stays empty, zero search requests`, s0.amb && s0.layer && !a.saver && a.q === '' && a.calls.length === 0 && !a.owner, J({ s0, a }));
      // after waking, typing works again
      await p.keyboard.press('z');
      await sleep(500);
      const q2 = await p.evaluate(() => window.__card.shadowRoot.querySelector('jb-search')?._query ?? null);
      check(`K4 ${theme}: after the screensaver closed, the next key types into Search again`, q2 === 'Z', J(q2));
      await p.close();
    }

    // 2. cards that cannot render the screensaver never claim ownership
    for (const [label, badCfg] of [
      ['Not Available', { type: 'custom:jukebox-card', entity: 'media_player.test_missing_player', screensaver_minutes: 0.01, screensaver_fullscreen: true }],
      ['keyboard-only', { type: 'custom:jukebox-card', show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, screensaver_minutes: 0.01, screensaver_fullscreen: true }],
      ['header-only', { type: 'custom:jukebox-card', entity: 'media_player.test_group', show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, screensaver_minutes: 0.01, screensaver_fullscreen: true }],
    ]) {
      const p = await openCard(theme, { screensaver_minutes: 0.05, screensaver_fullscreen: true }, null);
      await p.evaluate((badCfg) => {
        const other = document.getElementById('other');
        other.innerHTML = '';
        other.style.cssText += 'display:grid;grid-template-rows:1fr 1fr;gap:8px;background:none;';
        const mk = (id, cfg) => { const c = document.createElement('jukebox-card'); c.id = id; c.setConfig(cfg); c.hass = window.__card.hass; other.appendChild(c); return c; };
        window.__bad = mk('bad', badCfg);
        window.__good = mk('good', { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }], screensaver_minutes: 0.05, screensaver_fullscreen: true });
      }, badCfg);
      await sleep(1200);
      const early = await p.evaluate(() => ({ badOwner: window[Symbol.for('jukebox-card.fullscreen-screensaver')] === window.__bad, badText: window.__bad.shadowRoot.textContent.includes('Not Available') || !!window.__bad.shadowRoot.querySelector('.kb-only'), badSaver: window.__bad._saver }));
      await sleep(3500);
      const m = await p.evaluate(() => {
        const o = window[Symbol.for('jukebox-card.fullscreen-screensaver')];
        const lay = (c) => c.shadowRoot.querySelectorAll('.sv-full-layer').length;
        return { owner: !o ? null : o === window.__card ? 'card' : o.id, badLayer: lay(window.__bad), goodLayer: lay(window.__good), cardLayer: lay(window.__card), popovers: document.querySelectorAll(':popover-open').length };
      });
      check(`O1 ${theme}: ${label} card with full screen on never claims ownership; a working card opens the full-screen screensaver`,
        !early.badOwner && m.owner !== null && m.owner !== 'bad' && m.badLayer === 0 && (m.goodLayer + m.cardLayer) === 1, J({ early, m }));
      await p.close();
    }
    // owner becomes Not Available while its full-screen screensaver is open
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true }, null);
      await waitSaver(p, true);
      await sleep(800);
      const s0 = await saverInfo(p);
      const o0 = await ownerOf(p);
      const a = await p.evaluate(async () => {
        const c = window.__card;
        const st = { ...c.hass.states };
        delete st['media_player.test_group'];
        c.hass = { ...c.hass, states: st };
        await new Promise((r) => setTimeout(r, 400));
        return { owner: !!window[Symbol.for('jukebox-card.fullscreen-screensaver')], saver: c._saver, layers: c.shadowRoot.querySelectorAll('.sv-full-layer').length, popovers: document.querySelectorAll(':popover-open').length, na: c.shadowRoot.textContent.includes('Not Available') || !!c.shadowRoot.querySelector('hui-warning') };
      });
      check(`O2 ${theme}: the owner turning Not Available while open closes the screensaver and releases ownership`, s0.layer && o0 === 'card' && !a.owner && a.saver === '' && a.layers === 0 && a.popovers === 0, J({ s0, o0, a }));
      await p.close();
    }

    // 3. held touch / mouse down directly over the other card's button
    for (const how of ['touch', 'mouse']) {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true }, null);
      await waitSaver(p, true);
      await sleep(800);
      const s0 = await saverInfo(p);
      const b = await btnCenter(p);
      if (how === 'touch') await p.touchscreen.touchStart(b.x, b.y); else { await p.mouse.move(b.x, b.y); await p.mouse.down(); }
      await sleep(700);
      const during = await saverInfo(p);
      if (how === 'touch') await p.touchscreen.touchEnd(); else await p.mouse.up();
      await sleep(300);
      const s1 = await saverInfo(p);
      check(`H1 ${theme}: ${how} held 700 ms over the other card button wakes the full-screen screensaver with zero clicks underneath`,
        s0.amb && s0.layer && !s1.amb && !s1.layer && s1.otherClicks === 0, J({ b, s0, during, s1 }));
      await sleep(600);
      if (how === 'touch') await p.touchscreen.tap(b.x, b.y); else await p.mouse.click(b.x, b.y);
      await sleep(200);
      const s2 = await saverInfo(p);
      check(`H2 ${theme}: ${how}: a normal ${how} on the other card button after waking works again`, s2.otherClicks === 1, J(s2));
      // quick tap over the button
      await waitSaver(p, true);
      await sleep(800);
      const s3 = await saverInfo(p);
      if (how === 'touch') await p.touchscreen.tap(b.x, b.y); else await p.mouse.click(b.x, b.y);
      await waitSaver(p, false);
      await sleep(300);
      const s4 = await saverInfo(p);
      check(`H3 ${theme}: ${how}: a quick tap over the other card button closes the screensaver with zero clicks underneath`, s3.amb && s3.layer && !s4.amb && s4.otherClicks === 1, J({ s3, s4 }));
      await p.close();
    }

    // 4. toggling full screen while a screensaver is open
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true }, null);
      await waitSaver(p, true);
      await sleep(800);
      const s0 = await saverInfo(p);
      await p.evaluate(() => { const c = window.__card; c.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }], screensaver_minutes: 0.03, screensaver_fullscreen: false }); });
      await sleep(300);
      const s1 = await saverInfo(p);
      const o1 = await ownerOf(p);
      check(`T1 ${theme}: turning full screen off while the full-screen screensaver is open closes it and releases ownership`, s0.layer && !s1.amb && !s1.layer && o1 === null, J({ s0, s1, o1 }));
      await waitSaver(p, true);
      await sleep(600);
      const s2 = await saverInfo(p);
      check(`T2 ${theme}: afterwards the card-only screensaver opens inside the card as normal`, s2.amb && !s2.layer, J(s2));
      await p.evaluate(() => { const c = window.__card; c.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }], screensaver_minutes: 0.03, screensaver_fullscreen: true }); });
      await sleep(300);
      const s3 = await saverInfo(p);
      const o3 = await ownerOf(p);
      check(`T3 ${theme}: turning full screen on while the card-only screensaver is open closes it cleanly`, !s3.amb && !s3.layer && o3 === null, J({ s3, o3 }));
      await waitSaver(p, true);
      await sleep(800);
      const s4 = await saverInfo(p);
      check(`T4 ${theme}: afterwards the full-screen screensaver opens over the whole dashboard`, s4.amb && s4.layer && s4.popoverOpen && s4.ambBox.r >= 1024, J(s4));
      await p.close();
    }

    // 5. the card loads before its player appears in Home Assistant
    for (const expireWhileMissing of [false, true]) {
      const p = await openCard(theme, { screensaver_minutes: 0, screensaver_fullscreen: true }, null);
      await p.evaluate(async (base) => {
        const old = window.__card;
        window.__fullHass = old.hass;
        const st = { ...old.hass.states };
        delete st[base.entity];
        const c = document.createElement('jukebox-card');
        c.style.height = '100%';
        c.setConfig({ ...base, screensaver_minutes: 0.05, screensaver_fullscreen: true });
        c.hass = { ...old.hass, states: st };
        old.replaceWith(c);
        window.__card = c;
        window.__seenSavers = [];
        new MutationObserver(() => {
          for (const el of c.shadowRoot.querySelectorAll('.amb.saver')) {
            window.__seenSavers.push(el.closest('.sv-full-layer') ? 'full' : 'card');
          }
        }).observe(c.shadowRoot, { childList: true, subtree: true });
        await c.updateComplete;
      }, BASE_CFG);
      const state = () => p.evaluate(() => {
        const c = window.__card;
        return {
          saver: c._saver,
          owner: !!window[Symbol.for('jukebox-card.fullscreen-screensaver')],
          listening: c._winActivity,
          na: !!c.shadowRoot.querySelector('hui-warning'),
          normal: !!c.shadowRoot.querySelector('ha-card'),
          seen: [...window.__seenSavers],
        };
      });
      const label = expireWhileMissing ? 'S2' : 'S1';
      if (expireWhileMissing) await sleep(3600); else await sleep(300);
      const missing = await state();
      check(label + ' ' + theme + ': card starting without its player shows Not Available, listens for dashboard activity and claims nothing' + (expireWhileMissing ? ' after idle timeouts' : ''),
        missing.na && missing.saver === '' && !missing.owner && missing.listening && missing.seen.length === 0, J(missing));

      await p.evaluate(async () => { const c = window.__card; c.hass = window.__fullHass; await c.updateComplete; });
      const appeared = await state();
      const appearedSaver = await saverInfo(p);
      check(label + ' ' + theme + ': when the player appears the card shows normally without a screensaver',
        !appeared.na && appeared.normal && appeared.saver === '' && !appeared.owner && !appearedSaver.amb && appeared.seen.length === 0, J({ appeared, appearedSaver }));

      if (!expireWhileMissing) {
        const b = await btnCenter(p);
        for (const how of ['mouse', 'touch', 'keyboard']) {
          await sleep(1800);
          if (how === 'mouse') await p.mouse.click(b.x, b.y);
          else if (how === 'touch') await p.touchscreen.tap(b.x, b.y);
          else {
            await p.evaluate(() => document.getElementById('otherinput').focus());
            await p.keyboard.press('a');
          }
          await sleep(1800);
          const a = await state();
          const info = await saverInfo(p);
          check('S1 ' + theme + ': after the player appears, ' + how + ' activity on a sibling card resets the idle timer',
            a.saver === '' && !a.owner && !info.amb && a.listening, J({ a, info }));
        }
        await p.evaluate(() => document.getElementById('otherinput').blur());
      }

      await waitSaver(p, true);
      await sleep(500);
      const opened = await saverInfo(p);
      const end = await state();
      check(label + ' ' + theme + ': after the player appears, idle opens a full-screen top-layer popover and never a card-only screensaver',
        opened.amb && opened.layer && opened.popoverOpen && opened.ambBox.l <= 0 && opened.ambBox.t <= 0 && opened.ambBox.r >= 1024 && opened.ambBox.b >= 600 &&
        end.seen.length > 0 && end.seen.every((v) => v === 'full'), J({ opened, end }));
      await p.close();
    }

    // editor preview: full-screen never opens there
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true }, 'preview');
      await waitSaver(p, true);
      await sleep(1000);
      const s = await saverInfo(p);
      check(`R18 ${theme}: in the card editor preview the screensaver stays inside the card (no full-screen layer)`, s.amb && !s.layer && s.ambBox.r < 1000, J(s));
      await p.close();
    }
    // two cards
    {
      const p = await openCard(theme, { screensaver_minutes: 0.03, screensaver_fullscreen: true }, null);
      await p.evaluate(() => {
        const other = document.getElementById('other');
        other.innerHTML = '';
        const c2 = document.createElement('jukebox-card');
        c2.id = 'card2';
        c2.style.height = '100%';
        c2.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }], screensaver_minutes: 0.03, screensaver_fullscreen: true });
        c2.hass = window.__card.hass;
        other.appendChild(c2);
        window.__card2 = c2;
      });
      await sleep(2500);
      const m = await p.evaluate(() => {
        const layers = [window.__card, window.__card2].map((c) => c.shadowRoot.querySelectorAll('.sv-full-layer').length);
        const open = [...document.querySelectorAll('*')].length;
        const amb = [window.__card, window.__card2].map((c) => !!c.shadowRoot.querySelector('.amb.saver'));
        return { layers, amb, openPopovers: document.querySelectorAll(':popover-open').length };
      });
      check(`R19 ${theme}: two full-screen cards never stack two full-screen popovers`, m.layers[0] + m.layers[1] === 1 && m.openPopovers <= 1, J(m));
      // close the open one; later the other may open, still only one
      await p.mouse.click(512, 300);
      await sleep(700);
      await sleep(2500);
      const m2 = await p.evaluate(() => {
        const layers = [window.__card, window.__card2].map((c) => c.shadowRoot.querySelectorAll('.sv-full-layer').length);
        return { layers, openPopovers: document.querySelectorAll(':popover-open').length };
      });
      check(`R20 ${theme}: after closing, at most one full-screen popover is open`, m2.layers[0] + m2.layers[1] <= 1 && m2.openPopovers <= 1, J(m2));
      await p.close();
    }
  }
} catch (e) {
  check('unexpected error', false, e.stack ?? e.message);
}
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
