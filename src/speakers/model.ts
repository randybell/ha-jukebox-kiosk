/**
 * Speakers (0.5.0): pure helpers, no DOM, no hass calls. Unit-tested in test/unit/speakers.unit.mjs.
 *
 * Music Assistant facts this relies on (MA 2.10 player dicts, as players/all and the live feed send them):
 *  - group players (provider sync_group, type 'group'): static groups have static_group_members and no 'set_members'
 *    feature; dynamic groups support 'set_members' and have static_group_members = [] (their configured members are
 *    only a starting list, applied when the group powers on).
 *  - speakers (type 'player'): the native leader has synced_to null and group_members = [itself, ...]; members have
 *    synced_to = leader and empty group_members / can_group_with. active_group = the group that holds them.
 *  - a group can't contain a group. Groups may overlap; the last one to start takes the speakers.
 * Live MA 2.10.9 (0.5.0 test run): config/players/get → values.group_members.value is a dynamic group's default list
 * (dynamic_members true); players/get group_members is the current list, also while idle; static_group_members is [] on
 * dynamic groups. set_members on an idle dynamic group answers 200 and the speaker stays idle. Dropping a non-leader takes
 * ~1 s with no gap; dropping the leader re-forms on the next member after ~5.9 s of silence; transfer is ~4.7 s of silence
 * and the source stops by itself.
 * #99: HA entities are tied to MA players only by the MA player id in HA's entity registry (see PlayerIds).
 */
import type { HomeAssistant, JukeboxCardConfig, PresetConfig, RoomConfig, TargetConfig } from '../types';
import { isMaPlayer } from '../ma-player';

export interface MaPlayer {
  player_id: string;
  provider: string;
  type: string;
  name: string;
  available: boolean;
  powered: boolean | null;
  playback_state: string;
  group_members: string[];
  static_group_members: string[];
  can_group_with: string[];
  synced_to: string | null;
  active_group: string | null;
  supported_features: string[];
  volume_level: number | null;
  current_media?: { title?: string; artist?: string; uri?: string } | null;
  /* 2.6 groundwork: the rest of the Music Assistant fields the Build 3 Speakers panel needs (models 1.1.205 player.py),
   * carried by the live feed and kept here. Nothing in Build 1 reads them. */
  /** MA's group volume (0-100) of a group or a sync leader, null when MA has none */
  group_volume: number | null;
  group_volume_muted: boolean | null;
  /** 'none', 'native', or the id of the control MA uses (PLAYER_CONTROL_*) */
  volume_control: string;
  mute_control: string;
  enabled: boolean;
  hide_in_ui: boolean;
  /** MA: the player belongs to one device (a web or app client); with hide_in_ui, MA never offers it as a group member */
  private?: boolean;
}
export type Players = Map<string, MaPlayer>;
export type Kind = 'static' | 'dynamic' | 'player';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
/** MA player dicts (the live feed; the same shape as players/all) → Map by player_id. Accepts a list or {items}. Unknown
 *  shapes give an empty map. Nothing is filtered on hide_in_ui or enabled (that is Build 3's list filtering). */
