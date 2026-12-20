import { LitElement, html, css, nothing } from 'lit';
import { tokens, base } from '../styles';
import { defineElement } from '../define';
import { startMinuteClock } from '../datetime';
import { prefersReducedMotion, renderScreensaver, screensaverStyles } from '../screensaver';
import '../lyrics/lyrics-view';
import type { LyricsState, LyricsStore } from '../lyrics/store';
import type { JukeboxCardConfig } from '../types';
import {
  TV_LYRICS_OFFSET_MS,
  computeClockOffsetMs,
  correctedNowMs,
  formatTvDate,
  formatTvTime,
  tvHassForLyrics,
  tvLyricsStatusText,
  type TvLyricsPayload,
  type TvStatePayload,
} from './tv-state';

const POLL_MS = 2000;
const REQUEST_TIMEOUT_MS = 5000;

declare global {
  interface Window {
    __JB_TV_CONFIG__?: { player?: string; lyrics?: boolean; apiBase?: string };
  }
}

/** Minimal store adapter matching the subscribe() contract jb-lyrics reads. */
class TvLyricsSource {
  state: LyricsState = { status: 'idle', lines: [] };
  private subs = new Set<(s: LyricsState) => void>();

  subscribe(fn: (s: LyricsState) => void) {
    this.subs.add(fn);
    fn(this.state);
    return () => { this.subs.delete(fn); };
  }

  set(next: LyricsState) {
    this.state = next;
    this.subs.forEach((fn) => fn(next));
  }
}

/**
 * Standalone local-network TV screensaver page (<jb-tv-page>).
 * Shares the exact screensaver markup, styles, and jb-lyrics component with jukebox-card,
 * hides "Tap to close", and ignores all touch, mouse, and keyboard input.
 */
export class JbTvPage extends LitElement {
  static properties = {
    player: { type: String },
    lyricsEnabled: { type: Boolean },
    apiBase: { type: String },
    _state: { state: true },
    _receivedAt: { state: true },
    _now: { state: true },
    _artOk: { state: true },
    _artFailed: { state: true },
    _rm: { state: true },
    _lyricsState: { state: true },
  };

  player = '';
  lyricsEnabled = true;
  apiBase = '';

  private _state: TvStatePayload | null = null;
  private _receivedAt = 0;
  private _clockOffsetMs = 0;
  private _now = new Date();
  private _artOk = false;
  private _artFailed = false;
  private _artTrackKey = '';
  private _artImg?: HTMLImageElement;
  private _rm = prefersReducedMotion();
  private _lyricsSource = new TvLyricsSource();
  private _lyricsState: LyricsState = { status: 'idle', lines: [] };
  private _lyricsTrackKey = '';
  private _lyricsResolved = false;

  private _pollTimer?: number;
  private _stateInFlight = false;
  private _lyricsInFlight = false;
  private _stopClock?: () => void;
  private _rmMql?: MediaQueryList;
  private _onRmChange = () => { this._rm = prefersReducedMotion(); };
  private _unsubLyrics?: () => void;

  connectedCallback() {
    super.connectedCallback();
    const cfg = window.__JB_TV_CONFIG__;
    if (cfg) {
      if (!this.player && typeof cfg.player === 'string') this.player = cfg.player;
      if (typeof cfg.lyrics === 'boolean') this.lyricsEnabled = cfg.lyrics;
      if (!this.apiBase && typeof cfg.apiBase === 'string') this.apiBase = cfg.apiBase;
    }
    this._unsubLyrics = this._lyricsSource.subscribe((s) => { this._lyricsState = s; });
    this._rmMql = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this._rm = !!this._rmMql?.matches;
    this._rmMql?.addEventListener?.('change', this._onRmChange);
    this._startClock();
    void this._pollState();
    this._pollTimer = window.setInterval(() => { void this._pollState(); }, POLL_MS);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.clearInterval(this._pollTimer);
    this._pollTimer = undefined;
    this._stopClock?.();
    this._stopClock = undefined;
    this._rmMql?.removeEventListener?.('change', this._onRmChange);
    this._unsubLyrics?.();
    this._unsubLyrics = undefined;
    if (this._artImg) {
      this._artImg.onload = null;
      this._artImg.onerror = null;
      this._artImg = undefined;
    }
  }

