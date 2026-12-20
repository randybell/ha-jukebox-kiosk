import { html, css, nothing, type TemplateResult } from 'lit';
import { ART, hash } from './shared';
import type { LyricsStatus } from './lyrics/store';

/** The screensaver's reduced-motion class (.rm) follows the browser setting. */
export const prefersReducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Screensaver status line for lyrics states that have nothing to show (shown only when screensaver lyrics are on). */
export const SAVER_LYRICS_STATUS: Partial<Record<LyricsStatus, string>> = {
  none: 'No lyrics',
  error: 'Lyrics unavailable',
  loading: 'Looking for lyrics…',
};

export interface ScreensaverProps {
  use: 'saver' | 'stage' | 'tv';
  state: string;
  playing: boolean;
  paused: boolean;
  title?: string;
  artist?: string;
  pic?: string;
  picOk: boolean;
  time: string;
  date: string;
  lyrics?: TemplateResult | typeof nothing;
  lyricsActive?: boolean;
  lyricsStatus?: LyricsStatus;
  lyricsStatusText?: string;
  showHint?: boolean;
  onClose?: (e: Event) => void;
  onSwallow?: (e: Event) => void;
}

/** Shared full-screen screensaver markup used by both the kiosk card (screensaver/Stage) and the standalone TV page. */
export function renderScreensaver(p: ScreensaverProps): TemplateResult {
  const interactive = !!p.onClose;
  return html`<div class="amb ${p.use} ${p.state}"
      role=${interactive ? 'button' : nothing}
      aria-label=${interactive ? 'Close' : nothing}
      data-use=${p.use}
      @pointerdown=${p.onClose ?? nothing}
      @pointerup=${p.onSwallow ?? nothing}
      @click=${p.onSwallow ?? nothing}>
    ${p.playing && p.title ? p.pic
      ? html`<div class="sv-bg" style=${p.picOk ? `background-image:url("${p.pic.replace(/"/g, '%22')}")` : ''}></div>`
      : html`<div class="sv-bg noart" style=${`background:${ART[hash(String(p.title)) % ART.length]}`}></div>` : nothing}
    <div class="sv-drift ${p.lyricsActive ? 'has-ly' : ''}">
      <div class="sv-clock">${p.time}</div>
      <div class="sv-date">${p.date}</div>
      ${p.title ? html`<div class="sv-np"><span><b>${p.title}</b><small>${[p.artist, p.paused ? 'Paused' : ''].filter(Boolean).join(' · ')}</small></span></div>` : nothing}
      ${p.lyrics ?? nothing}
      ${p.lyricsStatusText ? html`<div class="sv-lys" role="status" data-status=${p.lyricsStatus ?? ''}>${p.lyricsStatusText}</div>` : nothing}
    </div>
    ${p.showHint !== false ? html`<div class="sv-hint">Tap to close</div>` : nothing}
  </div>`;
}

