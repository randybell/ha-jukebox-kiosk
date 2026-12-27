// 1024x600 browser E2E tests for the collapsed Now Playing URL section at the bottom of the card configuration editor
// (mouse, touch, physical keyboard, dark & light HA themes).
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';
import { mkdirSync } from 'node:fs';

const SHOTS = '/tmp/kd31-shots';
mkdirSync(SHOTS, { recursive: true });

const ROOT = await devRoot();
const SIZE = { width: 1024, height: 600 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 400) : ''}`); };

const NP = '.panel[data-section=now_playing_url]';
const DESC = 'Opens a full-screen, read-only Now Playing display (album art, track info, and optional lyrics) on any TV, monitor, or browser on your local network without signing in. Nothing can be controlled or changed from that page.';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});
const errors = [];

/** mode: admin | user | old (backend without the command) | fail (set command fails) */
const newPage = async (mode = 'admin', opts = {}) => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluateOnNewDocument((mode, noClip) => {
    window.__ws = [];
    window.__npEnabled = false;
    window.__copied = [];
    const call = async (msg) => {
      window.__ws.push(msg);
      if (msg.type === 'jukebox_kiosk/now_playing_url') {
        if (mode === 'old') { const e = new Error('Unknown command.'); e.code = 'unknown_command'; throw e; }
        return { enabled: window.__npEnabled, can_change: mode === 'admin' };
      }
      if (msg.type === 'jukebox_kiosk/set_now_playing_url') {
        if (mode === 'old') { const e = new Error('Unknown command.'); e.code = 'unknown_command'; throw e; }
        if (mode === 'fail') throw new Error('boom');
        if (mode === 'user') { const e = new Error('Unauthorized'); e.code = 'unauthorized'; throw e; }
        window.__npEnabled = msg.enabled === true;
        return { enabled: window.__npEnabled };
      }
      return {};
    };
    window.__hass = {
      states: {
        'media_player.test_speaker_b': { entity_id: 'media_player.test_speaker_b', state: 'idle', attributes: { friendly_name: 'Test Speaker B' } },
        'media_player.test_proxy': { entity_id: 'media_player.test_proxy', state: 'idle', attributes: { friendly_name: 'Test Proxy' } },
        'media_player.test_speaker_a': { entity_id: 'media_player.test_speaker_a', state: 'idle', attributes: { friendly_name: 'Test Speaker A' } },
        'media_player.test_group': { entity_id: 'media_player.test_group', state: 'idle', attributes: { friendly_name: 'Test Group' } },
      },
      entities: {
        'media_player.test_speaker_b': { platform: 'music_assistant' },
        'media_player.test_proxy': { platform: 'jukebox_kiosk' },
        'media_player.test_speaker_a': { platform: 'music_assistant' },
        'media_player.test_group': { platform: 'music_assistant' },
      },
      user: { is_admin: mode !== 'user' },
      callWS: call,
    };
    if (noClip) {
      Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined, configurable: true });
    } else {
      Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: () => ({ writeText: async (t) => { window.__copied.push({ via: 'clipboard', text: t }); } }) });
    }
    const orig = Document.prototype.execCommand;
    Document.prototype.execCommand = function (cmd, ...a) {
      const r = orig.call(this, cmd, ...a);
      if (cmd === 'copy') {
        const ae = document.activeElement;
        window.__copied.push({ via: 'exec', text: ae && ae.tagName === 'TEXTAREA' ? ae.value : String(document.getSelection()) , ok: r });
      }
      return r;
    };
  }, mode, !!opts.noClip);
  return p;
};

const openEd = async (p, cfg, extra = '') => {
  await p.goto(ROOT + 'editor.html?fresh=1' + extra + '&cfg=' + encodeURIComponent(J(cfg)));
  await p.waitForFunction('window.__ready === true', { timeout: 8000 });
  await p.evaluate(() => { window.__editor.hass = window.__hass; });
  await sleep(400);
};
const pt = (p, sel, inner) => p.evaluate((sel, inner) => {
  let el = window.__editor.shadowRoot.querySelector(sel);
  if (el && inner) el = el.shadowRoot?.querySelector(inner) ?? el;
  if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, sel, inner);
const tapOrClick = async (p, sel, how = 'mouse', inner) => {
  const c = await pt(p, sel, inner);
  if (!c) throw new Error('missing ' + sel);
  if (how === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
  await sleep(300);
};
const keyOn = async (p, sel, key) => {
  await p.evaluate((sel) => window.__editor.shadowRoot.querySelector(sel)?.focus(), sel);
  await p.keyboard.press(key);
  await sleep(300);
};
const state = (p) => p.evaluate((NP) => {
  const sr = window.__editor.shadowRoot;
  const el = sr.querySelector(NP);
  const ch = sr.querySelector('.panel[data-section=card_height]');
  const panels = [...sr.querySelectorAll('.ed-root .panel')].map((x) => x.dataset.section);
  const rootKids = [...sr.querySelector('.ed-root').children];
  const styleOf = (x) => { if (!x) return null; const cs = getComputedStyle(x); return [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, cs.borderRadius, cs.backgroundColor].join('|'); };
  const headOf = (x) => { const h = x?.querySelector('.head'); if (!h) return null; const cs = getComputedStyle(h); return [cs.minHeight, cs.paddingLeft, cs.paddingRight, cs.display].join('|'); };
  const sw = (k) => el?.querySelector(`[data-np=${k}] ha-switch`);
  const note = el?.querySelector('.mc-note');
  const url = el?.querySelector('textarea.np-url');
  return {
    exists: !!el,
    panels, last: panels.at(-1), beforeLast: panels.at(-2),
    rootLastIsPanel: rootKids.at(-1) === el,
    title: el?.querySelector('.title-btn')?.textContent.trim(),
    drag: !!el?.querySelector('button.drag'),
    headSwitch: !!el?.querySelector('.head ha-switch'),
    open: !!el?.querySelector('.content'),
    expanded: el?.querySelector('.title-btn')?.getAttribute('aria-expanded'),
    samePanel: styleOf(el) === styleOf(ch), sameHead: headOf(el) === headOf(ch),
    desc: note?.textContent.trim(), noteCls: note?.className,
    noteColor: note ? getComputedStyle(note).color : null,
    primaryText: getComputedStyle(sr.querySelector('.ed-root')).color,
    enableSwitch: !!sw('enable'),
    enableChecked: sw('enable') ? !!sw('enable').checked : null,
    enableStatus: el?.querySelector('[data-np=enable] [data-np-status]')?.textContent.trim() ?? null,
    notes: [...(el?.querySelectorAll('[data-np-note]') ?? [])].map((n) => [n.dataset.npNote, n.textContent.trim()]),
    playerLabel: el?.querySelector('[data-np=player] [data-name=np_player] span')?.textContent.trim(),
    playerValue: el?.querySelector('[data-np=player] [data-name=np_player] input')?.value ?? null,
    lyricsSwitch: !!sw('lyrics'),
    lyricsChecked: sw('lyrics') ? !!sw('lyrics').checked : null,
    url: url?.value ?? null,
    urlReadonly: url?.readOnly ?? null,
    copyBtn: el?.querySelector('button.np-copy')?.textContent.trim() ?? null,
    links: el ? el.querySelectorAll('a, [href]').length : null,
    copied: window.__copied,
    changes: window.__changes.length,
    ws: window.__ws.map((m) => m.type + (m.enabled === undefined ? '' : ':' + m.enabled)),
    cfg: JSON.stringify(window.__editor._config),
  };
}, NP);

const BASE = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };

try {
  for (const theme of ['dark', 'light']) {
    const T = theme === 'light' ? '&theme=light' : '';
    const p = await newPage('admin');
    await openEd(p, BASE, T);
    let s = await state(p);
    check(`${theme}: N1 Now Playing URL is the last panel, directly below Card height`, s.exists && s.last === 'now_playing_url' && s.beforeLast === 'card_height' && s.rootLastIsPanel, J(s.panels));
    check(`${theme}: N2 header: title Now Playing URL, no drag handle, no header switch, collapsed`, s.title === 'Now Playing URL' && !s.drag && !s.headSwitch && !s.open && s.expanded === 'false', J(s));
    check(`${theme}: N3 panel and header look match Card height`, s.samePanel && s.sameHead, J({ p: s.samePanel, h: s.sameHead }));

    await tapOrClick(p, NP + ' .title-btn', 'mouse');
    s = await state(p);
    const mouseOpen = s.open;
    await tapOrClick(p, NP + ' .title-btn', 'mouse');
    const mouseClosed = !(await state(p)).open;
    await tapOrClick(p, NP + ' .head', 'touch');
    const touchOpen = (await state(p)).open;
    await tapOrClick(p, NP + ' .title-btn', 'touch');
    const touchClosed = !(await state(p)).open;
    await keyOn(p, NP + ' .title-btn', 'Enter');
    const enterOpen = (await state(p)).open;
    await keyOn(p, NP + ' .title-btn', 'Enter');
    const enterClosed = !(await state(p)).open;
    await keyOn(p, NP + ' .title-btn', 'Space');
    const spaceOpen = (await state(p)).open;
    check(`${theme}: N4 mouse, touch, Enter and Space expand and collapse`, mouseOpen && mouseClosed && touchOpen && touchClosed && enterOpen && enterClosed && spaceOpen, J({ mouseOpen, mouseClosed, touchOpen, touchClosed, enterOpen, enterClosed, spaceOpen }));

    s = await state(p);
    check(`${theme}: N5 expanded shows description, enable switch, player picker, Show lyrics, URL, Copy`,
      s.desc === DESC && s.noteCls === 'mc-note' && s.noteColor === s.primaryText && s.enableSwitch && s.playerLabel === 'Player' && s.lyricsSwitch && s.url !== null && s.urlReadonly && s.copyBtn === 'Copy', J(s));
    check(`${theme}: N6 no link that navigates away`, s.links === 0, J(s.links));
    const origin = await p.evaluate(() => location.origin);
    check(`${theme}: N7 admin sees switch off (default), player = card player, lyrics off, URL has lyrics=0`,
      s.enableChecked === false && s.playerValue === 'media_player.test_group' && s.lyricsChecked === false && s.url === `${origin}/api/jukebox_kiosk/tv?player=media_player.test_group&lyrics=0`, J({ s: { e: s.enableChecked, p: s.playerValue, l: s.lyricsChecked, u: s.url }, origin }));
    check(`${theme}: N8 expanding reads the setting over websocket and changes no config`, s.ws.includes('jukebox_kiosk/now_playing_url') && s.changes === 0, J({ ws: s.ws, changes: s.changes }));
    await p.screenshot({ path: `${SHOTS}/now-playing-url-${theme}.png`, fullPage: true });

    // admin toggle on by touch, off by keyboard
    await tapOrClick(p, NP + ' [data-np=enable] ha-switch', 'touch');
    s = await state(p);
    const onOk = s.enableChecked === true && s.ws.includes('jukebox_kiosk/set_now_playing_url:true') && (await p.evaluate(() => window.__npEnabled)) === true;
    await p.evaluate((NP) => window.__editor.shadowRoot.querySelector(NP + ' [data-np=enable] ha-switch')?.focus(), NP);
    await p.keyboard.press('Space');
    await sleep(300);
    s = await state(p);
    check(`${theme}: N9 admin touch turns it on, Space turns it off, each calls the backend`, onOk && s.enableChecked === false && s.ws.includes('jukebox_kiosk/set_now_playing_url:false') && s.changes === 0, J({ onOk, checked: s.enableChecked, ws: s.ws }));

    // change made elsewhere (Configure) shows up while open
    await p.evaluate(() => { window.__npEnabled = true; });
    await sleep(5600);
    s = await state(p);
    check(`${theme}: N10 a change made elsewhere shows up while the section is open`, s.enableChecked === true, J(s.enableChecked));

    // player picker and lyrics: URL changes, no config-changed
    const setPlayer = (v) => p.evaluate((NP, v) => {
      const inp = window.__editor.shadowRoot.querySelector(NP + ' [data-np=player] [data-name=np_player] input');
      inp.value = v;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }, NP, v);
    await setPlayer('media_player.test_proxy');
    await sleep(300);
    s = await state(p);
    check(`${theme}: N11 picking the proxy player updates the URL only`, s.url === `${origin}/api/jukebox_kiosk/tv?player=media_player.test_proxy&lyrics=0` && s.changes === 0, J({ u: s.url, c: s.changes }));
    await tapOrClick(p, NP + ' [data-np=lyrics] ha-switch', 'mouse');
    s = await state(p);
    check(`${theme}: N12 Show lyrics on removes lyrics=0 and saves nothing`, s.lyricsChecked === true && s.url === `${origin}/api/jukebox_kiosk/tv?player=media_player.test_proxy` && s.changes === 0, J({ u: s.url, c: s.changes }));
    await tapOrClick(p, NP + ' [data-np=lyrics] ha-switch', 'touch');
    s = await state(p);
    check(`${theme}: N13 Show lyrics off again puts lyrics=0 back`, s.lyricsChecked === false && s.url.endsWith('&lyrics=0') && s.changes === 0, J(s.url));
    await setPlayer('Test Speaker & Co');
    await sleep(300);
    s = await state(p);
    check(`${theme}: N14 player text is URL-encoded`, s.url === `${origin}/api/jukebox_kiosk/tv?player=${encodeURIComponent('Test Speaker & Co')}&lyrics=0` && s.changes === 0, J(s.url));

    // copy with clipboard
    await setPlayer('media_player.test_group');
    await sleep(300);
    const before = (await state(p)).url;
    await tapOrClick(p, NP + ' button.np-copy', 'touch');
    s = await state(p);
    const copiedNote = s.notes.find((n) => n[0] === 'copied')?.[1];
    check(`${theme}: N15 Copy (clipboard) copies the exact URL and shows Copied`, s.copied.some((c) => c.via === 'clipboard' && c.text === before) && copiedNote === 'Copied' && s.changes === 0, J({ copied: s.copied, note: copiedNote, before }));
    await sleep(2200);
    s = await state(p);
    check(`${theme}: N16 Copied message goes away`, (s.notes.find((n) => n[0] === 'copied')?.[1] ?? '') === '', J(s.notes));
    check(`${theme}: N17 card config still unchanged`, s.cfg === J(BASE), s.cfg);
    await p.close();

    // copy without clipboard (local LAN HTTP)
    const q = await newPage('admin', { noClip: true });
    await openEd(q, BASE, T);
    await tapOrClick(q, NP + ' .title-btn', 'mouse');
    const hasClip = await q.evaluate(() => !!navigator.clipboard);
    const u2 = (await state(q)).url;
    await tapOrClick(q, NP + ' button.np-copy', 'mouse');
    s = await state(q);
    const note2 = s.notes.find((n) => n[0] === 'copied')?.[1];
    check(`${theme}: N18 Copy without navigator.clipboard uses the text box fallback with the exact URL and shows Copied`,
      !hasClip && s.copied.some((c) => c.via === 'exec' && c.text === u2 && c.ok) && note2 === 'Copied', J({ hasClip, copied: s.copied, note: note2, u2 }));
    await q.close();

    // blank card player: first MA / proxy player
    const b = await newPage('admin');
    await openEd(b, { type: 'custom:jukebox-card' }, T);
    await tapOrClick(b, NP + ' .title-btn', 'mouse');
    s = await state(b);
    check(`${theme}: N19 blank card player defaults to the first Music Assistant or proxy player`, s.playerValue === 'media_player.test_group' || ['media_player.test_proxy', 'media_player.test_speaker_a', 'media_player.test_speaker_b'].includes(s.playerValue), J(s.playerValue));
    check(`${theme}: N19b default is the first by entity id`, s.playerValue === 'media_player.test_group', J(s.playerValue));
    await b.close();

    // non-admin
    const n = await newPage('user');
    await openEd(n, BASE, T);
    await tapOrClick(n, NP + ' .title-btn', 'touch');
    s = await state(n);
    check(`${theme}: N20 non-admin sees read-only Off status, no switch, note that only an admin can change it`,
      !s.enableSwitch && s.enableStatus === 'Off' && s.notes.some((x) => x[0] === 'readonly') && !s.ws.some((w) => w.startsWith('jukebox_kiosk/set')), J(s));
    await n.close();

    // toggle error reverts
    const f = await newPage('fail');
    await openEd(f, BASE, T);
    await tapOrClick(f, NP + ' .title-btn', 'mouse');
    await tapOrClick(f, NP + ' [data-np=enable] ha-switch', 'mouse');
    s = await state(f);
    check(`${theme}: N21 failed change puts the switch back and shows a short message`, s.enableChecked === false && s.notes.some((x) => x[0] === 'error' && /Could not change/.test(x[1])), J({ c: s.enableChecked, notes: s.notes }));
    await f.close();

    // older backend
    const o = await newPage('old');
    await openEd(o, BASE, T);
    await tapOrClick(o, NP + ' .title-btn', 'mouse');
    s = await state(o);
    check(`${theme}: N22 older backend: no switch, Not available note, URL and Copy still work`,
      !s.enableSwitch && s.enableStatus === 'Not available' && s.notes.some((x) => x[0] === 'unavailable') && !!s.url && s.copyBtn === 'Copy', J(s));
    await tapOrClick(o, NP + ' button.np-copy', 'mouse');
    s = await state(o);
    check(`${theme}: N23 older backend: Copy still copies`, s.copied.length > 0 && s.changes === 0, J(s.copied));
    await o.close();
  }
  check('N24 no page errors', errors.length === 0, J(errors));
} catch (e) {
  check('unexpected error', false, e.stack ?? e.message);
} finally {
  await browser.close();
}
console.log(`\nnow-playing-url e2e: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
