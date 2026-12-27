/**
 * Now Playing URL (card editor): builds the ready-to-use address of the standalone read-only Now Playing page
 * (custom_components/jukebox_kiosk/tv.py: GET /api/jukebox_kiosk/tv?player=<player>[&lyrics=0]).
 * Editor-only helpers: nothing here reads or writes the card's saved config.
 */

export const NOW_PLAYING_PATH = '/api/jukebox_kiosk/tv';
/** Websocket commands (jukebox_kiosk integration) for the integration-wide on/off option. */
export const NP_GET = 'jukebox_kiosk/now_playing_url';
export const NP_SET = 'jukebox_kiosk/set_now_playing_url';

export const NOW_PLAYING_DESCRIPTION =
  'Opens a full-screen, read-only Now Playing display (album art, track info, and optional lyrics) on any TV, monitor, or browser on your local network without signing in. Nothing can be controlled or changed from that page.';

/** Options that change the address. Each one maps to the query parameter tv.py reads, so later options (for example a Karaoke mode) are one more entry. */
export interface NowPlayingUrlOptions {
  /** Show lyrics on the page. The page shows lyrics unless the address has lyrics=0, so off adds lyrics=0. Default off. */
  lyrics?: boolean;
}

interface QueryOption {
  key: keyof NowPlayingUrlOptions;
  param: string;
  /** query value to add for the chosen setting, or undefined to leave the parameter out */
  value: (on: boolean) => string | undefined;
}

const QUERY_OPTIONS: readonly QueryOption[] = [
  { key: 'lyrics', param: 'lyrics', value: (on) => (on ? undefined : '0') },
];

/** Full address: <origin>/api/jukebox_kiosk/tv?player=<encoded player> plus the option parameters. */
export function buildNowPlayingUrl(origin: string, player: string, opts: NowPlayingUrlOptions = {}): string {
  const base = String(origin ?? '').replace(/\/+$/, '') + NOW_PLAYING_PATH;
  const parts: string[] = [];
  const p = String(player ?? '').trim();
  if (p) parts.push('player=' + encodeURIComponent(p));
  for (const o of QUERY_OPTIONS) {
    const v = o.value(opts[o.key] === true);
    if (v !== undefined) parts.push(o.param + '=' + encodeURIComponent(v));
  }
  return parts.length ? base + '?' + parts.join('&') : base;
}

const PLATFORMS = ['music_assistant', 'jukebox_kiosk'];

/** Music Assistant players and Jukebox proxy media players known to Home Assistant (entity registry platform), sorted by entity id. */
export function nowPlayingPlayers(hass?: { states?: Record<string, unknown>; entities?: Record<string, { platform?: string }> }): string[] {
  const states = hass?.states ?? {};
  const ents = hass?.entities;
  if (!ents) return [];
  return Object.keys(states)
    .filter((id) => id.startsWith('media_player.') && PLATFORMS.includes(String(ents[id]?.platform ?? '')))
    .sort();
}

/** The player the address starts with: the card's configured player, else the first Music Assistant or Jukebox proxy player. */
export function defaultNowPlayingPlayer(
  cardEntity: unknown,
  hass?: { states?: Record<string, unknown>; entities?: Record<string, { platform?: string }> },
): string {
  const e = typeof cardEntity === 'string' ? cardEntity.trim() : '';
  return e || nowPlayingPlayers(hass)[0] || '';
}

/** Copy text: the browser clipboard when available (HTTPS), else a temporary text box and execCommand (local LAN HTTP). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext !== false) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the text box fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    const prev = document.activeElement as HTMLElement | null;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); prev?.focus?.(); }
    return ok;
  } catch {
    return false;
  }
}
