// Compact Narrow Card: the Now Playing layout choice (now_playing_layout: full | compact_narrow, default full).
// Split arrangement at 1024x600: Now Playing top left (400x250), Keyboard card under it, the other card on the right.
// Touch (tap, hold, swipe), mouse and physical keyboard. Usage: node test/compact-narrow.e2e.mjs (SHOTS=<dir> writes screenshots)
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
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const TD = new URL('../dev/themes/', import.meta.url).pathname;
const light = fs.readFileSync(TD + 'ha-default-light.css', 'utf8'), dark = fs.readFileSync(TD + 'ha-default-dark.css', 'utf8'), hacard = fs.readFileSync(TD + 'ha-card.css', 'utf8');

const split = async (npCfg = {}, extra = '') => {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.evaluateOnNewDocument((css) => { class HaCard extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>' + css + '</style><slot></slot>'; } } if (!customElements.get('ha-card')) customElements.define('ha-card', HaCard); }, hacard);
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many${extra}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: light + '\n' + dark + '\nhtml{color-scheme:dark} body{margin:0;background:var(--primary-background-color)!important;color:var(--primary-text-color);font-family:var(--ha-font-family-body, Roboto, sans-serif);}' });
  await p.evaluate(async (npCfg) => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:8px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;height:600px;overflow:hidden;';
    document.body.appendChild(view);
    const section = (cols, width) => { const s = document.createElement('hui-grid-section'); s.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),' + cols + ');position:relative;overflow:hidden}.card.sized{height:var(--cell-h)}.card:has(>*){display:block}hui-card{display:block;height:100%;overflow:hidden}</style><div class="container"></div>'; s.style.cssText = 'display:block;width:' + width + 'px;flex:none;'; return s; };
    const cell = (sec, h, cols, child) => { const c = document.createElement('div'); c.className = 'card sized'; c.style.setProperty('--cell-h', h + 'px'); c.style.setProperty('--column-size', String(cols)); const hui = document.createElement('hui-card'); hui.appendChild(child); c.appendChild(hui); sec.shadowRoot.querySelector('.container').appendChild(c); };
    const left = section(12, 400), right = section(12, 600); view.append(left, right);
    const base = { type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0 };
    const mk = (cfg) => { const el = document.createElement('jukebox-card'); el.setConfig({ ...base, ...cfg }); el.hass = hass; return el; };
    const np = mk({ show_header: false, show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: false, ...npCfg });
    const kb = mk({ show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true });
    const r1 = mk({ show_now_playing: false, show_speakers: true, show_library: true, show_search: true, show_queue: true, default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup' });
    cell(left, 250, 12, np); cell(left, 326, 12, kb); cell(right, 584, 12, r1);
    window.__np = np; window.__kb = kb; window.__r = r1;
    onHass((h) => { np.hass = h; kb.hass = h; r1.hass = h; });
    await Promise.all([np, kb, r1].map((c) => c.updateComplete)); await new Promise((r) => setTimeout(r, 1500));
  }, npCfg);
  await sleep(400);
  return p;
};
const info = (p) => p.evaluate(() => {
  const R = window.__np.shadowRoot.querySelector('jb-now').shadowRoot;
  const nw = R.querySelector('.nw'); const host = nw.getBoundingClientRect();
  const box = (s) => { const e = R.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: +(r.left - host.left).toFixed(1), t: +(r.top - host.top).toFixed(1), r: +(r.right - host.left).toFixed(1), b: +(r.bottom - host.top).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const clip = (s) => { const e = R.querySelector(s); return e ? e.scrollWidth > e.clientWidth + 1 : null; };
  return {
    layout: nw.getAttribute('data-layout') || 'full', compact: nw.classList.contains('cn'), state: nw.getAttribute('data-state'),
    host: { w: host.width, h: host.height },
    art: box('.art'), ti: box('.ti'), title: R.querySelector('.ti')?.textContent.trim(), artist: R.querySelector('.cn-ar')?.textContent.trim() ?? null, album: R.querySelector('.cn-al')?.textContent.trim() ?? null,
    titleClip: clip('.ti'), artistClip: clip('.cn-ar'),
    tl: R.querySelector('.tl')?.getAttribute('data-v'), tr: (() => { const e = R.querySelector('.tr'); return e ? (e.hasAttribute('data-v') ? e.getAttribute('data-v') : e.textContent.trim()) : undefined; })(),
    buttons: [...R.querySelectorAll('button')].filter(vis).map((b) => b.getAttribute('aria-label')),
    pp: box('.tb.pp'), pr: box('.tb.pr'), nx: box('.tb.nx'), prog: box('.prog'), vol: box('.vol'), vm: box('.vm'), vs: box('.vs'),
    spkVisible: [...R.querySelectorAll('.spkb')].some(vis), nameVisible: [...R.querySelectorAll('.vn')].some(vis),
    badges: [...R.querySelectorAll('.badges, .pv, .apb, .where, .upn, .ab')].some(vis),
    artPlaceholder: !!R.querySelector('.art .ph'),
    scroll: nw.scrollHeight > nw.clientHeight + 1 || nw.scrollWidth > nw.clientWidth + 1,
    text: nw.innerText.replace(/\s+/g, ' ').trim(),
  };
});
const center = (p, sel, root = 'np') => p.evaluate((sel, root) => {
  const card = root === 'np' ? window.__np : root === 'kb' ? window.__kb : window.__r;
  const find = (r) => { const e = r.querySelector(sel); if (e) return e; for (const n of r.querySelectorAll('*')) if (n.shadowRoot) { const f = find(n.shadowRoot); if (f) return f; } return null; };
  const e = find(card.shadowRoot); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom };
}, sel, root);
const calls = (p, svc) => p.evaluate((svc) => window.__calls.filter((c) => !svc || c.service === svc).map((c) => ({ d: c.domain, s: c.service, data: c.data ?? c.serviceData })), svc);
const clearCalls = (p) => p.evaluate(() => { window.__calls.length = 0; });
const hold = async (p, c, ms = 900) => { await p.touchscreen.touchStart(c.x, c.y); await sleep(ms); await p.touchscreen.touchEnd(); };
const swipe = async (p, x1, y1, x2, y2) => { await p.touchscreen.touchStart(x1, y1); for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8); await sleep(20); } await p.touchscreen.touchEnd(); };
const kbValue = (p) => p.evaluate(() => { const find = (r) => { const e = r.querySelector('input'); if (e) return e; for (const n of r.querySelectorAll('*')) if (n.shadowRoot) { const f = find(n.shadowRoot); if (f) return f; } return null; }; return find(window.__kb.shadowRoot)?.value ?? null; });

