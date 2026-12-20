import { indexAt, type LyricLine } from '../lyrics/lrc';
import { formatDateWeekdayDay, formatTime } from '../datetime';
import type { LyricsStatus } from '../lyrics/store';
import type { HomeAssistant } from '../types';

export const TV_LYRICS_OFFSET_MS = 500;
const TV_SAVER_STATUS: Partial<Record<LyricsStatus, string>> = {
  none: 'No lyrics',
  error: 'Lyrics unavailable',
  loading: 'Looking for lyrics…',
};

export interface TvClock {
  language: string;
  time_zone: string;
  hour_cycle: 'h12' | 'h23';
}

export interface TvStatePayload {
  player: string;
  available: boolean;
  state: 'playing' | 'paused' | 'idle';
  track_key: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  duration: number;
  position: number;
  art: boolean;
  radio: boolean;
  lyrics: 'loading' | 'ready' | 'none' | 'error';
  clock: TvClock;
  server_time: number;
}

export interface TvLyricsPayload {
  track_key: string;
  kind: 'synced' | 'plain' | 'none' | 'loading' | 'error';
  lines?: LyricLine[];
}

/** Clock offset (ms) to add to local Date.now() so the TV matches Home Assistant's server_time. */
export function computeClockOffsetMs(serverTimeSec: number, localNowMs: number): number {
  if (!Number.isFinite(serverTimeSec)) return 0;
  return Math.round(serverTimeSec * 1000 - localNowMs);
}

/** Corrected Unix timestamp (ms) using the server clock offset. */
export function correctedNowMs(localNowMs: number, clockOffsetMs: number): number {
  return localNowMs + clockOffsetMs;
}

/** Local track position (seconds) between polls: advances while playing, holds still while paused, 0 when idle. */
export function interpolatedPosition(
  state: Pick<TvStatePayload, 'state' | 'position' | 'duration'> | null | undefined,
  receivedAtMs: number,
  nowMs: number,
): number {
  if (!state || state.state === 'idle') return 0;
  let pos = Number(state.position) || 0;
  if (state.state === 'playing') {
    const dt = (nowMs - receivedAtMs) / 1000;
    if (Number.isFinite(dt) && dt > 0) pos += dt;
  }
  const dur = Number(state.duration) || 0;
  return dur > 0 ? Math.max(0, Math.min(dur, pos)) : Math.max(0, pos);
}

/** Active synced lyric line index at positionSec with the card's default 500 ms offset. */
export function lyricIndexAt(lines: LyricLine[], positionSec: number, offsetMs = TV_LYRICS_OFFSET_MS): number {
  return indexAt(lines, positionSec + offsetMs / 1000);
}

/** Convert the server's clock settings into the minimal HomeAssistant shape src/datetime.ts expects. */
export function clockToHass(clock?: TvClock): HomeAssistant | undefined {
  if (!clock) return undefined;
  return {
    states: {},
    locale: {
      language: clock.language,
      time_format: clock.hour_cycle === 'h12' ? '12' : '24',
      time_zone: 'server',
    },
    config: {
      time_zone: clock.time_zone,
    },
  } as unknown as HomeAssistant;
}

export function formatTvTime(now: Date, clock?: TvClock): string {
  try { return formatTime(now, clockToHass(clock)); }
  catch { return now.toLocaleTimeString(); }
}

export function formatTvDate(now: Date, clock?: TvClock): string {
  try { return formatDateWeekdayDay(now, clockToHass(clock)); }
  catch { return ''; }
}

/** Build the minimal HomeAssistant object jb-lyrics (mode="saver") reads for position and playback state. */
export function tvHassForLyrics(
  player: string,
  state: TvStatePayload | null,
  receivedAtMs: number,
): HomeAssistant {
  const key = player || '_tv';
  if (!state || state.state === 'idle') {
    return { states: { [key]: { entity_id: key, state: 'idle', attributes: {} } } } as unknown as HomeAssistant;
  }
  return {
    states: {
      [key]: {
        entity_id: key,
        state: state.state,
        attributes: {
          media_position: Number(state.position) || 0,
          media_position_updated_at: new Date(receivedAtMs).toISOString(),
          media_duration: Number(state.duration) || 0,
        },
      },
    },
  } as unknown as HomeAssistant;
}

/** Status line shown on the TV screensaver when lyrics are enabled; undefined when lyrics=0 or not playing. */
export function tvLyricsStatusText(
  lyricsEnabled: boolean,
  playing: boolean,
  status: LyricsStatus,
): string | undefined {
  if (!lyricsEnabled || !playing) return undefined;
  return TV_SAVER_STATUS[status];
}