/** Shared screensaver / Stage CSS (fixed black canvas and white type; theme rules do not apply here). */
export const screensaverStyles = css`
  /* Screensaver / Stage: restored to e322336 look (fixed black canvas and white type). Theme rules do not apply here.
     color: #fff is set so the clock and title stay white now that the parent card uses theme body text. */
  .amb { position: absolute; inset: 0; z-index: 50; background: #000; color: #fff; overflow: hidden; cursor: none; touch-action: none; animation: svin 900ms ease both; }
  .amb.waking { animation: svout 340ms ease both; }
  @keyframes svin { from { opacity: 0 } to { opacity: 1 } }
  @keyframes svout { to { opacity: 0 } }
  .sv-bg { position: absolute; inset: -4%; background-size: cover; background-position: center; opacity: .85; filter: saturate(1.05);
    animation: kb 90s ease-in-out infinite alternate; }
  .sv-bg::after { content: ""; position: absolute; inset: 0; background: radial-gradient(90% 90% at 50% 50%, #0000 40%, #000a 100%), linear-gradient(#0000004d, #00000080); }
  .sv-bg.noart { inset: -10%; filter: blur(60px) saturate(1.2); opacity: .7; }
  @keyframes kb { from { transform: scale(1) translate(0, 0) } to { transform: scale(1.08) translate(-2%, 1.5%) } }
  .sv-drift { position: absolute; left: 8%; top: 12%; display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); animation: drift 240s ease-in-out infinite alternate; }
  @keyframes drift {
    0% { transform: translate(0, 0) } 25% { transform: translate(calc(70cqw - 100%), 18cqh) } 50% { transform: translate(28cqw, calc(64cqh - 100%)) }
    75% { transform: translate(calc(78cqw - 100%), 4cqh) } 100% { transform: translate(6cqw, calc(60cqh - 100%)) } }
  .amb { container-type: size; }
  .sv-clock { font-family: var(--_font-display); font-weight: 800; font-size: calc(clamp(72px, 16cqw, 200px) * .9); line-height: .95; letter-spacing: -.03em; font-variant-numeric: tabular-nums; text-shadow: 0 4px 40px #0008; }
  .sv-date { font-size: clamp(16px, 2.4cqw, 26px); color: #ffffffc0; font-weight: 600; }
  .sv-np { display: flex; align-items: center; gap: var(--ha-space-4, 16px); margin-top: var(--ha-space-4, 16px); max-width: min(1100px, 80cqw); }
  .sv-np span { display: flex; flex-direction: column; min-width: 0; }
  .sv-np b { font-family: var(--_font-display); font-size: clamp(26px, 4.2cqw, 60px); font-weight: 800; line-height: 1.12; text-shadow: 0 2px 24px #000a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sv-np small { font-size: clamp(17px, 2.4cqw, 32px); margin-top: var(--ha-space-1, 4px); text-shadow: 0 2px 16px #000a; color: #ffffffa8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sv-hint { position: absolute; bottom: 22px; left: 0; right: 0; text-align: center; font-size: 13px; letter-spacing: .14em; text-transform: uppercase; color: #ffffff55; }
  /* reduced motion: no drift and no Ken Burns. The text block still jumps (no animation) to one of 10 spots every 60 s, so a
     static screen can't burn in. The .rm class mirrors the media query so the dev harness/tests can force it. */
  @media (prefers-reduced-motion: reduce) { .sv-drift, .sv-bg { animation: none; } .sv-drift { animation: hop 600s step-end infinite; } }
  .rm .sv-drift, .rm .sv-bg { animation: none; } .rm .sv-drift { animation: hop 600s step-end infinite; }
  .rm { --_ly-slide: 0ms; } /* inherited into jb-lyrics: the screensaver lyrics move without sliding */
  @keyframes hop { 0% { transform: translate(0, 0) } 10% { transform: translate(calc(70cqw - 100%), 18cqh) } 20% { transform: translate(28cqw, calc(64cqh - 100%)) } 30% { transform: translate(calc(78cqw - 100%), 4cqh) } 40% { transform: translate(6cqw, calc(60cqh - 100%)) } 50% { transform: translate(calc(50cqw - 50%), 30cqh) } 60% { transform: translate(calc(74cqw - 100%), calc(66cqh - 100%)) } 70% { transform: translate(12cqw, 10cqh) } 80% { transform: translate(calc(60cqw - 100%), calc(40cqh - 50%)) } 90% { transform: translate(20cqw, calc(66cqh - 100%)) } 100% { transform: translate(0, 0) } }
  .sv-drift.has-ly .sv-clock { font-size: calc(clamp(56px, 10cqw, 140px) * .9); } /* #38: the clock 10% smaller (landscape) */
  .sv-ly { margin-top: var(--ha-space-4, 16px); width: min(820px, 72cqw); }
  .sv-lys { margin-top: var(--ha-space-4, 16px); font-size: clamp(12px, 1.1cqw, 15px); font-weight: 600; letter-spacing: .04em; color: #ffffff6b; text-shadow: 0 1px 8px #000a; white-space: nowrap; }
  /* Portrait (0.8.2, #38): what is playing leads and the clock steps back. Container-based (the shared view's own box is taller
     than wide), never a phone or device size, so landscape keeps every rule above exactly. Sizes come from HA's type scale
     (5xl is its top step; the big clock is a whole multiple of it) and grow fluidly with the screen width between those steps,
     the way the keyboard letters do (--kfs). A long title may use two lines instead of being cut off. */
  @container (orientation: portrait) {
    .sv-clock { font-size: clamp(calc(var(--ha-font-size-5xl, 40px) * 1.5), 10.5cqw, calc(var(--ha-font-size-5xl, 40px) * 3)); }
    .sv-drift.has-ly .sv-clock { font-size: clamp(calc(var(--ha-font-size-5xl, 40px) * 1.25), 8.5cqw, calc(var(--ha-font-size-5xl, 40px) * 2.5)); }
    .sv-date { font-size: clamp(var(--ha-font-size-xl, 20px), 3cqw, var(--ha-font-size-3xl, 28px)); }
    .sv-np { max-width: 84cqw; }
    .sv-np b { font-size: clamp(var(--ha-font-size-5xl, 40px), 6.2cqw, calc(var(--ha-font-size-5xl, 40px) * 1.5)); line-height: 1.1;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; }
    .sv-np small { font-size: clamp(var(--ha-font-size-3xl, 28px), 3.8cqw, var(--ha-font-size-5xl, 40px)); }
    .sv-lys { font-size: clamp(var(--ha-font-size-m, 14px), 1.8cqw, var(--ha-font-size-l, 16px)); }
  }
`;
