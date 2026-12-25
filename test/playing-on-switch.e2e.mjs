// Now Playing "Playing on" switch (now_playing_show_playing_on, default off):
// - Full Now Playing (with Header on and Header off)
// - Empty badges row removed when Music source, Autoplay, and Playing on are all off
// - Music source and Autoplay stay when Playing on is off
// - Playing on enabled shows Playing on / Paused on / Ready on pill
// - Header speaker pill unchanged regardless of the switch
// - Compact Narrow Card stays without the pill, and editor shows the switch off and unavailable while keeping saved Full value
// - Touch (tap, hold, swipe), mouse, and physical keyboard at 1024x600 with real HA default dark theme.
// Usage: node test/playing-on-switch.e2e.mjs (SHOTS=<dir> writes screenshots)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 500) : ''}`); };
const J = JSON.stringify;
const AP = encodeURIComponent(J({ autoplay: true }));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const TD = new URL('../dev/themes/', import.meta.url).pathname;
const dark = fs.readFileSync(TD + 'ha-default-dark.css', 'utf8'), hacard = fs.readFileSync(TD + 'ha-card.css', 'utf8');

const openCard = async (cfg = {}, size = { w: 1024, h: 600 }, extra = '') => {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.evaluateOnNewDocument((css) => {
    class HaCard extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>' + css + '</style><slot></slot>'; } }
    if (!customElements.get('ha-card')) customElements.define('ha-card', HaCard);
  }, hacard);
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many&kcaps=${AP}${extra}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: dark + '\nhtml{color-scheme:dark} body{margin:0;background:var(--primary-background-color)!important;color:var(--primary-text-color);font-family:var(--ha-font-family-body, Roboto, sans-serif);}' });
  await p.evaluate(async (cfg, size) => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;display:flex;align-items:center;justify-content:center;';
    const wrap = document.createElement('div');
    wrap.style.cssText = `width:${size.w}px;height:${size.h}px;overflow:hidden;`;
    const card = document.createElement('jukebox-card');
    card.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0, ...cfg });
    card.hass = hass;
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    window.__card = card;
    onHass((h) => { card.hass = h; });
    await card.updateComplete; await new Promise((r) => setTimeout(r, 1200));
  }, cfg, size);
  await sleep(300);
  return p;
};

const read = (p) => p.evaluate(() => {
  const c = window.__card;
  const now = c.shadowRoot.querySelector('jb-now')?.shadowRoot;
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), h: +r.height.toFixed(1), w: +r.width.toFixed(1) }; };
  const badges = now?.querySelector('.badges') ?? null;
  const where = now?.querySelector('.where') ?? null;
  const pv = now?.querySelector('.pv') ?? null;
  const apb = now?.querySelector('.apb') ?? null;
  const ti = now?.querySelector('.ti') ?? null;
  const info = now?.querySelector('.info') ?? null;
  const hdrPill = c.shadowRoot.querySelector('.pill.sel, .pill.status');
  return {
    hasBadges: !!badges, badgesBox: box(badges),
    hasWhere: !!where, whereVis: vis(where), whereText: where?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    pvVis: vis(pv), apbVis: vis(apb),
    tiTop: ti && info ? +(ti.getBoundingClientRect().top - info.getBoundingClientRect().top).toFixed(1) : null,
    hdrPillLabel: hdrPill?.getAttribute('aria-label') ?? hdrPill?.getAttribute('title') ?? null,
    hdrPillVis: vis(hdrPill), hdrPillText: hdrPill?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    layout: now?.querySelector('.nw')?.getAttribute('data-layout') || 'full',
    state: now?.querySelector('.nw')?.getAttribute('data-state') || null,
  };
});

const center = (p, sel) => p.evaluate((sel) => {
  const find = (r) => { const e = r.querySelector(sel); if (e) return e; for (const n of r.querySelectorAll('*')) if (n.shadowRoot) { const f = find(n.shadowRoot); if (f) return f; } return null; };
  const e = find(window.__card.shadowRoot); if (!e) return null;
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom };
}, sel);

