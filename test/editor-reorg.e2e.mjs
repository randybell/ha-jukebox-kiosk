// 1024x600 browser E2E tests for the reorganized card configuration editor (mouse, touch, keyboard, dark & light HA themes).
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';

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

  // 1. Overview structure: top fields, fixed Header & Screensaver (no drag handle), 6 draggable tab sections
  await openEd(BASE_CFG);
  const ov = await p.evaluate(() => {
    const sr = window.__editor.shadowRoot;
    const top = [...sr.querySelectorAll('.ed-root > ha-form [data-name]')].map((e) => e.dataset.name);
    const hdr = sr.querySelector('.panel[data-section=header]');
    const sv = sr.querySelector('.panel[data-section=screensaver]');
    const tabs = [...sr.querySelectorAll('.tab-stack > .panel')].map((el) => ({
      id: el.dataset.section,
      drag: !!el.querySelector('.drag'),
      sw: el.querySelector('ha-switch')?.checked,
      off: el.classList.contains('off'),
      chevHidden: el.querySelector('.chev')?.classList.contains('hidden'),
      open: !!el.querySelector('.content'),
    }));
    return {
      top,
      hdrDrag: !!hdr?.querySelector('.drag'),
      hdrSw: hdr?.querySelector('ha-switch')?.checked,
      svDrag: !!sv?.querySelector('.drag'),
      svSw: sv?.querySelector('ha-switch')?.checked,
      tabs,
    };
  });
  check('R1 top-level fields in order', J(ov.top) === J(['entity', 'media_player_entity', 'sync_player_across_dashboard', 'default_tab']), J(ov.top));
  check('R2 Header and Screensaver are fixed (no drag handles) and default on', !ov.hdrDrag && ov.hdrSw === true && !ov.svDrag && ov.svSw === true, J(ov));
  check('R3 6 draggable tab sections in default order, all collapsed, Keyboard off + dimmed + chevron hidden',
    J(ov.tabs.map((t) => t.id)) === J(['now', 'speakers', 'browse', 'search', 'queue', 'keyboard']) &&
    ov.tabs.every((t) => t.drag && !t.open) &&
    ov.tabs.slice(0, 5).every((t) => t.sw && !t.off && !t.chevHidden) &&
    ov.tabs[5].sw === false && ov.tabs[5].off === true && ov.tabs[5].chevHidden === true, J(ov.tabs));

  // 2. Fixed Header: expand, conditional sub-options, collapse on visibility off
  await tapOrClick('.panel[data-section=header] .title-btn', 'touch');
  const hFields1 = await p.evaluate(() => [...window.__editor.shadowRoot.querySelectorAll('.panel[data-section=header] ha-form [data-name]')].map((e) => e.dataset.name));
  check('R4 Header expanded: shows header_icon & title, hides header_volume_width while volume is off',
    hFields1.includes('header_icon') && hFields1.includes('title') && !hFields1.includes('header_volume_width'), J(hFields1));

  // Turn Master volume ON -> header_volume_width appears; type 200 keystroke-by-keystroke
  await tapOrClick('.panel[data-section=header] ha-form [data-name=header_show_volume] input', 'mouse');
  const hasWidth = await p.evaluate(() => !!window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form [data-name=header_volume_width] input'));
  check('R5 turning Master volume on reveals Volume slider width', hasWidth);
  await tapOrClick('.panel[data-section=header] ha-form [data-name=header_volume_width] input', 'touch');
  const wSeen = [];
  for (const ch of '200') {
    await p.keyboard.type(ch);
    await sleep(150);
    wSeen.push(await p.evaluate(() => window.__editor.shadowRoot.querySelector('.panel[data-section=header] ha-form [data-name=header_volume_width] input')?.value));
  }
  const wSaved = await p.evaluate(() => window.__changes.at(-1)?.header_volume_width);
  check('R6 typing 200 into Volume slider width keeps 2, 20, 200 and saves 200', J(wSeen) === J(['2', '20', '200']) && wSaved === 200, J({ wSeen, wSaved }));

  // Turn Header visibility switch OFF -> panel collapses, chevron hides, row dims
  await tapOrClick('.panel[data-section=header] ha-switch', 'mouse');
  const hOff = await p.evaluate(() => {
    const el = window.__editor.shadowRoot.querySelector('.panel[data-section=header]');
    return { off: el.classList.contains('off'), content: !!el.querySelector('.content'), chevHidden: el.querySelector('.chev').classList.contains('hidden'), cfg: window.__changes.at(-1)?.show_header };
  });
  check('R7 turning Header switch off collapses controls, hides chevron, dims row, saves show_header: false',
    hOff.off && !hOff.content && hOff.chevHidden && hOff.cfg === false, J(hOff));

  // 3. Fixed Screensaver: off -> 0, back on -> restores previous timeout
  await openEd({ ...BASE_CFG, screensaver_minutes: 20 });
  await tapOrClick('.panel[data-section=screensaver] .title-btn', 'mouse');
  const svOpen = await p.evaluate(() => !!window.__editor.shadowRoot.querySelector('.panel[data-section=screensaver] .content'));
  await tapOrClick('.panel[data-section=screensaver] ha-switch', 'touch');
  const svOff = await p.evaluate(() => ({ m: window.__changes.at(-1)?.screensaver_minutes, content: !!window.__editor.shadowRoot.querySelector('.panel[data-section=screensaver] .content') }));
  await tapOrClick('.panel[data-section=screensaver] ha-switch', 'mouse');
  const svBack = await p.evaluate(() => window.__changes.at(-1)?.screensaver_minutes);
  check('R8 Screensaver switch off -> 0 & collapsed, back on -> restores 20 minutes', svOpen && svOff.m === 0 && !svOff.content && svBack === 20, J({ svOpen, svOff, svBack }));

  // 4. Drag-and-drop reorder: mouse drag, touch drag, keyboard ArrowUp/ArrowDown + card verification
  await openEd(BASE_CFG);
  // Mouse drag: move Queue up to Now Playing
  const mPts = await p.evaluate(() => {
    const sr = window.__editor.shadowRoot;
    const h = sr.querySelector('.panel[data-section=queue] .drag');
    const t = sr.querySelector('.panel[data-section=now]');
    h.scrollIntoView({ block: 'center' });
    const hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect();
    return { x1: hr.left + hr.width / 2, y1: hr.top + hr.height / 2, x2: tr.left + tr.width / 2, y2: tr.top + 6 };
  });
  await p.mouse.move(mPts.x1, mPts.y1);
  await p.mouse.down();
  await p.mouse.move(mPts.x2, mPts.y2, { steps: 6 });
  await p.mouse.up();
  await sleep(300);
  const afterMouse = await p.evaluate(() => window.__changes.at(-1)?.tab_order);
  check('R9 mouse drag reorders Queue to first position', J(afterMouse) === J(['queue', 'now', 'speakers', 'browse', 'search', 'keyboard']), J(afterMouse));

  // Touch drag: move Library above Now Playing
  await p.evaluate(() => {
    const sr = window.__editor.shadowRoot;
    const h = sr.querySelector('.panel[data-section=browse] .drag');
    const t = sr.querySelector('.panel[data-section=now]');
    const hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect();
    h.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: hr.left + hr.width / 2, clientY: hr.top + hr.height / 2, bubbles: true, composed: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', pointerId: 2, clientX: tr.left + tr.width / 2, clientY: tr.top + 6, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 2, clientX: tr.left + tr.width / 2, clientY: tr.top + 6, bubbles: true }));
  });
  await sleep(300);
  const afterTouch = await p.evaluate(() => window.__changes.at(-1)?.tab_order);
  check('R10 touch drag reorders Library above Now Playing', J(afterTouch) === J(['queue', 'browse', 'now', 'speakers', 'search', 'keyboard']), J(afterTouch));

  // Keyboard ArrowDown on Queue drag handle
  await p.evaluate(() => window.__editor.shadowRoot.querySelector('.panel[data-section=queue] .drag')?.focus());
  await p.keyboard.press('ArrowDown');
  await sleep(300);
  const afterKey = await p.evaluate(() => window.__changes.at(-1));
  check('R11 keyboard ArrowDown moves Queue below Library', J(afterKey?.tab_order) === J(['browse', 'queue', 'now', 'speakers', 'search', 'keyboard']), J(afterKey?.tab_order));

  // Verify the saved config renders the exact reordered bottom tabs on the live card
  const pc = await newPage();
  await pc.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1&spk=dyn');
  await pc.waitForFunction('window.__ready === true', { timeout: 8000 });
  await pc.evaluate((cfg) => { window.__card.setConfig({ ...cfg, library_layout: 'separate', show_keyboard: true }); }, afterKey);
  await sleep(400);
  const cardTabs = await pc.evaluate(() => [...window.__card.shadowRoot.querySelectorAll('nav.tabs .tab')].map((b) => b.dataset.tab));
  check('R12 live card bottom tabs match dragged editor order', J(cardTabs) === J(['browse', 'queue', 'now', 'search', 'keyboard']), J(cardTabs));
  await pc.close();

  // 5. Nested groups: Now Playing -> Lyrics, Library -> Views & Radio, Speakers -> rooms
  await openEd(BASE_CFG);
  await tapOrClick('.panel[data-section=now] .title-btn', 'mouse');
  await tapOrClick('.panel[data-section=speakers] .title-btn', 'mouse');
  await tapOrClick('.panel[data-section=browse] .title-btn', 'mouse');
  const nested = await p.evaluate(() => {
    const sr = window.__editor.shadowRoot;
    return {
      npLyrics: !!sr.querySelector('.panel[data-section=now] ha-form details[data-section=lyrics]'),
      spkRooms: !!sr.querySelector('.panel[data-section=speakers] ha-form [data-name=rooms]'),
      libViews: sr.querySelectorAll('.panel[data-section=browse] ha-form details[data-section=library_views_group] [data-name]').length,
      libRadio: sr.querySelectorAll('.panel[data-section=browse] ha-form details[data-section=library_radio_group] [data-name]').length,
    };
  });
  check('R13 nested Lyrics in Now Playing, rooms in Speakers, Views (14) and Radio (3) in Library',
    nested.npLyrics && nested.spkRooms && nested.libViews === 14 && nested.libRadio === 3, J(nested));

  // 6. Dark and Light HA theme compliance
  await openEd(BASE_CFG, '');
  const darkBg = await p.evaluate(() => getComputedStyle(window.__editor.shadowRoot.querySelector('.panel')).backgroundColor);
  await openEd(BASE_CFG, '&theme=light');
  const lightBg = await p.evaluate(() => getComputedStyle(window.__editor.shadowRoot.querySelector('.panel')).backgroundColor);
  check('R14 editor panels follow HA dark and light theme variables', darkBg !== lightBg && lightBg === 'rgb(255, 255, 255)', J({ darkBg, lightBg }));

  check('no page errors', errors.length === 0, J(errors));
  await p.close();
} finally {
  await browser.close();
}

console.log(`
${total - failures}/${total} editor-reorg e2e checks passed`);
process.exit(failures ? 1 : 0);
