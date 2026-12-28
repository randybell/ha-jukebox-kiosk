import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { tokens, base } from './styles';
import { icon } from './icons';
import { mediaStyles, noFocus, roomsOf, fire, PressController, type MenuAction } from './shared';
import { throttle } from './slider';
import { sendVolume, sendMute } from './vol-send';
import './slider';
import type { HomeAssistant, JukeboxCardConfig, PresetConfig } from './types';
import { SpeakerError, timeouts, type SpeakerStore } from './speakers/ma';
import {
  mapRooms, targetMa, targetsOf, canGroup, canVolume, kindOf, isActive, isPlaying, membersOf, leaderOf, holderOf, canLeadSync, syncMembersOf, canJoinSync,
  takeovers, takeoverText, dropBlock, planMembers, presetSpeakers, pillName, queueToClear, showQueueActions, type MaPlayer, type PlayerIds, type Players, type Room, type Takeover, type Target,
} from './speakers/model';
import { defineElement } from './define';
import { AskHold } from './speakers/ask-hold';
import { RegroupSignal, REGROUP_MS, type RegroupState } from './speakers/regroup';

/**
 * Speakers / Zones (0.5.0 panel; a full tab since the Speakers / Zones change): the card's tab bar opens it, the header's Playing on pill and
 * Now Playing's Speakers button go to it. This element stays on the page whichever tab is in front: it owns the status chip, the
 * start questions and the regroup signal, and `open` only says the tab is showing.
 * fixed mode (default): a volume / mute mixer for the configured rooms, nothing else (no Music Assistant calls).
 * dynamic mode: pick the group the card plays on (Move = player_queues/transfer), join / drop / take speakers
 * (players/cmd/set_members), room presets. Grouping is a UI lock for allowed users only; guests get the mixer.
 * Changes are optimistic, time out, show a toast on failure and offer Undo for a few seconds.
 * 0.6.4: every grouping message (progress, done + Undo, errors, takeover questions) is ONE small status chip in the top-right
 * corner, under the header clock. No centred dialog unless `confirm_drop: true` (the 0.6.3 behaviour).
 */
interface Ask { title: string; sub?: string; lines: string[]; ok: string; danger?: boolean; resolve: (ok: boolean) => void }
export type { RegroupReason, RegroupState } from './speakers/regroup';
import { TEST_HOOKS } from './test-hooks';
interface Undo { label: string; run: () => Promise<void> }
const NO_IDS: PlayerIds = new Map();
/** the top-right status chip: info (auto-hides ~4 s), busy (until replaced), error, ask (an action button + dismiss) */
type ChipKind = 'info' | 'busy' | 'error' | 'ask';
interface Chip { text: string; kind: ChipKind; act?: { label: string; run: () => void }; n: number }
interface Pending<T> { v: T; t: number }
interface StatusOpts { kind?: ChipKind; undo?: Undo; act?: Chip['act']; ms?: number }
const UNDO_MS = 4000;
const CHIP_MS = 4000;
const ERROR_MS = 6000;
const ASK_MS = 6000;
const BUSY_MS = 15000;
const ms = (k: string, d: number) => (TEST_HOOKS ? Number((window as any)[k] ?? d) : d);
const chipMs = (kind: ChipKind, undo: boolean) => kind === 'busy' ? BUSY_MS : kind === 'error' ? ms('__jbErrorMs', ERROR_MS) : kind === 'ask' ? ms('__jbAskMs', ASK_MS)
  : undo ? ms('__jbUndoMs', UNDO_MS) : ms('__jbChipMs', CHIP_MS);
const HOLD_MS = 4000;
/** Grouping actions on the shared hold sheet. Always listed; only the current act is enabled. */
const HOLD_ACTIONS: ReadonlyArray<Pick<MenuAction, 'id' | 'icon' | 'label'>> = [
  { id: 'join', icon: 'plus', label: 'Join' },
  { id: 'drop', icon: 'minus', label: 'Drop' },
];
/** Music Assistant's own Clear queue: its label (translation `queue_clear`) and its icon (mdi-cancel). */
const CLEAR_ACTION: Pick<MenuAction, 'id' | 'icon' | 'label'> = { id: 'clear', icon: 'cancel', label: 'Clear queue' };
/** Music Assistant's Stop playback: its icon (mdi-stop); the label is "Stop Playback". */
const STOP_ACTION: Pick<MenuAction, 'id' | 'icon' | 'label'> = { id: 'stop', icon: 'stop', label: 'Stop Playback' };
/** The order of the pop-up rows above Cancel: Join, Drop, then Music Assistant's own menu order (Stop playback comes before Clear queue
 *  in player_menu_items.ts). Cancel stays the last row (the sheet adds it). */
const HOLD_ORDER: ReadonlyArray<string> = ['join', 'drop', 'stop', 'clear'];
/** cap for the regroup signal and the panel's "Regrouping…" window: the safety net's 18 s plus its 6 s grace. Play still clears it at once. Tests may shorten it through window.__jbRegroupMs. */
/** 1.0.1: Music Assistant 2.10.13 answers a leader drop only after it stopped the old leader (up to 5 s) and dissolved the
 *  group, which can pass the 8 s call limit on a slow speaker; the card confirms it on the live feed this long after the tap */
const LEADER_DROP_MS = 30000;
/** #1.0.1 leader-drop safety net: how long after the drop MA gets to restart the group itself before the card checks
 *  (MA 2.10.13, a recorded log: dissolve, re-form after ~9.6 s, the restart fails at ~14.4 s, idle-grace dissolve at ~24.4 s),
 *  and how much longer a group still re-forming (buffering) gets */
const RESUME_MS = 18000;
const RESUME_GRACE_MS = 6000;
const VOL_THROTTLE_MS = 200;

export class JbSpeakers extends LitElement {
  static properties = {
    hass: { attribute: false }, config: { attribute: false }, store: { attribute: false }, open: { type: Boolean, reflect: true }, keep: { type: Boolean },
    _ask: { state: true }, _chip: { state: true }, _busy: { state: true }, _optOut: { state: true }, _tick: { state: true },
  };
  hass?: HomeAssistant;
  config!: JukeboxCardConfig;
  store?: SpeakerStore;
  open = false;
  /** Redraw on Music Assistant player changes while the Speakers / Zones tab is closed too */
  keep = false;
  private _ask: Ask | null = null;
  private press = new PressController<Room>(this, () => {}, (r) => this.openHold(r));
  private _chip: Chip | null = null;
  private _chipN = 0;
  /** the pending chip question (false when it times out, is dismissed or replaced by another question) and any message
   * that arrived while it waits (Q62) */
  private _hold = new AskHold<{ text: string; o: StatusOpts }>();
  /** optimistic grouping: speaker (MA id) → 'in' | 'out', target entity → 'move' */
  private _busy = new Map<string, string>();
  /** 1.0.1: leader drops waiting for MA's confirmation: speaker (MA id) → its group and the drop's number */
  private _optOut = new Map<string, { group: string; n: number }>();
  private _optN = 0;
  private _tick = 0;
  /** after the leader is dropped (or joined back) MA re-forms the group: 'Regrouping…' on the panel, and the Now Playing signal */
  private _rgSig = new RegroupSignal(() => ms('__jbRegroupMs', REGROUP_MS), () => this.requestUpdate());
  /** the latest leader drop's safety net (a newer drop, or the card moving elsewhere, cancels an older one) */
  private _resumeN = 0;
  /** the speaker the latest safety net is for */
  private _resumeFor = '';
  /** 1.0.1: the background leader-drop work (confirmation wait, safety net) stops when the panel leaves the page */
  private _bg = new AbortController();
  private _unsub?: () => void;
  private _chipTimer?: number;
  private vol = new Map<string, Pending<number>>();
  private mute = new Map<string, Pending<boolean>>();
  private senders = new Map<string, ReturnType<typeof throttle<[number]>>>();
  private stateFns = new Set<() => void>();

  private get dynamic() { return this.config?.speaker_mode === 'dynamic'; }
  /** #99: HA entity → MA player id (HA's entity registry), read with the players */
  private get ids(): PlayerIds { return this.store?.ids ?? NO_IDS; }
  private get mayGroup() { return canGroup(this.config, this.hass?.user); }
  /** 0.6.4: confirm_drop: true brings back the 0.6.3 centred confirms (drop the leader, last speaker → Pause, adding from another group) */
  private get modal() { return this.config?.confirm_drop === true; }

