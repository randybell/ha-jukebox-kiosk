// 1024x600 browser E2E tests for the fixed Multi-card section in the card configuration editor (mouse, touch, keyboard, dark & light HA themes).
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';
import { mkdirSync } from 'node:fs';

const SHOTS = '/tmp/kd26-shots';
mkdirSync(SHOTS, { recursive: true });

const ROOT = await devRoot();
const BASE = ROOT + 'index.html';
const SIZE = { width: 1024, height: 600 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 350) : ''}`); };

const ROOMS = [{ name: 'Test Speaker 1', entity: 'media_player.test_speaker_1' }, { name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }];
const BASE_CFG = { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: ROOMS };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

const errors = [];
const newPage = async () => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};

try {
  const p = await newPage();
  const openEd = async (cfg, extra = '') => {
    await p.goto(ROOT + 'editor.html?fresh=1' + extra + '&cfg=' + encodeURIComponent(J(cfg)));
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

  const MC = '.panel[data-section=multi_card]';
  const INTRO = 'Optional. Use these settings when you split Jukebox across multiple cards on a dashboard, or want other media cards and automations to follow the speaker selected here.';
  const SYNC_HELP = 'Turn on for each Jukebox card on the same dashboard so switching speakers on one card switches them all.';
  const PROXY_HELP = 'Optional. A proxy media player that always mirrors whichever speaker is active on this card, so other media cards or automations can follow what is playing. You must create one first: go to Settings → Devices & services → Jukebox Kiosk, click Add media player, give it a unique name, then select it here (and use it as the media player entity on your other cards).';
  const state = () => p.evaluate((MC) => {
    const sr = window.__editor.shadowRoot;
    const el = sr.querySelector(MC);
    const panels = [...sr.querySelectorAll('.ed-root .panel')].map((x) => x.dataset.section);
    return {
      exists: !!el,
      last: panels.at(-1),
      beforeLast: panels.at(-2),
      panels,
      top: [...sr.querySelectorAll('.ed-root > ha-form [data-name]')].map((e) => e.dataset.name),
      drag: !!el?.querySelector('.drag, button.drag'),
      sw: !!el?.querySelector('ha-switch'),
      icon: el?.querySelector('.ico')?.icon ?? el?.querySelector('.ico')?.getAttribute('icon'),
      title: el?.querySelector('.title-btn')?.textContent.trim(),
      chev: !!el?.querySelector('.chev ha-icon'),
      chevHidden: el?.querySelector('.chev')?.classList.contains('hidden'),
      off: el?.classList.contains('off'),
      open: !!el?.querySelector('.content'),
      expanded: el?.querySelector('.title-btn')?.getAttribute('aria-expanded'),
      links: el ? el.querySelectorAll('a, [href]').length : -1,
      intro: el?.querySelector('.mc-note')?.textContent.trim(),
      introColor: el?.querySelector('.mc-note') ? getComputedStyle(el.querySelector('.mc-note')).color : null,
      secondary: getComputedStyle(sr.querySelector('.ed-root')).getPropertyValue('--secondary-text-color').trim(),
      fields: [...(el?.querySelectorAll('ha-form [data-name]') ?? [])].map((e) => e.dataset.name),
      labels: [...(el?.querySelectorAll('ha-form [data-name]') ?? [])].map((e) => e.querySelector('span')?.textContent.trim()),
      helpers: Object.fromEntries([...(el?.querySelectorAll('ha-form [data-helper]') ?? [])].map((e) => [e.dataset.helper, e.textContent.trim()])),
      order: [...(el?.querySelectorAll('.content > *') ?? [])].map((e) => e.tagName === 'HA-FORM' ? 'form:' + [...e.querySelectorAll('[data-name]')].map((x) => x.dataset.name).join(',') : e.classList.contains('mc-note') ? 'note:' + (e.dataset.note ?? 'intro') : e.tagName),
      notes: [...(el?.querySelectorAll('.mc-note') ?? [])].map((n) => {
        const cs = getComputedStyle(n);
        return {
          key: n.dataset.note ?? 'intro', text: n.textContent.trim(), strong: [...n.querySelectorAll('strong')].map((x) => x.textContent),
          strongWeight: [...n.querySelectorAll('strong')].map((x) => getComputedStyle(x).fontWeight),
          links: n.querySelectorAll('a, [href]').length,
          fontSize: parseFloat(cs.fontSize), lineHeight: cs.lineHeight, color: cs.color, background: cs.backgroundColor,
          borderLeft: cs.borderLeftWidth + ' ' + cs.borderLeftStyle + ' ' + cs.borderLeftColor, padding: cs.padding,
          fontFamily: cs.fontFamily,
        };
      }),
      primaryText: getComputedStyle(sr.querySelector('.ed-root')).color,
      rootFont: getComputedStyle(sr.querySelector('.ed-root')).fontFamily,
      syncChecked: el?.querySelector('ha-form [data-name=sync_player_across_dashboard] input')?.checked,
      proxyValue: el?.querySelector('ha-form [data-name=media_player_entity] input')?.value,
      changes: window.__changes.length,
    };
  }, MC);
  const keyOn = async (sel, key) => {
    await p.evaluate((sel) => window.__editor.shadowRoot.querySelector(sel)?.focus(), sel);
    await p.keyboard.press(key);
    await sleep(250);
  };

  // 1. Placement and header row
  await openEd(BASE_CFG);
  let s = await state();
  check('C1 top of editor shows only Player and Start tab', J(s.top) === J(['entity', 'default_tab']), J(s.top));
  check('C2 Multi-card panel is directly below Screensaver, followed by the fixed Card height and Now Playing URL panels', s.exists && s.panels.at(-4) === 'screensaver' && s.panels.at(-3) === 'multi_card' && s.panels.at(-2) === 'card_height' && s.last === 'now_playing_url', J(s.panels));
  check('C3 Multi-card header: dashboard icon, title Multi-card, chevron, no drag handle, no visibility switch',
    s.icon === 'mdi:view-dashboard-outline' && s.title === 'Multi-card' && s.chev && !s.drag && !s.sw && !s.off && !s.chevHidden, J(s));
  check('C4 Multi-card starts collapsed', !s.open && s.expanded === 'false', J({ open: s.open, expanded: s.expanded }));

  // 2. Expand / collapse by mouse, touch, Enter and Space
  await tapOrClick(MC + ' .title-btn', 'mouse');
  s = await state();
  const mouseOpen = s.open;
  await tapOrClick(MC + ' .title-btn', 'mouse');
  s = await state();
  check('C5 mouse click on the title expands, second click collapses', mouseOpen && !s.open, J({ mouseOpen, closed: s.open }));

  await tapOrClick(MC + ' .head', 'touch');
  s = await state();
  const touchOpen = s.open;
  await tapOrClick(MC + ' .title-btn', 'touch');
  s = await state();
  check('C6 touch tap on the header row expands, touch tap on the title collapses', touchOpen && !s.open, J({ touchOpen, closed: s.open }));

  await keyOn(MC + ' .title-btn', 'Enter');
  s = await state();
  const enterOpen = s.open;
  await keyOn(MC + ' .title-btn', 'Enter');
  s = await state();
  const enterClosed = !s.open;
  await keyOn(MC + ' .title-btn', 'Space');
  s = await state();
  const spaceOpen = s.open;
  await keyOn(MC + ' .title-btn', 'Space');
  s = await state();
  check('C7 keyboard Enter and Space on the title each expand and collapse', enterOpen && enterClosed && spaceOpen && !s.open, J({ enterOpen, enterClosed, spaceOpen, spaceClosed: !s.open }));
  check('C8 expanding and collapsing Multi-card never changes the config', s.changes === 0, J(s.changes));

  // 3. Expanded content
  await tapOrClick(MC + ' .title-btn', 'mouse');
  s = await state();
  check('C9 expanded: exact intro note in the high-contrast HA primary text color', s.intro === INTRO && s.introColor === s.primaryText, J({ intro: s.intro, color: s.introColor, primary: s.primaryText }));
  check('C9b expanded order: intro note, sync switch, sync note, Media Player Proxy picker, proxy note',
    J(s.order) === J(['note:intro', 'form:sync_player_across_dashboard', 'note:sync_player_across_dashboard', 'form:media_player_entity', 'note:media_player_entity']), J(s.order));
  check('C10 expanded: sync switch then Media Player Proxy picker, with exact labels',
    J(s.fields) === J(['sync_player_across_dashboard', 'media_player_entity']) &&
    J(s.labels) === J(['Sync selected speaker across dashboard', 'Media Player Proxy (optional)']) && s.syncChecked === false, J({ fields: s.fields, labels: s.labels, sync: s.syncChecked }));
  const syncNote = s.notes.find((n) => n.key === 'sync_player_across_dashboard');
  const proxyNote = s.notes.find((n) => n.key === 'media_player_entity');
  check('C11 expanded: exact instruction note right under each field, and no duplicate HA helper lines',
    syncNote?.text === SYNC_HELP && proxyNote?.text === PROXY_HELP && Object.keys(s.helpers).length === 0, J({ notes: s.notes.map((n) => [n.key, n.text]), helpers: s.helpers }));
  check('C11b proxy note bolds the menu path, Add media player and unique name, in medium weight',
    J(proxyNote?.strong) === J(['Settings → Devices & services → Jukebox Kiosk', 'Add media player', 'unique name']) &&
    proxyNote.strongWeight.every((w) => Number(w) >= 500) && s.notes.filter((n) => n.key !== 'media_player_entity').every((n) => n.strong.length === 0), J(s.notes.map((n) => [n.key, n.strong, n.strongWeight])));
  check('C11c all three instruction notes: >= 15px, primary text color, soft surface, left accent bar, HA body font, no links',
    s.notes.length === 3 && s.notes.every((n) => n.fontSize >= 15 && n.color === s.primaryText &&
      n.background !== 'rgba(0, 0, 0, 0)' && n.background !== 'transparent' &&
      n.borderLeft.startsWith('3px solid') && n.links === 0 && n.fontFamily === s.rootFont), J({ notes: s.notes, primary: s.primaryText, rootFont: s.rootFont }));
  check('C12 expanded: no links anywhere in the Multi-card section', s.links === 0, J(s.links));

  // 4. Saving and reloading
  await tapOrClick(MC + ' ha-form [data-name=sync_player_across_dashboard] input', 'touch');
  let saved = await p.evaluate(() => window.__changes.at(-1));
  check('C13 touch on the sync switch saves sync_player_across_dashboard: true', saved?.sync_player_across_dashboard === true, J(saved));
  const proxySel = MC + ' ha-form [data-name=media_player_entity] input';
  await tapOrClick(proxySel, 'mouse');
  await p.keyboard.type('media_player.test_proxy_a');
  await p.keyboard.press('Tab');
  await sleep(300);
  saved = await p.evaluate(() => window.__changes.at(-1));
  check('C14 typing a Media Player Proxy saves media_player_entity and keeps sync on',
    saved?.media_player_entity === 'media_player.test_proxy_a' && saved?.sync_player_across_dashboard === true, J(saved));

  await openEd(saved);
  s = await state();
  const collapsedOnReload = !s.open;
  await tapOrClick(MC + ' .title-btn', 'mouse');
  s = await state();
  check('C15 saved config reloads: Multi-card collapsed again, sync on, proxy shown',
    collapsedOnReload && s.open && s.syncChecked === true && s.proxyValue === 'media_player.test_proxy_a', J({ collapsedOnReload, s }));

  await tapOrClick(MC + ' ha-form [data-name=sync_player_across_dashboard] input', 'mouse');
  await p.evaluate((sel) => { const i = window.__editor.shadowRoot.querySelector(sel); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, proxySel);
  await sleep(300);
  saved = await p.evaluate(() => window.__changes.at(-1));
  check('C16 turning sync off saves false; clearing the proxy removes media_player_entity',
    saved?.sync_player_across_dashboard === false && !('media_player_entity' in (saved ?? {})), J(saved));
  await openEd(saved);
  await tapOrClick(MC + ' .title-btn', 'touch');
  s = await state();
  check('C17 cleared config reloads with sync off and empty proxy', s.syncChecked === false && s.proxyValue === '', J({ sync: s.syncChecked, proxy: s.proxyValue }));

  // Existing config that already uses both keys keeps them when another field is edited
  await openEd({ ...BASE_CFG, sync_player_across_dashboard: true, media_player_entity: 'media_player.test_proxy_b' });
  await tapOrClick('.panel[data-section=header] .title-btn', 'mouse');
  await tapOrClick('.panel[data-section=header] ha-form [data-name=header_show_clock] input', 'mouse');
  saved = await p.evaluate(() => window.__changes.at(-1));
  check('C18 editing another field keeps saved sync and proxy unchanged',
    saved?.header_show_clock === false && saved?.sync_player_across_dashboard === true && saved?.media_player_entity === 'media_player.test_proxy_b', J(saved));

  // Keyboard: Space on the sync switch, then type a proxy with the physical keyboard
  await openEd(BASE_CFG);
  await keyOn(MC + ' .title-btn', 'Enter');
  await keyOn(MC + ' ha-form [data-name=sync_player_across_dashboard] input', 'Space');
  saved = await p.evaluate(() => window.__changes.at(-1));
  const kbSync = saved?.sync_player_across_dashboard === true;
  await p.evaluate((sel) => window.__editor.shadowRoot.querySelector(sel)?.focus(), proxySel);
  await p.keyboard.type('media_player.test_proxy_c');
  await p.keyboard.press('Tab');
  await sleep(300);
  saved = await p.evaluate(() => window.__changes.at(-1));
  s = await state();
  check('C18b keyboard: Space turns sync on, typing a proxy saves it and keeps sync on, notes unchanged and no helper duplicates',
    kbSync && saved?.media_player_entity === 'media_player.test_proxy_c' && saved?.sync_player_across_dashboard === true &&
    s.notes.length === 3 && Object.keys(s.helpers).length === 0 && s.notes[2].text === PROXY_HELP, J({ kbSync, saved, notes: s.notes.length }));

  // 5. Other panels still work next to Multi-card; drag does not move Multi-card
  await openEd(BASE_CFG);
  await tapOrClick('.panel[data-section=screensaver] .title-btn', 'touch');
  const svOpen = await p.evaluate(() => !!window.__editor.shadowRoot.querySelector('.panel[data-section=screensaver] .content'));
  s = await state();
  check('C19 Screensaver still expands on touch and Multi-card stays collapsed', svOpen && !s.open, J({ svOpen, mc: s.open }));

  // 6. Dark and light themes
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const themes = {};
  for (const [name, extra] of [['dark', ''], ['light', '&theme=light']]) {
    await openEd(BASE_CFG, extra);
    await tapOrClick(MC + ' .title-btn', 'mouse');
    const t = await state();
    const bg = await p.evaluate((MC) => getComputedStyle(window.__editor.shadowRoot.querySelector(MC)).backgroundColor, MC);
    themes[name] = { bg, intro: t.introColor, notes: t.notes.map((n) => [n.key, n.color, n.background, n.fontSize]), primary: t.primaryText, open: t.open };
  }
  check('C20b instruction notes follow HA dark and light themes with the primary text color',
    ['dark', 'light'].every((k) => themes[k].notes.length === 3 && themes[k].notes.every((n) => n[1] === themes[k].primary && n[3] >= 15)) &&
    themes.dark.notes[0][2] !== themes.light.notes[0][2], J(themes));
  check('C20 Multi-card panel follows HA dark and light themes',
    themes.dark.open && themes.light.open && themes.dark.bg !== themes.light.bg && themes.light.bg === 'rgb(255, 255, 255)' &&
    themes.dark.intro !== themes.light.intro && lum(themes.dark.intro) > lum(themes.light.intro), J(themes));

  await openEd(BASE_CFG, '&theme=light');
  await tapOrClick(MC + ' .title-btn', 'mouse');
  await p.screenshot({ path: `${SHOTS}/multicard-light.png`, fullPage: true });
  await openEd(BASE_CFG);
  await tapOrClick(MC + ' .title-btn', 'mouse');
  await p.screenshot({ path: `${SHOTS}/multicard-dark.png`, fullPage: true });

  check('no page errors', errors.length === 0, J(errors));
  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} multi-card-section e2e checks passed`);
process.exit(failures ? 1 : 0);