export function parsePlayers(raw: unknown): Players {
  const list: any[] = Array.isArray(raw) ? raw : Array.isArray((raw as any)?.items) ? (raw as any).items : [];
  const m: Players = new Map();
  for (const p of list) {
    if (!p || typeof p.player_id !== 'string') continue;
    const st = String(p.playback_state ?? p.state ?? 'idle');
    m.set(p.player_id, {
      player_id: p.player_id, provider: String(p.provider ?? ''), type: String(p.type ?? 'player'),
      name: String(p.display_name || p.name || p.player_id), available: p.available !== false, powered: p.powered ?? null,
      playback_state: st, group_members: arr(p.group_members), static_group_members: arr(p.static_group_members),
      can_group_with: arr(p.can_group_with), synced_to: typeof p.synced_to === 'string' ? p.synced_to : null,
      active_group: typeof p.active_group === 'string' ? p.active_group : null,
      supported_features: arr(p.supported_features), volume_level: typeof p.volume_level === 'number' ? p.volume_level : null,
      current_media: p.current_media && typeof p.current_media === 'object' ? p.current_media : null,
      group_volume: typeof p.group_volume === 'number' ? p.group_volume : null,
      group_volume_muted: typeof p.group_volume_muted === 'boolean' ? p.group_volume_muted : null,
      volume_control: typeof p.volume_control === 'string' ? p.volume_control : 'none',
      mute_control: typeof p.mute_control === 'string' ? p.mute_control : 'none',
      enabled: p.enabled !== false, hide_in_ui: p.hide_in_ui === true, private: p.private === true,
    });
  }
  return m;
}

/** static / dynamic group or a plain player. A config that says dynamic_members false wins (live: set_members on a static
 *  group answers 500 "Player X does not support group commands", so the card never sends it there). */
export function kindOf(p?: MaPlayer, cfg?: GroupConfig): Kind {
  if (!p || p.type !== 'group') return 'player';
  if (cfg?.dynamic === false) return 'static';
  return p.supported_features.includes('set_members') && !p.static_group_members.length ? 'dynamic' : 'static';
}
/**
 * A plain player (one speaker) whose sync Music Assistant lets you edit: MA's frontend canEditPlayerGroup
 * (src/helpers/players.ts, main 1 Dec 2026): it supports set_members and lists players it can group with, or already has
 * members besides itself that are not static. A speaker synced to another one lists none, so it can't.
 */
export function canLeadSync(p?: MaPlayer): boolean {
  return !!p && p.type !== 'group' && p.supported_features.includes('set_members')
    && (p.can_group_with.length > 0 || p.group_members.some((id) => id !== p.player_id && !p.static_group_members.includes(id)));
}
/** The speakers a plain player plays with: itself first, then the ones synced to it (MA's PlayerBarGroupControl.vue groupMembers:
 *  its group_members plus itself; an offline member stays listed so it can still be dropped). */
export function syncMembersOf(p: MaPlayer | undefined, players: Players): string[] {
  if (!p) return [];
  return [p.player_id, ...new Set(p.group_members.filter((id) => id !== p.player_id && players.get(id)?.type !== 'group'))];
}
/**
 * May speaker `c` join the sync of plain player `lead`? MA's frontend groupCandidates (PlayerBarGroupControl.vue, also
 * PlayerGroupMembers.vue): available, shown in the member picker (not hide_in_ui together with private), not a source or an
 * unknown type, not a group, no active_group other than the leader, and in the leader's can_group_with. A speaker synced to
 * another leader may join: MA's server ungroups it from that leader first (controllers/players.py _handle_set_members).
 */
export function canJoinSync(c: MaPlayer | undefined, lead: MaPlayer | undefined): boolean {
  if (!c || !lead || c.player_id === lead.player_id) return false;
  return c.available && !(c.hide_in_ui && c.private) && c.type !== 'unknown' && c.type !== 'source' && c.type !== 'group'
    && (!c.active_group || c.active_group === lead.player_id) && lead.can_group_with.includes(c.player_id);
}
export const isPlaying = (p?: MaPlayer | null) => !!p && p.playback_state === 'playing';
/** playing, paused or re-forming: the group holds its speakers */
export const isActive = (p?: MaPlayer | null) => !!p && ['playing', 'paused', 'buffering'].includes(p.playback_state);
/** Speakers a group is playing on now (static groups that are off: their fixed list). */
export function membersOf(g: MaPlayer | undefined, players: Players): string[] {
  if (!g) return [];
  if (g.type !== 'group') return [g.player_id];
  const live = g.group_members.filter((id) => players.get(id)?.type !== 'group');
  return live.length ? live : kindOf(g) === 'static' ? g.static_group_members : [];
}
/** #101: speakers a target plays on, for the pill: a plain speaker that leads a sync (MA: synced_to null, group_members =
 *  [itself, ...]) counts itself plus the speakers synced to it; anything else as membersOf. */
