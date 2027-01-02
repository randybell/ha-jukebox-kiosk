/**
 * Play on a paused Music Assistant sync group.
 *
 * Music Assistant hands a play on a paused sync group to the speaker leading the group, which resumes that speaker's
 * own queue and fails when that queue is empty ("The queue of <leader> is empty"). Resuming the group's own queue
 * directly (player_queues/resume) works. playEntity sends that resume only for a paused sync group with an active
 * queue (the live feed's answer by the integration's one rule); every other case sends media_player.media_play as
 * before. A resume that fails falls back to media_play, so errors surface exactly as before.
 */
import type { HomeAssistant } from './types';
import type { SpeakerStore } from './speakers/ma';

/** The group's own queue to resume when entity is a paused sync group with an active queue, else undefined. */
export function pausedGroupQueue(hass: HomeAssistant | undefined, store: SpeakerStore | undefined, entity: string | undefined): string | undefined {
  if (!hass || !store || !entity || hass.states[entity]?.state !== 'paused') return undefined;
  const pid = store.ids.get(entity);
  if (!pid || !store.loaded || !store.live.ready) return undefined;
  const p = store.players.get(pid);
  const provider = (p?.provider ?? '').split('--')[0];
  const isGroup = provider ? provider === 'sync_group' : pid.startsWith('syncgroup_') && (!p || p.type === 'group');
  if (!isGroup) return undefined;
  const active = store.live.activeQueue(pid);
  if (!active) return undefined;
  return store.live.queues.has(pid) ? pid : active;
}

/** Play entity: resume a paused sync group's own queue, else media_player.media_play. Rejects when the play fails. */
export async function playEntity(hass: HomeAssistant, store: SpeakerStore | undefined, entity: string): Promise<void> {
  const qid = pausedGroupQueue(hass, store, entity);
  const backend = store?.backend;
  if (qid && backend) {
    try {
      await backend.send('player_queues/resume', { queue_id: qid });
      return;
    } catch (e) {
      console.warn("[jukebox-card] resuming the paused speaker group's queue failed; sending play instead", e);
    }
  }
  await hass.callService('media_player', 'media_play', {}, { entity_id: entity });
}
