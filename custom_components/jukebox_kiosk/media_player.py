"""Dynamic proxy Media Player Entity for Jukebox Kiosk."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.components.media_player import (
    ATTR_APP_ID,
    ATTR_APP_NAME,
    ATTR_ENTITY_PICTURE_LOCAL,
    ATTR_GROUP_MEMBERS,
    ATTR_INPUT_SOURCE,
    ATTR_INPUT_SOURCE_LIST,
    ATTR_MEDIA_ALBUM_ARTIST,
    ATTR_MEDIA_ALBUM_NAME,
    ATTR_MEDIA_ANNOUNCE,
    ATTR_MEDIA_ARTIST,
    ATTR_MEDIA_CONTENT_ID,
    ATTR_MEDIA_CONTENT_TYPE,
    ATTR_MEDIA_DURATION,
    ATTR_MEDIA_ENQUEUE,
    ATTR_MEDIA_EXTRA,
    ATTR_MEDIA_PLAYLIST,
    ATTR_MEDIA_POSITION,
    ATTR_MEDIA_POSITION_UPDATED_AT,
    ATTR_MEDIA_REPEAT,
    ATTR_MEDIA_SEEK_POSITION,
    ATTR_MEDIA_SHUFFLE,
    ATTR_MEDIA_TITLE,
    ATTR_MEDIA_TRACK,
    ATTR_MEDIA_VOLUME_LEVEL,
    ATTR_MEDIA_VOLUME_MUTED,
    DOMAIN as MEDIA_PLAYER_DOMAIN,
    SERVICE_CLEAR_PLAYLIST,
    SERVICE_JOIN,
    SERVICE_PLAY_MEDIA,
    SERVICE_SELECT_SOURCE,
    SERVICE_UNJOIN,
    MediaPlayerEnqueue,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
    RepeatMode,
)
from homeassistant.const import (
    ATTR_ENTITY_ID,
    ATTR_ENTITY_PICTURE,
    ATTR_SUPPORTED_FEATURES,
    EVENT_HOMEASSISTANT_STARTED,
    SERVICE_MEDIA_NEXT_TRACK,
    SERVICE_MEDIA_PAUSE,
    SERVICE_MEDIA_PLAY,
    SERVICE_MEDIA_PLAY_PAUSE,
    SERVICE_MEDIA_PREVIOUS_TRACK,
    SERVICE_MEDIA_SEEK,
    SERVICE_MEDIA_STOP,
    SERVICE_REPEAT_SET,
    SERVICE_SHUFFLE_SET,
    SERVICE_TURN_OFF,
    SERVICE_TURN_ON,
    SERVICE_VOLUME_DOWN,
    SERVICE_VOLUME_MUTE,
    SERVICE_VOLUME_SET,
    SERVICE_VOLUME_UP,
)
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError, Unauthorized, UnknownUser
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import EventStateChangedData, async_track_state_change_event
from homeassistant.helpers.restore_state import ExtraStoredData, RestoreEntity, RestoredExtraData
from homeassistant.util import dt as dt_util

from . import KioskConfigEntry
from .client import resume_definitely_failed
from .const import (
    ATTR_ACTIVE_ENTITY_ID,
    ATTR_ACTIVE_PLAYER_ID,
    ATTR_SUBENTRY_ID,
    LOGGER,
    SUBENTRY_TYPE_PLAYER,
)
from .link import async_get_link
from .players import PlayerNotFound, paused_sync_group_queue, player_id_for_entity
from .proxy import ProxyPlayerController


async def async_setup_entry(
    hass: HomeAssistant,
    entry: KioskConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Set up one proxy Media Player Entity per Jukebox Kiosk player subentry."""
    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_TYPE_PLAYER:
            continue
        controller = entry.runtime_data.proxies.get(subentry.subentry_id)
        if controller is None:
            continue
        async_add_entities(
            [JukeboxProxyMediaPlayer(entry, controller)],
            config_subentry_id=subentry.subentry_id,
        )