export function pillMembers(g: MaPlayer | undefined, players: Players): string[] {
  if (!g || g.type === 'group' || g.synced_to || g.group_members.length < 2) return membersOf(g, players);
  return [g.player_id, ...g.group_members.filter((id) => id !== g.player_id && players.get(id)?.type !== 'group')];
}
/** #105: two Home Assistant media players play the same item: the same media_content_id (Music Assistant's item uri)
 *  and, when both name one, the same active_queue (an MA group and its speakers report the group's queue). */
export function sameItem(a: { attributes?: Record<string, any> } | undefined, b: { attributes?: Record<string, any> } | undefined): boolean {
  const x = a?.attributes, y = b?.attributes;
  const id = x?.media_content_id;
  if (typeof id !== 'string' || !id || y?.media_content_id !== id) return false;
  const qa = x?.active_queue, qb = y?.active_queue;
  return !(typeof qa === 'string' && qa && typeof qb === 'string' && qb && qa !== qb);
}
/**
 * Speakers on the pill. HA's media_player for a Music Assistant sync group can report group_members: [] while
 * it plays (live 2026.10, dynamic group): then use MA's own member list, else the biggest room that plays the same
 * item (sameItem), else 1. 0 = not playing.
 */
export function liveCount(ent: { state?: string; attributes?: Record<string, any> } | undefined, store: string[] | undefined,
  rooms: Array<{ state?: string; attributes?: Record<string, any> } | undefined>): number {
  if (!ent || !['playing', 'paused', 'buffering'].includes(ent.state ?? '')) return 0;
  // 0.7.12: Music Assistant's own member list first, the same one the Speakers panel counts and lists; Home Assistant's
  // group_members can lag or list only the leader (live: "1 speaker" on the pill, "4 speakers" in the panel)
  if (store?.length) return store.length;
  const gm = ent.attributes?.group_members;
  if (Array.isArray(gm) && gm.length) return gm.length;
  // #105: the same item by id, never by title (two different songs called "Intro" are not the same)
  const t = ent.attributes?.media_content_id;
  let n = 0;
  for (const r of rooms) {
    if (!r || !['playing', 'paused', 'buffering'].includes(r.state ?? '') || (t && !sameItem(ent, r))) continue;
    const g = r.attributes?.group_members;
    n = Math.max(n, Array.isArray(g) && g.length ? g.length : 1);
  }
  return n || 1;
}
/** The sync leader among a group's speakers (live: the first configured member leads; after it is removed the next one does). */
export function leaderOf(g: MaPlayer | undefined, players: Players): string | undefined {
  const ms = membersOf(g, players);
  if (!ms.length) return undefined;
  const lead = ms.find((id) => { const p = players.get(id); return !!p && !p.synced_to && p.group_members.length > 1; });
  if (lead) return lead;
  const to = ms.map((id) => players.get(id)?.synced_to).find((x) => !!x && ms.includes(x!));
  return to ?? ms[0];
}
/** The group currently holding a speaker (active and playing), other than `except`. */
export function holderOf(speaker: string, players: Players, except?: string): MaPlayer | undefined {
  const s = players.get(speaker);
  const cand = [s?.active_group, ...[...players.values()].filter((g) => g.type === 'group' && g.group_members.includes(speaker)).map((g) => g.player_id)];
  for (const id of cand) {
    if (!id || id === except) continue;
    const g = players.get(id);
    if (g && g.type === 'group' && isActive(g) && membersOf(g, players).includes(speaker)) return g;
  }
  return undefined;
}

