"""Controller for a Jukebox Kiosk Media Player Entity subentry."""

from __future__ import annotations

from collections.abc import Callable

from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, State, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceInfo

from .const import DOMAIN, MA_DOMAIN


def validate_target_entity(
    hass: HomeAssistant,
    target_entity_id: str,
    *,
    self_entity_id: str | None = None,
) -> str:
    """Validate that target_entity_id is a Music Assistant media_player (not a proxy loop)."""
    if not isinstance(target_entity_id, str) or not target_entity_id.startswith("media_player."):
        raise ValueError("Target must be a media_player entity")
    if self_entity_id and target_entity_id == self_entity_id:
        raise ValueError("Media Player Entity cannot target itself")
    ent_reg = er.async_get(hass)
    reg_entry = ent_reg.async_get(target_entity_id)
    if reg_entry is not None:
        if reg_entry.platform == DOMAIN:
            raise ValueError("Media Player Entity cannot target another Jukebox Kiosk Media Player Entity")
        if reg_entry.platform != MA_DOMAIN:
            raise ValueError("Target must be a Music Assistant speaker or speaker group")
    return target_entity_id


class ProxyPlayerController:
    """Shared active-speaker state for one Jukebox Kiosk subentry (device)."""

    def __init__(
        self,
        hass: HomeAssistant,
        *,
        subentry_id: str,
        name: str,
        ma_entry_id: str,
    ) -> None:
        """Initialize the proxy controller for one named integration entry."""
        self.hass = hass
        self.subentry_id = subentry_id
        self.name = name
        self.ma_entry_id = ma_entry_id
        self._active_entity_id: str | None = None
        self.media_player_entity_id: str | None = None
        self._listeners: list[Callable[[], None]] = []

    @property
    def active_entity_id(self) -> str | None:
        """Currently active Music Assistant speaker or speaker group entity_id."""
        return self._active_entity_id

    @property
    def target_state(self) -> State | None:
        """Current Home Assistant state object for the active target, or None."""
        if not self._active_entity_id:
            return None
        return self.hass.states.get(self._active_entity_id)

    @property
    def is_target_available(self) -> bool:
        """True when an active target is selected and not unavailable."""
        st = self.target_state
        return st is not None and st.state != STATE_UNAVAILABLE

    @property
    def device_info(self) -> DeviceInfo:
        """Home Assistant device representing this named Jukebox Kiosk entry."""
        return DeviceInfo(
            identifiers={(DOMAIN, self.subentry_id)},
            name=self.name,
            manufacturer="Jukebox Kiosk",
            model="Media Player",
        )

    @callback
    def async_add_listener(self, listener: Callable[[], None]) -> CALLBACK_TYPE:
        """Subscribe to active speaker changes."""
        self._listeners.append(listener)

        @callback
        def _remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return _remove

    @callback
    def _notify(self) -> None:
        for listener in list(self._listeners):
            listener()

    @callback
    def async_set_active_entity(self, target_entity_id: str) -> str:
        """Switch the active Music Assistant speaker or speaker group immediately."""
        validated = validate_target_entity(
            self.hass,
            target_entity_id,
            self_entity_id=self.media_player_entity_id,
        )
        if self._active_entity_id == validated:
            self._notify()
            return validated
        self._active_entity_id = validated
        self._notify()
        return validated

    @callback
    def async_restore_active_entity(self, target_entity_id: str | None) -> None:
        """Restore the last selected speaker or speaker group after a restart."""
        if self._active_entity_id is not None or not target_entity_id:
            return
        try:
            validated = validate_target_entity(
                self.hass,
                target_entity_id,
                self_entity_id=self.media_player_entity_id,
            )
        except ValueError:
            return
        self._active_entity_id = validated
        self._notify()