  private _startClock() {
    this._stopClock?.();
    const nowFn = () => correctedNowMs(Date.now(), this._clockOffsetMs);
    this._now = new Date(nowFn());
    this._stopClock = startMinuteClock((d) => { this._now = d; }, {
      now: nowFn,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
    });
  }

  private async _fetchWithTimeout(url: string): Promise<Response> {
    const ctrl = new AbortController();
    const id = window.setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
    } finally {
      window.clearTimeout(id);
    }
  }

  private _artUrl(trackKey: string): string {
    return `${this.apiBase}/api/jukebox_kiosk/tv/art?player=${encodeURIComponent(this.player)}&track=${encodeURIComponent(trackKey)}`;
  }

  private _clearPlayback() {
    this._state = null;
    this._artTrackKey = '';
    this._artOk = false;
    this._artFailed = false;
    this._lyricsTrackKey = '';
    this._lyricsResolved = false;
    this._lyricsSource.set({ status: 'idle', lines: [] });
  }

  private _ensureArt(trackKey: string, hasArt: boolean) {
    if (trackKey === this._artTrackKey) return;
    this._artTrackKey = trackKey;
    this._artOk = false;
    this._artFailed = !hasArt;
    if (this._artImg) {
      this._artImg.onload = null;
      this._artImg.onerror = null;
      this._artImg = undefined;
    }
    if (!hasArt) return;
    const img = new Image();
    this._artImg = img;
    const url = this._artUrl(trackKey);
    img.onload = () => {
      if (this._artTrackKey === trackKey) {
        this._artOk = true;
        this._artFailed = false;
      }
    };
    img.onerror = () => {
      if (this._artTrackKey === trackKey) {
        this._artOk = false;
        this._artFailed = true;
      }
    };
    img.src = url;
  }

  private async _pollState() {
    if (this._stateInFlight) return;
    if (!this.player) {
      this._clearPlayback();
      return;
    }
    this._stateInFlight = true;
    try {
      const url = `${this.apiBase}/api/jukebox_kiosk/tv/state?player=${encodeURIComponent(this.player)}`;
      const resp = await this._fetchWithTimeout(url);
      if (resp.status === 403 || resp.status === 404) {
        this._clearPlayback();
        return;
      }
      if (!resp.ok) {
        // 503 (MA offline / not loaded) or transient server error: keep last screen and keep polling.
        return;
      }
      const data = (await resp.json()) as TvStatePayload;
      const nowLocal = Date.now();
      const nextOffset = computeClockOffsetMs(data.server_time, nowLocal);
      const offsetShifted = Math.abs(nextOffset - this._clockOffsetMs) > 1000;
      this._clockOffsetMs = nextOffset;
      this._receivedAt = nowLocal;
      this._state = data;
      if (offsetShifted) {
        this._startClock();
      } else {
        this._now = new Date(correctedNowMs(nowLocal, this._clockOffsetMs));
      }

      const playing = data.available && (data.state === 'playing' || data.state === 'paused') && !!data.track_key;
      if (!playing || !data.track_key) {
        this._artTrackKey = '';
        this._artOk = false;
        this._artFailed = false;
        this._lyricsTrackKey = '';
        this._lyricsResolved = false;
        this._lyricsSource.set({ status: 'idle', lines: [] });
        return;
      }

      this._ensureArt(data.track_key, !!data.art);

      if (!this.lyricsEnabled) {
        this._lyricsSource.set({ status: 'off', lines: [] });
        return;
      }

      if (this._lyricsTrackKey !== data.track_key) {
        this._lyricsTrackKey = data.track_key;
        this._lyricsResolved = false;
        this._lyricsSource.set({ status: 'loading', lines: [] });
        void this._fetchLyrics(data.track_key, data);
      } else if (!this._lyricsResolved) {
        void this._fetchLyrics(data.track_key, data);
      }
    } catch {
      // Network error or timeout: keep last screen and continue polling silently.
    } finally {
      this._stateInFlight = false;
    }
  }

  private async _fetchLyrics(trackKey: string, state: TvStatePayload) {
    if (this._lyricsInFlight) return;
    this._lyricsInFlight = true;
    try {
      const url = `${this.apiBase}/api/jukebox_kiosk/tv/lyrics?player=${encodeURIComponent(this.player)}&track=${encodeURIComponent(trackKey)}`;
      const resp = await this._fetchWithTimeout(url);
      if (this._lyricsTrackKey !== trackKey) return;
      if (resp.status === 409) return;
      if (resp.status === 202) {
        this._lyricsSource.set({ status: 'loading', lines: [] });
        return;
      }
      if (resp.status === 502) {
        this._lyricsResolved = true;
        this._lyricsSource.set({ status: 'error', lines: [] });
        return;
      }
      if (!resp.ok) return;
      const body = (await resp.json()) as TvLyricsPayload;
      if (this._lyricsTrackKey !== trackKey) return;
      this._lyricsResolved = true;
      const lines = Array.isArray(body.lines) ? body.lines : [];
      const track = {
        key: trackKey,
        artist: state.artist || '',
        title: state.title || '',
        radio: !!state.radio,
        duration: Number(state.duration) || 0,
      };
      if (body.kind === 'synced') {
        this._lyricsSource.set({ status: 'synced', lines, track });
      } else if (body.kind === 'plain') {
        this._lyricsSource.set({ status: 'plain', lines, track });
      } else {
        this._lyricsSource.set({ status: 'none', lines: [], track });
      }
    } catch {
      // Network failure: retry on next poll cycle without clearing the screen.
    } finally {
      this._lyricsInFlight = false;
    }
  }

  render() {
    const s = this._state;
    const playing = !!s && s.available && (s.state === 'playing' || s.state === 'paused') && !!s.track_key;
    const title = playing ? (s!.title || undefined) : undefined;
    const artist = playing ? (s!.artist || undefined) : undefined;
    const pic = playing && s!.art && !this._artFailed && s!.track_key ? this._artUrl(s!.track_key) : undefined;
    const picOk = !!pic && this._artOk;

    const lyrOn = playing && this.lyricsEnabled;
    const ls = this._lyricsState.status;
    const showLyr = lyrOn && (ls === 'synced' || ls === 'plain');
    const statusText = tvLyricsStatusText(this.lyricsEnabled, playing, ls);

    const time = formatTvTime(this._now, s?.clock);
    const date = formatTvDate(this._now, s?.clock);
    const hassForLyrics = tvHassForLyrics(this.player, s, this._receivedAt);
    const cfgForLyrics = {
      entity: this.player || '_tv',
      lyrics_offset_ms: TV_LYRICS_OFFSET_MS,
      lyrics_seek: false,
    } as JukeboxCardConfig;

    return html`<div class="tv-root ${this._rm ? 'rm' : ''}">
      ${renderScreensaver({
        use: 'tv',
        state: 'on',
        playing,
        paused: playing && s!.state === 'paused',
        title,
        artist,
        pic,
        picOk,
        time,
        date,
        lyricsActive: showLyr,
        lyrics: showLyr
          ? html`<jb-lyrics class="sv-ly" mode="saver" .hass=${hassForLyrics} .config=${cfgForLyrics} .store=${this._lyricsSource as unknown as LyricsStore} ?active=${true}></jb-lyrics>`
          : nothing,
        lyricsStatus: ls,
        lyricsStatusText: statusText,
        showHint: false,
      })}
    </div>`;
  }

  static styles = [tokens, base, screensaverStyles, css`
    /* The TV page has no Home Assistant theme, so the theme text colours the shared lyrics read are missing here: upcoming synced
       lines (.ln uses --_inactive = --secondary-text-color) would fall back to the inherited near-black #212121. Supply the colours of
       Home Assistant's default dark theme, so the TV lyrics match the kiosk card under that theme. Only this page sets them. */
    :host { display: block; width: 100%; height: 100%; background: #000; color: #fff; font-family: var(--_font-body);
      --primary-text-color: #e1e1e1; --secondary-text-color: #9b9b9b; }
    .tv-root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
  `];
}

defineElement('jb-tv-page', JbTvPage);