/* ---------------- HA ↔ MA mapping (#99: by Music Assistant player id only, never by name) ---------------- */
/** HA entity → MA player id, from Home Assistant's entity registry (jukebox_kiosk/player_ids). Only Music Assistant players
 *  are in it: their registry unique_id is the MA player id (HA music_assistant/entity.py). */
export type PlayerIds = ReadonlyMap<string, string>;
export interface Room { entity: string; name: string; ma?: string }
/** rooms → MA player ids: a room's `ma_player` when it names a player Music Assistant has, else its entity's registry id.
 *  Rooms come from roomsOf, which keeps only Music Assistant players. */
export function mapRooms(rooms: Array<RoomConfig & { name?: string }>, players: Players, ids: PlayerIds): Room[] {
  return rooms.map((r) => {
    const ma = r.ma_player && players.has(r.ma_player) ? r.ma_player : ids.get(r.entity);
    // A room's own name in the card config is kept. Otherwise Music Assistant's name for that player (the same
    // source as groupName / nameOf). The entity id only when Music Assistant does not list the player.
    const name = r.name || (ma && players.get(ma)?.name) || r.entity.replace(/^media_player\./, '').replace(/_/g, ' ');
    return { entity: r.entity, name, ma };
  });
}
/** HA target entity → its MA player id (registry). undefined until the ids are read, and for anything that isn't a Music
 *  Assistant player. */
export function targetMa(entity: string, ids: PlayerIds): string | undefined {
  return ids.get(entity);
}
/** config/players/get → a group's configured members and dynamic_members flag (values.<key>.value); undefined when unreadable */
export interface GroupConfig { members: string[]; dynamic?: boolean }
export function parseGroupConfig(raw: unknown): GroupConfig | undefined {
  const v = (raw as any)?.values;
  if (!v || typeof v !== 'object') return undefined;
  const val = (k: string) => { const e = v[k]; return e && typeof e === 'object' && 'value' in e ? e.value : e; };
  const dm = val('dynamic_members');
  return { members: arr(val('group_members')), dynamic: typeof dm === 'boolean' ? dm : undefined };
}
export interface Target { entity: string; name: string; members?: string[] }
/** dynamic-mode targets: config `targets`, else every HA media_player that is an MA group/player with a queue, groups first.
 *  #99: only Music Assistant players (targets, their members and the card's own entity); anything else is left out quietly. */
export function targetsOf(c: JukeboxCardConfig, hass: HomeAssistant | undefined): Target[] {
  const nameOf = (e: string) => hass?.states[e]?.attributes?.friendly_name ?? e.replace(/^media_player\./, '').replace(/_/g, ' ');
  const ma = (e: string) => isMaPlayer(hass, e);
  if (Array.isArray(c.targets) && c.targets.length)
    return c.targets.map((t) => { const o: TargetConfig = typeof t === 'string' ? { entity: t } : t; return { entity: o.entity, name: o.name || nameOf(o.entity), members: o.members?.filter(ma) }; })
      .filter((t) => ma(t.entity));
  const out = Object.values(hass?.states ?? {}).filter((s) => ma(s.entity_id) && s.attributes?.mass_player_type === 'group')
    .map((s) => ({ entity: s.entity_id, name: nameOf(s.entity_id) }));
  const base = c.entity;
  if (base && ma(base) && !out.some((t) => t.entity === base)) out.unshift({ entity: base, name: nameOf(base) });
  return out;
}

/** "Volume only" (speaker_mode: fixed) is gone: every card works the way "Choose speakers" does. Whatever an old config
 *  says in speaker_mode is ignored (nothing is migrated or written back). */
export function alwaysChoose<T extends Partial<JukeboxCardConfig>>(c: T): T & { speaker_mode: 'dynamic' } {
  return { ...c, speaker_mode: 'dynamic' };
}

