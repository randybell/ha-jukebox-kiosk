import type { HomeAssistant } from './types';
import { cleanName, safeImage } from './shared';
import { BackendError, NO_QUEUE, type AutoplayMode, type AutoplayOptions, type MaBackend, type QueueAction } from './backend/types';
import { queueRows, queueRowUri, removeQueuedItem } from './queue-actions';

/** One queue row (the backend's queue window shape). */
export interface QueueItem {
  queue_item_id: string;
  media_title: string;
  media_album_name?: string;
  media_artist?: string;
  media_content_id?: string;
  media_image?: string;
  favorite?: boolean;
}
export interface QueueSnapshot {
  items: QueueItem[];
  /** index in `items` of the playing item, -1 if unknown */
  current: number;
  /** total items in the MA queue (music_assistant.get_queue `items`), if known */
  total?: number;
  /** MA queue index of the playing item (music_assistant.get_queue `current_index`) */
  currentIndex?: number;
  /** #100: the active MA queue id by Music Assistant's rule (from the backend's queue window) for player_queues/* commands */
  queueId?: string;
  /** #100: the speaker plays no queue (idle, or an outside source). Shown as "Nothing queued on this speaker", not an error. */
  noQueue?: boolean;
  /** MA index_in_buffer (player_queues/get through send_command). Live MA 2.10.9: it is set by MA, not current + 1: it can be
   *  current + 1 (next track handed to the player) or equal to current (right after play_index). */
  bufferIndex?: number;
  /** MA Autoplay state for this queue (kiosk backend only), undefined when unknown */
  autoplay?: boolean;
  /** MA queue is_dynamic: autoplay does not apply */
  dynamic?: boolean;
  /** MA PlayerQueue.active — Now Playing Autoplay is hidden when this is not true */
  active?: boolean;
  /** media_item.media_type of the current queue item, for the infinite-stream hide rule */
  currentMediaType?: string;
  /** MA PlayerQueue.repeat_mode: Autoplay is locked while this is one or all */
  repeat?: string;
  loading: boolean;
  error: string;
  at: number;
}

/**
 * pos_shift for player_queues/move_item that puts window row `i` right after the playing row `current`.
 * Relative, so the window offset (limit_before) cancels out. 0 = nothing to do (already next, playing, played or no
 * current row); 0 is never sent because MA reads pos_shift 0 as "move next" with its own buffer rules.
 */
export function nextShift(current: number, i: number): number {
  if (current < 0 || i <= current + 1) return 0;
  return current + 1 - i;
}
/**
 * Window row of the last item MA owns (the playing one and the one in the player's buffer): rows at or before it can't be
 * moved (MA: 500 "<n> is already played/buffered") or deleted (MA: 200 but ignored). current when the buffer is unknown.
 */
export function lockedRow(current: number, currentIndex?: number, bufferIndex?: number): number {
  if (current < 0) return current;
  if (typeof currentIndex !== 'number' || typeof bufferIndex !== 'number') return current;
  return current + Math.max(0, bufferIndex - currentIndex);
}
/** MA refused or ignored a change because the track is already played or loading in the player's buffer */
export const BUSY_MOVE = "That track is already loading, so it can't move right now.";
export const BUSY_REMOVE = "That track is already loading, so it can't be removed right now.";
/** MA refused or ignored a move or a delete; the message is the one the Queue shows */
export class QueueBusy extends Error {
  constructor(readonly kind: 'move' | 'remove' = 'move') { super(kind === 'remove' ? BUSY_REMOVE : BUSY_MOVE); }
}
export const isBufferedError = (e: unknown) => /already (played|buffered|played\/buffered)|already loaded in (the )?buffer/i.test(String((e as any)?.message ?? e));
/**
 * Shared queue state for Now Playing (Up next strip), the Queue tab and the tab badge. All MA access goes through the
 * card's MaBackend: kiosk (jukebox_kiosk/queue_items + player_queues/* commands) or native (music_assistant.get_queue,
 * read only).
 */
