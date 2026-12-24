"""Active Speaker sensor entity for Jukebox Kiosk."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.const import ATTR_FRIENDLY_NAME
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import EventStateChangedData, async_track_state_change_event

from . import KioskConfigEntry
from .const import (
    ATTR_ACTIVE_ENTITY_ID,
    ATTR_ACTIVE_PLAYER_ID,
    ATTR_ACTIVE_SPEAKER_NAME,
    ATTR_MEDIA_PLAYER_ENTITY_ID,
    ATTR_SUBENTRY_ID,
    SUBENTRY_TYPE_PLAYER,
)
from .players import PlayerNotFound, player_id_for_entity
from .proxy import ProxyPlayerController


async def async_setup_entry(
    hass: HomeAssistant,
    entry: KioskConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Set up one Active Speaker sensor per Jukebox Kiosk player subentry."""
    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_TYPE_PLAYER:
            continue
        controller = entry.runtime_data.proxies.get(subentry.subentry_id)
        if controller is None:
            continue
        async_add_entities(
            [JukeboxActiveSpeakerSensor(controller)],
            config_subentry_id=subentry.subentry_id,
        )


class JukeboxActiveSpeakerSensor(SensorEntity):
    """Reports which Music Assistant speaker or speaker group is currently active."""

    _attr_has_entity_name = True
    _attr_translation_key = "active_speaker"
    _attr_should_poll = False

    def __init__(self, controller: ProxyPlayerController) -> None:
        """Initialize Active Speaker sensor."""
        self._controller = controller
        self._attr_unique_id = f"{controller.subentry_id}_active_speaker"
        self._attr_device_info = controller.device_info
        self._unsub_controller: CALLBACK_TYPE | None = None
        self._unsub_target: CALLBACK_TYPE | None = None
        self._tracked_entity_id: str | None = None

    async def async_added_to_hass(self) -> None:
        """Subscribe to controller and active target updates."""
        await super().async_added_to_hass()
        self._unsub_controller = self._controller.async_add_listener(self._handle_controller_change)
        self._sync_target_tracker()

    async def async_will_remove_from_hass(self) -> None:
        """Clean up listeners."""
        if self._unsub_target is not None:
            self._unsub_target()
            self._unsub_target = None
        if self._unsub_controller is not None:
            self._unsub_controller()
            self._unsub_controller = None
        await super().async_will_remove_from_hass()

    @callback
    def _sync_target_tracker(self) -> None:
        target = self._controller.active_entity_id
        if target == self._tracked_entity_id:
            return
        if self._unsub_target is not None:
            self._unsub_target()
            self._unsub_target = None
        self._tracked_entity_id = target
        if target:
            self._unsub_target = async_track_state_change_event(
                self.hass, [target], self._handle_target_state_change
            )

    @callback
    def _handle_controller_change(self) -> None:
        self._sync_target_tracker()
        self.async_write_ha_state()

    @callback
    def _handle_target_state_change(self, _event: Event[EventStateChangedData]) -> None:
        self.async_write_ha_state()

    @property
    def native_value(self) -> str | None:
        """Entity ID of the currently active Music Assistant speaker or speaker group."""
        return self._controller.active_entity_id

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Metadata about the active speaker or speaker group."""
        active = self._controller.active_entity_id
        st = self._controller.target_state
        player_id: str | None = None
        if active:
            try:
                player_id = player_id_for_entity(self.hass, active)
            except PlayerNotFound:
                player_id = None
        return {
            ATTR_ACTIVE_ENTITY_ID: active,
            ATTR_ACTIVE_PLAYER_ID: player_id,
            ATTR_ACTIVE_SPEAKER_NAME: st.attributes.get(ATTR_FRIENDLY_NAME) if st is not None else None,
            "available": self._controller.is_target_available,
            ATTR_MEDIA_PLAYER_ENTITY_ID: self._controller.media_player_entity_id,
            ATTR_SUBENTRY_ID: self._controller.subentry_id,
        }