/* ---------------- permissions ---------------- */
type User = HomeAssistant['user'];
/** Grouping, moving and picking the target (dynamic mode only). A UI lock, not security: HA lets any user call these services. */
export function canGroup(c: JukeboxCardConfig, user: User): boolean {
  if (c.speaker_mode !== 'dynamic') return false;
  const g = c.grouping ?? 'admins';
  if (g === 'nobody') return false;
  if (g === 'everyone') return true;
  const list = (c.grouping_users ?? []).map((x) => String(x).toLowerCase());
  if (user && list.some((x) => x === String(user.id ?? '').toLowerCase() || x === String(user.name ?? '').toLowerCase())) return true;
  return !!user?.is_admin;
}
/** Volume and mute: everyone unless guest_access is 'none' (then only users who may group). */
export const canVolume = (c: JukeboxCardConfig, user: User) => (c.guest_access ?? 'volume') !== 'none' || canGroupAny(c, user);
/** like canGroup, but ignoring the mode (fixed-mode admins keep volume when guests are read-only) */
function canGroupAny(c: JukeboxCardConfig, user: User) { return canGroup({ ...c, speaker_mode: 'dynamic' }, user); }

/* ---------------- grouping plans ---------------- */
export interface Takeover {
  speaker: string;
  /** static: a fixed group stops entirely. dynamic: the speaker leaves (last → the group stops, leader → it restarts after a gap).
   *  solo: the speaker stops what it plays alone. hijack: the would-be leader leads another group, which is taken over whole. */
  kind: 'static' | 'dynamic' | 'solo' | 'hijack';
  group?: string;
  last?: boolean;
  leader?: boolean;
}
/**
 * What starting/joining `speakers` into `target` takes from other groups.
 * start = the target powers on with these speakers (speakers[0] becomes the leader): when that leader already leads a
 * playing group, MA keeps the whole native group, so the other group is hijacked (all its speakers switch over).
 */
export function takeovers(target: string | undefined, speakers: string[], players: Players, start = false): Takeover[] {
  const out: Takeover[] = [];
  const t = target ? players.get(target) : undefined;
  const inT = new Set(isActive(t) ? membersOf(t, players) : []);
  const taken = new Map<string, string[]>();
  for (const s of speakers) {
    if (inT.has(s)) continue;
    const h = holderOf(s, players, target);
    if (h) {
      const k = kindOf(h);
      const ms = membersOf(h, players);
      const took = [...(taken.get(h.player_id) ?? []), s]; taken.set(h.player_id, took);
      const lead = leaderOf(h, players) === s;
      if (start && lead && s === speakers[0]) { out.push({ speaker: s, kind: 'hijack', group: h.player_id, leader: true }); continue; }
      out.push({ speaker: s, kind: k === 'static' ? 'static' : 'dynamic', group: h.player_id,
        last: k !== 'static' && ms.every((m) => took.includes(m)), leader: lead });
      continue;
    }
    const p = players.get(s);
    if (p && isPlaying(p) && !p.synced_to) out.push({ speaker: s, kind: p.group_members.length > 1 ? 'hijack' : 'solo' });
  }
  return out;
}
/** Diff the current members into `want`. The leader is never removed unless allowed; the last speaker never. */
export function planMembers(cur: string[], want: string[], leader: string | undefined, allowLeaderDrop: boolean) {
  const add = want.filter((x) => !cur.includes(x));
  let remove = cur.filter((x) => !want.includes(x));
  const kept: string[] = [];
  if (!allowLeaderDrop && leader && remove.includes(leader)) { remove = remove.filter((x) => x !== leader); kept.push(leader); }
  if (!add.length && remove.length && remove.length >= cur.length) { const k = remove.pop()!; kept.push(k); }
  return { add, remove, kept };
}
/** Why a Drop is not offered, or '' when it is. */
export function dropBlock(target: MaPlayer | undefined, speaker: string, players: Players, allowLeaderDrop: boolean): '' | 'last' | 'leader' {
  const ms = membersOf(target, players);
  if (ms.length <= 1) return 'last';
  if (!allowLeaderDrop && isActive(target) && leaderOf(target, players) === speaker) return 'leader';
  return '';
}
/**
 * Presets shown in the panel: one per dynamic group whose default members MA reported (config/players/get).
 * When MA config can't be read (cfgs empty) there are none.
 */