class JukeboxProxyMediaPlayer(MediaPlayerEntity, RestoreEntity):
    """Dynamic proxy media player mirroring the active Music Assistant speaker or group."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False

    def __init__(self, entry: KioskConfigEntry, controller: ProxyPlayerController) -> None:
        """Initialize proxy media player."""
        self._entry = entry
        self._controller = controller
        self._attr_unique_id = f"{controller.subentry_id}_media_player"
        self._attr_device_info = controller.device_info
        self._unsub_target: CALLBACK_TYPE | None = None
        self._unsub_controller: CALLBACK_TYPE | None = None
        self._unsub_ma_link: CALLBACK_TYPE | None = None
        self._unsub_started: CALLBACK_TYPE | None = None
        self._tracked_entity_id: str | None = None

    async def async_added_to_hass(self) -> None:
        """Register entity, restore last active speaker, and start tracking state."""
        await super().async_added_to_hass()
        self._controller.media_player_entity_id = self.entity_id
        self._entry.runtime_data.proxies_by_entity[self.entity_id] = self._controller

        saved: str | None = None
        if (last_extra := await self.async_get_last_extra_data()) is not None:
            raw = last_extra.as_dict().get(ATTR_ACTIVE_ENTITY_ID)
            if isinstance(raw, str) and raw:
                saved = raw
        if saved is None and (last_state := await self.async_get_last_state()) is not None:
            raw = last_state.attributes.get(ATTR_ACTIVE_ENTITY_ID)
            if isinstance(raw, str) and raw:
                saved = raw
        if saved:
            self._controller.async_restore_active_entity(saved)

        self._unsub_controller = self._controller.async_add_listener(self._handle_controller_change)
        link = async_get_link(self.hass, self._controller.ma_entry_id)
        self._unsub_ma_link = link.async_listen(self._handle_ma_link_change)
        if not self.hass.is_running:
            self._unsub_started = self.hass.bus.async_listen_once(
                EVENT_HOMEASSISTANT_STARTED, self._handle_ha_started
            )
        self._sync_target_tracker()

    async def async_will_remove_from_hass(self) -> None:
        """Clean up listeners and registries."""
        if self._unsub_target is not None:
            self._unsub_target()
            self._unsub_target = None
        if self._unsub_controller is not None:
            self._unsub_controller()
            self._unsub_controller = None
        if self._unsub_ma_link is not None:
            self._unsub_ma_link()
            self._unsub_ma_link = None
        if self._unsub_started is not None:
            self._unsub_started()
            self._unsub_started = None
        self._entry.runtime_data.proxies_by_entity.pop(self.entity_id, None)
        if self._controller.media_player_entity_id == self.entity_id:
            self._controller.media_player_entity_id = None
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
    def _handle_target_state_change(self, event: Event[EventStateChangedData]) -> None:
        self.async_write_ha_state()

    @callback
    def _handle_ma_link_change(self, _client: Any | None) -> None:
        self.async_write_ha_state()

    @callback
    def _handle_ha_started(self, _event: Event) -> None:
        self._unsub_started = None
        self.async_write_ha_state()

    def _target(self) -> State | None:
        if not self._controller.is_target_available:
            return None
        return self._controller.target_state

    @property
    def available(self) -> bool:
        """Available only when an active speaker/group is selected and available."""
        return self._controller.is_target_available

    @property
    def state(self) -> MediaPlayerState | None:
        """Mirrored playback state."""
        st = self._target()
        if st is None:
            return None
        try:
            return MediaPlayerState(st.state)
        except ValueError:
            return None

    @property
    def supported_features(self) -> MediaPlayerEntityFeature:
        """Mirrored supported features."""
        st = self._target()
        if st is None:
            return MediaPlayerEntityFeature(0)
        raw = st.attributes.get(ATTR_SUPPORTED_FEATURES, 0)
        try:
            return MediaPlayerEntityFeature(int(raw))
        except (TypeError, ValueError):
            return MediaPlayerEntityFeature(0)

    @property
    def volume_level(self) -> float | None:
        """Mirrored volume level (0..1)."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_VOLUME_LEVEL) if st is not None else None

    @property
    def is_volume_muted(self) -> bool | None:
        """Mirrored mute state."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_VOLUME_MUTED) if st is not None else None

    @property
    def media_content_id(self) -> str | None:
        """Mirrored media content id."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_CONTENT_ID) if st is not None else None

    @property
    def media_content_type(self) -> MediaType | str | None:
        """Mirrored media content type."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_CONTENT_TYPE) if st is not None else None

    @property
    def media_duration(self) -> int | None:
        """Mirrored media duration in seconds."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_DURATION) if st is not None else None

    @property
    def media_position(self) -> int | None:
        """Mirrored media position in seconds."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_POSITION) if st is not None else None

    @property
    def media_position_updated_at(self) -> datetime | None:
        """Mirrored timestamp of last position update."""
        st = self._target()
        if st is None:
            return None
        raw = st.attributes.get(ATTR_MEDIA_POSITION_UPDATED_AT)
        if isinstance(raw, datetime):
            return raw
        if isinstance(raw, str):
            return dt_util.parse_datetime(raw)
        return None

    @property
    def media_title(self) -> str | None:
        """Mirrored track title."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_TITLE) if st is not None else None

    @property
    def media_artist(self) -> str | None:
        """Mirrored track artist."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_ARTIST) if st is not None else None

    @property
    def media_album_name(self) -> str | None:
        """Mirrored album name."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_ALBUM_NAME) if st is not None else None

    @property
    def media_album_artist(self) -> str | None:
        """Mirrored album artist."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_ALBUM_ARTIST) if st is not None else None

    @property
    def media_track(self) -> int | None:
        """Mirrored track number."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_TRACK) if st is not None else None

    @property
    def media_playlist(self) -> str | None:
        """Mirrored playlist name."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_PLAYLIST) if st is not None else None

    def _artwork(self) -> tuple[str | None, bool]:
        """Return (artwork URL, needs_own_proxy) for the active speaker or speaker group.

        A plaintext http:// URL is blocked as mixed content on HTTPS pages
        (for example the iPad app), so it is never handed out directly:
        - if the speaker also exposes its Home Assistant proxy URL
          (entity_picture_local), that relative URL is used;
        - otherwise this entity serves the image through its own Home Assistant
          proxy (/api/media_player_proxy/<this entity>).
        Relative and https:// URLs are passed through unchanged.
        """
        st = self._target()
        if st is None or self.state == MediaPlayerState.OFF:
            return None, False
        pic = st.attributes.get(ATTR_ENTITY_PICTURE)
        if isinstance(pic, str) and pic[:7].lower() == "http://":
            local = st.attributes.get(ATTR_ENTITY_PICTURE_LOCAL)
            if isinstance(local, str) and local.startswith("/"):
                return local, False
            return pic, True
        return pic, False

    @property
    def media_image_url(self) -> str | None:
        """Plaintext HTTP artwork URL that Home Assistant fetches for this entity's proxy."""
        url, proxied = self._artwork()
        return url if proxied else None

    @property
    def entity_picture(self) -> str | None:
        """Artwork of the active speaker or speaker group, safe to load over HTTPS."""
        url, proxied = self._artwork()
        if proxied:
            return self.media_image_local
        return url

    @property
    def shuffle(self) -> bool | None:
        """Mirrored shuffle state."""
        st = self._target()
        return st.attributes.get(ATTR_MEDIA_SHUFFLE) if st is not None else None

    @property
    def repeat(self) -> RepeatMode | str | None:
        """Mirrored repeat mode."""
        st = self._target()
        if st is None:
            return None
        raw = st.attributes.get(ATTR_MEDIA_REPEAT)
        if raw is None:
            return None
        try:
            return RepeatMode(raw)
        except ValueError:
            return raw

    @property
    def source(self) -> str | None:
        """Mirrored source."""
        st = self._target()
        return st.attributes.get(ATTR_INPUT_SOURCE) if st is not None else None

    @property
    def source_list(self) -> list[str] | None:
        """Mirrored source list."""
        st = self._target()
        return st.attributes.get(ATTR_INPUT_SOURCE_LIST) if st is not None else None

    @property
    def app_id(self) -> str | None:
        """Mirrored app id."""
        st = self._target()
        return st.attributes.get(ATTR_APP_ID) if st is not None else None

    @property
    def app_name(self) -> str | None:
        """Mirrored app name."""
        st = self._target()
        return st.attributes.get(ATTR_APP_NAME) if st is not None else None

    @property
    def group_members(self) -> list[str] | None:
        """Mirrored group members."""
        st = self._target()
        return st.attributes.get(ATTR_GROUP_MEMBERS) if st is not None else None

    @property
    def extra_restore_state_data(self) -> ExtraStoredData:
        """Persist the active speaker or speaker group across restarts, even if unavailable at shutdown."""
        return RestoredExtraData({ATTR_ACTIVE_ENTITY_ID: self._controller.active_entity_id})

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Expose active target entity & subentry metadata (preserved for restore & card sync)."""
        active = self._controller.active_entity_id
        player_id: str | None = None
        if active:
            try:
                player_id = player_id_for_entity(self.hass, active)
            except PlayerNotFound:
                player_id = None
        return {
            ATTR_ACTIVE_ENTITY_ID: active,
            ATTR_ACTIVE_PLAYER_ID: player_id,
            ATTR_SUBENTRY_ID: self._controller.subentry_id,
        }

    async def _async_forward(self, service: str, data: dict[str, Any] | None = None) -> None:
        """Forward a media_player service call directly to the active speaker or speaker group."""
        target = self._controller.active_entity_id
        if not target or not self._controller.is_target_available:
            raise HomeAssistantError("No available Music Assistant speaker or speaker group is active")
        payload: dict[str, Any] = {ATTR_ENTITY_ID: target}
        if data:
            payload.update(data)
        await self.hass.services.async_call(
            MEDIA_PLAYER_DOMAIN,
            service,
            payload,
            blocking=True,
            context=self._context,
        )

    async def async_turn_on(self) -> None:
        await self._async_forward(SERVICE_TURN_ON)

    async def async_turn_off(self) -> None:
        await self._async_forward(SERVICE_TURN_OFF)

    async def _async_resume_paused_group(self) -> bool:
        """Resume a paused sync group's own queue directly. True when that was sent and Music Assistant accepted it.

        Play on a paused Music Assistant sync group is handed to the speaker leading the group and resumes that
        speaker's own queue, which fails when it is empty. When there is no group queue to resume, or Music Assistant definitely refused or couldn't run the resume, returns False, so play is forwarded as usual.
        """
        target = self._controller.active_entity_id
        st = self._target()
        if not target or st is None or st.state != MediaPlayerState.PAUSED:
            return False
        try:
            player_id = player_id_for_entity(self.hass, target)
        except PlayerNotFound:
            return False
        client = async_get_link(self.hass, self._controller.ma_entry_id).client
        queue_id = paused_sync_group_queue(client, player_id)
        if queue_id is None:
            return False
        # The same permission check Home Assistant's service layer makes when _async_forward calls the target.
        context = self._context
        if context is not None and context.user_id:
            user = await self.hass.auth.async_get_user(context.user_id)
            if user is None:
                raise UnknownUser(context=context)
            if not user.is_admin and not user.permissions.check_entity(target, POLICY_CONTROL):
                raise Unauthorized(context=context, entity_id=target, permission=POLICY_CONTROL)
        try:
            await client.send_command("player_queues/resume", queue_id=queue_id)
        except Exception as err:  # noqa: BLE001 - classify before falling back to the plain play
            if resume_definitely_failed(err):
                LOGGER.warning("Resuming the paused speaker group's queue failed (%s); sending play instead", err)
                return False
            LOGGER.warning("Resuming the paused speaker group's queue gave no definite answer (%s); not sending play again", err or type(err).__name__)
            if isinstance(err, (HomeAssistantError, Unauthorized)):
                raise
            raise HomeAssistantError(str(err) or type(err).__name__) from err
        return True

    async def async_media_play(self) -> None:
        if await self._async_resume_paused_group():
            return
        await self._async_forward(SERVICE_MEDIA_PLAY)

    async def async_media_pause(self) -> None:
        await self._async_forward(SERVICE_MEDIA_PAUSE)

    async def async_media_play_pause(self) -> None:
        # play/pause on a paused player is a play
        if await self._async_resume_paused_group():
            return
        await self._async_forward(SERVICE_MEDIA_PLAY_PAUSE)

    async def async_media_stop(self) -> None:
        await self._async_forward(SERVICE_MEDIA_STOP)

    async def async_media_next_track(self) -> None:
        await self._async_forward(SERVICE_MEDIA_NEXT_TRACK)

    async def async_media_previous_track(self) -> None:
        await self._async_forward(SERVICE_MEDIA_PREVIOUS_TRACK)

    async def async_media_seek(self, position: float) -> None:
        await self._async_forward(SERVICE_MEDIA_SEEK, {ATTR_MEDIA_SEEK_POSITION: position})

    async def async_set_volume_level(self, volume: float) -> None:
        await self._async_forward(SERVICE_VOLUME_SET, {ATTR_MEDIA_VOLUME_LEVEL: volume})

    async def async_volume_up(self) -> None:
        await self._async_forward(SERVICE_VOLUME_UP)

    async def async_volume_down(self) -> None:
        await self._async_forward(SERVICE_VOLUME_DOWN)

    async def async_mute_volume(self, mute: bool) -> None:
        await self._async_forward(SERVICE_VOLUME_MUTE, {ATTR_MEDIA_VOLUME_MUTED: mute})

    async def async_set_shuffle(self, shuffle: bool) -> None:
        await self._async_forward(SERVICE_SHUFFLE_SET, {ATTR_MEDIA_SHUFFLE: shuffle})

    async def async_set_repeat(self, repeat: RepeatMode) -> None:
        await self._async_forward(SERVICE_REPEAT_SET, {ATTR_MEDIA_REPEAT: str(repeat)})

    async def async_play_media(
        self,
        media_type: MediaType | str,
        media_id: str,
        enqueue: MediaPlayerEnqueue | None = None,
        announce: bool | None = None,
        **kwargs: Any,
    ) -> None:
        data: dict[str, Any] = {
            ATTR_MEDIA_CONTENT_TYPE: media_type,
            ATTR_MEDIA_CONTENT_ID: media_id,
        }
        if enqueue is not None:
            data[ATTR_MEDIA_ENQUEUE] = enqueue
        if announce is not None:
            data[ATTR_MEDIA_ANNOUNCE] = announce
        if ATTR_MEDIA_EXTRA in kwargs:
            data[ATTR_MEDIA_EXTRA] = kwargs[ATTR_MEDIA_EXTRA]
        await self._async_forward(SERVICE_PLAY_MEDIA, data)

    async def async_select_source(self, source: str) -> None:
        await self._async_forward(SERVICE_SELECT_SOURCE, {ATTR_INPUT_SOURCE: source})

    async def async_clear_playlist(self) -> None:
        await self._async_forward(SERVICE_CLEAR_PLAYLIST)

    async def async_join_players(self, group_members: list[str]) -> None:
        await self._async_forward(SERVICE_JOIN, {ATTR_GROUP_MEMBERS: group_members})

    async def async_unjoin_player(self) -> None:
        await self._async_forward(SERVICE_UNJOIN)
