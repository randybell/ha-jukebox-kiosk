// Usage: node test/speaker-count.e2e.mjs
// 0.7.12: the top-bar pill still counts Music Assistant's members, also when Everywhere is playing
// and Home Assistant reports group_members with only the leader. The Speakers / Zones tab no longer
// has a status line of its own.
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars', '--font-render-hinting=none'] });
const p = await b.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1 });
await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&spk=dyn&admin=1`); await p.waitForFunction('window.__ready === true'); await sleep(1500);
await p.evaluate(() => { const c = __card, e = c._config.entity, h = c.hass; const st = h.states[e];
  const one = [(st.attributes.group_members || [])[0] || 'media_player.living_room'];
  c.hass = { ...h, states: { ...h.states, [e]: { ...st, attributes: { ...st.attributes, group_members: one } } } };
  });
await sleep(400);
await p.evaluate(() => __card.shadowRoot.querySelector('.tab[data-tab="speakers"]').click()); await sleep(1200);
const txt = await p.evaluate(() => {
  const sr = __card.shadowRoot.querySelector('jb-speakers').shadowRoot;
  return {
    pill: __card.shadowRoot.querySelector('.pill b')?.textContent.trim(),
    head: !!sr.querySelector('.head, h2, .cnt'),
    inGroup: [...sr.querySelectorAll('[data-room] .where')].filter((el) => /^(In|Leads) /.test(el.textContent.trim())).length,
  };
});
const n = (t) => +(/(\d+) speaker/.exec(t || '')?.[1] ?? -1);
const ok = n(txt.pill) === 3 && !txt.head && txt.inGroup === 3;
console.log(`${ok ? 'PASS' : 'FAIL'}  the header pill counts MA's 3 members while HA lists only the leader; the tab has no status line and shows those 3 speakers in the group  — ${JSON.stringify(txt)}`);
console.log(`\n${ok ? 1 : 0}/1 speaker-count checks passed`);
await b.close(); process.exit(ok ? 0 : 1);