export function maPresets(cfgs: Map<string, GroupConfig>, players: Players, rooms: Room[], targets: Target[], ids: PlayerIds): PresetConfig[] {
  const out: PresetConfig[] = [];
  const key = (t: string | undefined, ms: string[]) => `${t ?? ''}|${[...ms].sort().join(',')}`;
  const seen = new Set<string>();
  for (const t of targets) {
    const id = targetMa(t.entity, ids);
    const g = id ? players.get(id) : undefined, cfg = id ? cfgs.get(id) : undefined;
    if (!g || !cfg || kindOf(g, cfg) !== 'dynamic' || !cfg.members.length) continue;
    const members = cfg.members.map((m) => rooms.find((r) => r.ma === m)?.entity).filter((x): x is string => !!x);
    if (members.length !== cfg.members.length || seen.has(key(t.entity, members))) continue;
    seen.add(key(t.entity, members));
    out.push({ name: `${t.name} default`, members, target: t.entity });
  }
  return out;
}
/** preset → MA ids (rooms without a mapping are skipped) */
export function presetSpeakers(p: PresetConfig, rooms: Room[]): string[] {
  return p.members.map((e) => rooms.find((r) => r.entity === e)?.ma).filter((x): x is string => !!x);
}

/** One line per takeover for confirm dialogs. nameOf maps an MA id to a display name. */
export function takeoverText(t: Takeover, nameOf: (id: string) => string): string {
  const s = nameOf(t.speaker), g = t.group ? nameOf(t.group) : '';
  switch (t.kind) {
    case 'static': return `${g} stops: it is a fixed group, adding ${s} stops all of it.`;
    case 'hijack': return `${g} switches over: ${s} leads it, so all of ${g} switches.`;
    case 'solo': return `${s} stops what it is playing.`;
    default:
      if (t.last) return `${g} stops: ${s} is its last speaker.`;
      if (t.leader) return `${g} pauses briefly and restarts: ${s} leads it.`;
      return `${s} leaves ${g}; ${g} keeps playing.`;
  }
}

/** dynamic mode: what a room plays when it is not part of the current target ('' when it is, or idle) */
export function roomElsewhere(hass: HomeAssistant | undefined, target: string, room: string): string {
  const r = hass?.states[room], t = hass?.states[target];
  if (!r || !['playing', 'paused'].includes(r.state) || !r.attributes?.media_title) return '';
  const on = ['playing', 'paused', 'buffering'].includes(t?.state ?? '');
  const gm = t?.attributes?.group_members;
  // HA 2026.10 leaves group_members [] on an MA sync group: a room playing the group's item (#105: by id, not title) is
  // in it, not "elsewhere"
  const inT = on && Array.isArray(gm) && (gm.includes(room) || (!gm.length && sameItem(t, r)));
  return inT ? '' : `${r.state === 'paused' ? 'Paused: ' : ''}${r.attributes.media_title}`;
}

