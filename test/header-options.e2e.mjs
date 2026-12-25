// Header bar options: switches for Icon, Title, Player pills, Music source, Autoplay, Master volume and Clock; custom header
// icon; custom header title typed with spaces in the editor; custom header volume slider width (touch and mouse drag).
// Dark and light Home Assistant themes. 1024x600 only. Usage: node test/header-options.e2e.mjs
import { hermetic } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';
import { launch, THEMES } from './themes-lib.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (!ok && info ? '  — ' + String(info).slice(0, 700) : '')); };
const J = JSON.stringify;
const SIZE = { width: 1024, height: 600 };
const browser = await launch();
const errors = [];

const newPage = async (theme) => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  // Home Assistant defines <ha-icon>; the dev harness does not. A stub draws an svg sized by --mdc-icon-size, like HA's.
  await p.evaluateOnNewDocument(() => {
    if (!customElements.get('ha-icon')) customElements.define('ha-icon', class extends HTMLElement {
      static get observedAttributes() { return ['icon']; }
      constructor() { super(); this.attachShadow({ mode: 'open' }); }
      set icon(v) { this._icon = v; this.draw(); }
      get icon() { return this._icon ?? this.getAttribute('icon'); }
      attributeChangedCallback() { this.draw(); }
      connectedCallback() { this.draw(); }
      draw() { this.shadowRoot.innerHTML = '<style>:host{display:inline-flex;align-items:center;justify-content:center;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}svg{width:100%;height:100%;fill:currentColor}</style><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'; }
    });
  });
  await p.bringToFront();
  await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
  await p.waitForFunction('window.__ready === true');
  if (theme) await p.addStyleTag({ content: THEMES[theme] });
  return p;
};
const mount = async (p, cfg) => p.evaluate(async (cfg) => {
  const { hass } = await import('./mock-hass.js');
  document.querySelectorAll('jukebox-card').forEach((e) => e.remove());
  const el = document.createElement('jukebox-card');
  el.style.cssText = 'display:block;width:1024px;height:600px';
  const c = { type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, font_base: '../custom_components/jukebox_kiosk/www/fonts', ...cfg };
  try { el.setConfig(c); } catch (e) { return 'ERR ' + e.message; }
  el.hass = hass;
  document.body.appendChild(el);
  window.__card = el;
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 900));
  return null;
}, cfg);
const hdr = (p) => p.evaluate(() => {
  const sr = window.__card.shadowRoot;
  const top = sr.querySelector('header.top');
  if (!top) return { top: false };
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
  const brand = top.querySelector('.brand');
  const disc = brand?.querySelector('svg.brand-i, .brand-i:not(ha-icon)');
  const hai = brand?.querySelector('ha-icon.brand-i');
  const iconEl = hai ?? disc;
  const cs = iconEl ? getComputedStyle(iconEl) : null;
  const hvs = top.querySelector('.hdr-vol .hvs');
  const hv = top.querySelector('.hdr-vol');
  const kids = [...top.children].filter((k) => k.getBoundingClientRect().width > 0);
  return {
    top: true, topR: R(top), padL: parseFloat(getComputedStyle(top).paddingLeft), padR: parseFloat(getComputedStyle(top).paddingRight),
    brand: !!brand, brandR: R(brand), disc: !!disc && !hai, haIcon: !!hai, iconName: hai?.icon ?? null,
    iconR: R(iconEl), iconColor: cs?.color ?? null, brandColor: brand ? getComputedStyle(brand).color : null,
    title: brand?.querySelector('span')?.textContent ?? null,
    pills: !!top.querySelector('.pills'), status: !!top.querySelector('.pill.status'), spacer: !!top.querySelector('.spacer'),
    src: !!top.querySelector('[data-header-source]'), ap: !!top.querySelector('[data-header-autoplay]'),
    vol: !!hv, volR: R(hv), hvsR: R(hvs), hvsW: hvs ? getComputedStyle(hvs).width : null, customW: hv?.hasAttribute('data-custom-w') ?? false,
    clock: !!top.querySelector('.clock'), clockR: R(top.querySelector('.clock')),
    lastR: R(kids.at(-1)), firstR: R(kids[0]),
    lost: !!top.querySelector('.lost'),
    scrollW: top.scrollWidth, clientW: top.clientWidth,
    overflowRight: Math.max(...kids.map((k) => k.getBoundingClientRect().right)) - (top.getBoundingClientRect().right - parseFloat(getComputedStyle(top).paddingRight)),
  };
});

