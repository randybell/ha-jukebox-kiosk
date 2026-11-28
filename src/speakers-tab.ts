import { roomsOf } from './shared';
import type { HomeAssistant, JukeboxCardConfig } from './types';

/** The Speakers / Zones tab shows only when the card's config programs more than one speaker: the Player plus its Room volume
 *  sliders, counted once each (Music Assistant players only, the same list Now Playing's volume rows used). The count comes from
 *  the card's own config, never from a Music Assistant call, so a guest's list is not widened. */
export function speakerEntities(c: JukeboxCardConfig | undefined, hass: HomeAssistant | undefined): string[] {
  if (!c) return [];
  const ids = c.entity ? [c.entity] : [];
  for (const r of roomsOf(c, hass)) if (!ids.includes(r.entity)) ids.push(r.entity);
  return ids;
}
export const speakersTabOn = (c: JukeboxCardConfig | undefined, hass: HomeAssistant | undefined) => speakerEntities(c, hass).length > 1;