export class QueueModel {
  snap: QueueSnapshot = { items: [], current: -1, loading: false, error: '', at: 0 };
  hass?: HomeAssistant;
  entity = '';
  /** the player the snapshot was last read for (`entity` moves at once when the card's player changes, the read follows) */
  loadedFor = '';
  limitAfter = 200;
  /** the card's Music Assistant backend (set by the card) */
  backend?: MaBackend;
  private subs = new Set<(s: QueueSnapshot) => void>();
  private seq = 0;
  private timer?: number;
  /** 2.4: Music Assistant is offline (set by the card) */
  private offline = false;
  /** #105 (set by the card): the active queue of the card's speaker from the live feed (null: none), undefined when the
   *  feed doesn't drive the queue */
  liveQueueId?: () => string | null | undefined;
  /**
   * #105: the queue a row action goes to, worked out when the action runs (not the one the last read named): the live
   * feed's active queue, else the backend's active-queue lookup, else the last read's. undefined = no queue now.
   */
  async freshQueueId(): Promise<string | undefined> {
    const live = this.liveQueueId?.();
    if (live !== undefined) return live ?? undefined;
    const be = this.backend;
    if (be?.activeQueue && this.entity) {
      try { return (await be.activeQueue(this.entity)) ?? undefined; }
      catch (e) { console.warn('[jukebox-card] active queue lookup failed; using the last read', e); }
    }
    return this.snap.queueId;
  }

  subscribe(fn: (s: QueueSnapshot) => void) { this.subs.add(fn); fn(this.snap); return () => this.subs.delete(fn); }
  private set(p: Partial<QueueSnapshot>) { this.snap = { ...this.snap, ...p }; this.subs.forEach((f) => f(this.snap)); }

  /** Upcoming items after the current one. */
  get upNext() { const s = this.snap; return s.current >= 0 ? s.items.slice(s.current + 1) : s.items; }
  get currentItem() { const s = this.snap; return s.current >= 0 ? s.items[s.current] : undefined; }
  /** window row of the last item MA owns (see lockedRow) */
  /** whether this viewer gets row actions (the buffer read only serves them); unset = yes */
  readsBuffer?: () => boolean;
  get locked() { const s = this.snap; return lockedRow(s.current, s.currentIndex, s.bufferIndex); }
  get remaining() {
    const s = this.snap;
    if (s.total !== undefined && s.currentIndex !== undefined && s.total > 0) return Math.max(0, s.total - s.currentIndex - 1);
    return this.upNext.length;
  }