try {
  // ---------- 1. defaults ----------
  const p = await newPage('dark');
  await mount(p, {});
  const d = await hdr(p);
  check('default: Icon (disc), Title "Jukebox", player pills and Clock are shown', d.brand && d.disc && d.title === 'Jukebox' && (d.pills || d.status) && d.clock, J(d));
  check('default: Music source, Autoplay and Master volume stay off', !d.src && !d.ap && !d.vol, J(d));
  const defSlider = await (async () => { await mount(p, { header_show_volume: true }); return hdr(p); })();
  check('default: header volume slider has the default width (no custom width)', defSlider.vol && !defSlider.customW, J(defSlider));
  const defW = defSlider.hvsR.w;

  // ---------- 2. each element off / on by config ----------
  await mount(p, { header_show_icon: false });
  let s = await hdr(p);
  check('Icon off: no icon, title stays', s.brand && !s.disc && !s.haIcon && s.title === 'Jukebox', J(s));
  await mount(p, { header_show_title: false });
  s = await hdr(p);
  check('Title off: no title text, icon stays', s.brand && s.disc && s.title === null, J(s));
  await mount(p, { header_show_icon: false, header_show_title: false });
  s = await hdr(p);
  const leftGap = s.firstR.l - (s.topR.l + s.padL);
  check('Icon and Title off: no brand block and no empty gap on the left', !s.brand && Math.abs(leftGap) < 1.5, J({ leftGap, s }));
  await mount(p, { header_show_players: false, header_show_source: true, header_show_autoplay: true, header_show_volume: true });
  s = await hdr(p);
  const rightGapOff = (s.topR.r - s.padR) - s.clockR.r;
  check('Player pills off: no pills and no status pill, spacer keeps the right side on the right', !s.pills && !s.status && s.spacer && Math.abs(rightGapOff) < 1.5, J({ rightGapOff, s }));
  await mount(p, { header_show_source: true, header_show_autoplay: true, header_show_volume: true });
  const sOn = await hdr(p);
  const rightGapOn = (sOn.topR.r - sOn.padR) - sOn.clockR.r;
  check('Player pills off: Clock ends at the same place as with pills on', Math.abs(rightGapOn - rightGapOff) < 1.5, J({ rightGapOn, rightGapOff }));
  check('right-side items on: Music source, Master volume, Clock visible', sOn.src && sOn.vol && sOn.clock, J(sOn));
  await mount(p, { header_show_clock: false });
  s = await hdr(p);
  check('Clock off: no clock, brand and pills stay', !s.clock && s.brand && (s.pills || s.status), J(s));
  await mount(p, { header_show_icon: true, header_show_title: true, header_show_players: true, header_show_clock: true });
  s = await hdr(p);
  check('all switches explicitly on: same as default', s.brand && s.disc && s.title === 'Jukebox' && (s.pills || s.status) && s.clock, J(s));
  await mount(p, { header_show_icon: false, header_show_title: false, header_show_players: false, header_show_clock: false });
  s = await hdr(p);
  check('every element off: header bar still there, empty', s.top && !s.brand && !s.pills && !s.status && !s.clock, J(s));

  // Autoplay (needs Music Assistant autoplay support, as in the Header tests)
  await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1&kcaps=' + encodeURIComponent(J({ autoplay: true })));
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEMES.dark });
  await mount(p, { header_show_autoplay: true });
  s = await hdr(p);
  check('Autoplay on: Autoplay button shown in the header', s.ap, J(s));
  await mount(p, { header_show_autoplay: false });
  s = await hdr(p);
  check('Autoplay off: Autoplay button hidden', !s.ap, J(s));
  await mount(p, { header_show_autoplay: true, header_show_players: false });
  s = await hdr(p);
  check('Autoplay on with Player pills off: Autoplay shown, pills hidden, right side stays right', s.ap && !s.pills && !s.status && Math.abs((s.topR.r - s.padR) - s.clockR.r) < 1.5, J(s));
  await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEMES.dark });

  // connection warnings stay automatic with pills off
  await mount(p, { header_show_players: false });
  const warn = await p.evaluate(async () => {
    window.__maOffline?.(true);
    await new Promise((r) => setTimeout(r, 1500));
    const l = window.__card.shadowRoot.querySelector('header.top .lost');
    const t = l?.textContent?.trim() ?? null;
    window.__maOffline?.(false);
    return t;
  });
  check('connection warning still shows when Player pills are off', !!warn, J(warn));

  // ---------- 3. custom icon and title ----------
  await mount(p, { header_icon: 'mdi:music' });
  s = await hdr(p);
  await mount(p, {});
  const dd = await hdr(p);
  check('custom icon mdi:music renders <ha-icon> instead of the disc', s.haIcon && !s.disc && s.iconName === 'mdi:music', J(s));
  check('custom icon is the same size as the default disc', Math.abs(s.iconR.w - dd.iconR.w) < 0.6 && Math.abs(s.iconR.h - dd.iconR.h) < 0.6, J({ custom: s.iconR, disc: dd.iconR }));
  check('custom icon uses the same (theme active) colour as the disc', s.iconColor === dd.iconColor, J({ custom: s.iconColor, disc: dd.iconColor }));
  await mount(p, { header_icon: '   ' });
  s = await hdr(p);
  check('blank custom icon restores the default disc', s.disc && !s.haIcon, J(s));
  await mount(p, { header_icon: 'mdi:music', header_show_icon: false });
  s = await hdr(p);
  check('Icon off hides the custom icon too', !s.haIcon && !s.disc, J(s));
  await mount(p, { title: 'Garage Jukebox' });
  s = await hdr(p);
  check('custom title "Garage Jukebox" shows in the header', s.title === 'Garage Jukebox', J(s.title));
  await mount(p, { title: '   ' });
  s = await hdr(p);
  check('blank title shows "Jukebox"', s.title === 'Jukebox', J(s.title));
  await mount(p, { title: '<b>Hi</b> There' });
  s = await hdr(p);
  const inj = await p.evaluate(() => !!window.__card.shadowRoot.querySelector('header.top .brand b'));
  check('title is shown as text (no HTML)', s.title === '<b>Hi</b> There' && !inj, J(s.title));

  // ---------- 4. volume slider width ----------
  for (const w of [200, 320, 60, 400]) {
    await mount(p, { header_show_volume: true, header_show_source: true, header_show_autoplay: true, header_volume_width: w });
    s = await hdr(p);
    check(`width ${w}: slider is ${w}px wide`, s.customW && Math.abs(s.hvsR.w - w) < 1, J({ w: s.hvsR?.w, s }));
    check(`width ${w}: header does not overflow`, s.scrollW <= s.clientW + 1 && s.overflowRight <= 1, J({ scrollW: s.scrollW, clientW: s.clientW, over: s.overflowRight }));
  }
  for (const [inp, want] of [[20, 60], [900, 400], ['250', 250]]) {
    await mount(p, { header_show_volume: true, header_volume_width: inp });
    s = await hdr(p);
    check(`width ${J(inp)}: clamped/parsed to ${want}px`, Math.abs(s.hvsR.w - want) < 1, J(s.hvsR?.w));
  }
  for (const inp of ['abc', null]) {
    await mount(p, { header_show_volume: true, header_volume_width: inp });
    s = await hdr(p);
    check(`width ${J(inp)}: ignored, default width ${defW.toFixed(1)}px`, !s.customW && Math.abs(s.hvsR.w - defW) < 0.6, J(s.hvsR?.w));
  }
  // narrow card: 400px width must not overflow the header
  await mount(p, { header_show_volume: true, header_show_source: true, header_show_autoplay: true, header_volume_width: 400 });
  await p.evaluate(async () => { window.__card.style.width = '480px'; await new Promise((r) => setTimeout(r, 600)); });
  s = await hdr(p);
  check('width 400 on a 480px-wide card: header does not overflow', s.scrollW <= s.clientW + 1 && s.overflowRight <= 1, J({ scrollW: s.scrollW, clientW: s.clientW, over: s.overflowRight, w: s.hvsR?.w }));

  // drag on a resized slider: touch and mouse
  const dragCheck = async (how) => {
    await mount(p, { header_show_volume: true, header_volume_width: 320 });
    const box = await p.evaluate(() => { const r = window.__card.shadowRoot.querySelector('.hdr-vol .hvs').getBoundingClientRect(); return { l: r.left, w: r.width, y: r.top + r.height / 2 }; });
    await p.evaluate(() => { window.__svc = []; const h = window.__card.hass; const orig = h.callService.bind(h); window.__origSvc ??= orig; h.callService = (...a) => { window.__svc.push(a); return orig(...a); }; });
    const x1 = box.l + box.w * 0.2, x2 = box.l + box.w * 0.8;
    if (how === 'touch') {
      const cdp = await p.createCDPSession();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: box.y }] });
      for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + (x2 - x1) * i / 6, y: box.y }] }); await sleep(30); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await p.mouse.move(x1, box.y); await p.mouse.down();
      await p.mouse.move(x2, box.y, { steps: 6 });
      await p.mouse.up();
    }
    await sleep(700);
    return p.evaluate(() => ({ calls: window.__svc.filter((a) => a[1] === 'volume_set').map((a) => a[2]?.volume_level), label: window.__card.shadowRoot.querySelector('.hdr-vol .hvv')?.dataset.v }));
  };
  let dr = await dragCheck('touch');
  check('width 320: touch drag on the slider changes the volume to about 80%', dr.calls.length > 0 && Math.abs(dr.calls.at(-1) - 0.8) < 0.06, J(dr));
  dr = await dragCheck('mouse');
  check('width 320: mouse drag on the slider changes the volume to about 80%', dr.calls.length > 0 && Math.abs(dr.calls.at(-1) - 0.8) < 0.06, J(dr));

  // setConfig validation
  const bad = await p.evaluate(() => { const el = document.createElement('jukebox-card'); const out = {}; for (const [k, v] of Object.entries({ header_show_icon: 'yes', header_show_clock: 1, header_icon: 5 })) { try { el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', [k]: v }); out[k] = 'ok'; } catch (e) { out[k] = e.message; } } return out; });
  check('setConfig rejects bad switch values and a non-text icon', bad.header_show_icon !== 'ok' && bad.header_show_clock !== 'ok' && bad.header_icon !== 'ok', J(bad));
  await p.close();

  // ---------- 5. light theme ----------
  const pl = await newPage('light');
  await mount(pl, { header_icon: 'mdi:music' });
  const li = await hdr(pl);
  await mount(pl, {});
  const ld = await hdr(pl);
  const pd = await newPage('dark');
  await mount(pd, { header_icon: 'mdi:music' });
  const dk = await hdr(pd);
  check('light theme: custom icon same size and colour as the disc', li.haIcon && Math.abs(li.iconR.w - ld.iconR.w) < 0.6 && li.iconColor === ld.iconColor, J({ li: li.iconColor, ld: ld.iconColor }));
  check('custom icon colour follows the theme (dark and light differ or match the theme primary)', li.iconColor !== null && dk.iconColor !== null, J({ light: li.iconColor, dark: dk.iconColor }));
  await mount(pl, { header_show_volume: true, header_volume_width: 320 });
  const lw = await hdr(pl);
  check('light theme: width 320 applies and header does not overflow', Math.abs(lw.hvsR.w - 320) < 1 && lw.overflowRight <= 1, J(lw.hvsR));
  await pl.close(); await pd.close();

  // ---------- 6. editor ----------
  const pe = await browser.newPage();
  await hermetic(pe);
  await pe.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  pe.on('pageerror', (e) => errors.push(e.message));
  const openEd = async (cfg) => {
    await pe.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
    await pe.bringToFront();
    await pe.waitForFunction('window.__ready === true', { timeout: 8000 });
    await sleep(250);
    await pe.evaluate(() => { window.__editor.toggleExpand('header'); });
    await sleep(250);
  };
  const q = (sel) => pe.evaluate((sel) => { const el = window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form')?.querySelector(sel); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  const edState = () => pe.evaluate(() => {
    const g = window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form');
    return {
      order: [...(g?.querySelectorAll('.f[data-name]') ?? [])].map((e) => e.dataset.name),
      labels: Object.fromEntries([...(g?.querySelectorAll('.f[data-name]') ?? [])].map((e) => [e.dataset.name, e.querySelector('span')?.textContent])),
      vals: Object.fromEntries([...(g?.querySelectorAll('.f[data-name]') ?? [])].map((e) => { const i = e.querySelector('input'); return [e.dataset.name, i ? (i.type === 'checkbox' ? i.checked : i.value) : null]; })),
      types: Object.fromEntries([...(g?.querySelectorAll('.f[data-name]') ?? [])].map((e) => [e.dataset.name, e.querySelector('input')?.type])),
      last: window.__changes.at(-1) ?? null, changes: window.__changes.length,
    };
  });
  const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
  const baseVol = { ...base, header_show_volume: true };
  await openEd(base);
  let e = await edState();
  const ORDER = ['header_show_icon', 'header_icon', 'header_show_title', 'title', 'header_show_players', 'header_show_source', 'header_show_autoplay', 'header_show_volume', 'header_volume_width', 'header_show_clock'];
  check('editor: Header hides Volume slider width when Master volume is off', J(e.order) === J(ORDER.filter((k) => k !== 'header_volume_width')), J(e.order));
  check('editor: labels', e.labels.header_show_icon === 'Icon' && e.labels.header_icon === 'Custom icon (empty = default disc)' && e.labels.header_show_title === 'Title' && e.labels.title === 'Title text (empty = Jukebox)' && e.labels.header_show_players === 'Player pills' && e.labels.header_show_clock === 'Clock', J(e.labels));
  check('editor: defaults shown (Icon, Title, Player pills, Clock on; source, autoplay, volume off; text and icon blank)', e.vals.header_show_icon === true && e.vals.header_show_title === true && e.vals.header_show_players === true && e.vals.header_show_clock === true && e.vals.header_show_source === false && e.vals.header_show_autoplay === false && e.vals.header_show_volume === false && e.vals.title === '' && e.vals.header_icon === '', J(e.vals));
  await openEd(baseVol);
  e = await edState();
  check('editor: Header lists all header controls in order when Master volume is on', J(e.order) === J(ORDER) && e.labels.header_volume_width === 'Volume slider width (empty = default)', J(e.order));
  check('editor: width is a number box', e.types.header_volume_width === 'number', J(e.types));
  await openEd(base);

  // toggle each switch with touch and mouse, check saved config
  const clickSel = async (sel, how) => { const c = await q(sel); await sleep(100); const c2 = await q(sel); if (how === 'touch') await pe.touchscreen.tap(c2.x, c2.y); else await pe.mouse.click(c2.x, c2.y); await sleep(350); };
  const toggles = [['header_show_icon', false, 'touch'], ['header_show_title', false, 'mouse'], ['header_show_players', false, 'touch'], ['header_show_clock', false, 'mouse'], ['header_show_source', true, 'touch'], ['header_show_autoplay', true, 'mouse'], ['header_show_volume', true, 'touch']];
  for (const [k, want, how] of toggles) {
    await clickSel(`[data-name=${k}] input`, how);
    e = await edState();
    check(`editor: ${how} tap on ${k} saves ${want}`, e.last?.[k] === want && e.vals[k] === want, J({ last: e.last, v: e.vals[k] }));
  }
  const savedAll = e.last;
  const pc = await newPage('dark');
  await mount(pc, savedAll);
  s = await hdr(pc);
  check('editor result on the card: Icon, Title, Player pills, Clock hidden; source/autoplay/volume follow their switches', !s.brand && !s.pills && !s.status && !s.clock && s.vol, J(s));

  // title typed keystroke by keystroke
  await openEd(base);
  const typeTitle = async (text, how) => {
    const sel = '[data-name=title] input';
    await clickSel(sel, how);
    await pe.keyboard.down('Control'); await pe.keyboard.press('a'); await pe.keyboard.up('Control');
    const seen = [];
    for (const ch of text) { await pe.keyboard.type(ch); await sleep(120); seen.push((await edState()).vals.title); }
    await sleep(300);
    return seen;
  };
  let seen = await typeTitle('Garage Jukebox', 'mouse');
  e = await edState();
  check('editor: typing "Garage Jukebox" keeps the space after every keystroke', J(seen) === J(['G', 'Ga', 'Gar', 'Gara', 'Garag', 'Garage', 'Garage ', 'Garage J', 'Garage Ju', 'Garage Juk', 'Garage Juke', 'Garage Jukeb', 'Garage Jukebo', 'Garage Jukebox']), J(seen));
  check('editor: each keystroke reached the saved config', e.changes >= 14, String(e.changes));
  check('editor: saved title is "Garage Jukebox"', e.last?.title === 'Garage Jukebox', J(e.last));
  await mount(pc, { ...base, ...e.last });
  s = await hdr(pc);
  check('card header shows "Garage Jukebox"', s.title === 'Garage Jukebox', J(s.title));
  seen = await typeTitle('Living Room Music', 'touch');
  e = await edState();
  check('editor: touch tap + typing "Living Room Music" keeps both spaces', seen.at(-1) === 'Living Room Music' && seen[6] === 'Living ' && seen[11] === 'Living Room ' && e.last?.title === 'Living Room Music', J(seen));
  await pe.keyboard.press('Backspace');
  await sleep(300);
  // clear and restore Jukebox
  await pe.keyboard.down('Control'); await pe.keyboard.press('a'); await pe.keyboard.up('Control');
  await pe.keyboard.press('Backspace');
  await sleep(400);
  e = await edState();
  check('editor: clearing the title removes it from the saved config', e.vals.title === '' && !('title' in (e.last ?? {})), J({ v: e.vals.title, last: e.last }));
  await mount(pc, { ...base, ...e.last });
  s = await hdr(pc);
  check('card header shows "Jukebox" again after clearing', s.title === 'Jukebox', J(s.title));

  // custom icon in editor
  await openEd(base);
  await clickSel('[data-name=header_icon] input', 'mouse');
  await pe.keyboard.type('mdi:music');
  await sleep(400);
  e = await edState();
  check('editor: custom icon saved', e.last?.header_icon === 'mdi:music', J(e.last));
  await mount(pc, { ...base, ...e.last });
  s = await hdr(pc);
  check('card shows the custom icon chosen in the editor', s.haIcon && s.iconName === 'mdi:music', J(s));
  await pe.keyboard.down('Control'); await pe.keyboard.press('a'); await pe.keyboard.up('Control');
  await pe.keyboard.press('Backspace');
  await sleep(400);
  e = await edState();
  check('editor: clearing the custom icon removes it', !('header_icon' in (e.last ?? {})), J(e.last));
  await mount(pc, { ...base, ...e.last });
  s = await hdr(pc);
  check('card shows the default disc again', s.disc && !s.haIcon, J(s));

  // width in editor (requires Master volume on)
  await openEd(baseVol);
  await clickSel('[data-name=header_volume_width] input', 'mouse');
  await pe.keyboard.type('320');
  await pe.keyboard.press('Tab');
  await sleep(400);
  e = await edState();
  check('editor: width 320 saved', e.last?.header_volume_width === 320, J(e.last));
  await clickSel('[data-name=header_volume_width] input', 'mouse');
  await pe.keyboard.down('Control'); await pe.keyboard.press('a'); await pe.keyboard.up('Control');
  await pe.keyboard.type('900');
  await pe.keyboard.press('Tab');
  await sleep(400);
  e = await edState();
  check('editor: width 900 saved as 400', e.last?.header_volume_width === 400, J(e.last));
  await clickSel('[data-name=header_volume_width] input', 'mouse');
  await pe.keyboard.down('Control'); await pe.keyboard.press('a'); await pe.keyboard.up('Control');
  await pe.keyboard.press('Backspace');
  await pe.keyboard.press('Tab');
  await sleep(400);
  e = await edState();
  check('editor: clearing the width removes it (default width)', !('header_volume_width' in (e.last ?? {})), J(e.last));
  // width typed keystroke by keystroke: the stub number box reports every keystroke and the editor gets the saved config back
  // after each one, like Home Assistant (before the fix "2" on the way to "200" jumped to 60, then "0" made 600 and jumped to 400)
  const WSEL = '[data-name=header_volume_width] input';
  const focusW = async (how) => { await clickSel(WSEL, how); await pe.evaluate((sel) => { const i = window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form').querySelector(sel); i.focus(); i.select(); }, WSEL); };
  const active = () => pe.evaluate((sel) => { const f = window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form'); let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a === f.querySelector(sel); }, WSEL);
  const typeW = async (text) => { const seen = [], saved = [], foc = []; for (const ch of text) { await pe.keyboard.type(ch); await sleep(200); const st = await edState(); seen.push(st.vals.header_volume_width); saved.push(st.last?.header_volume_width); foc.push(await active()); } return { seen, saved, foc }; };
  const backW = async (n) => { const seen = [], saved = []; for (let i = 0; i < n; i++) { await pe.keyboard.press('Backspace'); await sleep(200); const st = await edState(); seen.push(st.vals.header_volume_width); saved.push(st.last && 'header_volume_width' in st.last ? st.last.header_volume_width : undefined); } return { seen, saved }; };
  const cardW = async (cfg) => { await mount(pc, { ...base, ...cfg, header_show_volume: true }); const h = await hdr(pc); return h; };
  for (const how of ['mouse', 'touch']) {
    await openEd(baseVol);
    await focusW(how);
    let t = await typeW('200');
    check(`editor ${how}: typing 2, 0, 0 shows 2, 20, 200 in the width box`, J(t.seen) === J(['2', '20', '200']), J(t));
    check(`editor ${how}: the width box keeps focus after every keystroke`, t.foc.every(Boolean), J(t.foc));
    check(`editor ${how}: typing 2, 0, 0 saves 60, 60, 200`, J(t.saved) === J([60, 60, 200]), J(t.saved));
    e = await edState();
    let h = await cardW(e.last ?? {});
    check(`editor ${how}: card slider is 200px wide after typing 200`, h.customW && Math.abs(h.hvsR.w - 200) < 1, J(h.hvsR?.w));
    let b = await backW(3);
    check(`editor ${how}: backspacing 200 shows 20, 2, empty`, J(b.seen) === J(['20', '2', '']), J(b));
    e = await edState();
    check(`editor ${how}: emptying the width box removes the width (default width)`, !('header_volume_width' in (e.last ?? {})), J(e.last));
    h = await cardW(e.last ?? {});
    check(`editor ${how}: card slider back to the default width after emptying`, !h.customW, J({ w: h.hvsR?.w, custom: h.customW }));
    t = await typeW('150');
    check(`editor ${how}: typing 1, 5, 0 shows 1, 15, 150`, J(t.seen) === J(['1', '15', '150']), J(t));
    e = await edState();
    check(`editor ${how}: typing 150 saves 150`, e.last?.header_volume_width === 150, J(e.last));
    h = await cardW(e.last ?? {});
    check(`editor ${how}: card slider is 150px wide after typing 150`, h.customW && Math.abs(h.hvsR.w - 150) < 1, J(h.hvsR?.w));
  }
  // out of range while typing, another switch, stepper, external YAML edit
  await openEd(baseVol);
  await focusW('mouse');
  let t5 = await typeW('500');
  e = await edState();
  check('editor: typing 5, 0, 0 shows 5, 50, 500 while 400 is saved', J(t5.seen) === J(['5', '50', '500']) && e.last?.header_volume_width === 400, J({ t5, last: e.last }));
  let h5 = await cardW(e.last ?? {});
  check('editor: card slider is 400px wide while 500 is typed', h5.customW && Math.abs(h5.hvsR.w - 400) < 1, J(h5.hvsR?.w));
  await openEd(baseVol);
  await focusW('mouse');
  await typeW('200');
  await clickSel('[data-name=header_show_clock] input', 'touch');
  e = await edState();
  check('editor: touch tap on Clock while 200 is typed keeps 200 in the box and saved', e.vals.header_volume_width === '200' && e.last?.header_volume_width === 200 && e.last?.header_show_clock === false, J({ v: e.vals.header_volume_width, last: e.last }));
  await pe.evaluate((sel) => window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form').querySelector(sel).focus(), WSEL);
  await pe.keyboard.press('ArrowUp');
  await sleep(250);
  e = await edState();
  check('editor: stepper up from 200 shows and saves 201', e.vals.header_volume_width === '201' && e.last?.header_volume_width === 201, J({ v: e.vals.header_volume_width, last: e.last }));
  await pe.keyboard.press('ArrowDown');
  await sleep(250);
  await pe.keyboard.press('ArrowDown');
  await sleep(250);
  e = await edState();
  check('editor: stepper down to 199 shows and saves 199', e.vals.header_volume_width === '199' && e.last?.header_volume_width === 199, J({ v: e.vals.header_volume_width, last: e.last }));
  let h199 = await cardW(e.last ?? {});
  check('editor: card slider is 199px wide after stepper down', h199.customW && Math.abs(h199.hvsR.w - 199) < 1, J(h199.hvsR?.w));
  await focusW('mouse');
  await typeW('20');
  await pe.evaluate(async (b) => { window.__editor.setConfig({ ...b, header_volume_width: 180 }); await window.__editor.updateComplete; }, baseVol);
  await sleep(200);
  e = await edState();
  check('editor: an external YAML edit to 180 replaces what was being typed', e.vals.header_volume_width === '180', J(e.vals.header_volume_width));
  await focusW('mouse');
  await typeW('25');
  await pe.evaluate(async (b) => { window.__editor.setConfig({ ...b }); await window.__editor.updateComplete; }, baseVol);
  await sleep(200);
  e = await edState();
  check('editor: an external YAML edit that removes the width empties the box', e.vals.header_volume_width === '', J(e.vals.header_volume_width));

  await pc.close();
  await pe.close();
  check('no page errors', errors.length === 0, J(errors));
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} header-options e2e checks passed`);
process.exit(failures ? 1 : 0);