  protected willUpdate(ch: PropertyValues) {
    // 2.5: the store follows Music Assistant's live feed for the whole card (started and stopped by the card); this only
    // redraws on its changes while the Speakers / Zones tab is open, or while Now Playing needs the regroup lock. No polling and no re-reading.
    if (ch.has('open') || ch.has('store') || ch.has('keep') || ch.has('config')) {
      const want = this.dynamic && !!this.store && (this.open || (this.keep && this.mayGroup));
      if (want) {
        if (!this._unsub) this._unsub = this.store!.onChange(() => this._tick++) as any;
        this.store!.useConfigs(); // the presets need each group's MA default
      } else { this._unsub?.(); this._unsub = undefined; }
    }
  }
  protected updated() { for (const f of this.stateFns) f();
    // an error too long for the chip scrolls inside it: it joins the Tab order only then, so the keyboard can scroll it
    const et = this.renderRoot.querySelector('.st.error .ct') as HTMLElement | null;
    if (et) { if (et.scrollHeight > et.clientHeight + 1) et.tabIndex = 0; else et.removeAttribute('tabindex'); } }
  /** 0.6.3: Now Playing re-renders when the panel state (MA players, busy, regrouping) would change the Play / Pause lock */
  onState(fn: () => void) { this.stateFns.add(fn); return () => this.stateFns.delete(fn); }
  /** 0.6.3 / 1.0.1: true while a leader-drop or join-back regroup we started is in progress (not ordinary buffering) */
  inlineRegrouping() { return this.inlineRegroup() != null; }
  /** Snapshot for Now Playing. null when nothing we started is in progress. */
  inlineRegroup(): RegroupState | null {
    if (!this.dynamic || !this.store?.loaded) return null;
    const x = this.ctx();
    const r = this._rgSig.record;
    if (!r || r.group !== x.tMa) return null;
    const mem = membersOf(x.tP, x.players), lead = leaderOf(x.tP, x.players);
    const leadPlaying = !!lead && x.players.get(lead)?.playback_state === 'playing';
    return this._rgSig.snapshot(x.c.entity, x.tP?.playback_state, mem, leadPlaying);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this._bg.abort();
    this._bg = new AbortController();
    this._resumeN++;
    this._optOut = new Map();
    this._rgSig.end();
    window.clearTimeout(this._chipTimer);
    this._unsub?.();
    this._unsub = undefined;
  }
  connectedCallback() { super.connectedCallback(); if (this.hasUpdated) this.requestUpdate('keep'); }

  /* ---------------- public: start confirmation (used by the card's start guard, panel open or not) ---------------- */
  ask(a: Omit<Ask, 'resolve'>): Promise<boolean> {
    this._ask?.resolve(false);
    return new Promise((resolve) => { this._ask = { ...a, resolve }; });
  }
  private answer(ok: boolean) { const a = this._ask; this._ask = null; a?.resolve(ok); }

  /** Lines for starting `target` (idle) with its starting speakers; [] when nothing is taken. */
  startTakeovers(entity: string, players: Players): { lines: string[]; list: Takeover[] } {
    const c = this.config, hass = this.hass;
    const t = targetsOf(c, hass).find((x) => x.entity === entity);
    const ma = targetMa(entity, this.ids);
    const g = ma ? players.get(ma) : undefined;
    if (!g || isActive(g)) return { lines: [], list: [] };
    const rooms = mapRooms(roomsOf(c, hass), players, this.ids);
    // starting speakers: the card's target members, else what Music Assistant lists for the idle group (live 2.10.9: its current
    // members), else MA's configured defaults (config/players/get); static groups: their fixed list
    const cfg = this.store?.configs.get(ma!);
    const would = t?.members?.length ? t.members.map((e) => rooms.find((r) => r.entity === e)?.ma).filter((x): x is string => !!x)
      : kindOf(g, cfg) === 'static' ? (g.static_group_members.length ? g.static_group_members : cfg?.members ?? g.group_members)
      : (() => { const now = g.group_members.filter((id) => players.get(id) && players.get(id)!.type !== 'group'); return now.length ? now : cfg?.members ?? []; })();
    const list = takeovers(ma, would, players, true);
    return { list, lines: list.map((x) => takeoverText(x, (id) => this.nameOf(id, players, rooms))) };
  }