/** 0.6.3 Now Playing room state (from the speakers panel); kept here so it can be unit-tested */
export interface InlineRoomState { inT: boolean; where: string; busy?: string; leader: boolean; act?: { label: string; kind: string; dis: boolean } }
/** the line under a room name in Now Playing: '' for a plain member */
export function inlineLine(r: InlineRoomState): string {
  if (r.busy === 'in') return 'Joining…';
  if (r.busy === 'out') return 'Leaving…';
  if (r.inT) return r.leader ? 'Leads the group' : '';
  return r.where;
}
/** the round Drop (−) / Add (+) button: undefined = no button */
export function inlineButton(r: InlineRoomState, name: string): { add: boolean; label: string; dis: boolean } | undefined {
  const a = r.act;
  if (!a) return undefined;
  const add = !r.inT;
  const label = add ? (a.kind === 'take' ? `Add ${name} (${a.label.toLowerCase()})` : `Add ${name}`) : `Drop ${name}`;
  return { add, label, dis: a.dis };
}
/** Playback state for a player or group: Music Assistant's live feed when that feed is in, otherwise Home Assistant's. */
export function playStateOf(
  store: { loaded: boolean; live: { ready: boolean }; ids: PlayerIds; players: Players } | undefined,
  entity: string | undefined,
  haState: string | undefined,
): string | undefined {
  if (store?.loaded && store.live.ready && entity) {
    const pid = store.ids.get(entity);
    const st = pid ? store.players.get(pid)?.playback_state : undefined;
    if (st != null && st !== '') return st;
  }
  return haState;
}
/** the header pill reads as a control: "Playing on:" the selected group, then the speaker count */
export function pillPrefix(state: string | undefined): string {
  return state === 'playing' || state === 'buffering' ? 'Playing on:' : state === 'paused' ? 'Paused on:' : 'Speakers:';
}
/** The name on the header Playing on pill (the selected player). Same source as the Speakers tab master volume row. */
export function pillName(entity: string | undefined, hass: HomeAssistant | undefined): string {
  const ent = entity ? hass?.states[entity] : undefined;
  return (ent?.attributes?.friendly_name as string | undefined)
    ?? (entity ? entity.replace(/^media_player\./, '').replace(/_/g, ' ') : '');
}
/**
 * Music Assistant hides Clear queue when the queue has no items (frontend helpers/player_menu_items.ts:
 * the item shows only while `playerQueue.items > 0`). `active` is the queue the speaker plays (the live feed's
 * active_queues entry), `queues` the live queue list. Returns that queue id, or undefined when there is nothing to clear.
 */
export function queueToClear(active: string | null | undefined, queues: ReadonlyMap<string, { items: number }>): string | undefined {
  return active && (queues.get(active)?.items ?? 0) > 0 ? active : undefined;
}
/**
 * What a speaker is among Music Assistant's players: 'member' = synced to another speaker, or in a group it does not lead
 * (the group's sync leader is leaderOf); 'lead' = leads a native sync or a group; 'alone' = neither. undefined: no such player.
 */
export type PlayRole = 'alone' | 'lead' | 'member';
export function playRole(p: MaPlayer | undefined, players: Players): PlayRole | undefined {
  if (!p) return undefined;
  if (p.synced_to && p.synced_to !== p.player_id) return 'member';
  // jad30: Music Assistant's server sets active_group only while the group player is powered or has an active session
  // (models/player_state.py _active_group), and synced_to only for a native sync (resolve_synced_to). A playing group whose
  // members report active_group null and synced_to null still lists them in its group_members, so the group that holds the
  // speaker (holderOf, the same rule as the In / Leads lines) decides here too; otherwise every member read as 'alone'.
  const ag = p.active_group && p.active_group !== p.player_id ? players.get(p.active_group) : undefined;
  const g = ag?.type === 'group' ? ag : holderOf(p.player_id, players);
  if (g?.type === 'group') return leaderOf(g, players) === p.player_id ? 'lead' : 'member';
  return p.group_members.some((id) => id !== p.player_id) ? 'lead' : 'alone';
}
/**
 * Clear queue and Stop Playback share one display rule. Both buttons show only on a lead speaker or a solo player that is
 * playing or paused. Hide both on every other player — idle players, and players that are in a group but not leading it.
 */
export function showQueueActions(p: MaPlayer | undefined, players: Players): boolean {
  const role = playRole(p, players);
  return (role === 'lead' || role === 'alone') && (p!.playback_state === 'playing' || p!.playback_state === 'paused');
}
