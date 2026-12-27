// 1024x600 browser E2E tests for the fixed Card height section (optional Rows) in the card configuration editor
// (mouse, touch, physical keyboard, dark & light HA themes).
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';
import { mkdirSync } from 'node:fs';

const SHOTS = '/tmp/kd28-shots';
mkdirSync(SHOTS, { recursive: true });

const ROOT = await devRoot();
const SIZE = { width: 1024, height: 600 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 350) : ''}`); };

const BASE_CFG = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
const NOTE = "Optional. Home Assistant's Layout tab stops at 8 rows. Enter a number here (1–30) to set a taller height without editing YAML. Leave blank to use Home Assistant's normal Layout tab sizing.";
const CH = '.panel[data-section=card_height]';
const INPUT = CH + ' ha-form [data-name=grid_rows] input';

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
  const keyOn = async (sel, key) => {
    await p.evaluate((sel) => window.__editor.shadowRoot.querySelector(sel)?.focus(), sel);
    await p.keyboard.press(key);
    await sleep(250);
  };
  const state = () => p.evaluate((CH) => {
    const sr = window.__editor.shadowRoot;
    const el = sr.querySelector(CH);
    const mc = sr.querySelector('.panel[data-section=multi_card]');
    const panels = [...sr.querySelectorAll('.ed-root .panel')].map((x) => x.dataset.section);
    const rootKids = [...sr.querySelector('.ed-root').children];
    const note = el?.querySelector('.mc-note');
    const ncs = note ? getComputedStyle(note) : null;
    const inp = el?.querySelector('ha-form [data-name=grid_rows] input');
    const styleOf = (x) => { if (!x) return null; const cs = getComputedStyle(x); return [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, cs.borderRadius, cs.backgroundColor, cs.marginTop, cs.paddingLeft].join('|'); };
    const headOf = (x) => { const h = x?.querySelector('.head'); if (!h) return null; const cs = getComputedStyle(h); return [cs.minHeight, cs.paddingLeft, cs.paddingRight, cs.display].join('|') + '|' + x.querySelector('.title-btn')?.getBoundingClientRect().height; };
    return {
      exists: !!el,
      panels,
      last: panels.at(-1),
      beforeLast: panels.at(-2),
      rootLastIsPanel: rootKids.at(-1) === el,
      drag: !!el?.querySelector('.drag, button.drag'),
      sw: !!el?.querySelector('ha-switch'),
      title: el?.querySelector('.title-btn')?.textContent.trim(),
      chev: !!el?.querySelector('.chev ha-icon'),
      chevHidden: el?.querySelector('.chev')?.classList.contains('hidden'),
      off: el?.classList.contains('off'),
      open: !!el?.querySelector('.content'),
      expanded: el?.querySelector('.title-btn')?.getAttribute('aria-expanded'),
      panelStyle: styleOf(el), mcPanelStyle: styleOf(mc),
      headStyle: headOf(el), mcHeadStyle: headOf(mc),
      panelBg: el ? getComputedStyle(el).backgroundColor : null,
      fields: [...(el?.querySelectorAll('ha-form [data-name]') ?? [])].map((e) => e.dataset.name),
      labels: [...(el?.querySelectorAll('ha-form [data-name]') ?? [])].map((e) => e.querySelector('span')?.textContent.trim()),
      inputType: inp?.type, inputMin: inp?.min, inputMax: inp?.max, inputStep: inp?.step, inputValue: inp?.value,
      order: [...(el?.querySelectorAll('.content > *') ?? [])].map((e) => e.tagName === 'HA-FORM' ? 'form:' + [...e.querySelectorAll('[data-name]')].map((x) => x.dataset.name).join(',') : e.classList.contains('mc-note') ? 'note:' + (e.dataset.note ?? '') : e.tagName),
      note: note ? {
        key: note.dataset.note, text: note.textContent.trim(), cls: note.className,
        fontSize: parseFloat(ncs.fontSize), color: ncs.color, background: ncs.backgroundColor,
        borderLeft: ncs.borderLeftWidth + ' ' + ncs.borderLeftStyle, links: note.querySelectorAll('a, [href]').length,
      } : null,
      primaryText: getComputedStyle(sr.querySelector('.ed-root')).color,
      changes: window.__changes.length,
      lastChange: window.__changes.at(-1) ?? null,
    };
  }, CH);

  // 1. Placement and header row
  await openEd(BASE_CFG);
  let s = await state();
  check('H1 Card height panel is directly below Multi-card, with only the fixed Now Playing URL panel after it', s.exists && s.panels.at(-3) === 'multi_card' && s.panels.at(-1) === 'now_playing_url', J(s.panels));
  check('H2 Card height header: title Card height, chevron, no drag handle, no visibility switch', s.title === 'Card height' && s.chev && !s.chevHidden && !s.drag && !s.sw && !s.off, J(s));
  check('H3 Card height starts collapsed', !s.open && s.expanded === 'false', J({ open: s.open, expanded: s.expanded }));
  check('H4 Card height panel and header row match Multi-card styling and spacing', s.panelStyle === s.mcPanelStyle && s.headStyle === s.mcHeadStyle, J({ p: s.panelStyle, mp: s.mcPanelStyle, h: s.headStyle, mh: s.mcHeadStyle }));

  // 2. Expand / collapse by mouse, touch, Enter and Space
  await tapOrClick(CH + ' .title-btn', 'mouse');
  s = await state();
  const mouseOpen = s.open;
  await tapOrClick(CH + ' .title-btn', 'mouse');
  s = await state();
  check('H5 mouse click on the title expands, second click collapses', mouseOpen && !s.open, J({ mouseOpen, closed: s.open }));

  await tapOrClick(CH + ' .head', 'touch');
  s = await state();
  const touchOpen = s.open;
  await tapOrClick(CH + ' .title-btn', 'touch');
  s = await state();
  check('H6 touch tap on the header row expands, touch tap on the title collapses', touchOpen && !s.open, J({ touchOpen, closed: s.open }));

  await keyOn(CH + ' .title-btn', 'Enter');
  s = await state();
  const enterOpen = s.open;
  await keyOn(CH + ' .title-btn', 'Enter');
  s = await state();
  const enterClosed = !s.open;
  await keyOn(CH + ' .title-btn', 'Space');
  s = await state();
  const spaceOpen = s.open;
  await keyOn(CH + ' .title-btn', 'Space');
  s = await state();
  check('H7 keyboard Enter and Space on the title each expand and collapse', enterOpen && enterClosed && spaceOpen && !s.open, J({ enterOpen, enterClosed, spaceOpen, spaceClosed: !s.open }));
  check('H8 expanding and collapsing Card height never changes the config', s.changes === 0, J(s.changes));

  // 3. Expanded content
  await tapOrClick(CH + ' .title-btn', 'mouse');
  s = await state();
  check('H9 expanded: one Rows number field (1..30, step 1) labelled "Rows (optional)", blank by default',
    J(s.fields) === J(['grid_rows']) && J(s.labels) === J(['Rows (optional)']) && s.inputType === 'number' && s.inputMin === '1' && s.inputMax === '30' && s.inputStep === '1' && s.inputValue === '', J(s));
  check('H10 expanded order: Rows field, then its note', J(s.order) === J(['form:grid_rows', 'note:grid_rows']), J(s.order));
  check('H11 note: exact text, mc-note look, >= 15px, primary text color, soft surface, left accent bar, no links',
    s.note?.text === NOTE && s.note.cls === 'mc-note' && s.note.fontSize >= 15 && s.note.color === s.primaryText &&
    s.note.background !== 'rgba(0, 0, 0, 0)' && s.note.background !== 'transparent' && s.note.borderLeft.startsWith('3px solid') && s.note.links === 0, J({ note: s.note, primary: s.primaryText }));
  await p.screenshot({ path: `${SHOTS}/card-height-dark.png`, fullPage: true });

  // 4. Typing with the physical keyboard
  const typeRows = async (text) => {
    await tapOrClick(INPUT, 'mouse');
    await p.keyboard.down('Control'); await p.keyboard.press('A'); await p.keyboard.up('Control');
    await p.keyboard.press('Backspace');
    await sleep(150);
    if (text) await p.keyboard.type(text, { delay: 40 });
    await sleep(250);
  };
  await openEd({ ...BASE_CFG, grid_options: { columns: 12 } });
  await tapOrClick(CH + ' .title-btn', 'touch');
  await typeRows('12');
  s = await state();
  check('H12 typing 12 with the physical keyboard saves grid_options { columns: 12, rows: 12 } and no grid_rows key',
    J(s.lastChange?.grid_options) === J({ columns: 12, rows: 12 }) && !('grid_rows' in (s.lastChange ?? {})), J(s.lastChange));
  check('H13 the field shows 12 after typing', s.inputValue === '12', J(s.inputValue));

  // touch tap into the field, then physical keyboard replaces the value
  await tapOrClick(INPUT, 'touch');
  await p.keyboard.down('Control'); await p.keyboard.press('A'); await p.keyboard.up('Control');
  await p.keyboard.type('9', { delay: 40 });
  await sleep(250);
  s = await state();
  check('H14 touch tap into the field then typing 9 saves rows 9 and keeps columns', J(s.lastChange?.grid_options) === J({ columns: 12, rows: 9 }), J(s.lastChange));

  await typeRows('45');
  s = await state();
  check('H15 typing 45 is kept within 1..30 (saved as 30)', s.lastChange?.grid_options?.rows === 30 && s.lastChange?.grid_options?.columns === 12, J(s.lastChange));

  // 5. Clearing
  await tapOrClick(INPUT, 'mouse');
  await p.keyboard.down('Control'); await p.keyboard.press('A'); await p.keyboard.up('Control');
  await p.keyboard.press('Backspace');
  await sleep(250);
  s = await state();
  check('H16 clearing the field removes rows and keeps columns', J(s.lastChange?.grid_options) === J({ columns: 12 }) && !('grid_rows' in (s.lastChange ?? {})), J(s.lastChange));

  await openEd(BASE_CFG);
  await tapOrClick(CH + ' .title-btn', 'mouse');
  await typeRows('12');
  s = await state();
  const saved12 = J(s.lastChange?.grid_options) === J({ rows: 12 });
  await tapOrClick(INPUT, 'touch');
  await p.keyboard.down('Control'); await p.keyboard.press('A'); await p.keyboard.up('Control');
  await p.keyboard.press('Delete');
  await sleep(250);
  s = await state();
  check('H17 typing 12 with no grid_options saves { rows: 12 }; clearing drops the empty grid_options',
    saved12 && s.lastChange && !('grid_options' in s.lastChange) && !('grid_rows' in s.lastChange), J({ saved12, last: s.lastChange }));

  // 6. Saved values shown on reload; other edits keep grid_options
  await openEd({ ...BASE_CFG, grid_options: { rows: 14, columns: 6 } });
  await tapOrClick(CH + ' .title-btn', 'mouse');
  s = await state();
  check('H18 saved rows 14 is shown in the field', s.inputValue === '14', J(s.inputValue));
  await openEd({ ...BASE_CFG, grid_options: { rows: 'auto' } });
  await tapOrClick(CH + ' .title-btn', 'mouse');
  s = await state();
  check('H19 saved rows auto shows blank', s.inputValue === '', J(s.inputValue));
  await tapOrClick('.panel[data-section=header] .title-btn', 'mouse');
  await tapOrClick('.panel[data-section=header] ha-form [data-name=header_show_clock] input', 'mouse');
  s = await state();
  check('H20 changing another setting keeps grid_options rows auto', J(s.lastChange?.grid_options) === J({ rows: 'auto' }) && s.lastChange?.header_show_clock === false && !('grid_rows' in (s.lastChange ?? {})), J(s.lastChange));

  // 7. Dark and light themes
  const themes = {};
  for (const [name, extra] of [['dark', ''], ['light', '&theme=light']]) {
    await openEd(BASE_CFG, extra);
    await tapOrClick(CH + ' .title-btn', 'mouse');
    const t = await state();
    themes[name] = { bg: t.panelBg, note: t.note, primary: t.primaryText, open: t.open, same: t.panelStyle === t.mcPanelStyle };
  }
  check('H21 note uses the primary text color, >= 15px, with distinct dark and light backgrounds',
    ['dark', 'light'].every((k) => themes[k].open && themes[k].note?.color === themes[k].primary && themes[k].note.fontSize >= 15) &&
    themes.dark.note.background !== themes.light.note.background, J(themes));
  check('H22 Card height panel follows HA dark and light themes and matches Multi-card',
    themes.dark.bg !== themes.light.bg && themes.light.bg === 'rgb(255, 255, 255)' && themes.dark.same && themes.light.same, J(themes));
  await p.screenshot({ path: `${SHOTS}/card-height-light.png`, fullPage: true });

  const hard = await p.evaluate(() => {
    const css = [...window.__editor.shadowRoot.adoptedStyleSheets ?? []].map((ss) => [...ss.cssRules].map((r) => r.cssText).join('\n')).join('\n');
    return css;
  }).catch(() => '');
  check('H23 editor styles use no hardcoded hex colors', !/#[0-9a-f]{3,8}\b/i.test(hard), hard.slice(0, 200));

  check('no page errors', errors.length === 0, J(errors));
  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} card-height-section e2e checks passed`);
process.exit(failures ? 1 : 0);