try {
  {
    const p = await split({});
    const a = await info(p);
    check('C1 no layout set: Now Playing stays Full (no compact layout, Shuffle and Repeat shown)', !a.compact && a.layout === 'full' && a.buttons.includes('Shuffle queue') && a.buttons.some((b) => /repeat/i.test(b || '')), J(a));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-full-default.png` });
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'full' });
    const a = await info(p);
    check('C2 now_playing_layout: full is Full', !a.compact && a.buttons.includes('Shuffle queue'), J(a));
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'compact_narrow' });
    const a = await info(p);
    check('C3 compact: layout marker set', a.compact && a.layout === 'compact_narrow', J(a));
    check('C4 compact: title, artist and album on separate lines beside the small artwork', a.title === 'Teardrop' && a.artist === 'Massive Attack' && a.album === 'Mezzanine' && a.art && a.art.w <= 66 && a.art.r <= a.ti.l && Math.abs(a.art.w - a.art.h) < 1, J(a));
    check('C5 compact: progress shows elapsed and remaining time (-m:ss)', /^\d+:\d\d$/.test(a.tl || '') && /^-\d+:\d\d$/.test(a.tr || ''), J({ tl: a.tl, tr: a.tr }));
    check('C6 compact: only Previous, Play/Pause, Next and Mute are shown (no Shuffle, Repeat, Favorite, Lyrics, Full screen, Speakers)',
      J(a.buttons) === J(['Previous', 'Pause', 'Next', a.buttons[3]]) && /^Mute /.test(a.buttons[3] || '') && !a.spkVisible && !a.badges, J(a.buttons));
    const mid = a.host.w / 2, ppm = (a.pp.l + a.pp.r) / 2;
    check('C7 compact: transport centered, Play/Pause 56 px, Previous/Next 48 px, even gaps', Math.abs(ppm - mid) < 1.5 && a.pp.w === 56 && a.pr.w === 48 && a.nx.w === 48 && Math.abs((a.pp.l - a.pr.r) - (a.nx.l - a.pp.r)) < 1, J({ mid, ppm, pp: a.pp, pr: a.pr, nx: a.nx }));
    check('C8 compact: Master volume row at the bottom, compact (no player name, no Speakers button), every control inside the card, nothing scrolls',
      a.vol && a.vs && !a.nameVisible && a.vol.b <= a.host.h + 0.5 && a.vs.h >= 40 && a.vm.h >= 48 && !a.scroll && a.prog.t >= a.art.b - 0.5, J(a));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-playing.png` });

    await clearCalls(p);
    let c0 = await center(p, '.tb.pp');
    await p.touchscreen.tap(c0.x, c0.y); await sleep(900);
    let c = await calls(p);
    let b = await info(p);
    check('C9 compact touch tap Play/Pause pauses', c.some((x) => /pause|play/.test(x.s)) && b.buttons[1] === 'Play', J({ c, b: b.buttons }));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-paused.png` });
    await p.touchscreen.tap(c0.x, c0.y); await sleep(900);
    b = await info(p);
    check('C10 compact touch tap Play/Pause again resumes', b.buttons[1] === 'Pause', J(b.buttons));
    await clearCalls(p);
    c0 = await center(p, '.tb.nx'); await p.touchscreen.tap(c0.x, c0.y); await sleep(700);
    const nx = await calls(p);
    await clearCalls(p);
    c0 = await center(p, '.tb.pr'); await p.touchscreen.tap(c0.x, c0.y); await sleep(700);
    const pr = await calls(p);
    check('C11 compact touch tap Next and Previous send next / previous track', nx.some((x) => x.s === 'media_next_track') && pr.some((x) => x.s === 'media_previous_track'), J({ nx, pr }));
    await hold(p, await center(p, '.tb.nx')); await sleep(500);
    const sheets = await p.evaluate(() => { let n = 0; const deep = (r) => { n += r.querySelectorAll('jb-hold-sheet[open], jb-station-sheet[open], [role=dialog]').length; for (const e of r.querySelectorAll('*')) if (e.shadowRoot) deep(e.shadowRoot); }; deep(document); return n; });
    b = await info(p);
    check('C12 compact hold on Next opens nothing and leaves the layout', sheets === 0 && b.compact, J({ sheets, b: b.buttons }));
    await clearCalls(p);
    const mc = await center(p, '.vm'); await p.mouse.click(mc.x, mc.y); await sleep(700);
    const mu = await calls(p, 'volume_mute');
    b = await info(p);
    check('C13 compact mouse click mute mutes', mu.length === 1 && /^Unmute /.test(b.buttons[3] || ''), J({ mu, b: b.buttons }));
    await p.mouse.click(mc.x, mc.y); await sleep(700);
    await clearCalls(p);
    const vs = await center(p, '.vs');
    await swipe(p, vs.l + (vs.r - vs.l) * 0.5, vs.y, vs.l + (vs.r - vs.l) * 0.8, vs.y); await sleep(900);
    const vol = await calls(p, 'volume_set');
    check('C14 compact touch swipe on Master volume changes the volume', vol.length >= 1 && Number(vol.at(-1).data?.volume_level) > 0.6, J(vol));
    await clearCalls(p);
    const ps = await center(p, '.ps');
    await swipe(p, ps.l + (ps.r - ps.l) * 0.1, ps.y, ps.l + (ps.r - ps.l) * 0.6, ps.y); await sleep(900);
    const seek = await calls(p, 'media_seek');
    b = await info(p);
    check('C15 compact touch swipe on the progress bar seeks; remaining time stays negative', seek.length >= 1 && /^-\d/.test(b.tr || ''), J({ seek, tr: b.tr }));
    await clearCalls(p);
    await p.mouse.move(ps.l + (ps.r - ps.l) * 0.6, ps.y); await p.mouse.down(); await p.mouse.move(ps.l + (ps.r - ps.l) * 0.3, ps.y, { steps: 6 }); await p.mouse.up(); await sleep(900);
    const seek2 = await calls(p, 'media_seek');
    check('C16 compact mouse drag on the progress bar seeks', seek2.length >= 1, J(seek2));

    const before = await info(p);
    const libBox = await center(p, '.qbar', 'r');
    if (libBox) { await p.mouse.click(libBox.x, libBox.y); await sleep(300); }
    await p.keyboard.type('blue'); await sleep(900);
    const typed = await p.evaluate(() => window.__r.shadowRoot.querySelector('jb-search')?._query ?? null);
    const kbSbar = await p.evaluate(() => !!window.__kb.shadowRoot.querySelector('.kb-sbar, .kb-sq'));
    const after = await info(p);
    check('C17 physical keyboard types into the Library card search box next to the Keyboard card (no search box above the keyboard, old keyboard_show_search: true ignored); Compact Narrow Card unchanged', typed?.toLowerCase() === 'blue' && !kbSbar && after.title === before.title && after.compact, J({ typed, libBox: !!libBox, kbSbar }));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-typed.png` });
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'compact_narrow', now_playing_show_volume: false });
    const a = await info(p);
    check('C18 compact with Master volume off: no volume row', !a.vol && !a.buttons.some((b) => /mute/i.test(b || '')), J(a));
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'compact_narrow' });
    await p.evaluate(() => { const h = window.__np.hass; for (const id of Object.keys(h.states)) { const s = h.states[id]; if (s.attributes?.media_title) h.states[id] = { ...s, attributes: { ...s.attributes, media_title: 'The Long and Winding Road Through the Midnight Mountains', media_artist: 'The Wandering Northern Lights Orchestra', media_album_name: 'Songs From the Far Side of the Evening Sky' } }; } window.__np.hass = { ...h, states: { ...h.states } }; });
    await sleep(1200);
    const a = await info(p);
    const lt = await p.evaluate(() => { const R = window.__np.shadowRoot.querySelector('jb-now').shadowRoot; const q = (s) => R.querySelector(s); const cs = getComputedStyle(q('.ti'));
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; const ti = q('.ti'), meta = q('.meta');
      return { clamp: cs.webkitLineClamp, lines: Math.round(ti.getBoundingClientRect().height / lh), titleShownInFull: ti.scrollHeight <= ti.clientHeight + 1,
        artistLines: Math.round(q('.cn-ar').getBoundingClientRect().height / (parseFloat(getComputedStyle(q('.cn-ar')).lineHeight) || 16)),
        albumAboveProgress: q('.cn-al').getBoundingClientRect().bottom <= q('.prog').getBoundingClientRect().top + 1,
        metaTop: meta.getBoundingClientRect().top, artTop: q('.art').getBoundingClientRect().top }; });
    check('C19 compact long title: wraps onto two lines and shows in full, artist and album on their own lines, album stays above the progress bar, controls still in place', lt.clamp === '2' && lt.lines === 2 && lt.titleShownInFull && a.artistClip === false && lt.albumAboveProgress && a.pp.w === 56 && !a.scroll, J({ lt, a }));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-long.png` });
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'compact_narrow' });
    await p.evaluate(() => { const nv = window.__np.shadowRoot.querySelector('jb-now'); const snap = nv._snap; if (snap?.items) for (const it of snap.items) it.media_image = null; const h = window.__np.hass; const s = h.states['media_player.indoor']; h.states['media_player.indoor'] = { ...s, attributes: { ...s.attributes, entity_picture: undefined, entity_picture_local: undefined } }; nv._snap = { ...snap }; window.__np.hass = { ...h, states: { ...h.states } }; nv.requestUpdate(); });
    await sleep(1500);
    const a = await info(p);
    check('C20 compact no artwork: placeholder in the small artwork spot, layout unchanged', a.artPlaceholder && a.compact && a.pp.w === 56, J(a));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-noart.png` });
    await p.close();
  }
  {
    const p = await split({ now_playing_layout: 'compact_narrow' }, '&idle=1');
    await p.evaluate(() => { const h = window.__np.hass; const s = h.states['media_player.indoor']; const a = { ...s.attributes }; for (const k of ['media_title', 'media_artist', 'media_album_name', 'media_content_id', 'entity_picture', 'entity_picture_local', 'media_duration', 'media_position']) a[k] = undefined; h.states['media_player.indoor'] = { ...s, state: 'idle', attributes: a }; window.__np.hass = { ...h, states: { ...h.states } }; });
    await sleep(1500);
    const a = await info(p);
    check('C21 compact nothing playing: "Nothing playing" with the usual hint, layout stays compact', a.title === 'Nothing playing' && /^Pick something in /.test(a.artist || '') && a.compact && !a.scroll, J(a));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/split-compact-narrow-idle.png` });
    await p.close();
  }
  {
    const p = await browser.newPage(); await hermetic(p);
    await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&tab=now`); await p.waitForFunction('window.__ready === true'); await sleep(1200);
    const a = await p.evaluate(async () => { const { hass } = await import('./mock-hass.js'); const c = document.createElement('jukebox-card'); c.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.indoor', now_playing_layout: 'compact_narrow', default_tab: 'now' }); c.hass = hass; c.style.cssText = 'display:block;width:1024px;height:600px'; document.body.innerHTML = ''; document.body.appendChild(c); await new Promise((r) => setTimeout(r, 1500)); const R = c.shadowRoot.querySelector('jb-now')?.shadowRoot; return R ? { cn: !!R.querySelector('.nw.cn'), btns: [...R.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')) } : null; });
    check('C22 standalone full-size card accepts the compact layout', a && a.cn && !a.btns.includes('Shuffle queue'), J(a));
    await p.close();
  }
  {
    const p = await browser.newPage(); await hermetic(p);
    await p.goto(`${BASE}?fresh=1`); await p.waitForFunction('window.__ready === true');
    const err = await p.evaluate(() => { try { document.createElement('jukebox-card').setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', now_playing_layout: 'mini_bar' }); return ''; } catch (e) { return e.message; } });
    check('C23 unknown layout (e.g. mini_bar) is rejected: only Full and Compact Narrow Card exist', /now_playing_layout must be one of full, compact_narrow/.test(err), err);
    await p.close();
  }
  {
    const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(`${ROOT}editor.html?fresh=1&cfg=${encodeURIComponent(J({ type: 'custom:jukebox-card', entity: 'media_player.test_group' }))}`);
    await p.waitForFunction('window.__editor && __editor.shadowRoot && __editor.shadowRoot.querySelector("ha-form")', { timeout: 8000 }); await sleep(600);
    await p.evaluate(() => { __editor.toggleExpand('now'); }); await sleep(200);
    const ed = await p.evaluate(() => { const sec = __editor.shadowRoot.querySelector('.panel[data-section=now]'); const f = sec?.querySelector('ha-form'); const row = f?.querySelector('[data-name=now_playing_layout]'); return { has: !!row, label: row?.querySelector('span')?.textContent, section: sec?.dataset.section, names: [...(f?.querySelectorAll(':scope > [data-name]') ?? [])].map((x) => x.dataset.name), value: row?.querySelector('select')?.value, options: [...(row?.querySelectorAll('option') ?? [])].map((o) => [o.value, o.textContent]) }; });
    check('C24 editor: Now Playing layout choice in the Now Playing section, Full selected by default, choices Full and Compact Narrow Card only',
      ed.has && ed.label === 'Now Playing layout' && ed.section === 'now' && ed.names[0] === 'tab_label_now' && ed.names[1] === 'now_playing_layout' && ed.value === 'full' && J(ed.options) === J([['full', 'Full'], ['compact_narrow', 'Compact Narrow Card']]), J(ed));
    await p.evaluate(() => { const s = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=now_playing_layout] select'); s.value = 'compact_narrow'; s.dispatchEvent(new Event('change')); }); await sleep(400);
    const ch = await p.evaluate(() => (window.__changes ?? []).at(-1));
    check('C25 editor: choosing Compact Narrow Card saves now_playing_layout compact_narrow', ch?.now_playing_layout === 'compact_narrow', J(ch));
    await p.close();
  }
  {
    // Editor: Compact Narrow Card chosen -> Music source and Autoplay off and unavailable in the editor; saved Full values kept.
    const sw = (p) => p.evaluate(() => { const f = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form'); const g = (n) => { const i = f.querySelector('[data-name=' + n + '] input'); return { on: i?.checked, dis: i?.disabled }; }; return { src: g('now_playing_show_source'), ap: g('now_playing_show_autoplay'), vol: g('now_playing_show_volume'), lyr: g('show_lyrics'), layout: f.querySelector('[data-name=now_playing_layout] select')?.value }; });
    const pick = async (p, v) => { await p.evaluate((v) => { const s = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=now_playing_layout] select'); s.value = v; s.dispatchEvent(new Event('change')); }, v); await sleep(400); };
    const flip = async (p, n) => { await p.evaluate((n) => { const i = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form [data-name=' + n + '] input'); i.click(); }, n); await sleep(400); };
    const last = (p) => p.evaluate(() => (window.__changes ?? []).at(-1) ?? null);
    const openEd = async (cfg) => { const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
      await p.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__editor && __editor.shadowRoot && __editor.shadowRoot.querySelector("ha-form")', { timeout: 8000 }); await sleep(400);
      await p.evaluate(() => { __editor.toggleExpand('now'); }); await sleep(200);
      await p.evaluate(() => { const d = __editor.shadowRoot.querySelector('.panel[data-section=now] ha-form details[data-section=lyrics]'); if (d) d.open = true; }); return p; };
    const tg = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
    for (const [tag, start] of [['defaults on', tg], ['saved Full: Music source off, Autoplay on', { ...tg, now_playing_show_source: false, now_playing_show_autoplay: true }]]) {
      const p = await openEd(start);
      const f0 = await sw(p);
      check('C26 editor (' + tag + '): Full shows Music source and Autoplay as saved and available', f0.layout === 'full' && f0.src.on === (start.now_playing_show_source ?? true) && f0.ap.on === (start.now_playing_show_autoplay ?? true) && !f0.src.dis && !f0.ap.dis, J(f0));
      await pick(p, 'compact_narrow');
      const f1 = await sw(p); const c1 = await last(p);
      check('C27 editor (' + tag + '): Compact Narrow Card shows Music source and Autoplay off and unavailable', f1.layout === 'compact_narrow' && f1.src.on === false && f1.ap.on === false && f1.src.dis === true && f1.ap.dis === true, J(f1));
      check('C28 editor (' + tag + '): Master volume and Lyrics stay available and unchanged', f1.vol.dis === false && f1.lyr.dis === false && f1.vol.on === f0.vol.on && f1.lyr.on === f0.lyr.on, J(f1));
      check('C29 editor (' + tag + '): choosing Compact Narrow Card keeps the saved Full values', (c1?.now_playing_show_source ?? true) === (start.now_playing_show_source ?? true) && (c1?.now_playing_show_autoplay ?? true) === (start.now_playing_show_autoplay ?? true), J(c1));
      await flip(p, 'now_playing_show_volume');
      const c2 = await last(p); const f2 = await sw(p);
      check('C30 editor (' + tag + '): changing Master volume while Compact is chosen keeps the saved Music source and Autoplay', c2?.now_playing_show_volume === false && (c2?.now_playing_show_source ?? true) === (start.now_playing_show_source ?? true) && (c2?.now_playing_show_autoplay ?? true) === (start.now_playing_show_autoplay ?? true) && f2.src.dis && f2.ap.dis, J(c2));
      await flip(p, 'now_playing_show_volume');
      await pick(p, 'full');
      const f3 = await sw(p); const c3 = await last(p);
      check('C31 editor (' + tag + '): back to Full shows the saved Full values, available again', f3.layout === 'full' && f3.src.on === (start.now_playing_show_source ?? true) && f3.ap.on === (start.now_playing_show_autoplay ?? true) && !f3.src.dis && !f3.ap.dis, J(f3));
      check('C32 editor (' + tag + '): back to Full keeps the saved Full values in the config', (c3?.now_playing_show_source ?? true) === (start.now_playing_show_source ?? true) && (c3?.now_playing_show_autoplay ?? true) === (start.now_playing_show_autoplay ?? true), J(c3));
      await p.close();
    }
    {
      const p = await openEd({ ...tg, now_playing_layout: 'compact_narrow' });
      const f = await sw(p);
      check('C33 editor: a saved Compact Narrow Card opens with Music source and Autoplay off and unavailable', f.layout === 'compact_narrow' && f.src.on === false && f.ap.on === false && f.src.dis === true && f.ap.dis === true, J(f));
      await p.close();
    }
  }
  // C19: after dragging the compact progress bar, Now Playing keeps updating (Next, Play/Pause), with touch and mouse
  for (const mode of ['touch', 'mouse']) {
    const p = await split({ now_playing_layout: 'compact_narrow' });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e?.message ?? e)));
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    const ppLabel = () => p.evaluate(() => window.__np.shadowRoot.querySelector('jb-now').shadowRoot.querySelector('.tb.pp')?.getAttribute('aria-label') ?? null);
    const ppIcon = () => p.evaluate(() => window.__np.shadowRoot.querySelector('jb-now').shadowRoot.querySelector('.tb.pp path')?.getAttribute('d') ?? null);
    const entState = () => p.evaluate(() => { const h = window.__np.hass; return h.states[window.__np._config?.entity ?? 'media_player.indoor']?.state ?? null; });
    const start = await info(p);
    const ps = await center(p, '.ps');
    const x1 = ps.l + (ps.r - ps.l) * 0.1, x2 = ps.l + (ps.r - ps.l) * 0.6;
    let midRem = null;
    if (mode === 'touch') {
      await p.touchscreen.touchStart(x1, ps.y);
      for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(x1 + (x2 - x1) * i / 8, ps.y); await sleep(20); }
      midRem = (await info(p)).tr;
      await p.touchscreen.touchEnd();
    } else {
      await p.mouse.move(x1, ps.y); await p.mouse.down();
      await p.mouse.move(x2, ps.y, { steps: 6 });
      midRem = (await info(p)).tr;
      await p.mouse.up();
    }
    await sleep(900);
    const dragged = await info(p);
    check('C34 compact ' + mode + ' drag on the progress bar: remaining time shows during the drag and stays negative after it', /^-[0-9]+:[0-9][0-9]$/.test(midRem || '') && /^-[0-9]+:[0-9][0-9]$/.test(dragged.tr || ''), J({ start: start.tr, midRem, after: dragged.tr }));
    const iconBefore = await ppIcon();
    await clearCalls(p);
    const nx = await center(p, '.tb.nx');
    if (mode === 'touch') await p.touchscreen.tap(nx.x, nx.y); else await p.mouse.click(nx.x, nx.y);
    await sleep(1500);
    const nexted = await info(p);
    check('C34 compact ' + mode + ' drag, then Next: the title and the remaining time move on to the new song', nexted.title !== dragged.title && /^-[0-9]+:[0-9][0-9]$/.test(nexted.tr || '') && nexted.tr !== dragged.tr, J({ before: { t: dragged.title, tr: dragged.tr }, after: { t: nexted.title, tr: nexted.tr } }));
    const pp = await center(p, '.tb.pp');
    const labelBefore = await ppLabel();
    if (mode === 'touch') await p.touchscreen.tap(pp.x, pp.y); else await p.mouse.click(pp.x, pp.y);
    await sleep(1500);
    const paused = await info(p), labelPaused = await ppLabel(), iconPaused = await ppIcon(), stPaused = await entState();
    const wantPaused = stPaused === 'paused' ? 'Play' : 'Pause';
    check('C34 compact ' + mode + ' drag, Next, then Play/Pause: the compact Play/Pause button follows the player (' + stPaused + ')', labelBefore !== labelPaused && labelPaused === wantPaused && iconPaused !== iconBefore === (labelPaused === 'Play') && paused.buttons[1] === wantPaused, J({ labelBefore, labelPaused, stPaused, iconBefore, iconPaused, b: paused.buttons }));
    await sleep(1500);
    const later = await info(p);
    check('C34 compact ' + mode + ' drag, Next, Play/Pause: still following 1.5 s later', (await ppLabel()) === wantPaused && later.title === nexted.title, J({ l: await ppLabel(), t: later.title }));
    if (mode === 'touch') await p.touchscreen.tap(pp.x, pp.y); else await p.mouse.click(pp.x, pp.y);
    await sleep(1500);
    const resumed = await info(p), stResumed = await entState();
    check('C34 compact ' + mode + ': Play/Pause again follows the player (' + stResumed + ')', (await ppLabel()) === (stResumed === 'paused' ? 'Play' : 'Pause') && (await ppLabel()) !== labelPaused, J({ l: await ppLabel(), stResumed, b: resumed.buttons }));
    check('C34 compact ' + mode + ' drag, Next, Play/Pause: no page errors', errs.length === 0, J(errs.slice(0, 5)));
    await p.close();
  }

} catch (e) {

  check('unexpected error', false, String(e?.stack ?? e));
}
await browser.close();
console.log(`\ncompact-narrow: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
