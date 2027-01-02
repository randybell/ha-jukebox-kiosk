"""Map between HA media_player entities and MA player/queue ids."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er

from .const import DOMAIN, MA_DOMAIN

SYNC_GROUP_PROVIDER = "sync_group"
SYNC_GROUP_PREFIX = "syncgroup_"


class PlayerNotFound(HomeAssistantError):
    """Entity is not an MA media player."""


class ProxyUnassigned(PlayerNotFound):
    """A Jukebox Kiosk Media Player Entity that is not pointing at a Music Assistant player right now.

    A subclass of PlayerNotFound, so callers that already treat "not found" as an error keep doing so. The TV
    screensaver catches it separately and shows its idle screen instead.
    """


def _is_ma_player(ent: er.RegistryEntry) -> bool:
    """A media_player that Home Assistant's Music Assistant integration created.

    HA's music_assistant media_player uses the MA player_id as the entity's unique_id
    (HA 2026.11 music_assistant/entity.py:62-69, media_player.py:504, 690), so the registry is the one
    place that ties an entity to its MA player. No name matching, no state attributes.
    """
    return ent.platform == MA_DOMAIN and ent.domain == "media_player"


def _is_proxy_player(ent: er.RegistryEntry) -> bool:
    """A media_player that Jukebox Kiosk itself created (a Jukebox Kiosk Media Player Entity)."""
    return ent.platform == DOMAIN and ent.domain == "media_player"


def proxy_controller_for_entity(hass: HomeAssistant, entity_id: str) -> Any | None:
    """The proxy controller behind a Jukebox Kiosk Media Player Entity, or None if entity_id is not one.

    Looked up in the integration's runtime data: first by the entity id the proxy registered under, then by the
    subentry the registry entry belongs to (covers a renamed entity id).
    """
    ent = er.async_get(hass).async_get(entity_id)
    if ent is None or not _is_proxy_player(ent):
        return None
    for entry in hass.config_entries.async_entries(DOMAIN):
        data = getattr(entry, "runtime_data", None)
        if data is None:
            continue
        controller = getattr(data, "proxies_by_entity", {}).get(entity_id)
        if controller is not None:
            return controller
        proxies = getattr(data, "proxies", {})
        subentry_id = getattr(ent, "config_subentry_id", None)
        if subentry_id and subentry_id in proxies:
            return proxies[subentry_id]
        suffix = "_media_player"
        if ent.unique_id.endswith(suffix) and ent.unique_id[: -len(suffix)] in proxies:
            return proxies[ent.unique_id[: -len(suffix)]]
    return None


def player_id_for_entity(hass: HomeAssistant, entity_id: str) -> str:
    """MA player_id behind a media_player entity (registry unique_id).

    A Jukebox Kiosk Media Player Entity resolves to the MA player it is currently pointing at. It never follows
    another Jukebox Kiosk Media Player Entity (no loops). Raises ProxyUnassigned when it points at nothing usable.
    """
    registry = er.async_get(hass)
    ent = registry.async_get(entity_id)
    if ent is not None and _is_proxy_player(ent):
        controller = proxy_controller_for_entity(hass, entity_id)
        target = controller.active_entity_id if controller is not None else None
        target_ent = registry.async_get(target) if target and target != entity_id else None
        if target_ent is None or not _is_ma_player(target_ent):
            raise ProxyUnassigned(f"{entity_id} is not pointing at a Music Assistant player")
        return target_ent.unique_id
    if ent is None or not _is_ma_player(ent):
        raise PlayerNotFound(f"{entity_id} is not a Music Assistant player")
    return ent.unique_id


def player_ids(hass: HomeAssistant) -> dict[str, str]:
    """Every Music Assistant media_player in the registry → its MA player_id (same rule as player_id_for_entity)."""
    return {ent.entity_id: ent.unique_id for ent in er.async_get(hass).entities.values() if _is_ma_player(ent)}


def _field(obj: Any, key: str) -> Any:
    """A field of an MA model (music-assistant-client keeps models) or of a plain dict."""
    return obj.get(key) if isinstance(obj, dict) else getattr(obj, key, None)


def active_queue_id(client: Any, player_id: str) -> str | None:
    """#100: the one active-queue rule, Music Assistant's own app rule (frontend 2.17.297.post3 helpers.ts:248-261
    `resolvePlayerQueue`), read from the player and queue lists the MA client keeps current from MA's events.

    1. The player's active_source, when it names a queue: that queue.
    2. With no active_source: the player's own queue, only when that queue is active.
    3. Otherwise no queue (None). An external source (Spotify Connect, AirPlay, line-in...) is attached to no queue.

    MA already resolves active_source for a synced follower or a member of an active group to the leader's / group's
    source (server models/player.py __final_active_source), the same owner walk as players/controller.py
    get_active_queue and as the sleep timer's _playback_owner_id, so the three agree on group and sync members.
    """
    players = getattr(client, "players", None)
    queues = getattr(client, "player_queues", None)
    player = players.get(player_id) if players is not None else None
    if player is None or queues is None:
        return None
    source = _field(player, "active_source")
    if isinstance(source, str) and source:
        return source if queues.get(source) is not None else None
    own = queues.get(player_id)
    return player_id if own is not None and _field(own, "active") is True else None


def active_queues(client: Any) -> dict[str, str | None]:
    """2.5: every player's active queue by the one rule (active_queue_id), from the MA client's in-memory lists.

    The live feed sends this with its snapshot and then each change, so the card follows the queue that's playing on
    its speaker without a copy of the rule and without the old entity-pinned subscribe_queue.
    """
    players = getattr(client, "players", None)
    items = getattr(players, "players", None) if players is not None else None
    out: dict[str, str | None] = {}
    for player in items or ():
        player_id = _field(player, "player_id")
        if isinstance(player_id, str) and player_id:
            out[player_id] = active_queue_id(client, player_id)
    return out


def queue_id_for_entity(hass: HomeAssistant, client: Any, entity_id: str) -> str | None:
    """Active MA queue for an MA media_player entity (active_queue_id on its registry player id), or None."""
    return active_queue_id(client, player_id_for_entity(hass, entity_id))


def entity_for_player(hass: HomeAssistant, player_id: str) -> str | None:
    """media_player entity for an MA player id, if HA has one."""
    return er.async_get(hass).async_get_entity_id("media_player", MA_DOMAIN, player_id)


def is_sync_group(client: Any, player_id: str) -> bool:
    """A Music Assistant sync group player (provider sync_group), by the MA client's player list.

    When the client does not know the player, the id prefix MA gives sync groups (syncgroup_) decides.
    """
    players = getattr(client, "players", None)
    player = players.get(player_id) if players is not None else None
    if player is not None:
        provider = _field(player, "provider")
        if isinstance(provider, str) and provider:
            return provider.split("--", 1)[0] == SYNC_GROUP_PROVIDER
        ptype = _field(player, "type")
        if ptype is not None and str(getattr(ptype, "value", ptype)) != "group":
            return False
    return player_id.startswith(SYNC_GROUP_PREFIX)


def paused_sync_group_queue(client: Any, player_id: str) -> str | None:
    """The queue to resume when play is pressed on a paused sync group, or None to send play as usual.

    Music Assistant's play on a paused sync group resumes the queue of the speaker leading the group, not the
    group's own queue, and fails when that speaker's own queue is empty. Resuming the group's queue directly
    (player_queues/resume) works. Returns None unless the player is a sync group with an active queue (the one
    active-queue rule); the group's own queue when Music Assistant has it, else the active queue.
    """
    if client is None or not is_sync_group(client, player_id):
        return None
    active = active_queue_id(client, player_id)
    if not active:
        return None
    queues = getattr(client, "player_queues", None)
    if queues is not None and queues.get(player_id) is not None:
        return player_id
    return active
