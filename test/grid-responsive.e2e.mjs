// Phase 1.3: dashboard grid sizing (getGridOptions/getCardSize) and responsive section layouts across
// compact (320x400), wide (900x300), tall (400x700), and full (1024x600) containers.
// Usage: node test/grid-responsive.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 400) : ''}`); };
const J = JSON.stringify;

const SIZES = [
  { name: 'compact 320x400', w: 320, h: 400 },
  { name: 'wide 900x300', w: 900, h: 300 },
  { name: 'tall 400x700', w: 400, h: 700 },
  { name: 'full 1024x600', w: 1024, h: 600 },
];

const SECTIONS = [
  { name: 'now', cfg: { show_speakers: false, show_library: false, show_search: false, show_queue: false }, single: true },
  { name: 'speakers', cfg: { show_now_playing: false, show_library: false, show_search: false, show_queue: false }, single: true },
  { name: 'library', cfg: { show_now_playing: false, show_speakers: false, show_search: false, show_queue: false }, single: true },
  { name: 'queue', cfg: { show_now_playing: false, show_speakers: false, show_library: false, show_search: false }, single: true },
  { name: 'all', cfg: {}, single: false },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

try {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1`);
  await p.waitForFunction('window.__ready === true');

  // 1. Live element getGridOptions() & getCardSize()
  const gridMeta = await p.evaluate(() => {
    const full = document.createElement('jukebox-card');
    full.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group' });
    const single = document.createElement('jukebox-card');
    single.setConfig({
      type: 'custom:jukebox-card', entity: 'media_player.test_group',
      show_speakers: false, show_library: false, show_search: false, show_queue: false,
    });
    return {
      fullGrid: full.getGridOptions(), fullSize: full.getCardSize(),
      singleGrid: single.getGridOptions(), singleSize: single.getCardSize(),
    };
  });
  check('G1 full card getGridOptions does not force columns: full',
    gridMeta.fullGrid.columns === 12 && gridMeta.fullGrid.min_columns === 4 && gridMeta.fullSize === 12, J(gridMeta));
  check('G2 single-section card getGridOptions uses compact defaults',
    gridMeta.singleGrid.columns === 6 && gridMeta.singleGrid.rows === 6 && gridMeta.singleSize === 6, J(gridMeta));

  // 2. Responsive layout matrix: 4 container sizes x 5 section setups
  for (const sz of SIZES) {
    for (const sec of SECTIONS) {
      const m = await p.evaluate(async (sz, sec) => {
        const { hass } = await import('./mock-hass.js');
        document.body.innerHTML = '';
        const box = document.createElement('div');
        box.style.cssText = `width:${sz.w}px;height:${sz.h}px;position:relative;overflow:hidden;`;
        document.body.appendChild(box);
        const el = document.createElement('jukebox-card');
        el.setConfig({
          type: 'custom:jukebox-card',
          entity: 'media_player.test_group',
          rooms: [
            { name: 'Test Speaker 1', entity: 'media_player.living_room' },
            { name: 'Test Speaker 2', entity: 'media_player.kitchen' },
            { name: 'Test Speaker 3', entity: 'media_player.garage' },
          ],
          screensaver_minutes: 0,
          ...sec.cfg,
        });
        el.hass = hass;
        box.appendChild(el);
        await el.updateComplete;
        await new Promise((r) => setTimeout(r, 320));
        const sr = el.shadowRoot;
        const app = sr.querySelector('.app');
        const main = sr.querySelector('main.np');
        const nav = sr.querySelector('nav.tabs');
        const boxR = box.getBoundingClientRect();
        const appR = app.getBoundingClientRect();
        const mainR = main.getBoundingClientRect();
        const activeView = sr.querySelector('main.np > .view:not([hidden]) > *');

        // Section-specific geometry checks
        let secOk = true, secInfo = '';
        if (sec.name === 'now' || sec.name === 'all') {
          const nw = sr.querySelector('jb-now')?.shadowRoot;
          const btns = [...(nw?.querySelectorAll('.tp .tb') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0);
          // No overlapping transport buttons and all within container width
          let overlap = false, outX = false;
          for (let i = 0; i < btns.length; i++) {
            if (btns[i].left < boxR.left - 1 || btns[i].right > boxR.right + 1) outX = true;
            for (let j = i + 1; j < btns.length; j++) {
              if (btns[i].left < btns[j].right - 1 && btns[j].left < btns[i].right - 1 &&
                  btns[i].top < btns[j].bottom - 1 && btns[j].top < btns[i].bottom - 1) overlap = true;
            }
          }
          secOk = btns.length >= 3 && !overlap && !outX;
          secInfo = `btns=${btns.length} overlap=${overlap} outX=${outX}`;
        } else if (sec.name === 'speakers') {
          const spk = sr.querySelector('jb-speakers');
          const rows = spk?.shadowRoot?.querySelectorAll('.vr')?.length ?? 0;
          secOk = !!spk?.hasAttribute('open') && rows >= 1;
          secInfo = `open=${!!spk?.hasAttribute('open')} rows=${rows}`;
        } else if (sec.name === 'library') {
          // Phase 1.5: Library only has show_search: false, so it is the browse-only Library (no search box)
          const bv = sr.querySelector('jb-browse');
          const bvr = bv?.getBoundingClientRect();
          const qbar = sr.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar');
          secOk = !!bvr && bvr.width > 100 && bvr.right <= boxR.right + 1 && !qbar;
          secInfo = `browseW=${Math.round(bvr?.width ?? 0)} searchBox=${!!qbar}`;
        } else if (sec.name === 'queue') {
          const qv = sr.querySelector('jb-queue')?.shadowRoot;
          const hdr = qv?.querySelector('.qw, .qhead, .ql, .qr')?.getBoundingClientRect();
          secOk = !!hdr && hdr.width > 100;
          secInfo = `qW=${Math.round(hdr?.width ?? 0)}`;
        }

        // Phase 1.5: vertical clipping of Now Playing (transport buttons, volume row, title) inside the card and above the bottom bar
        let vert = null;
        if (sec.name === 'now' || sec.name === 'all') {
          const nw = sr.querySelector('jb-now')?.shadowRoot;
          const limit = nav ? nav.getBoundingClientRect().top : boxR.bottom;
          const inside = (e) => {
            if (!e) return false;
            const r = e.getBoundingClientRect();
            return r.height > 0 && r.top >= boxR.top - 1 && r.bottom <= limit + 1 && r.bottom <= boxR.bottom + 1;
          };
          const tbs = [...(nw?.querySelectorAll('.tp .tb') ?? [])].filter((b) => b.getBoundingClientRect().width > 0);
          const volRows = [...(nw?.querySelectorAll('.vol .vr') ?? [])];
          const small = tbs.filter((b) => { const r = b.getBoundingClientRect(); return r.width < 47.5 || r.height < 47.5; })
            .map((b) => `${b.className.split(' ')[1]}:${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
          const volBottoms = volRows.map((v) => Math.round(v.getBoundingClientRect().bottom));
          // Phase 1.6: the volume slider must keep a usable drag width (it was squeezed to ~9 px beside the transport buttons)
          const sliders = [...(nw?.querySelectorAll('.vol .vr.main .vs') ?? [])].filter((e) => e.getBoundingClientRect().height > 0);
          const sliderWidths = sliders.map((e) => Math.round(e.getBoundingClientRect().width));
          const sliderBox = sliders[0]?.getBoundingClientRect();
          vert = {
            transportInside: tbs.length >= 5 && tbs.every(inside),
            volumeInside: volRows.length >= 1 && volRows.every(inside),
            titleInside: inside(nw?.querySelector('.ti')),
            artistInside: inside(nw?.querySelector('.sub')),
            progressInside: inside(nw?.querySelector('.prog')),
            buttonsBigEnough: small.length === 0,
            small, volBottoms, limit: Math.round(limit),
            sliderWidths,
            sliderWideEnough: sliders.length >= 1 && sliderWidths.every((w) => w >= 100),
            sliderInside: !!sliderBox && sliderBox.left >= boxR.left - 1 && sliderBox.right <= boxR.right + 1,
            volTop: volRows.length ? Math.round(volRows[0].getBoundingClientRect().top) : null,
          };
        }

        return {
          vert,
          hMatch: Math.abs(appR.height - boxR.height) <= 2,
          wMatch: Math.abs(appR.width - boxR.width) <= 2,
          appOverX: app.scrollWidth > app.clientWidth + 1,
          mainOverX: main.scrollWidth > main.clientWidth + 1,
          viewOverX: activeView ? activeView.scrollWidth > activeView.clientWidth + 1 : false,
          hasNav: !!nav,
          mainH: Math.round(mainR.height),
          appH: Math.round(appR.height),
          boxH: Math.round(boxR.height),
          secOk, secInfo,
        };
      }, sz, sec);

      const navOk = sec.single ? !m.hasNav : m.hasNav;
      check(`${sz.name} [${sec.name}]: fits container with zero horizontal overflow`,
        m.hMatch && m.wMatch && !m.appOverX && !m.mainOverX && !m.viewOverX && navOk && m.secOk,
        J(m));
      if (sz.name === 'wide 900x300' && m.vert) {
        const v = m.vert;
        check(`wide 900x300 [${sec.name}]: title, artist, progress, transport buttons and volume row fully inside the card${sec.name === 'all' ? ' and above the bottom bar' : ''}, touch buttons >= 48px`,
          v.transportInside && v.volumeInside && v.titleInside && v.artistInside && v.progressInside && v.buttonsBigEnough, J(v));
        check(`wide 900x300 [${sec.name}]: volume slider is at least 100px wide and inside the card (slider widths ${J(v.sliderWidths)}, volume row top ${v.volTop}, bottom ${J(v.volBottoms)}, limit ${v.limit})`,
          v.sliderWideEnough && v.sliderInside && v.volumeInside, J(v));
        console.log(`MEASURED wide 900x300 [${sec.name}]: slider widths ${J(v.sliderWidths)} px; volume row top ${v.volTop}, bottom ${J(v.volBottoms)}; bottom limit ${v.limit}`);
      }
    }
  }

  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} grid-responsive e2e checks passed`);
process.exit(failures ? 1 : 0);
