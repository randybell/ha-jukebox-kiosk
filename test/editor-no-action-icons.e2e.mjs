// (#85) The song-row action buttons and the card option show_action_icons are gone. The card editor must not show anything for it,
// and a card whose YAML still has it (true or false) must not get it written back when the editor saves. A junk value is ignored.
// Usage: node test/editor-no-action-icons.e2e.mjs (starts its own dev server).
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devRoot } from './serve.mjs';

const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 400) : ''}`); };
const J = JSON.stringify;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
const open = async (cfg) => {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
  await p.goto(`${ROOT}editor.html?fresh=1&cfg=${encodeURIComponent(J(cfg))}`);
  await p.waitForFunction('window.__editor && __editor.shadowRoot && __editor.shadowRoot.querySelector("ha-form")', { timeout: 8000 }); await sleep(600);
  return p;
};
const ev = (p, e) => p.evaluate((x) => eval(x), e);

for (const [tag, cfg] of [['missing', base], ['true in YAML', { ...base, show_action_icons: true }], ['false in YAML', { ...base, show_action_icons: false }]]) {
  const p = await open(cfg);
  await ev(p, `__editor.toggleExpand('screensaver')`); await sleep(200);
  const all = await ev(p, `[...__editor.shadowRoot.querySelectorAll('ha-form [data-name]')].map((e) => e.dataset.name)`);
  const labels = await ev(p, `[...__editor.shadowRoot.querySelectorAll('ha-form [data-name]')].map((e) => e.textContent)`);
  check(`show_action_icons ${tag}: the editor has no field for it`, !all.includes('show_action_icons'), J(all));
  check(`show_action_icons ${tag}: no "Show Action Icons" (or "action icon") text anywhere in the editor`, !labels.some((t) => /action icon/i.test(t)), J(labels.filter((t) => /action/i.test(t))));
  const sv = await ev(p, `[...__editor.shadowRoot.querySelectorAll('.panel[data-section=screensaver] ha-form [data-name]')].map((e) => e.dataset.name)`);
  check(`show_action_icons ${tag}: Screensaver section is just its settings, in order`, J(sv) === J(['screensaver_minutes', 'screensaver_lyrics', 'screensaver_fullscreen']), J(sv));
  // an edit made in the editor keeps whatever YAML had
  await ev(p, `__changes.length = 0`);
  await ev(p, `(() => { const i = __editor.shadowRoot.querySelector('.panel[data-section=screensaver] ha-form [data-name=screensaver_lyrics] input'); i.checked = false; i.dispatchEvent(new Event('change')); })()`); await sleep(250);
  const last = (await ev(p, `__changes`)).at(-1) ?? {};
  check(`show_action_icons ${tag}: an editor edit does not save it back`,
    !('show_action_icons' in last) && last.screensaver_lyrics === false && !('coerce_repeat_one' in last), J(last));
  if (tag === 'missing' && process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/0720-editor-display.png` });
  await p.close();
}
{
  const p = await browser.newPage(); await hermetic(p); await p.goto(`${ROOT}index.html?fresh=1`); await p.waitForFunction('window.__ready === true'); await sleep(500);
  const r = await ev(p, `(() => { const out = {}; for (const v of [false, true, undefined, 'no', 0]) { try { const el = document.createElement('jukebox-card'); el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', ...(v === undefined ? {} : { show_action_icons: v }) }); out[String(v)] = 'ok'; } catch (e) { out[String(v)] = e.message; } } return out; })()`);
  check('card accepts true, false, missing and junk show_action_icons without errors', r.true === 'ok' && r.false === 'ok' && r.undefined === 'ok' && r.no === 'ok' && r['0'] === 'ok', J(r));
  await p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} editor no-action-icons checks passed`);
process.exit(failures ? 1 : 0);
