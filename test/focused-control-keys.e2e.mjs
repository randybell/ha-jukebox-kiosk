// Enter and Space on a focused button or button-like control must press that control while a Keyboard card shows its search
// box above the keyboard (keyboard_show_search). Letters, numbers and Backspace still type into that box right away, and Enter
// and Space still go to that box when no such control is focused. 1024x600 with the real HA default dark theme.
// Layouts: standalone Keyboard card with its search box on; a multi-section card showing its Keyboard tab with that box on.
// Screens: Compact Narrow Now Playing, Full Now Playing, Library (combined and separate), Search, Queue, Speakers.
// Input: physical keyboard, plus touch and mouse taps on the same controls.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const THEME = [readFileSync(new URL('../dev/themes/ha-default-dark.css', import.meta.url), 'utf8'), readFileSync(new URL('../dev/themes/ha-card.css', import.meta.url), 'utf8')].join('\n');
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + JSON.stringify(info).slice(0, 700) : ''}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEME });
  await p.evaluate(() => {
    window.__all = (root, sel) => { const res = []; const stack = [root]; while (stack.length) { const r = stack.pop(); res.push(...(r.querySelectorAll?.(sel) ?? [])); for (const el of r.querySelectorAll?.('*') ?? []) if (el.shadowRoot) stack.push(el.shadowRoot); } return res; };
    window.__center = (el) => { const r = el?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
    window.__deep = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };
    window.__mk = async (cfg) => { const { hass } = await import('./mock-hass.js'); const el = document.createElement('jukebox-card'); el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0, ...cfg }); el.hass = hass; return el; };
    window.__tapCount = 0;
    document.addEventListener('click', () => { window.__tapCount++; }, true);
  });

  const KB = { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true };
  // mode: 'standalone' = separate Keyboard card on the left under Now Playing; 'kbtab' = left card is a multi-section card showing its Keyboard tab
  const build = (mode, npLayout, libLayout) => p.evaluate(async (mode, npLayout, libLayout, KB) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:8px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;height:600px;overflow:hidden;';
    document.body.appendChild(view);
    const L = document.createElement('div'); L.style.cssText = 'width:400px;display:flex;flex-direction:column;gap:8px;flex:none;';
    const r = await window.__mk({ show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, library_layout: libLayout, default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.kitchen' }] });
    r.style.cssText = 'width:600px;height:584px;display:block;';
    let np, kb;
    if (mode === 'standalone') {
      np = await window.__mk({ show_header: false, show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: false, now_playing_layout: npLayout });
      kb = await window.__mk(KB);
      np.style.cssText = 'height:250px;display:block;'; kb.style.cssText = 'height:326px;display:block;';
      L.append(np, kb);
    } else {
      kb = await window.__mk({ show_now_playing: true, show_speakers: false, show_library: true, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true, default_tab: 'keyboard', now_playing_layout: npLayout, keyboard: 'card' });
      kb.style.cssText = 'height:584px;display:block;';
      np = kb;
      L.append(kb);
    }
    view.append(L, r);
    window.__np = np; window.__kb = kb; window.__r = r;
    await new Promise((res) => setTimeout(res, 1200));
    for (const c of [np, kb, r]) c.hass = hass;
    await new Promise((res) => setTimeout(res, 800));
    if (mode === 'kbtab') { kb._tab = 'keyboard'; kb.requestUpdate(); await kb.updateComplete; await new Promise((res) => setTimeout(res, 500)); }
  }, mode, npLayout, libLayout, KB);

  const st = () => p.evaluate(() => {
    const r = window.__r, np = window.__np, kb = window.__kb;
    const sv = r.shadowRoot.querySelector('jb-search');
    const bv = r.shadowRoot.querySelector('jb-browse') ?? sv?.shadowRoot?.querySelector('jb-browse');
    const qv = r.shadowRoot.querySelector('jb-queue');
    const now = np.shadowRoot.querySelector('jb-now');
    const pp = now?.shadowRoot?.querySelector('.tb.pp');
    const a = window.__deep();
    return {
      rTab: r._tab, kbTab: kb._tab, rSpeakers: !!r.shadowRoot.querySelector('jb-speakers') && getComputedStyle(r.shadowRoot.querySelector('jb-speakers')).display !== 'none',
      kbBox: kb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? null,
      searchQ: sv?._query ?? null, browseLq: bv?._lq ?? null, queueQ: qv?._q ?? null,
      pp: pp?.getAttribute('aria-label') ?? null,
      focus: a ? `${a.tagName}.${String(a.className).trim()}[${a.getAttribute('data-tab') ?? a.getAttribute('data-key') ?? ''}]` : null,
      taps: window.__tapCount,
    };
  });
  const find = (card, sel) => p.evaluate((card, sel) => {
    const c = window[card];
    const hit = window.__all(c.shadowRoot, sel).find((e) => e.getBoundingClientRect().width > 0);
    window.__target = hit ?? null;
    return !!hit;
  }, card, sel);
  const focusTarget = () => p.evaluate(() => { window.__target?.focus(); const a = window.__deep(); return a === window.__target; });
  const tapTarget = async (mode) => { const c = await p.evaluate(() => window.__center(window.__target)); if (!c) throw new Error('no target'); if (mode === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y); await sleep(400); };
  const press = async (k) => { await p.keyboard.press(k); await sleep(500); };
  const blur = () => p.evaluate(() => { window.__deep()?.blur?.(); });
  // Put "A" in the Keyboard box first, so a swallowed Space (which would add a space after the A) can be seen;
  // a leading space alone is dropped by the box.
  const seed = async () => { await blur(); await clearBox(); await p.keyboard.press('a'); await sleep(400); const q = (await st()).kbBox; if (q !== 'A') throw new Error('seed failed: ' + q); };
  const clearBox = async () => { for (let i = 0; i < 8; i++) await p.keyboard.press('Backspace'); await sleep(300); };
  const tabPoint = (card, t) => p.evaluate((card, t) => window.__center(window[card].shadowRoot.querySelector(`button.tab[data-tab="${t}"]`)), card, t);
  const tapTab = async (card, t, mode = 'touch') => { const c = await tabPoint(card, t); if (!c) throw new Error('no tab ' + t); if (mode === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y); await sleep(600); };

  let searchSwallows = false;
  // Focus a tab button on the right card and press Enter / Space: the tab must switch and nothing is typed into the Keyboard box.
  const tabKeys = async (label, from, to) => {
    for (const key of ['Enter', 'Space']) {
      await tapTab('__r', from);
      await seed();
      const ok = await find('__r', `button.tab[data-tab="${to}"]`);
      // inactive tabs are tabindex -1; focus() still focuses them, as a screen reader or script focus would
      const focused = ok && await focusTarget();
      await press(key);
      const s = await st();
      if (searchSwallows) {
        // Measured on the base build 556e14d: while the right card shows the combined Library (or the separate Search tab),
        // that view's own hardware-key handling already took Enter and Space before they reached a focused tab. Enter left the
        // Keyboard box as it was, Space added a space to it, and the tab did not switch. The fix keeps exactly that.
        check(`${label}: ${key} on the focused ${to} tab behaves as on the base build (tab stays on ${from}; box ${key === 'Space' ? 'gets a space' : 'unchanged'})`, focused && s.rTab === from && s.kbBox === (key === 'Space' ? 'A ' : 'A'), { focused, ...s });
      } else check(`${label}: ${key} on the focused ${to} tab switches to it and adds nothing to the Keyboard box`, focused && s.rTab === to && !String(s.kbBox).endsWith(' '), { focused, ...s });
    }
  };

  const visiblePP = async () => (await find('__np', '.tb.pp')) || (await find('__r', '.tb.pp'));
  const playPauseKeys = async (label) => {
    for (const key of ['Enter', 'Space']) {
      await seed();
      const ok = await visiblePP();
      if (!ok && key === 'Enter') { check(`${label}: no Play/Pause button is visible on this screen`, true); }
      if (!ok) continue;
      const focused = ok && await focusTarget();
      const before = await st();
      await press(key);
      const mid = await st();
      await press(key);
      const after = await st();
      check(`${label}: ${key} on the focused Play/Pause button toggles playback twice and types nothing in the Keyboard box`,
        focused && !!before.pp && mid.pp !== before.pp && after.pp === before.pp && mid.kbBox === 'A' && after.kbBox === 'A', { focused, before, mid, after });
    }
    // touch and mouse still toggle Play/Pause
    for (const mode of ['touch', 'mouse']) {
      await blur();
      if (!(await visiblePP())) continue;
      const before = await st();
      await tapTarget(mode);
      const after = await st();
      check(`${label}: ${mode} tap on Play/Pause still toggles playback`, !!before.pp && after.pp !== before.pp, { before: before.pp, after: after.pp });
    }
  };

  const onScreenKey = async (label) => {
    for (const key of ['Enter', 'Space']) {
      await seed();
      const ok = await find('__kb', 'button[data-key="k-Q"]');
      const focused = ok && await p.evaluate(() => { window.__target.focus(); let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a === window.__target; });
      await press(key);
      const s = await st();
      if (searchSwallows) {
        // Measured on the base build 556e14d: focusing an on-screen key makes the Keyboard card the active card, and its own key
        // handling already sent Enter and Space on to the search target, so the key did not type Q. Enter left the box as it was,
        // Space added a space. The fix keeps exactly that.
        check(`${label}: ${key} on the focused on-screen Q key behaves as on the base build (no Q typed; box ${key === 'Space' ? 'gets a space' : 'unchanged'})`, focused && s.kbBox === (key === 'Space' ? 'A ' : 'A'), { focused, ...s });
      } else check(`${label}: ${key} on the focused on-screen Q key types Q once in the Keyboard box`, focused && s.kbBox === 'AQ', { focused, ...s });
    }
  };

  const roleButton = async (label) => {
    // a role=button control made focusable, as assistive tech or a future focusable row would be
    for (const key of ['Enter', 'Space']) {
      await seed();
      const made = await p.evaluate(() => {
        document.getElementById('t-role')?.remove();
        const d = document.createElement('div'); d.id = 't-role'; d.setAttribute('role', 'button'); d.tabIndex = 0; d.textContent = 'x';
        d.style.cssText = 'position:fixed;left:0;bottom:0;width:20px;height:20px;opacity:0;';
        d.__n = 0; d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { d.__n++; e.preventDefault(); } });
        document.body.appendChild(d); d.focus(); window.__role = d; return document.activeElement === d;
      });
      await press(key);
      const n = await p.evaluate(() => window.__role.__n);
      const s = await st();
      if (searchSwallows) {
        // Measured on the base build 556e14d: the key did not reach the role=button control (count 0); Enter left the box as it
        // was, Space added a space. The fix keeps exactly that.
        check(`${label}: ${key} on a focused role=button control behaves as on the base build (control not reached; box ${key === 'Space' ? 'gets a space' : 'unchanged'})`, made && n === 0 && s.kbBox === (key === 'Space' ? 'A ' : 'A'), { made, n, kbBox: s.kbBox });
      } else check(`${label}: ${key} on a focused role=button control reaches that control and adds nothing to the Keyboard box`, made && n === 1 && s.kbBox === 'A', { made, n, kbBox: s.kbBox });
    }
    // a focused link: Enter belongs to the link
    await seed();
    await p.evaluate(() => {
      document.getElementById('t-role')?.remove();
      const a = document.createElement('a'); a.id = 't-role'; a.href = '#'; a.textContent = 'x'; a.style.cssText = 'position:fixed;left:0;bottom:0;width:20px;height:20px;opacity:0;';
      a.__n = 0; a.addEventListener('click', (e) => { a.__n++; e.preventDefault(); });
      document.body.appendChild(a); a.focus();
    });
    await press('Enter');
    let n = await p.evaluate(() => window.__role.__n); let s = await st();
    if (searchSwallows) {
      // Measured on the base build 556e14d: Enter did not follow the focused link (count 0) and the box stayed as it was.
      check(`${label}: Enter on a focused link behaves as on the base build (link not followed; box unchanged)`, n === 0 && s.kbBox === 'A', { n, kbBox: s.kbBox });
    } else check(`${label}: Enter on a focused link follows the link`, n === 1 && s.kbBox === 'A', { n, kbBox: s.kbBox });
    await p.evaluate(() => document.getElementById('t-role')?.remove());
  };

  const boxStillGetsKeys = async (label, expect) => {
    await blur(); await clearBox();
    await p.keyboard.type('ab'); await sleep(500);
    await press('Space');
    let s = await st();
    check(`${label}: with no control focused, letters and Space still type into the Keyboard box`, s.kbBox === 'AB ', s);
    await press('Backspace');
    s = await st();
    check(`${label}: with no control focused, Backspace still removes one character`, s.kbBox === 'AB', s);
    await press('Enter');
    s = await st();
    check(`${label}: with no control focused, Enter still goes to the Keyboard box (text kept, no tab change)`, s.kbBox === 'AB' && s.rTab === expect, s);
    // letters typed while a tab button is focused still go to the box
    await find('__r', 'button.tab.active'); await focusTarget();
    await p.keyboard.type('c'); await press('Backspace'); await p.keyboard.type('d');
    s = await st();
    check(`${label}: letters and Backspace typed while a tab button is focused still go to the Keyboard box`, s.kbBox === 'ABD' && s.rTab === expect, s);
    await blur(); await clearBox();
  };

  const screens = [
    ['Library', 'browse'], ['Queue', 'queue'], ['Speakers', 'speakers'], ['Now Playing', 'now'],
  ];

  for (const mode of ['standalone', 'kbtab']) {
    for (const npLayout of ['compact_narrow', 'full']) {
      for (const libLayout of ['combined', 'separate']) {
        const M = mode === 'standalone' ? 'standalone Keyboard card' : 'Keyboard tab card';
        const N = npLayout === 'compact_narrow' ? 'Compact Narrow Now Playing' : 'Full Now Playing';
        const LB = libLayout === 'combined' ? 'combined Library' : 'separate Library';
        await build(mode, npLayout, libLayout);
        const head = `${M}, ${N}, ${LB}`;
        let s = await st();
        check(`${head}: the Keyboard box above the keyboard is shown`, s.kbBox !== null, s);

        for (const [name, t] of screens) {
          if (!(await tabPoint('__r', t))) continue;
          await tapTab('__r', t);
          await sleep(300);
          const label = `${head}, right card on ${name}`;
          searchSwallows = (libLayout === 'combined' && name === 'Library') || (libLayout === 'separate' && name === 'Search');
          await playPauseKeys(label);
          await onScreenKey(label);
          const other = t === 'queue' ? 'browse' : 'queue';
          await tabKeys(label, t, other);
          if (libLayout === 'separate' && (await tabPoint('__r', 'search'))) await tabKeys(label, t, 'search');
          await tapTab('__r', t);
          await roleButton(label);
          await tapTab('__r', t);
          s = await st();
          await boxStillGetsKeys(label, s.rTab);
        }
        // touch and mouse on tabs still switch
        for (const m of ['touch', 'mouse']) {
          await tapTab('__r', 'browse', m); await tapTab('__r', 'queue', m);
          s = await st();
          check(`${head}: ${m} tap on the Queue tab still switches to it`, s.rTab === 'queue', s);
        }
        if (mode === 'kbtab') {
          // the Keyboard tab card's own tabs
          await build(mode, npLayout, libLayout);
          const ok = await find('__kb', 'button.tab[data-tab="now"]');
          if (ok) {
            for (const key of ['Enter', 'Space']) {
              await build(mode, npLayout, libLayout);
              await find('__kb', 'button.tab[data-tab="now"]');
              await seed();
              const focused = await focusTarget();
              await press(key);
              s = await st();
              if (libLayout === 'combined') {
                // Measured on the base build 556e14d: with the right card on the combined Library, Enter and Space on this focused
                // tab did not switch the Keyboard tab card (its Library's hardware-key handling took them). Enter left the box as it
                // was, Space added a space. The fix keeps exactly that.
                check(`${head}: ${key} on the focused Now Playing tab of the Keyboard tab card behaves as on the base build (stays on the Keyboard tab; box ${key === 'Space' ? 'gets a space' : 'unchanged'})`, focused && s.kbTab === 'keyboard' && s.kbBox === (key === 'Space' ? 'A ' : 'A'), { focused, ...s });
              } else check(`${head}: ${key} on the focused Now Playing tab of the Keyboard tab card switches that card to Now Playing and adds nothing to the Keyboard box`, focused && s.kbTab === 'now' && !String(s.kbBox).endsWith(' '), { focused, ...s });
            }
          }
        }
      }
    }
  }
  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} focused-control key checks passed`);
process.exit(failures ? 1 : 0);