const hold = async (p, c, ms = 750) => { await p.touchscreen.touchStart(c.x, c.y); await sleep(ms); await p.touchscreen.touchEnd(); };
const swipe = async (p, x1, y1, x2, y2) => { await p.touchscreen.touchStart(x1, y1); for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8); await sleep(20); } await p.touchscreen.touchEnd(); };

try {
  // 1. Default setup (Header on, option unset): no Playing on pill; Music source, Autoplay, and Header speaker pill remain.
  {
    const p = await openCard({});
    const a = await read(p);
    check('S1 default (unset): Full Now Playing hides the "Playing on" pill', !a.hasWhere && !a.whereVis, J(a));
    check('S2 default (unset): Music source and Autoplay stay visible in badges row', a.hasBadges && a.pvVis && a.apbVis, J(a));
    check('S3 default (unset): Header speaker pill is shown', a.hdrPillVis && !!a.hdrPillText, J(a));
    globalThis.__hdrDefault = J([a.hdrPillText, a.hdrPillLabel]);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/default-full-dark.png` });
    await p.close();
  }

  // 2. Full Now Playing with option explicitly on (Header on): pill shows Playing on, then Paused on via touch, mouse, and keyboard.
  {
    const p = await openCard({ now_playing_show_playing_on: true });
    const a = await read(p);
    check('S4 switch on: Full Now Playing shows "Playing on <speaker>" pill alongside Music source and Autoplay', a.hasBadges && a.hasWhere && a.whereVis && /^Playing on /.test(a.whereText || '') && a.pvVis && a.apbVis, J(a));
    check('S5 switch on: Header speaker pill is the same as with the switch unset', a.hdrPillVis && J([a.hdrPillText, a.hdrPillLabel]) === globalThis.__hdrDefault, J([a.hdrPillText, a.hdrPillLabel, globalThis.__hdrDefault]));
    // Touch tap Play/Pause -> Paused on
    const pp = await center(p, '.tb.pp');
    await p.touchscreen.tap(pp.x, pp.y); await sleep(350);
    const b = await read(p);
    check('S6 touch tap Pause updates the pill to "Paused on"', b.whereVis && /^Paused on /.test(b.whereText || ''), J(b));
    // Mouse click Play/Pause -> Playing on
    await p.mouse.click(pp.x, pp.y); await sleep(350);
    const c = await read(p);
    check('S7 mouse click Play updates the pill back to "Playing on"', c.whereVis && /^Playing on /.test(c.whereText || ''), J(c));
    // Keyboard Space on focused Play/Pause -> Paused on
    await p.evaluate(() => { window.__card.shadowRoot.querySelector('jb-now').shadowRoot.querySelector('.tb.pp').focus(); });
    await p.keyboard.press('Space'); await sleep(350);
    const d = await read(p);
    check('S8 physical keyboard Space on focused Play/Pause toggles back to "Paused on"', d.whereVis && /^Paused on /.test(d.whereText || ''), J(d));
    // Hold Next and swipe seek bar work with pill on
    const nx = await center(p, '.tb.nx');
    await hold(p, nx, 700); await sleep(200);
    const ps = await center(p, '.ps');
    await swipe(p, ps.l + 20, ps.y, ps.r - 30, ps.y); await sleep(250);
    check('S9 hold and swipe on Now Playing keep working with the switch on', (await read(p)).whereVis);
    await p.close();
  }

  // 3. Now Playing-only card with Header, Music source, Autoplay, and Master volume off: switch on vs switch off (default).
  const onlyNpOff = {
    show_header: false, show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: false,
    now_playing_show_source: false, now_playing_show_autoplay: false, now_playing_show_volume: false,
  };
  let tiTopWithPill = null;
  {
    const p = await openCard({ ...onlyNpOff, now_playing_show_playing_on: true }, { w: 460, h: 560 });
    const a = await read(p);
    tiTopWithPill = a.tiTop;
    check('S10 Now Playing-only (Header/Source/Autoplay/Volume off) with switch ON: shows pill and badges row', a.hasBadges && a.hasWhere && a.whereVis && !a.pvVis && !a.apbVis && !a.hdrPillVis, J(a));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/np-only-playing-on-true.png` });
    await p.close();
  }
  {
    const p = await openCard(onlyNpOff, { w: 460, h: 560 });
    const a = await read(p);
    check('S11 Now Playing-only (Header/Source/Autoplay/Volume off) with switch OFF (default): no pill and no empty badges row', !a.hasWhere && !a.hasBadges && !a.pvVis && !a.apbVis && !a.hdrPillVis, J(a));
    check('S12 removing the empty badges row leaves no empty gap above the title', a.tiTop !== null && tiTopWithPill !== null && a.tiTop < tiTopWithPill - 10, J({ tiTopOff: a.tiTop, tiTopOn: tiTopWithPill }));
    // Touch tap, mouse click, swipe still work cleanly when badges row is gone
    const pp = await center(p, '.tb.pp');
    await p.touchscreen.tap(pp.x, pp.y); await sleep(300);
    const b = await read(p);
    await p.mouse.click(pp.x, pp.y); await sleep(300);
    const c = await read(p);
    check('S13 touch and mouse Play/Pause work when badges row is omitted', b.state === 'paused' && c.state === 'playing', J({ b: b.state, c: c.state }));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/np-only-playing-on-false.png` });
    await p.close();
  }

  // 3b. Header off, Full Now Playing: default hides the pill; on shows it; source off but Autoplay on keeps Autoplay only.
  {
    const p = await openCard({ show_header: false });
    const a = await read(p);
    check('S20 Header off, default (unset): no "Playing on" pill, Music source and Autoplay stay', !a.hasWhere && a.hasBadges && a.pvVis && a.apbVis && !a.hdrPillVis, J(a));
    await p.close();
  }
  {
    const p = await openCard({ show_header: false, now_playing_show_playing_on: true });
    const a = await read(p);
    check('S21 Header off, switch on: "Playing on" pill shows as before', a.hasWhere && a.whereVis && /^Playing on /.test(a.whereText || '') && a.pvVis && a.apbVis && !a.hdrPillVis, J(a));
    await p.close();
  }
  {
    const p = await openCard({ now_playing_show_source: false, now_playing_show_autoplay: true, now_playing_show_playing_on: false });
    const a = await read(p);
    check('S22 switch off, Music source off, Autoplay on: Autoplay stays, no pill', !a.hasWhere && a.hasBadges && !a.pvVis && a.apbVis, J(a));
    await p.close();
  }
  {
    const p = await openCard({ now_playing_show_source: true, now_playing_show_autoplay: false });
    const a = await read(p);
    check('S23 default (unset), Music source on, Autoplay off: Music source stays, no pill', !a.hasWhere && a.hasBadges && a.pvVis && !a.apbVis, J(a));
    await p.close();
  }
  {
    // short, wide Now Playing card (the grid layout where the badges share the title line)
    const on = await openCard({ ...onlyNpOff, show_header: true, now_playing_show_playing_on: true }, { w: 1008, h: 200 });
    const a = await read(on); await on.close();
    const off = await openCard({ ...onlyNpOff, show_header: true }, { w: 1008, h: 200 });
    const b = await read(off); await off.close();
    check('S24 short wide card, switch on: pill shows', a.hasWhere && a.whereVis, J(a));
    check('S25 short wide card, default: no pill and no badges row', !b.hasWhere && !b.hasBadges, J(b));
  }
  {
    const p = await openCard({ show_header: false, now_playing_layout: 'compact_narrow', now_playing_show_playing_on: true }, { w: 400, h: 250 });
    const a = await read(p);
    check('S26 Compact Narrow Card with Header off stays without the pill even when the switch is on', a.layout === 'compact_narrow' && !a.hasWhere && !a.hasBadges, J(a));
    await p.close();
  }
  {
    const p = await openCard({ now_playing_layout: 'compact_narrow' }, { w: 400, h: 250 });
    const a = await read(p);
    check('S27 Compact Narrow Card with Header on, default: no pill; Header speaker pill shown', a.layout === 'compact_narrow' && !a.hasWhere && a.hdrPillVis, J(a));
    await p.close();
  }

  // 4. Compact Narrow Card never draws the pill, even when saved Full value is true.
  {
    const p = await openCard({ ...onlyNpOff, now_playing_layout: 'compact_narrow', now_playing_show_playing_on: true }, { w: 400, h: 250 });
    const a = await read(p);
    check('S14 Compact Narrow Card stays without the pill even when now_playing_show_playing_on is true', a.layout === 'compact_narrow' && !a.hasWhere && !a.hasBadges, J(a));
    await p.close();
  }

  // 5. Editor: switch defaults off, toggles on/off with mouse, touch, and keyboard; disabled & off while Compact Narrow Card is chosen while keeping saved Full value.
  {
    const openEd = async (cfg) => {
      const p = await browser.newPage(); await hermetic(p);
      await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
      await p.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__editor && __editor.shadowRoot && __editor.shadowRoot.querySelector("ha-form")', { timeout: 8000 });
      await sleep(500);
      await p.evaluate(() => { __editor.toggleExpand('now'); }); await sleep(200);
      return p;
    };
    const sw = (p) => p.evaluate(() => {
      const f = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form');
      const row = f?.querySelector('[data-name=now_playing_show_playing_on]');
      const inp = row?.querySelector('input');
      return { exists: !!row, label: row?.querySelector('span')?.textContent, on: inp?.checked, dis: inp?.disabled, layout: f?.querySelector('[data-name=now_playing_layout] select')?.value };
    });
    const last = (p) => p.evaluate(() => (window.__changes ?? []).at(-1) ?? null);
    const pick = async (p, v) => { await p.evaluate((v) => { const s = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=now_playing_layout] select'); s.value = v; s.dispatchEvent(new Event('change')); }, v); await sleep(350); };

    const p = await openEd({ type: 'custom:jukebox-card', entity: 'media_player.test_group' });
    const e0 = await sw(p);
    check('S15 editor: "Playing on" switch exists in Now Playing, default off and available', e0.exists && e0.label === 'Playing on' && e0.on === false && e0.dis === false, J(e0));
    // Toggle on via keyboard Space
    await p.evaluate(() => { const i = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=now_playing_show_playing_on] input'); i.scrollIntoView(); i.focus(); });
    await p.keyboard.press('Space'); await sleep(350);
    const e1 = await sw(p); const c1 = await last(p);
    check('S16 editor: physical keyboard Space turns "Playing on" on and saves true', e1.on === true && c1?.now_playing_show_playing_on === true, J({ e1, c1 }));
    // Switch to Compact Narrow Card -> off & unavailable, saved Full true kept
    await pick(p, 'compact_narrow');
    const e2 = await sw(p); const c2 = await last(p);
    check('S17 editor: Compact Narrow Card shows "Playing on" off and unavailable, keeping saved true', e2.layout === 'compact_narrow' && e2.on === false && e2.dis === true && c2?.now_playing_show_playing_on === true, J({ e2, c2 }));
    // Switch back to Full -> restored on & available
    await pick(p, 'full');
    const e3 = await sw(p); const c3 = await last(p);
    check('S18 editor: switching back to Full restores saved true and makes it available', e3.layout === 'full' && e3.on === true && e3.dis === false && c3?.now_playing_show_playing_on === true, J({ e3, c3 }));
    // Toggle off via touch tap
    const box = await p.evaluate(() => { const r = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=now_playing_show_playing_on] input').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.touchscreen.tap(box.x, box.y); await sleep(350);
    const e4 = await sw(p); const c4 = await last(p);
    check('S19 editor: touch tap turns "Playing on" back off and saves false', e4.on === false && c4?.now_playing_show_playing_on === false, J({ e4, c4 }));
    await p.close();
  }
} finally {
  await browser.close();
}

console.log(`\nplaying-on-switch e2e: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