  /**
   * 2.4: while Music Assistant is offline nothing is read (it could only fail, and the card already shows its one
   * "Music Assistant is offline" notice): the last queue stays, greyed out by the card, and an answer still on its way is
   * dropped. The card reads the queue fresh when Music Assistant is back.
   */
  setOffline(off: boolean) {
    if (off === this.offline) return;
    this.offline = off;
    if (!off) return;
    this.seq++; window.clearTimeout(this.timer);
    if (this.snap.loading || this.snap.error) this.set({ loading: false, error: '' });
  }
  /** Debounced refresh (state changes arrive in bursts). */
  refreshSoon(ms = 350) { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => this.refresh(), ms); }

  /**
   * The snapshot of the card's player now. When the player has just changed (Play on) the snapshot still belongs to the
   * old one, so the new player's queue is read first. undefined when that read does not come in. Nothing read yet (no
   * snapshot of any player): the snapshot as it is.
   */
  async snapNow(): Promise<QueueSnapshot | undefined> {
    if (!this.loadedFor || this.loadedFor === this.entity) return this.snap;
    window.clearTimeout(this.timer);
    await this.refresh();
    return this.loadedFor === this.entity ? this.snap : undefined;
  }

  async refresh() {
    const hass = this.hass; if (!hass || this.offline) return;
    if (!this.entity) { this.set({ loading: false, error: '' }); return; }
    const seq = ++this.seq;
    this.set({ loading: true });
    const entity = this.entity, be = this.backend;
    if (!be) return;
    const limitAfter = Number.isFinite(this.limitAfter) ? Math.max(1, Math.min(1000, Math.round(this.limitAfter))) : 200;
    try {
      // HA's get_queue has no index_in_buffer: backends read MA's queue (player_queues/get) when they can and this viewer gets row actions
      const w = await be.queueWindow(entity, limitAfter, this.readsBuffer?.() ?? true);
      if (seq !== this.seq) return;
      const items: QueueItem[] = w.items.filter((x: any) => x && x.queue_item_id != null)
        .map((x: any) => ({ ...x, queue_item_id: String(x.queue_item_id), media_title: cleanName(x.media_title ?? x.name ?? ''), media_image: safeImage(x.media_image) || undefined }));
      let current = w.currentItemId ? items.findIndex((i) => i.queue_item_id === w.currentItemId) : -1;
      if (current < 0) {
        const cid = hass.states[entity]?.attributes?.media_content_id;
        if (cid) current = items.findIndex((i) => i.media_content_id === cid);
      }
      if (current < 0 && items.length && w.currentIndex != null) current = Math.min(w.currentIndex === 0 ? 0 : 1, items.length - 1); // offset = idx - limit_before(1), clamped at 0
      // #100: the backend's window is the one active-queue lookup; no guess from HA's active_queue attribute
      const queueId = w.noQueue ? undefined : w.queueId;
      this.loadedFor = entity;
      this.set({
        items, current, loading: false, error: '', at: Date.now(), noQueue: !!w.noQueue,
        total: w.total, currentIndex: w.currentIndex, queueId, bufferIndex: w.bufferIndex,
        autoplay: w.autoplay, dynamic: w.dynamic, active: w.active, currentMediaType: w.currentMediaType, repeat: w.repeat,
      });
    } catch (err) {
      if (seq !== this.seq) return;
      console.warn('[jukebox-card] queue refresh failed', err);
      this.set({ loading: false, error: 'Queue unavailable. Check Music Assistant.' });
    }
  }

  /** Optimistic Autoplay toggle; rolls back and rethrows on failure. */
  async setAutoplay(enabled: boolean) {
    if (!this.entity) return;
    const be = this.backend;
    if (!be?.setAutoplay) throw new BackendError('unsupported', 'Autoplay is not available');
    const prev = this.snap.autoplay;
    this.set({ autoplay: enabled });
    try { await be.setAutoplay(this.entity, enabled); }
    catch (err) { this.set({ autoplay: prev }); throw err; }
    finally { this.refreshSoon(800); }
  }

  /** Autoplay style for this queue (kiosk only). */
  async autoplayOptions(): Promise<AutoplayOptions> {
    const be = this.backend;
    if (!this.entity || !be?.autoplayOptions) throw new BackendError('unsupported', 'Autoplay style is not available');
    return be.autoplayOptions(this.entity);
  }
  /** Pin the Autoplay style (not optimistic: the sheet shows a busy row until MA saved it). */
  async setAutoplayMode(mode: AutoplayMode, playlist?: string) {
    const be = this.backend;
    if (!this.entity || !be?.setAutoplayMode) throw new BackendError('unsupported', 'Autoplay style is not available');
    await be.setAutoplayMode(this.entity, mode, playlist);
  }

  private async act(service: QueueAction | string, id: string, optimistic: (items: QueueItem[], i: number) => { items: QueueItem[]; current: number } | void,
    send?: () => Promise<unknown>) {
    const hass = this.hass; if (!hass) return;
    if (!this.entity) return;
    const i = this.snap.items.findIndex((x) => x.queue_item_id === id);
    const prev = { items: this.snap.items, current: this.snap.current };
    if (i >= 0) {
      const copy = this.snap.items.slice();
      const r = optimistic(copy, i);
      if (r) this.set({ items: r.items, current: r.current });
    }
    try {
      if (send) await send();
      else if (this.backend) await this.backend.queueAction(this.entity, service as QueueAction, id, await this.freshQueueId());
      else throw new BackendError('config', 'no backend');
    }
    catch (err) {
      console.warn(`[jukebox-card] queue ${service} failed`, err);
      // 0.7.9 #36c: MA refused (its buffer moved on): undo the optimistic move and re-read MA's numbers at once, so the
      // arrows grey out from the new lock before the message shows
      if (isBufferedError(err)) { this.set(prev); await this.refresh(); throw new QueueBusy(/delete|remove/.test(service) ? 'remove' : 'move'); }
      throw err;
    }
    finally { this.refreshSoon(600); }
  }
  private moveTo(items: QueueItem[], from: number, to: number) {
    const cur = this.snap.current;
    const curId = cur >= 0 ? items[cur]?.queue_item_id : undefined;
    to = Math.max(this.locked + 1, Math.min(items.length - 1, to));
    const [it] = items.splice(from, 1); items.splice(to, 0, it);
    return { items, current: curId ? items.findIndex((x) => x.queue_item_id === curId) : cur };
  }
  play(id: string) { return this.act('play', id, (items, i) => ({ items, current: i })); }
  up(id: string) { return this.act('up', id, (items, i) => this.moveTo(items, i, i - 1)); }
  down(id: string) { return this.act('down', id, (items, i) => this.moveTo(items, i, i + 1)); }
  next(id: string) { return this.act('next', id, (items, i) => this.moveTo(items, i, this.locked + 1)); }
  /** true when MA owns this row (played, playing or in the player's buffer): no move / remove */
  isLocked(id: string) { const i = this.snap.items.findIndex((x) => x.queue_item_id === id); return i >= 0 && i <= this.locked; }
  /** player_queues/* through the backend's raw MA commands, or undefined when the backend has none */
  private ma(command: string, data: Record<string, unknown>) {
    const be = this.backend;
    if (!this.hass || !be?.caps.send || !this.snap.queueId) return undefined;
    return async () => {
      const qid = await this.freshQueueId(); // #105: the queue now, not the last read's
      if (!qid) throw new BackendError('failed', NO_QUEUE);
      return be.send(command, { queue_id: qid, ...data });
    };
  }
  /** Row Play now: jump playback to this item (MA play_index takes an index or a queue_item_id; the id is window-proof). */
  playNow(id: string) {
    const send = this.ma('player_queues/play_index', { index: id });
    return send ? this.act('player_queues/play_index', id, (items, i) => ({ items, current: i }), send) : this.play(id);
  }
  /** Row Play next: move this item right after the last one MA owns (the buffered track, else the playing one). */
  playNext(id: string) {
    const i = this.snap.items.findIndex((x) => x.queue_item_id === id);
    const lk = this.locked;
    const shift = nextShift(lk, i);
    if (!shift) return Promise.resolve();
    const send = this.ma('player_queues/move_item', { queue_item_id: id, pos_shift: shift });
    return send ? this.act('player_queues/move_item', id, (items, j) => this.moveTo(items, j, lk + 1), send) : this.next(id);
  }
  /** Remove the queued occurrence of a browsed/search result, rather than playing it again. */
  removeItem(it: { uri?: string; name: string; media_type?: string }) {
    const match = this.snap.items.find((x) => x.media_content_id === it.uri && x.queue_item_id !== this.currentItem?.queue_item_id);
    if (match && !this.isLocked(match.queue_item_id)) return this.removeRow(match.queue_item_id);
    return removeQueuedItem(this.hass, this.configForRemove, this.backend, this.entity, it);
  }
  /** Set by the card with its runtime entity/backend; direct model tests keep using their own backend. */
  configForRemove: { entity?: string } = {};
  remove(id: string) {
    return this.act('remove', id, (items, i) => {
      const cur = this.snap.current; items.splice(i, 1);
      return { items, current: i < cur ? cur - 1 : cur };
    });
  }
  /**
   * Row Remove (0.5.0): player_queues/delete_item {queue_id, item_id_or_index: queue_item_id} (0.4 service without the
   * send_command path). Never the playing row. Returns what Undo needs: the URI and the row it sat after.
   */
  removedInfo(id: string): RemovedRow | undefined {
    const s = this.snap, i = s.items.findIndex((x) => x.queue_item_id === id);
    if (i < 0 || i === s.current) return undefined;
    const it = s.items[i];
    return { id, title: it.media_title, uri: it.media_content_id, prevId: i > 0 ? s.items[i - 1].queue_item_id : undefined, before: i < s.current };
  }
  async removeRow(id: string): Promise<RemovedRow | undefined> {
    const info = this.removedInfo(id);
    if (!info) return undefined;
    if (this.isLocked(id)) throw new QueueBusy('remove');
    const send = this.ma('player_queues/delete_item', { item_id_or_index: id });
    if (!send) { await this.remove(id); return info; }
    await this.act('player_queues/delete_item', id, (items, j) => {
      const cur = this.snap.current; items.splice(j, 1);
      return { items, current: j < cur ? cur - 1 : cur };
    }, send);
    // MA answers 200 but ignores a delete at or before its buffer (live 2.10.9): re-read and tell when the row is still there
    await this.refresh();
    if (this.snap.items.some((x) => x.queue_item_id === id)) throw new QueueBusy('remove');
    return info;
  }
  /**
   * Undo a Remove: re-enqueue the URI with option add (MA appends it, or places it at random when shuffle is on), find the
   * new row with player_queues/items, then move_item it back after the row it used to follow. Resolves 'ok', or 'end' when
   * it was re-added but could not be put back in place; throws when it could not be re-added at all.
   */
  async undoRemove(r: RemovedRow): Promise<'ok' | 'end'> {
    const be = this.backend;
    if (!this.hass || !be?.caps.undo || !this.snap.queueId) throw new Error('Undo needs the Jukebox Kiosk integration');
    const qid = await this.freshQueueId(); // #105: the queue now, not the last read's
    if (!qid) throw new BackendError('failed', NO_QUEUE);
    if (!r.uri) throw new Error('No URI for this track');
    const send = (command: string, data: Record<string, unknown>) => be.send(command, { queue_id: qid, ...data });
    const known = new Set(this.snap.items.map((x) => x.queue_item_id));
    try {
      await send('player_queues/play_media', { media: r.uri, option: 'add' }); // a failure here throws: not re-added
      if (r.before) return 'end'; // it had been played already: MA won't move items into the played part
      try {
        const offset = Math.max(0, (this.snap.currentIndex ?? 0) - 1);
        // #105: the whole rest of the queue, paged (MA appends the re-added song at the end, past any fixed window)
        const rows = await queueRows((c, d) => be.send(c, d), qid, offset);
        const uriOf = queueRowUri;
        const fresh = rows.map((x, k) => ({ x, k })).filter(({ x }) => uriOf(x) === r.uri && !known.has(String(x?.queue_item_id)));
        const hit = fresh[fresh.length - 1];
        const prev = r.prevId ? rows.findIndex((x) => String(x?.queue_item_id) === r.prevId) : -1;
        if (!hit || prev < 0) return 'end';
        const shift = hit.k > prev ? prev + 1 - hit.k : prev - hit.k; // shuffle may have placed it earlier
        if (shift) await send('player_queues/move_item', { queue_item_id: String(hit.x.queue_item_id), pos_shift: shift });
        return 'ok';
      } catch (e) { console.warn('[jukebox-card] undo: re-added but not moved back', e); return 'end'; }
    } finally { this.refreshSoon(300); }
  }
}
export interface RemovedRow { id: string; title: string; uri?: string; prevId?: string; before: boolean }