  /* ---------------- helpers ---------------- */
  /** A speaker's name in the banners and In / Leads lines: Music Assistant's name for that player. A room's own name from the card config
   *  is kept (it is the row's label). Home Assistant's name is used only when Music Assistant does not list the player. */
  private nameOf(id: string, players: Players, rooms: Room[]) {
    const r = rooms.find((x) => x.ma === id);
    if (r && this.roomNamed(r.entity)) return r.name;
    const t = targetsOf(this.config, this.hass).find((x) => targetMa(x.entity, this.ids) === id);
    return players.get(id)?.name ?? r?.name ?? t?.name ?? id;
  }
  /** the card config gives this room a name of its own */
  private roomNamed(entity: string): boolean {
    return (this.config.rooms ?? []).some((o) => typeof o !== 'string' && o.entity === entity && !!o.name);
  }
  /** 0.6.4: show one status message in the top-right chip; it replaces whatever was there.
   * 0.6.5 (Q62): a pending question is only replaced by another question. Any other message that lands meanwhile (a late
   * "X joined · Undo" from an earlier change, a refresh error, …) waits and shows once the question is answered or times out;
   * before, it answered the question with "no". */
  private status(text: string, o: StatusOpts = {}) {
    const kind = o.kind ?? 'info';
    if (!this._hold.admit({ text, o }, kind === 'ask')) return;
    window.clearTimeout(this._chipTimer);
    const act = o.undo ? { label: 'Undo', run: () => void this.doUndo(o.undo!) } : o.act;
    const n = ++this._chipN;
    this._chip = { text, kind, act, n };
    const t = o.ms ?? chipMs(kind, !!o.undo);
    this._chipTimer = window.setTimeout(() => this.clearChip(n), t);
  }
  /** hide the chip (only if it still shows message n, when given) */
  private clearChip(n?: number) {
    if (n !== undefined && this._chip?.n !== n) return;
    window.clearTimeout(this._chipTimer); this._chip = null;
    this._hold.answer(false);
    const l = this._hold.release((v) => v.o.ms ?? chipMs(v.o.kind ?? 'info', !!v.o.undo));
    if (l) this.status(l.v.text, { ...l.v.o, ms: l.ms });
  }
  /** v0.7: a message from elsewhere in the card (hearts) in this one chip; it never replaces a pending question */
  notify(text: string, kind: 'info' | 'error' = 'info') { if (text) this.status(text, { kind }); }
  /** Q62 (tests): a question is waiting in the chip */
  get asking() { return this._hold.pending; }
  private toast(t: string) { this.status(t); }
  private fail(t: string) { this.status(t, { kind: 'error' }); }
  /** a non-modal question in the chip: true when its action is tapped before it hides */
  private chipAsk(text: string, ok: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.status(text, { kind: 'ask', act: { label: ok, run: () => { this._hold.answer(true); this.clearChip(); } } });
      this._hold.ask(resolve);
    });
  }
  private async doUndo(u: Undo) {
    this.status('Undoing…', { kind: 'busy' });
    try { await u.run(); this.toast('Undone'); } catch (e) { this.fail(`Undo did not work: ${errText(e)}`); }
  }
  private setBusy(k: string, v?: string) { const m = new Map(this._busy); if (v) m.set(k, v); else m.delete(k); this._busy = m; }
  /** #51 Esc (from the card): the question first, then an asking / error chip (the Speakers / Zones tab is not something Esc closes) */
  escape() {
    if (this._ask) this.answer(false);
    else if (this._chip && (this._chip.kind === 'ask' || this._chip.kind === 'error')) this.clearChip();
    else return false;
    return true;
  }

  /* ---------------- volume (same optimistic pattern as Now playing) ---------------- */
  private held<T>(m: Map<string, Pending<T>>, k: string, a: T, eq: (x: T, y: T) => boolean): T {
    const p = m.get(k);
    if (!p) return a;
    if (Date.now() - p.t > HOLD_MS || eq(a, p.v)) { m.delete(k); return a; }
    return p.v;
  }
  private volOf(id: string) { return this.held(this.vol, id, Number(this.hass?.states[id]?.attributes?.volume_level ?? 0), (x, y) => Math.abs(x - y) < 0.011); }
  private mutedOf(id: string) { return this.held(this.mute, id, !!this.hass?.states[id]?.attributes?.is_volume_muted, (x, y) => x === y); }
  private sendVol(id: string, v: number) { return sendVolume(this.hass, id, v).catch(() => this.fail('That did not work. Check the speaker.')); }
  private sender(id: string) {
    let s = this.senders.get(id);
    // 0.7.10: through sendVolume (kept while HA is disconnected, sent once on reconnect; notifyOnError=false)
    if (!s) { s = throttle((v: number) => { void this.sendVol(id, v); }, VOL_THROTTLE_MS); this.senders.set(id, s); }
    return s;
  }
  private onVol(id: string, e: CustomEvent, final: boolean) {
    const v = e.detail.value;
    this.vol.set(id, { v, t: Date.now() });
    if (final) { this.sender(id).flush(v); this.requestUpdate(); } else { this.sender(id)(v); const el = this.renderRoot.querySelector(`[data-room="${id}"] .vv, [data-main="${id}"] .vv`) as HTMLElement | null; if (el) el.dataset.v = String(Math.round(v * 100)); }
  }
  private toggleMute(id: string) {
    const v = !this.mutedOf(id);
    this.mute.set(id, { v, t: Date.now() }); this.requestUpdate();
    void sendMute(this.hass, id, v).catch(() => this.fail('That did not work. Check the speaker.'));
  }

  /* ---------------- grouping ---------------- */
  private ctx() {
    const c = this.config, hass = this.hass, players = this.store?.players ?? new Map();
    const rooms = mapRooms(roomsOf(c, hass), players, this.ids);
    const tMa = this.dynamic ? targetMa(c.entity!, this.ids) : undefined;
    const tP = tMa ? players.get(tMa) : undefined;
    const active = isActive(tP);
    const k = kindOf(tP, tMa ? this.store?.configs.get(tMa) : undefined);
    // a single speaker whose sync Music Assistant lets you edit leads its own sync, playing or not (MA canEditPlayerGroup)
    const kind: typeof k | 'leader' = k === 'player' && canLeadSync(tP) ? 'leader' : k;
    if (kind === 'leader') return { c, hass, players, rooms, tMa, tP, kind, active, members: syncMembersOf(tP, players), leader: tMa };
    // 1.0.1: a leader drop waiting for MA's confirmation has already left the card's list
    const members = (active ? membersOf(tP, players) : []).filter((id) => this._optOut.get(id)?.group !== tMa);
    let leader = active ? leaderOf(tP, players) : undefined;
    if (leader && !members.includes(leader)) leader = members[0];
    return { c, hass, players, rooms, tMa, tP, kind, active, members, leader };
  }
  private async confirmTakeovers(title: string, list: Takeover[], players: Players, rooms: Room[], ok: string) {
    if (!list.length) return true;
    const danger = list.some((t) => t.kind === 'static' || t.kind === 'hijack' || t.last);
    const lines = list.map((t) => takeoverText(t, (id) => this.nameOf(id, players, rooms)));
    // 0.6.4: the question sits in the top-right chip (tap its button to go ahead); confirm_drop: true keeps the dialog
    if (!this.modal) return this.chipAsk(lines.join(' '), ok);
    return this.ask({ title, lines, ok, danger });
  }
  /** Join (or take) a speaker into the current target. */
  async join(room: Room) {
    const x = this.ctx();
    if (x.kind === 'leader') { await this.joinSync(room, x); return; }
    if (!room.ma || !x.tMa || x.kind !== 'dynamic' || !x.active) return;
    const holder = holderOf(room.ma, x.players, x.tMa);
    const list = takeovers(x.tMa, [room.ma], x.players);
    const tName = this.nameOf(x.tMa, x.players, x.rooms);
    if (!(await this.confirmTakeovers(holder ? `Add ${room.name} from ${this.nameOf(holder.player_id, x.players, x.rooms)}?` : `Add ${room.name} to ${tName}?`,
      list, x.players, x.rooms, 'Add'))) return;
    const staticStop = !!holder && kindOf(holder) === 'static';
    const back = holder && kindOf(holder) === 'dynamic' && !list[0]?.last ? holder.player_id : undefined;
    this.cancelLeaderDrop(room.ma); // a pending leader drop of this speaker is over: this join is the newer action
    this.setBusy(room.ma, 'in');
    try {
      // a speaker that leads a playing static group is refused by set_members: stop that group first (it stops anyway)
      if (staticStop && leaderOf(holder, x.players) === room.ma) await this.store!.stop(holder!.player_id);
      await this.store!.setMembers(x.tMa, [room.ma], []);
      const ok = await this.store!.waitFor((p) => membersOf(p.get(x.tMa!), p).includes(room.ma!), timeouts().join);
      if (!ok) throw new SpeakerError('timeout', `${room.name} did not join`);
      const s = room.ma, t = x.tMa;
      this.status(`${room.name} joined ${tName}`, staticStop ? {} : { undo: { label: `${room.name} joined`, run: async () => { if (back) await this.store!.setMembers(back, [s], []); else await this.store!.setMembers(t, [], [s]); } } });
      if (this._rgSig.record?.speakerId === s) this._rgSig.markJoinSettled();
    } catch (e) {
      this.fail(`Couldn't add ${room.name}: ${errText(e)}`);
      if (this._rgSig.record?.speakerId === room.ma) this._rgSig.end();
    } finally { this.setBusy(room.ma); }
  }
  /**
   * Single speaker selected: join `room` to its sync like Music Assistant's app (players/cmd/set_members on the selected
   * speaker, which leads). A speaker synced to another leader is moved: MA ungroups it from that leader first.
   */
  private async joinSync(room: Room, x: ReturnType<JbSpeakers['ctx']>) {
    const p = room.ma ? x.players.get(room.ma) : undefined;
    if (!room.ma || !x.tMa || !canJoinSync(p, x.tP)) return;
    const s = room.ma, t = x.tMa, from = p?.synced_to && p.synced_to !== t ? p.synced_to : undefined;
    const tName = this.nameOf(t, x.players, x.rooms);
    this.setBusy(s, 'in');
    try {
      await this.store!.setMembers(t, [s], []);
      const ok = await this.store!.waitFor((ps) => syncMembersOf(ps.get(t), ps).includes(s), timeouts().join);
      if (!ok) throw new SpeakerError('timeout', `${room.name} did not join`);
      this.status(`${room.name} joined ${tName}`, { undo: { label: `${room.name} joined`, run: async () => { if (from) await this.store!.setMembers(from, [s], []); else await this.store!.setMembers(t, [], [s]); } } });
    } catch (e) {
      this.fail(`Couldn't add ${room.name}: ${errText(e)}`);
    } finally { this.setBusy(s); }
  }
  /** Single speaker selected: drop a speaker synced to it (players/cmd/set_members, remove). The selected speaker itself stays. */
  private async dropSync(room: Room, x: ReturnType<JbSpeakers['ctx']>) {
    if (!room.ma || !x.tMa || room.ma === x.tMa || !x.members.includes(room.ma)) return;
    const s = room.ma, t = x.tMa;
    this.setBusy(s, 'out');
    try {
      await this.store!.setMembers(t, [], [s]);
      const ok = await this.store!.waitFor((ps) => !syncMembersOf(ps.get(t), ps).includes(s), timeouts().join);
      if (!ok) throw new SpeakerError('timeout', `${room.name} did not leave`);
      this.status(`${room.name} left`, { undo: { label: `${room.name} left`, run: async () => { await this.store!.setMembers(t, [s], []); } } });
    } catch (e) {
      this.fail(`Couldn't drop ${room.name}: ${errText(e)}`);
    } finally { this.setBusy(s); }
  }
  async drop(room: Room) {
    const x = this.ctx();
    if (x.kind === 'leader') { await this.dropSync(room, x); return; }
    if (!room.ma || !x.tMa || x.kind !== 'dynamic' || !x.active) return;
    const allow = x.c.leader_drop !== 'block';
    const why = x.members.length <= 1 ? 'last' : dropBlock(x.tP, room.ma, x.players, allow);
    const tName = this.nameOf(x.tMa, x.players, x.rooms);
    if (why === 'last') {
      // MA would stop and dissolve the group: offer Pause instead (the queue and the speaker stay on the group)
      const playing = this.hass?.states[x.c.entity!]?.state === 'playing';
      if (!playing) { this.toast(`${room.name} is the last speaker in ${tName}. Add another speaker first.`); return; }
      // 0.6.4: no dialog. Dropping it would make MA stop and dissolve the group (the queue is not known to survive that and
      // Undo could not bring it back), so the chip offers Pause instead: the room and the queue stay; Undo plays again.
      const go = this.modal
        ? await this.ask({ title: `${room.name} is the last speaker`, lines: [`${tName} needs at least one speaker. Pause ${tName} instead? Its queue stays; tap Play to go on.`], ok: 'Pause' })
        : await this.chipAsk(`${room.name} is the last speaker in ${tName}`, 'Pause');
      if (go) {
        const e = x.c.entity!;
        void this.hass!.callService('media_player', 'media_pause', {}, { entity_id: e }).then(
          () => this.status(`${tName} paused`, { undo: { label: `${tName} paused`, run: async () => { await this.hass!.callService('media_player', 'media_play', {}, { entity_id: e }); } } }),
          () => this.fail('That did not work. Check the speaker.'));
      }
      return;
    }
    if (why === 'leader') { this.toast(`${room.name} leads ${tName}. Drop the other speakers first.`); return; }
    const isLeader = x.leader === room.ma;
    if (isLeader && this.modal && !(await this.ask({ title: `Drop ${room.name}?`, lines: [`${room.name} leads ${tName} now. Music Assistant hands ${tName} to the other speakers: they go quiet for a few seconds, then the queue plays on.`], ok: 'Drop' }))) return;
    if (isLeader) { this.dropLeader(room, x); return; }
    this.setBusy(room.ma, 'out');
    try {
      await this.store!.setMembers(x.tMa, [], [room.ma]);
      const ok = await this.store!.waitFor((p) => !membersOf(p.get(x.tMa!), p).includes(room.ma!), timeouts().join);
      if (!ok) throw new SpeakerError('timeout', `${room.name} did not leave`);
      const s = room.ma, t = x.tMa;
      this.status(`${room.name} left`, { undo: { label: `${room.name} left`, run: async () => { await this.store!.setMembers(t, [s], []); } } });
    } catch (e) {
      this.fail(`Couldn't drop ${room.name}: ${errText(e)}`);
    } finally { this.setBusy(room.ma); }
  }
  /**
   * 1.0.1 leader drop: the speaker leaves the card's list at once and the card stays usable. Music Assistant 2.10.13 answers
   * only after it stopped the old leader and dissolved the group (past the 8 s call limit on a slow speaker), so a timeout
   * is not a failure: the live feed confirms it (LEADER_DROP_MS after the tap), silently. A real MA error, or no change by
   * then, puts the speaker back with the failure message, unless a newer action took that speaker over meanwhile.
   */
  private dropLeader(room: Room, x: ReturnType<JbSpeakers['ctx']>) {
    const s = room.ma!, group = x.tMa!, entity = x.c.entity!, store = this.store!;
    const wasPlaying = x.tP?.playback_state === 'playing' && this.hass?.states[entity]?.state === 'playing';
    const n = ++this._optN;
    this.setOptOut(s, { group, n });
    if (wasPlaying) this._rgSig.start(group, s, 'leader-drop'); // MA re-forms a playing group on the next member: the status line and Now Playing signal follow it
    const mine = () => this._optOut.get(s)?.n === n;
    const out = (p: Players) => !membersOf(p.get(group), p).includes(s);
    const t0 = Date.now(), limit = ms('__jbLeaderDropMs', LEADER_DROP_MS), sig = this._bg.signal;
    void (async () => {
      try {
        try { await store.setMembers(group, [], [s]); } catch (e) {
          if (!(e instanceof SpeakerError) || e.code !== 'timeout') throw e;
        }
        const ok = await store.waitFor(out, Math.max(1, limit - (Date.now() - t0)), sig);
        if (sig.aborted) return; // the panel left the page: disconnectedCallback dropped the pending state
        if (!ok && (!store.loaded || this.store !== store)) { if (mine()) this.setOptOut(s); return; } // the card left: nothing to revert
        if (!ok) throw new SpeakerError('timeout', `${room.name} did not leave`);
        if (!mine()) return; // a join-back took the speaker over: no safety net (the regroup signal stays on as join-back)
        this.setOptOut(s);
        if (wasPlaying && out(store.players)) void this.resumeAfterDrop(group, entity, s);
      } catch (e) {
        if (sig.aborted || !mine()) return; // a newer action owns this speaker now, or the panel left the page
        this.setOptOut(s);
        if (this._rgSig.record?.speakerId === s) this._rgSig.end();
        this.fail(`Couldn't drop ${room.name}: ${errText(e)}`);
      }
    })();
  }
  /** 1.0.1: a join-back of a speaker whose leader drop is pending or just confirmed: the drop's pending state and
   *  its safety net end; the join owns the speaker now. The regroup signal stays on, flips to join-back, and the
   *  deadline starts again, so Now Playing keeps showing that a regroup is in progress until music is back (or the
   *  timeout, or a failed join). */
  private cancelLeaderDrop(s: string) {
    this.setOptOut(s);
    const x = this.ctx();
    const alreadyOut = !membersOf(x.tP, x.players).includes(s);
    this._rgSig.joinBack(s, alreadyOut);
    if (this._resumeFor === s) this._resumeN++;
  }
  private setOptOut(k: string, v?: { group: string; n: number }) { const m = new Map(this._optOut); if (v) m.set(k, v); else m.delete(k); this._optOut = m; }
  /**
   * 1.0.1 safety net after dropping the leader of a playing group: Music Assistant 2.10.13 dissolves the group, re-forms it
   * on the next member and restarts playback, but that restart can fail ("Can not resolve stream URL: Invalid PlayerMedia
   * data") and the group goes idle. Once MA has had its chance (RESUME_MS, plus RESUME_GRACE_MS while it is still
   * re-forming), the card sends one play to the group, only when the group is still not playing on its new leader, Up
   * next still has songs, the card is still on that group, and nobody paused it. MA's own restart arriving first skips it.
   */
  private async resumeAfterDrop(group: string, entity: string, old: string) {
    const n = ++this._resumeN, store = this.store;
    this._resumeFor = old;
    if (!store) return;
    const back = (p: Players) => {
      const g = p.get(group);
      if (!isPlaying(g)) return false;
      const mem = membersOf(g, p), lead = leaderOf(g, p);
      return !mem.includes(old) && (!lead || p.get(lead)?.playback_state === 'playing');
    };
    const sig = this._bg.signal;
    if (await store.waitFor(back, ms('__jbResumeMs', RESUME_MS), sig)) return;
    if (store.players.get(group)?.playback_state === 'buffering' && await store.waitFor(back, ms('__jbResumeGraceMs', RESUME_GRACE_MS), sig)) return;
    // the card left the page or moved on, a newer drop took over, or MA's restart came after all
    if (sig.aborted || n !== this._resumeN || !this.isConnected || this.store !== store || !store.loaded || this.config?.entity !== entity || back(store.players)) return;
    if (membersOf(store.players.get(group), store.players).includes(old)) return; // the dropped speaker is back in the group
    const st = this.hass?.states[entity]?.state;
    if (st === 'playing' || st === 'paused') return; // playing on, or someone paused it meanwhile
    if (!this.upNext(group)) return;
    try { await this.hass!.callService('media_player', 'media_play', {}, { entity_id: entity }); }
    catch (e) { console.warn('[jukebox-card] resume after the leader drop failed', e); }
  }
  /** Up next has songs: the group's queue (the live feed's active queue, else its own) has items after the current one */
  private upNext(group: string): boolean {
    const live = this.store?.live;
    if (!live?.ready) return false;
    const q = live.queues.get(live.activeQueue(group) ?? group);
    return !!q && q.items > (q.current_index ?? -1) + 1;
  }
  /** true while the target is re-forming: our own leader drop or join-back not yet answered by a playing leader, or MA says buffering */
  regrouping(x: { tMa?: string; tP?: MaPlayer; players: Players }): boolean {
    const r = this._rgSig.record;
    if (r && r.group === x.tMa) {
      const mem = membersOf(x.tP, x.players), lead = leaderOf(x.tP, x.players);
      const leadPlaying = !!lead && x.players.get(lead)?.playback_state === 'playing';
      if (this._rgSig.snapshot(undefined, x.tP?.playback_state, mem, leadPlaying) == null) return false;
      return true;
    }
    return x.tP?.playback_state === 'buffering';
  }
  /** Move what plays to another group (or just point the card there when nothing plays). */
  async move(to: Target, opts: { quiet?: boolean; undoable?: boolean } = {}): Promise<boolean> {
    const x = this.ctx();
    const from = x.c.entity!;
    if (to.entity === from) return true;
    if (!this.store?.loaded) await this.store?.ready();
    const y = this.ctx();
    const dMa = targetMa(to.entity, this.ids);
    if (!y.active || !y.tMa) { fire(this, 'jukebox-target', { entity: to.entity }); if (!opts.quiet) this.toast(`Now on ${to.name}`); return true; }
    if (!dMa) { this.fail(`${to.name} is not in Music Assistant`); return false; }
    const st = this.startTakeovers(to.entity, y.players);
    const fromName = this.nameOf(y.tMa, y.players, y.rooms);
    if (!(await this.confirmTakeovers(`Move to ${to.name}?`, st.list, y.players, y.rooms, 'Move'))) return false;
    this.setBusy(to.entity, 'move');
    // #104: the card stays on the source until the destination's queue is active, and the transfer names queues: the
    // queue the live feed says the source plays (Stage 1 rule; its player id only without the feed) → the destination
    // group's own queue (MA keys a player's queue by its player id)
    const live = this.store!.live;
    const queueOf = (pid: string) => (live.ready && live.followsQueues ? live.activeQueue(pid) : null) ?? pid;
    const started = (p: Players) => isActive(p.get(dMa)) && (!live.ready || !live.followsQueues || live.activeQueue(dMa) !== null);
    try {
      await this.store!.transfer(queueOf(y.tMa), dMa, true);
      const ok = await this.store!.waitFor(started, timeouts().move);
      if (!ok) throw new SpeakerError('timeout', `${to.name} did not start`);
      fire(this, 'jukebox-target', { entity: to.entity });
      const src = y.tMa;
      const lossy = st.list.some((t) => t.kind === 'static' || t.kind === 'hijack');
      const undo = opts.undoable !== false && !lossy ? { label: `Moved to ${to.name}`, run: async () => {
        await this.store!.transfer(queueOf(dMa), src, true); fire(this, 'jukebox-target', { entity: from });
      } } : undefined;
      if (!opts.quiet) this.status(`Moved to ${to.name}`, { undo });
      return true;
    } catch (e) {
      fire(this, 'jukebox-target', { entity: from }); // revert (the card is still on the source; kept for a late switch)
      this.fail(`Couldn't move to ${to.name}: ${errText(e)}. Still on ${fromName}.`);
      return false;
    } finally { this.setBusy(to.entity); }
  }
  async applyPreset(p: PresetConfig) {
    const targets = targetsOf(this.config, this.hass);
    if (!this.store?.loaded) await this.store?.ready();
    const dest = targets.find((t) => t.entity === (p.target ?? this.config.entity)) ?? targets[0];
    const x0 = this.ctx();
    const want = presetSpeakers(p, x0.rooms);
    const dMa = targetMa(dest.entity, this.ids);
    // one confirmation for everything this preset takes
    const list = dMa ? takeovers(dMa, want, x0.players, !isActive(x0.players.get(dMa))) : [];
    if (!(await this.confirmTakeovers(`Use ${p.name}?`, list, x0.players, x0.rooms, 'Use'))) return;
    this.setBusy('preset:' + p.name, 'run');
    try {
      if (dest.entity !== this.config.entity && !(await this.move(dest, { quiet: true, undoable: false }))) return;
      await this.updateComplete;
      const x = this.ctx();
      if (x.tMa && x.kind === 'dynamic' && x.active) {
        const plan = planMembers(x.members, want, x.leader, x.c.leader_drop !== 'block');
        if (plan.add.length || plan.remove.length) {
          for (const s of plan.add) { const h = holderOf(s, x.players, x.tMa); if (h && kindOf(h) === 'static' && leaderOf(h, x.players) === s) await this.store!.stop(h.player_id); }
          await this.store!.setMembers(x.tMa, plan.add, plan.remove);
          const ok = await this.store!.waitFor((pl) => { const m = membersOf(pl.get(x.tMa!), pl); return plan.add.every((s) => m.includes(s)) && plan.remove.every((s) => !m.includes(s)); }, timeouts().join);
          if (!ok) throw new SpeakerError('timeout', 'speakers did not follow');
        }
        if (plan.kept.length) this.toast(`${p.name}: kept ${plan.kept.map((s) => this.nameOf(s, x.players, x.rooms)).join(', ')} (leads ${dest.name})`);
        else this.toast(`${p.name} ready`);
      } else this.toast(`${p.name}: play something on ${dest.name} to start it`);
      for (const [e, pct] of Object.entries(p.volumes ?? {})) {
        const v = Math.max(0, Math.min(100, pct)) / 100;
        this.vol.set(e, { v, t: Date.now() });
        void this.sendVol(e, v);
      }
    } catch (e) {
      this.fail(`Couldn't apply ${p.name}: ${errText(e)}`);
    } finally { this.setBusy('preset:' + p.name); }
  }

  /* ---------------- render ---------------- */
  protected render() {
    if (!this.config) return nothing;
    const ask = html`${this.askTpl()}${this.chipTpl()}`;
    if (!this.open) return ask;
    const x = this.ctx();
    const user = this.hass?.user;
    const may = this.dynamic && this.mayGroup;
    const vol = canVolume(x.c, user);
    const tName = this.groupName(x);
    const grouping = may && (x.kind === 'dynamic' || x.kind === 'leader') && !!this.store?.loaded;
    let banner = '';
    if (!this.dynamic) banner = `${tName} always plays on these speakers. Set the volume per speaker here.`;
    else if (!may) banner = vol ? 'Volume only. Ask an admin to change speakers.' : 'Ask an admin to change speakers or volume.';
    else if (this.store?.error && !this.store.loaded) banner = `Music Assistant did not answer (${this.store.error}). Volume still works.`;
    else if (x.kind === 'static') banner = `${tName} is a fixed group in Music Assistant: no join or drop.`;
    else if (x.kind === 'dynamic' && !x.active && this.store?.loaded) banner = `${tName} is not playing. Start playback, then hold a speaker to join or drop.`;
    return html`<section class="tabv" aria-label="Speakers / Zones" data-mode=${this.dynamic ? 'dynamic' : 'fixed'} data-guest=${may ? 'no' : 'yes'}>
        <div class="body">
          <div class="stack">
          ${banner ? html`<p class="banner" data-kind=${!this.dynamic ? 'fixed' : !may ? 'guest' : x.kind}>${banner}</p>` : nothing}
          <div class="mix">
            <div class="rooms scroll" @scroll=${() => this.press.scrolled()}>${this.mainRow(x.c.entity!, x.c._targetName || pillName(x.c.entity, this.hass), vol)}${x.rooms.map((r) => this.roomRow(r, x, grouping, vol))}</div>
          </div>
          </div>
        </div>
      </section>${ask}`;
  }
  private mainRow(id: string, name: string, vol: boolean) {
    const muted = this.mutedOf(id), v = this.volOf(id);
    return html`<div class="vr main" data-main=${id}><div class="vi">
      <button class="vm" tabindex="-1" aria-label="${muted ? 'Unmute' : 'Mute'} ${name}" ?disabled=${!vol} @pointerdown=${noFocus} @click=${() => this.toggleMute(id)}>${icon(muted ? 'volmute' : 'vol')}</button>
      <span class="vn">${name}</span>
      <jb-slider class="vs" slop="8" .value=${muted ? 0 : v} ?disabled=${!vol} .label=${`${name} volume`}
        @jb-input=${(e: CustomEvent) => this.onVol(id, e, false)} @jb-change=${(e: CustomEvent) => this.onVol(id, e, true)}></jb-slider>
      <span class="vv" data-v=${muted ? '–' : String(Math.round(v * 100))}></span>
    </div></div>`;
  }
  private roomState(r: Room, x: ReturnType<JbSpeakers['ctx']>, grouping: boolean) {
    const st = this.hass?.states[r.entity];
    const off = !st || st.state === 'unavailable' || st.state === 'off';
    const busy = r.ma ? this._busy.get(r.ma) : undefined;
    let inT: boolean, where = '', act: { label: string; kind: string; fn: () => void; dis?: boolean } | undefined;
    const p = r.ma ? x.players.get(r.ma) : undefined;
    // jad26: once Music Assistant's list is in, a room speaker Music Assistant does not list, or lists as available:false,
    // enabled:false or a capture-only source, or one missing from Home Assistant, reads "Not Available" and can't be joined,
    // dropped or held. hide_in_ui is ignored on a row (do not "fix" this): Music Assistant's own frontend uses playerVisible
    // for the main listings (helpers/players.ts) and groupMemberPickerVisible for group membership, which says "Hiding a player
    // only removes it from the main listings, so it stays pickable here". The card's pills match the main list (hide_in_ui
    // counts); rows match group membership (hidden members stay on the row).
    if (this.dynamic && this.store?.loaded && r.ma && this.hass && (!p || !p.available || !p.enabled || p.type === 'source'
      || (Object.keys(this.hass.states).length > 0 && !st))) {
      return { inT: false, where: 'Not Available', act: undefined, busy: undefined, off: true, na: true };
    }
    if (this.dynamic && this.store?.loaded && r.ma) {
      inT = x.members.includes(r.ma);
      // a single speaker selected that plays with no one else is not "in" itself: its line reads as it does under any other pill
      // (Playing alone / Paused / Not playing, or the group Music Assistant holds it in), never "In <its own name>"
      const lone = r.ma === x.tMa && x.tP?.type !== 'group' && x.members.length <= 1;
      const mem = inT && !lone;
      const h = mem ? undefined : holderOf(r.ma, x.players, x.tMa);
      // the label only: a speaker no playing group holds but that Music Assistant gives an active_group (an idle group that is
      // switched on and lists it: MA server 2.10.9 models/player.py:2900-2932 __final_active_group) is in that group, as MA says
      const agId = mem || h || !p?.active_group || p.active_group === x.tMa ? undefined : p.active_group;
      const ag = agId && x.players.get(agId)?.type === 'group' ? x.players.get(agId) : undefined;
      const lh = h ?? ag;
      const title = lh ? (this.hass?.states[targetsOf(x.c, this.hass).find((t) => targetMa(t.entity, this.ids) === lh.player_id)?.entity ?? '']?.attributes?.media_title as string | undefined) ?? lh.current_media?.title
        : p?.current_media?.title ?? undefined;
      // A lead speaker's status is the same on every pill: Leads plus the group name, then the song title. The title uses the
      // same ` · ${title}` style as the In and Playing alone lines (speakers-view.ts:613 and :618 at 8d792d2). No title: just Leads plus the group name.
      const lead = this.leadLine(r.ma, p, x, title);
      if (lead) where = lead;
      else if (mem) { const g = this.groupName(x); where = `In ${g}`; }
      else if (h) where = `In ${this.nameOf(h.player_id, x.players, x.rooms)}${kindOf(h) === 'static' ? ' (fixed)' : ''}${title ? ` · ${title}` : ''}`;
      else if (this._optOut.get(r.ma)?.group === x.tMa) where = 'Not playing'; // MA is stopping it (1.0.1 leader drop)
      else if (ag) where = `In ${this.nameOf(ag.player_id, x.players, x.rooms)}${kindOf(ag) === 'static' ? ' (fixed)' : ''}${title ? ` · ${title}` : ''}`;
      // a speaker synced to another single speaker (MA synced_to, no group): it plays with that one
      else if (p?.synced_to && x.players.get(p.synced_to)?.type !== 'group') where = `In ${this.nameOf(p.synced_to, x.players, x.rooms)}`;
      else if (p && ['playing', 'paused'].includes(p.playback_state)) where = `${p.playback_state === 'paused' ? 'Paused' : 'Playing alone'}${title ? ` · ${title}` : ''}`;
      else where = 'Not playing';
      if (grouping && x.kind === 'leader') {
        // single speaker selected, like Music Assistant's app: its synced speakers drop, the ones MA offers join (MA ungroups a
        // speaker synced to another leader first); one MA does not offer (in another active group) shows Join grayed
        if (inT) act = r.ma === x.tMa ? { label: x.members.length <= 1 ? 'Last' : 'Leader', kind: 'blocked', fn: () => {} } : { label: 'Drop', kind: 'drop', fn: () => this.drop(r) };
        else if (canJoinSync(p, x.tP)) act = p?.synced_to && p.synced_to !== x.tMa
          ? { label: `Add from ${this.nameOf(p.synced_to, x.players, x.rooms)}`, kind: 'take', fn: () => this.join(r) }
          : { label: 'Join', kind: 'join', fn: () => this.join(r) };
        else act = { label: 'Join', kind: 'blocked', fn: () => {} };
      } else if (grouping) {
        if (inT) {
          const why = x.members.length <= 1 ? 'last' : dropBlock(x.tP, r.ma, x.players, x.c.leader_drop !== 'block');
          act = { label: why === 'leader' ? 'Leader' : why === 'last' ? 'Last' : 'Drop', kind: why ? 'blocked' : 'drop', fn: () => this.drop(r) };
        } else if (h) act = { label: `Add from ${this.nameOf(h.player_id, x.players, x.rooms)}`, kind: 'take', fn: () => this.join(r) };
        else if (x.kind === 'dynamic' && !x.active) act = { label: 'Join', kind: 'idle', dis: true, fn: () => this.toast(`Start playback on ${this.nameOf(x.tMa!, x.players, x.rooms)} first, then join speakers.`) };
        else act = { label: 'Join', kind: 'join', fn: () => this.join(r) };
      }
      if (busy) inT = busy === 'in';
    } else {
      // fixed mode / not loaded: HA only. In the group = the target lists it; otherwise show what the room plays alone
      const t = this.hass?.states[x.c.entity!];
      inT = !!t && ['playing', 'paused', 'buffering'].includes(t.state) && Array.isArray(t.attributes?.group_members) && t.attributes.group_members.includes(r.entity);
      const title = st?.attributes?.media_title as string | undefined;
      where = inT ? `In ${this.groupName(x)}` : st && ['playing', 'paused'].includes(st.state) && title ? `${st.state === 'paused' ? 'Paused' : 'Playing'} · ${title}` : off ? 'Offline' : 'Not playing';
    }
    return { inT, where, act, busy, off, na: false };
  }
  private groupingOf(x: ReturnType<JbSpeakers['ctx']>) {
    return this.dynamic && this.mayGroup && (x.kind === 'dynamic' || x.kind === 'leader') && !!this.store?.loaded;
  }
  /** The group name already used on this tab (banners, and In/Leads on a speaker). */
  private groupName(x: ReturnType<JbSpeakers['ctx']>) {
    // Music Assistant's name for the selected player (the same one the pill and the volume row show); Home Assistant's name only
    // until Music Assistant's player list is in
    return x.tP?.name || x.c._targetName
      || (this.hass?.states[x.c.entity!]?.attributes?.friendly_name as string)
      || targetsOf(x.c, this.hass).find((t) => t.entity === x.c.entity)?.name
      || 'Speakers';
  }
  /**
   * Each lead speaker's status line reads the same on every pill, showing Leads plus the group name with the song title after.
   * A group's lead uses that group's name; a speaker leading a native sync uses its own name. The title is appended with the
   * same ` · ${title}` separator the card already uses for In / Playing alone (speakers-view.ts:613 and :618 at 8d792d2).
   * When there is no title, the line is just `Leads <group name>`.
   */
  private leadLine(ma: string | undefined, p: MaPlayer | undefined, x: ReturnType<JbSpeakers['ctx']>, title: string | undefined): string | undefined {
    if (!ma || !p || p.type === 'group') return undefined;
    const g = (p.active_group && p.active_group !== p.player_id ? x.players.get(p.active_group) : undefined) ?? holderOf(ma, x.players);
    const leadOf = g?.type === 'group' && leaderOf(g, x.players) === p.player_id ? g
      : (!p.synced_to && syncMembersOf(p, x.players).length > 1 ? p : undefined);
    if (!leadOf) return undefined;
    const name = this.nameOf(leadOf.type === 'group' ? leadOf.player_id : p.player_id, x.players, x.rooms);
    const song = leadOf.type === 'group'
      ? (this.hass?.states[targetsOf(x.c, this.hass).find((t) => targetMa(t.entity, this.ids) === leadOf.player_id)?.entity ?? '']?.attributes?.media_title as string | undefined) ?? leadOf.current_media?.title ?? title
      : title;
    return `Leads ${name}${song ? ` · ${song}` : ''}`;
  }
  /**
   * Press-and-hold, right-click, or the context-menu key: the card's shared hold sheet.
   * HOLD_ACTIONS is always listed; only the current grouping act is enabled (its fn is unchanged).
   * A speaker in another group keeps the take act (same join fn); that enables Join, not a separate option.
   */
  private openHold(r: Room) {
    if (this._ask) return;
    const x = this.ctx();
    const { act, where, busy, na } = this.roomState(r, x, this.groupingOf(x));
    if (na) { this.press.release(); return; } // jad26: a speaker that is not available has nothing to hold
    const clear = this.clearableQueue(r);
    const stop = this.queueActions(r);
    // Join / Drop need a grouping act; the shared Clear queue / Stop Playback rule can open the pop-up on its own
    if ((!act && !clear && !stop) || busy) { this.press.release(); return; }
    const kind = !act || act.dis || act.kind === 'blocked' || act.kind === 'idle' ? '' : act.kind === 'take' ? 'join' : act.kind;
    const rows: Record<string, MenuAction | undefined> = {};
    if (act) for (const opt of HOLD_ACTIONS) { const on = opt.id === kind; rows[opt.id] = { id: opt.id, icon: opt.icon, label: opt.label, run: on ? act.fn : () => {}, disabled: !on }; }
    // Clear queue and Stop Playback share one display rule (showQueueActions). Clear queue is also hidden when the queue is empty
    // (Music Assistant's player_menu_items.ts). The queue is read again at the tap: it may have changed since the hold.
    if (clear) rows[CLEAR_ACTION.id] = { ...CLEAR_ACTION, run: () => void this.clearQueue(r) };
    // Stop Playback: players/cmd/stop for this speaker, the same target Music Assistant's playerCommandStop uses
    if (stop) rows[STOP_ACTION.id] = { ...STOP_ACTION, run: () => void this.stopPlayback(r) };
    const actions = HOLD_ORDER.map((id) => rows[id]).filter((a): a is MenuAction => !!a);
    fire(this, 'jukebox-sheet', { item: { name: r.name, artIcon: 'speaker' }, sub: where, actions, close: () => this.press.release() });
  }
  /**
   * Clear queue and Stop Playback share one display rule. Both buttons show only on a lead speaker or a solo player that is
   * playing or paused. Hide both on every other player — idle players, and players that are in a group but not leading it.
   */
  private queueActions(r: Room): boolean {
    const x = this.store?.players;
    return !!r.ma && !!x && !!this.store?.live.ready && showQueueActions(x.get(r.ma), x);
  }
  /** The queue to send player_queues/clear to, if Clear queue should show: the shared display rule, plus MA's empty-queue hide. */
  private clearableQueue(r: Room): string | undefined {
    const live = this.store?.live;
    if (!this.queueActions(r) || !live?.followsQueues || !r.ma) return undefined;
    return queueToClear(live.activeQueue(r.ma), live.queues);
  }
  private async stopPlayback(r: Room) {
    if (!this.queueActions(r)) return;
    try { await this.store!.stopPlayback(r.ma!); } catch (e) { this.fail(`Couldn't stop ${r.name}: ${errText(e)}`); }
  }
  private async clearQueue(r: Room) {
    const qid = this.clearableQueue(r);
    if (!qid) return;
    try { await this.store!.clearQueue(qid); } catch (e) { this.fail(`Couldn't clear the queue: ${errText(e)}`); }
  }
  private onRoomMenu(e: Event, r: Room) {
    e.preventDefault();
    if ((e.target as HTMLElement).closest?.('.vm, jb-slider, .vs')) return;
    // A touch / pointer hold already opens this pop-up through PressController (~500 ms).
    // The contextmenu event that can follow must not open it again. Mouse right-click and
    // the context-menu key still use this path (they never start a press).
    if (this.press.pressing === r.entity || this.press.held === r.entity) return;
    this.openHold(r);
  }
  private onRoomKey(e: KeyboardEvent, r: Room) {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); this.openHold(r); }
  }
  /**
   * The group or native sync a speaker is in with other speakers, if any. An idle group does not hold anyone;
   * idle or playing on the speaker itself plays no part.
   */
  private speakerGroupId(ma: string, x: ReturnType<JbSpeakers['ctx']>): string | undefined {
    const p = x.players.get(ma);
    if (!p) return undefined;
    const h = holderOf(ma, x.players);
    if (h && membersOf(h, x.players).length > 1) return h.player_id;
    const lead = p.synced_to && x.players.get(p.synced_to)?.type !== 'group' ? p.synced_to : undefined;
    const sync = lead ?? (!p.synced_to && p.type !== 'group' ? p.player_id : undefined);
    if (sync && syncMembersOf(x.players.get(sync), x.players).length > 1) return sync;
    return undefined;
  }
  /**
   * A speaker's volume slider is disabled only when that speaker is currently in a group (synced with other speakers,
   * as leader or member) other than the selected pill's group. A lone speaker stays active even when another pill is
   * selected. Existing off and !vol disabling is kept. The group/main slider and mute buttons are unchanged.
   */
  private speakerSliderEnabled(r: Room, x: ReturnType<JbSpeakers['ctx']>, off: boolean, vol: boolean): boolean {
    if (off || !vol) return false;
    if (!this.dynamic || !this.store?.loaded || !r.ma) return true;
    const inGroup = this.speakerGroupId(r.ma, x);
    if (!inGroup) return true;
    const sel = x.tP?.type === 'group' ? x.tP.player_id
      : (x.tP?.synced_to && x.players.get(x.tP.synced_to)?.type !== 'group' ? x.tP.synced_to : x.tMa);
    return inGroup === sel;
  }
  private roomRow(r: Room, x: ReturnType<JbSpeakers['ctx']>, grouping: boolean, vol: boolean) {
    const { inT, where, act, busy, off, na } = this.roomState(r, x, grouping);
    const muted = this.mutedOf(r.entity), v = this.volOf(r.entity);
    const slide = !na && this.speakerSliderEnabled(r, x, off, vol);
    const clear = !na && !!this.clearableQueue(r), stop = na ? undefined : this.queueActions(r), more = clear || stop;
    const p = (act || more) && !busy ? this.press.handlers(r.entity, r) : undefined;
    const down = p ? (e: PointerEvent) => { if ((e.target as HTMLElement).closest('.vm, jb-slider, .vs')) return; p.down(e); } : undefined;
    const hint = act && !busy ? ` Hold or use the context menu to ${act.kind === 'take' ? 'Join' : act.label}.` : more && !busy ? ` Hold or use the context menu to ${stop ? STOP_ACTION.label : CLEAR_ACTION.label}.` : '';
    return html`<div class="vr room ${inT ? 'in' : 'out'} ${muted ? 'muted' : ''} ${off ? 'off' : ''} ${busy ? 'pending' : ''} ${this.press.pressing === r.entity ? 'hp' : ''}"
      data-room=${r.entity} data-ma=${r.ma ?? ''} data-act=${act?.kind ?? ''} tabindex="0" role="group" aria-label="${r.name}. ${where}.${hint}"
      @pointerdown=${down} @pointermove=${p?.move} @pointerup=${p?.up} @pointercancel=${p?.cancel} @pointerleave=${p?.cancel}
      @contextmenu=${(e: Event) => this.onRoomMenu(e, r)} @keydown=${(e: KeyboardEvent) => this.onRoomKey(e, r)}><div class="vi">
      <button class="vm" tabindex="-1" aria-label="${muted ? 'Unmute' : 'Mute'} ${r.name}" ?disabled=${off || !vol} @pointerdown=${noFocus} @click=${() => this.toggleMute(r.entity)}>${icon(muted ? 'volmute' : 'speaker')}</button>
      <span class="vn"><b>${r.name}</b><small class="where">${busy === 'in' ? 'Joining…' : busy === 'out' ? 'Leaving…' : where}</small></span>
      <jb-slider class="vs" slop="8" .value=${muted ? 0 : v} ?disabled=${!slide} .label=${`${r.name} volume`}
        @jb-input=${(e: CustomEvent) => this.onVol(r.entity, e, false)} @jb-change=${(e: CustomEvent) => this.onVol(r.entity, e, true)}></jb-slider>
      <span class="vv" data-v=${muted ? '–' : String(Math.round(v * 100))}></span>
    </div></div>`;
  }
  /** 0.6.4: the one status chip, top-right under the header clock; only the chip itself takes taps */
  private chipTpl() {
    const c = this._chip;
    if (!c) return nothing;
    const act = c.act;
    return html`<div class="st ${c.kind} ${c.kind === 'error' || c.kind === 'ask' || c.text.length > 44 ? 'wrap' : ''}" data-kind=${c.kind} role=${c.kind === 'error' ? 'alert' : 'status'} aria-live=${c.kind === 'error' ? 'assertive' : 'polite'}>
      ${c.kind === 'error' ? icon('alert', 'i xs si') : c.kind === 'busy' ? html`<i class="dot" aria-hidden="true"></i>` : nothing}
      <span class="ct">${c.text}</span>
      ${act ? html`${c.kind === 'ask' ? nothing : html`<i class="sep" aria-hidden="true">·</i>`}<button class="ca" data-action=${act.label === 'Undo' ? 'undo' : 'confirm'} tabindex="-1" @pointerdown=${noFocus} @click=${act.run}>${act.label}</button>` : nothing}
      ${c.kind === 'ask' || c.kind === 'error' ? html`<button class="cx" data-action="cancel" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.clearChip()}>Close</button>` : nothing}
    </div>`;
  }
  private askTpl() {
    const a = this._ask;
    if (!a) return nothing;
    return html`<div class="scrim dim ask-scrim" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); this.answer(false); }}></div>
      <div class="confirm sp-ask ${a.danger ? 'danger' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="sa-q">
        <div class="cf-h"><span><b id="sa-q">${a.title}</b>${a.sub ? html`<small>${a.sub}</small>` : nothing}</span></div>
        ${a.lines.length ? html`<ul class="tk">${a.lines.map((l) => html`<li>${l}</li>`)}</ul>` : nothing}
        <div class="cf-a">
          <button class="cbtn" data-action="cancel" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.answer(false)}>Cancel</button>
          <button class="cbtn ok" data-action="confirm" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.answer(true)}>${a.ok}</button>
        </div>
      </div>`;
  }

  static styles = [tokens, base, mediaStyles, css`
    :host { position: absolute; inset: 0; z-index: 30; pointer-events: none; container: spk / size; font-family: var(--_font-body); color: var(--_fg); }
    :host([open]) { pointer-events: auto; }
    /* v0.7: the station sheet (z-index 32) is open: the chip shows above it (the closed panel is only the chip) */
    :host([lift]:not([open])) { z-index: 33; }
    :host(:not([open])) .scrim, :host(:not([open])) .confirm, :host(:not([open])) .st { pointer-events: auto; }
    .scrim { position: absolute; inset: 0; }
    /* the Speakers / Zones tab: fills the middle (between the header and the tab bar) like Library and Queue, on the HA card surface: no scrim, no Close, no second fill */
    .tabv { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
      --_tab-pad-y: clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px));
      padding: 0; }
    /* no title row: the mixer starts under the card's Playing on header, with the same theme inset the title used to have */
    /* only the speaker list scrolls, so the list's visible height can be a whole number of rows */
    .body { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; padding: var(--_tab-pad-y) var(--_pad) var(--ha-space-3, 12px); }
    .stack { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); }
    .banner { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); padding: var(--ha-space-2, 8px) var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-lg, 12px); border: var(--ha-border-width-sm, 1px) solid var(--_divider); background: var(--_chip-bg); }
    .mix { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
    /* The mixer rows (the selected player, named like the Playing on pill, + the speakers) share the height the tab has left. Every row is two stacked touch targets (icon, name
       and mute on top, slider and value below). --_row-min is those two lines; as speakers are added every row shrinks together down to that
       floor, then the list scrolls. Spare height goes to the row's own padding, never to a bigger slider. The list is the scroller: its
       visible height is a whole number of row floors (CSS round, theme tokens only), so the bottom edge sits between rows, never through one,
       and rows snap after a scroll. The theme scrollbar (Home Assistant's --scrollbar-thumb-color) is left visible so it is clear when
       there is more to scroll. Three columns on a full-size card, then two, then one, from the column minimum (no width breakpoints). */
    .rooms { --_row-min: calc(2 * var(--_touch-min));
      --_col-min: calc(6 * var(--_touch-min));
      flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
      scroll-snap-type: y mandatory;
      scrollbar-width: thin;
      scrollbar-color: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))) transparent;
      display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--_col-min)), 1fr)); column-gap: var(--ha-space-4, 16px);
      grid-auto-rows: minmax(var(--_row-min), 1fr);
      max-height: round(down, 100%, var(--_row-min)); }
    .rooms::-webkit-scrollbar { width: var(--ha-scrollbar-width, var(--ha-space-2, 8px)); height: var(--ha-scrollbar-width, var(--ha-space-2, 8px)); }
    .rooms::-webkit-scrollbar-track { background: transparent; }
    .rooms::-webkit-scrollbar-thumb { border-radius: var(--ha-border-radius-sm, 4px); background: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
    .vr { min-width: 0; border-top: var(--ha-border-width-sm, 1px) solid var(--_divider); scroll-snap-align: start; }
    .vr.main { grid-column: 1 / -1; border-top: 0; }
    /* every speaker row is two lines (icon / mute, name and status on top; slider and value below), with the same tracks so
       sliders and values line up in every column. The name has a 1fr share and only a very long name ellipsizes. */
    .vi { height: 100%; box-sizing: border-box; display: grid; align-content: center; align-items: center; column-gap: var(--ha-space-2, 8px);
      grid-template-columns: calc(var(--_touch-min) - var(--ha-space-3, 12px)) minmax(0, 1fr) 3ch; grid-template-areas: "m n n" "s s v"; }
    .vr.room:focus { outline: none; }
    .vr.room:focus-visible { outline: var(--ha-border-width-md, 2px) solid var(--_active); outline-offset: calc(-1 * var(--ha-border-width-md, 2px)); }
    /* #117: a 48px mute target; the extra reaches into the panel margin so the icon stays where it was */
    .vm { grid-area: m; width: var(--_touch-min); height: var(--_touch-min); display: grid; place-items: center; border-radius: var(--ha-border-radius-circle, 50%); color: var(--_active); margin-left: calc(-1 * var(--ha-space-3, 12px)); }
    .vm .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
    .vn { grid-area: n; display: flex; flex-direction: column; min-width: 0; font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); }
    .vn b, .vn small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .vn small { font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    /* in the selected group, or synced with the selected speaker: the name uses the same active color as the icon and the header pill */
    .vr.in .vn b { color: var(--_active); }
    .vr.out .vn b { color: var(--_muted); }
    .vr.out .vm { color: var(--_inactive); }
    .vr.pending { opacity: var(--_dim); }
    .vs { grid-area: s; --_slider-h: calc(var(--ha-space-2, 8px) - var(--ha-border-width-sm, 1px)); --_slider-knob: calc(var(--ha-space-6, 24px) - var(--ha-border-width-md, 2px)); --_slider-hit: var(--_touch-min); }
    .vv { grid-area: v; width: 3ch; text-align: right; font-size: var(--ha-font-size-s, 12px); color: var(--_muted); font-variant-numeric: tabular-nums; }
    .vv::after { content: attr(data-v); }
    /* Off / not available: the row is not faded with opacity (HA's tile, entities row and media-control
       card never fade unavailable text). The name keeps the same in-group / out-of-group colour as any
       other row (.vr.in / .vr.out). "Not Available" stays --secondary-text-color (--_muted). Mute uses
       --disabled-text-color like ha-control-button:disabled. The slider already does when disabled. */
    .vr.off .vn small { color: var(--_muted); }
    .vr.off .vm, .vr.off .vm:disabled { color: var(--_disabled); }
    .vr.off .vv { color: var(--_disabled); }
    /* 0.6.4 status chip: top-right of the middle area, right under the header clock (never over it); it replaces the
       0.6.3 centred toast and the bottom Undo bar. With the panel open it moves left of the panel's close button. */
    .st { position: absolute; z-index: 12; top: 10px; right: var(--_pad); max-width: min(400px, calc(100% - 2 * var(--_pad))); min-height: 40px;
      display: flex; align-items: center; gap: var(--ha-space-2, 8px); padding: var(--ha-space-1, 4px) var(--ha-space-1, 4px) var(--ha-space-1, 4px) var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-sm, 4px); pointer-events: auto;
      /* ha-toast styling: neutral loud fill, on-neutral text */
      --_fg: var(--ha-color-on-neutral-loud); --_muted: var(--ha-color-on-neutral-loud);
      background: var(--ha-color-neutral-10); color: var(--ha-color-on-neutral-loud); border: 0; box-shadow: var(--wa-shadow-l, var(--ha-box-shadow-l, none)); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); line-height: var(--ha-line-height-condensed, 1.2);
      animation: stin 160ms ease both; }
    .st.info, .st.busy { padding-right: var(--ha-space-4, 16px); } .st.info:has(.ca), .st.busy:has(.ca) { padding-right: var(--ha-space-1, 4px); }
    .st .ct { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: var(--ha-space-2, 8px) 0; }
    .st.wrap .ct { white-space: normal; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
    /* error chip: no line limit, so the whole message shows; if it is taller than the space under the chip's top edge, the text scrolls inside the chip */
    .st.error { max-height: calc(100cqh - 2 * 10px); }
    .st.error .ct { white-space: normal; display: block; overflow-wrap: anywhere; padding: 0; margin: var(--ha-space-2, 8px) 0; max-height: calc(100cqh - 2 * 10px - 2 * var(--ha-space-1, 4px) - 2 * var(--ha-space-2, 8px));
      overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y; scrollbar-width: none; }
    .st.error .ct::-webkit-scrollbar { display: none; }
    .st .sep { font-style: normal; color: var(--_muted); margin: 0 -2px; }
    .st .ca { position: relative; flex: none; min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_active); color: var(--_on-accent); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); }
    .st .ca::before, .st .cx::before { content: ""; position: absolute; inset: -6px -4px; }
    .st .cx { position: relative; flex: none; min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); display: grid; place-items: center; border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_active); color: var(--_on-accent); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); } /* #51: labeled Close (was an X) */
    .st .dot { flex: none; width: 8px; height: 8px; border-radius: var(--ha-border-radius-circle, 50%); background: var(--_active); animation: stpulse 1s ease-in-out infinite alternate; }
    .st.error { background: var(--_active); color: var(--_on-accent); border-color: var(--_active); }
    .st.error .si { color: var(--text-primary-color, #fff); flex: none; } .st.error .ca { background: var(--text-primary-color, #fff); color: var(--error-color); } .st.error .cx { background: var(--text-primary-color, #fff); color: var(--error-color); }
    @keyframes stin { from { opacity: 0; transform: translateY(-6px); } }
    @keyframes stpulse { from { opacity: .35; } }
    .confirm { z-index: 10; max-height: min(100cqh, var(--_popup-max-h)); overflow-y: auto; }
    .ask-scrim { z-index: 9; }
    .tk { margin: 0; padding-left: var(--ha-space-5, 20px); display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); font-size: var(--ha-font-size-m, 14px); color: var(--_fg); }
    .sp-ask.danger .cbtn.ok { background: var(--_active); color: var(--_on-accent); }
    @media (prefers-reduced-motion: reduce) { .st, .st .dot { animation: none; } }
  `];
}
function errText(e: unknown) {
  if (e instanceof SpeakerError) return e.code === 'timeout' ? 'no answer in time' : e.code === 'config' ? 'speaker grouping needs the Jukebox Kiosk integration' : e.message.replace(/^.*?:\s*/, '') || 'failed';
  return String((e as any)?.message ?? e);
}
defineElement('jb-speakers', JbSpeakers);
