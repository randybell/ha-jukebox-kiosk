/**
 * More than one player and queue (SOW 30 Nov 2026): which players this card may play on, which of them are active,
 * and which one the card has selected. Copies Music Assistant's app (frontend bbdc41f):
 *  - the players shown: helpers/players.ts playerVisible (enabled, not a capture-only source, not synced to or part of
 *    an active group, available, not hidden);
 *  - their order: by name, case and accents ignored (composables/useOrderedPlayers.ts comparePlayers, the name part);
 *  - active: playing or paused (helpers/players.ts isPlayerActive);
 *  - the start pick: the player picked last, else the first active one, else the first one
 *    (layouts/default/PlayerSelect.vue selectDefaultPlayer); a stopped player stays selected, and a new pick is made
 *    only when the selected one is gone (PlayerSelect.vue checkDefaultPlayer).
 * Everything comes from Music Assistant's live feed; names are Music Assistant's. Home Assistant only supplies the
 * entity each player is played through (its registry id map). No player is named here.
 * Pure: no DOM, no hass. Unit-tested in test/unit/multi-player.unit.mjs.
 */
import type { JukeboxCardConfig } from '../types';
import type { MaPlayer, Players, PlayerIds } from './model';

/** One player or group the card can play on. */
export interface PlayTarget {
  /** Music Assistant player id */
  id: string;
  /** its Home Assistant media_player (plays go through Home Assistant's music_assistant.play_media) */
  entity: string;
  /** Music Assistant's name for it */
  name: string;
  /** Music Assistant's playback_state */
  state: string;
  /** Music Assistant's player type, as 'group' or 'player'. Only a dedicated group (type 'group') is 'group'. A stereo pair, a multi-channel set of speakers that play as one, or a speaker others are synced to is 'player'. */
  type: 'group' | 'player';
}

/** Music Assistant's playerVisible (playback targets): what its main player lists show (helpers/players.ts). hide_in_ui
 *  counts here, so the card's pills match those listings; rows on the Speakers tab follow groupMemberPickerVisible instead
 *  (a hidden member stays pickable there — do not "fix" the split). */
export function maShows(p: MaPlayer | undefined, players?: Players): boolean {
  if (!p || !p.enabled) return false;
  if (p.type === 'source') return false;
  if (p.synced_to && !staleLink(p, p.synced_to, players)) return false;
  if (p.active_group && !staleLink(p, p.active_group, players)) return false;
  if (!p.available) return false;
  if (p.hide_in_ui) return false;
  return true;
}
/**
 * jad30: a speaker just dropped from a group. Music Assistant's server sets a member's synced_to / active_group from the group
 * (models/player_state.py), but the feed delivers the group's player_updated and the speaker's own as separate events, so for a
 * moment (or for good, if the speaker's event is missed) the speaker still names a group or leader that no longer lists it in
 * its group_members. A link the other player does not confirm is stale: the speaker is not a member, and shows at once.
 * Without the other player in the feed the link is kept (Music Assistant's rule).
 */
function staleLink(p: MaPlayer, to: string, players?: Players): boolean {
  if (!players || to === p.player_id) return false;
  const other = players.get(to);
  return !!other && !other.group_members.includes(p.player_id);
}
/** Music Assistant's isPlayerActive: playing or paused */
export const maActive = (state: string | undefined) => state === 'playing' || state === 'paused';

const byName = (a: PlayTarget, b: PlayTarget) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/**
 * This card's players: `targets` (Groups to play on), or when that is empty every player Music Assistant shows. Each
 * must be one Music Assistant shows right now and have a Home Assistant entity to play through. Sorted by name.
 */
export function allowedTargets(c: Pick<JukeboxCardConfig, 'targets'>, players: Players, ids: PlayerIds): PlayTarget[] {
  const entOf = new Map<string, string>();
  for (const [ent, pid] of ids) if (!entOf.has(pid)) entOf.set(pid, ent);
  const listed = Array.isArray(c.targets) && c.targets.length
    ? c.targets.map((t) => ids.get(typeof t === 'string' ? t : t?.entity)).filter((x): x is string => !!x)
    : [...players.keys()];
  const out: PlayTarget[] = [];
  for (const id of new Set(listed)) {
    const p = players.get(id), entity = entOf.get(id);
    if (!entity || !maShows(p, players)) continue;
    out.push({ id, entity, name: p!.name, state: p!.playback_state, type: p!.type === 'group' ? 'group' : 'player' });
  }
  return out.sort(byName);
}
/** the playing or paused players on the card's list, same order */
export const activeTargets = (allowed: PlayTarget[]) => allowed.filter((t) => maActive(t.state));

/**
 * The selected player, Music Assistant's way: the one selected now while it is still on the list (a stopped player
 * stays selected); else this screen's last pick (`saved`, an entity) when it is on the list; else the Player setting (`player`) when it is on the list; else the first active
 * one; else the first one. undefined only when the list is empty.
 */
export function pickTarget(allowed: PlayTarget[], saved: string | undefined, current: string | undefined, player?: string): PlayTarget | undefined {
  return (current ? allowed.find((t) => t.id === current) : undefined)
    ?? (saved ? allowed.find((t) => t.entity === saved) : undefined)
    // the Player setting, in place of Music Assistant's "this device's own player"
    ?? (player ? allowed.find((t) => t.entity === player) : undefined)
    ?? activeTargets(allowed)[0] ?? allowed[0];
}

/** Groups to play on is set (a non-empty configured list). Missing or [] means every player Music Assistant shows. */
export const configuredList = (c: Pick<JukeboxCardConfig, 'targets'>) =>
  Array.isArray(c.targets) && c.targets.length > 0;

/** The first entity written in Groups to play on, if any. */
export function firstConfigured(c: Pick<JukeboxCardConfig, 'targets'>): string | undefined {
  if (!configuredList(c)) return undefined;
  for (const t of c.targets!) {
    const e = typeof t === 'string' ? t : t?.entity;
    if (typeof e === 'string' && e) return e;
  }
  return undefined;
}

/**
 * When the live feed is in and Groups to play on is set, but none of those is a Music Assistant player the card may
 * play on, the card has no players (not an empty list). Returns the first configured entity so the card can show its
 * existing missing / not-a-Music-Assistant-player warning, and does not fall back to the Player setting.
 * Otherwise undefined: the caller keeps the previous fallback (last pick or the Player setting).
 */
export function noPlayerFromList(
  c: Pick<JukeboxCardConfig, 'targets'>,
  allowed: { length: number },
  liveReady: boolean,
): string | undefined {
  if (!liveReady || !configuredList(c) || allowed.length) return undefined;
  return firstConfigured(c);
}

/**
 * jad26 (2 Dec 2026): Music Assistant's own flags say the Player can not be played on at all: it is not in Music
 * Assistant's list, is not available, is not enabled, is a capture-only source, or is hidden (hide_in_ui). These are the flags
 * of maShows that mean "not there". Hidden always counts, even when the player is busy in a group. synced_to and active_group
 * alone are not: that player is busy, not gone (Office inside Test Group, when it is not hidden). Home Assistant's state is never used here.
 */
export function maUnavailable(p: MaPlayer | undefined): boolean {
  return !p || !p.enabled || p.type === 'source' || !p.available || !!p.hide_in_ui;
}

/**
 * Q1 (2 Dec 2026: option A): Groups to play on is empty and the configured Player is gone, while the card is on, or
 * this screen saved, another usable player. That other pick never keeps the card working: the card reads "Not Available"
 * and does not switch to another player.
 */
export function otherPickKeepsCard(_pick: PlayTarget): boolean {
  return false;
}
