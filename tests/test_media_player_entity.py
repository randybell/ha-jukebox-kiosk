"""Phase 1 tests: Jukebox Kiosk Media Player Entity subentries, mirroring, command forwarding, and WS sync."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_capture_events, mock_restore_cache, mock_restore_cache_with_extra_data

from homeassistant.components.media_player import (
    ATTR_APP_ID,
    ATTR_APP_NAME,
    ATTR_GROUP_MEMBERS,
    ATTR_INPUT_SOURCE,
    ATTR_INPUT_SOURCE_LIST,
    ATTR_MEDIA_ALBUM_ARTIST,
    ATTR_MEDIA_ALBUM_NAME,
    ATTR_MEDIA_ARTIST,
    ATTR_MEDIA_CONTENT_ID,
    ATTR_MEDIA_CONTENT_TYPE,
    ATTR_MEDIA_DURATION,
    ATTR_MEDIA_POSITION,
    ATTR_MEDIA_POSITION_UPDATED_AT,
    ATTR_MEDIA_REPEAT,
    ATTR_MEDIA_SHUFFLE,
    ATTR_MEDIA_TITLE,
    ATTR_MEDIA_VOLUME_LEVEL,
    ATTR_MEDIA_VOLUME_MUTED,
    DOMAIN as MEDIA_PLAYER_DOMAIN,
    MediaPlayerEntityFeature,
    RepeatMode,
)
from homeassistant.config_entries import ConfigSubentry, SOURCE_RECONFIGURE, SOURCE_USER
from homeassistant.const import (
    ATTR_ENTITY_ID,
    ATTR_ENTITY_PICTURE,
    ATTR_FRIENDLY_NAME,
    ATTR_SUPPORTED_FEATURES,
    CONF_NAME,
    EVENT_CALL_SERVICE,
    STATE_UNAVAILABLE,
)
from homeassistant.core import HomeAssistant, ServiceCall, State
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er

from custom_components.jukebox_kiosk.const import (
    ATTR_ACTIVE_ENTITY_ID,
    ATTR_ACTIVE_PLAYER_ID,
    ATTR_ACTIVE_SPEAKER_NAME,
    ATTR_MEDIA_PLAYER_ENTITY_ID,
    CONF_GUEST_CLASSES,
    CONF_GUEST_USERS,
    CONF_MA_ENTRY_ID,
    CONF_NON_ADMINS_ARE_GUESTS,
    DOMAIN,
    MA_DOMAIN,
    SUBENTRY_TYPE_PLAYER,
)

from .conftest import ENTITY_A, ENTITY_B, ENTITY_G, MA_ENTRY_ID, PLAYER_A, PLAYER_B, SYNCGROUP, mark_frontend_loaded


def _patch_frontend():
    return (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    )


async def _add_subentry(hass: HomeAssistant, entry_id: str, name: str) -> dict[str, Any]:
    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        res = await hass.config_entries.subentries.async_init(
            (entry_id, SUBENTRY_TYPE_PLAYER),
            context={"source": SOURCE_USER},
        )
        assert res["type"] is FlowResultType.FORM
        res = await hass.config_entries.subentries.async_configure(
            res["flow_id"], {CONF_NAME: name}
        )
        await hass.async_block_till_done()
    return res


def _set_speaker_state(
    hass: HomeAssistant,
    entity_id: str,
    state: str = "playing",
    *,
    friendly_name: str = "Test Speaker 1",
    title: str = "Blue in Green",
    artist: str = "Miles Davis",
    album: str = "Kind of Blue",
    volume: float = 0.45,
    muted: bool = False,
    shuffle: bool = True,
    repeat: str = "all",
    group_members: list[str] | None = None,
    features: int | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    if features is None:
        features = int(
            MediaPlayerEntityFeature.PLAY
            | MediaPlayerEntityFeature.PAUSE
            | MediaPlayerEntityFeature.STOP
            | MediaPlayerEntityFeature.NEXT_TRACK
            | MediaPlayerEntityFeature.PREVIOUS_TRACK
            | MediaPlayerEntityFeature.SEEK
            | MediaPlayerEntityFeature.VOLUME_SET
            | MediaPlayerEntityFeature.VOLUME_STEP
            | MediaPlayerEntityFeature.VOLUME_MUTE
            | MediaPlayerEntityFeature.SHUFFLE_SET
            | MediaPlayerEntityFeature.REPEAT_SET
            | MediaPlayerEntityFeature.PLAY_MEDIA
            | MediaPlayerEntityFeature.TURN_ON
            | MediaPlayerEntityFeature.TURN_OFF
            | MediaPlayerEntityFeature.SELECT_SOURCE
            | MediaPlayerEntityFeature.CLEAR_PLAYLIST
            | MediaPlayerEntityFeature.GROUPING
        )
    attrs: dict[str, Any] = {
        ATTR_FRIENDLY_NAME: friendly_name,
        ATTR_SUPPORTED_FEATURES: features,
        ATTR_MEDIA_TITLE: title,
        ATTR_MEDIA_ARTIST: artist,
        ATTR_MEDIA_ALBUM_NAME: album,
        ATTR_MEDIA_ALBUM_ARTIST: artist,
        ATTR_ENTITY_PICTURE: "/api/media_player_proxy/cover.jpg",
        ATTR_MEDIA_DURATION: 327,
        ATTR_MEDIA_POSITION: 64,
        ATTR_MEDIA_POSITION_UPDATED_AT: datetime(2026, 12, 23, 20, 0, 0, tzinfo=UTC).isoformat(),
        ATTR_MEDIA_VOLUME_LEVEL: volume,
        ATTR_MEDIA_VOLUME_MUTED: muted,
        ATTR_MEDIA_SHUFFLE: shuffle,
        ATTR_MEDIA_REPEAT: repeat,
        ATTR_MEDIA_CONTENT_TYPE: "music",
        ATTR_MEDIA_CONTENT_ID: "library://track/42",
        ATTR_INPUT_SOURCE: "Music Assistant",
        ATTR_INPUT_SOURCE_LIST: ["Music Assistant", "Line In"],
        ATTR_APP_ID: "music_assistant",
        ATTR_APP_NAME: "Music Assistant",
    }
    if group_members is not None:
        attrs[ATTR_GROUP_MEMBERS] = group_members
    if extra:
        attrs.update(extra)
    hass.states.async_set(entity_id, state, attrs)


async def test_subentry_add_reconfigure_remove_lifecycle(hass: HomeAssistant, kiosk: Any) -> None:
    """Adding a named subentry creates device + media_player + active_speaker sensor; removing cleans up all."""
    res = await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    assert res["type"] is FlowResultType.CREATE_ENTRY
    assert res["title"] == "Test Entry A"

    # Duplicate name (case-insensitive) and empty name are rejected
    dup_init = await hass.config_entries.subentries.async_init(
        (kiosk.entry_id, SUBENTRY_TYPE_PLAYER),
        context={"source": SOURCE_USER},
    )
    empty_res = await hass.config_entries.subentries.async_configure(dup_init["flow_id"], {CONF_NAME: "   "})
    assert empty_res["type"] is FlowResultType.FORM
    assert empty_res["errors"] == {CONF_NAME: "empty_name"}

    dup_res = await hass.config_entries.subentries.async_configure(dup_init["flow_id"], {CONF_NAME: "test entry a"})
    assert dup_res["type"] is FlowResultType.FORM
    assert dup_res["errors"] == {CONF_NAME: "name_exists"}

    # Add second independent entry
    res2 = await _add_subentry(hass, kiosk.entry_id, "Test Entry B")
    assert res2["type"] is FlowResultType.CREATE_ENTRY

    dev_reg = dr.async_get(hass)
    ent_reg = er.async_get(hass)

    entry_a_sub_id = next(sid for sid, s in kiosk.subentries.items() if s.title == "Test Entry A")
    entry_b_sub_id = next(sid for sid, s in kiosk.subentries.items() if s.title == "Test Entry B")

    entry_a_dev = dev_reg.async_get_device_by_identifier((DOMAIN, entry_a_sub_id), kiosk.entry_id)
    entry_b_dev = dev_reg.async_get_device_by_identifier((DOMAIN, entry_b_sub_id), kiosk.entry_id)
    assert entry_a_dev is not None and entry_a_dev.name == "Test Entry A"
    assert entry_b_dev is not None and entry_b_dev.name == "Test Entry B"

    mp_entry_a = ent_reg.async_get_entity_id("media_player", DOMAIN, f"{entry_a_sub_id}_media_player")
    sensor_entry_a = ent_reg.async_get_entity_id("sensor", DOMAIN, f"{entry_a_sub_id}_active_speaker")
    mp_entry_b = ent_reg.async_get_entity_id("media_player", DOMAIN, f"{entry_b_sub_id}_media_player")
    sensor_entry_b = ent_reg.async_get_entity_id("sensor", DOMAIN, f"{entry_b_sub_id}_active_speaker")
    assert mp_entry_a == "media_player.test_entry_a"
    assert sensor_entry_a == "sensor.test_entry_a_active_speaker"
    assert mp_entry_b == "media_player.test_entry_b" or mp_entry_b.startswith("media_player.test_entry_b")
    assert sensor_entry_b == "sensor.test_entry_b_active_speaker"

    # Entities belong to their respective device & subentry
    assert ent_reg.async_get(mp_entry_a).device_id == entry_a_dev.id
    assert ent_reg.async_get(sensor_entry_a).device_id == entry_a_dev.id
    assert ent_reg.async_get(mp_entry_a).config_subentry_id == entry_a_sub_id
    assert ent_reg.async_get(sensor_entry_a).config_subentry_id == entry_a_sub_id

    # Reconfigure (rename) Test Entry A -> Workshop
    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        rec = await hass.config_entries.subentries.async_init(
            (kiosk.entry_id, SUBENTRY_TYPE_PLAYER),
            context={"source": SOURCE_RECONFIGURE, "subentry_id": entry_a_sub_id},
        )
        assert rec["type"] is FlowResultType.FORM
        rec_done = await hass.config_entries.subentries.async_configure(
            rec["flow_id"], {CONF_NAME: "Workshop"}
        )
        await hass.async_block_till_done()
    assert rec_done["type"] is FlowResultType.ABORT
    assert kiosk.subentries[entry_a_sub_id].title == "Workshop"

    # Remove Workshop subentry -> device and entities removed automatically, Test Entry B remains intact
    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        hass.config_entries.async_remove_subentry(kiosk, entry_a_sub_id)
        await hass.async_block_till_done()

    assert dev_reg.async_get_device_by_identifier((DOMAIN, entry_a_sub_id), kiosk.entry_id) is None
    assert ent_reg.async_get(mp_entry_a) is None
    assert ent_reg.async_get(sensor_entry_a) is None
    assert dev_reg.async_get_device_by_identifier((DOMAIN, entry_b_sub_id), kiosk.entry_id) is not None
    assert ent_reg.async_get(mp_entry_b) is not None
    assert ent_reg.async_get(sensor_entry_b) is not None


async def test_mirroring_switching_group_changes_and_unavailable(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """Media Player Entity mirrors speakers & speaker groups, follows group member updates, and handles drops."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(
        hass,
        ENTITY_A,
        "playing",
        friendly_name="Test Speaker 1",
        title="So What",
        artist="Miles Davis",
        album="Kind of Blue",
        volume=0.4,
        muted=False,
    )
    _set_speaker_state(
        hass,
        ENTITY_G,
        "paused",
        friendly_name="Test Group",
        title="Take Five",
        artist="Dave Brubeck",
        album="Time Out",
        volume=0.65,
        muted=True,
        shuffle=False,
        repeat="one",
        group_members=[ENTITY_A, ENTITY_B],
    )

    ws = await hass_ws_client(hass)

    # Select single speaker via WS
    await ws.send_json({
        "id": 1,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": ENTITY_A,
    })
    resp = await ws.receive_json()
    assert resp["success"] is True
    assert resp["result"] == {"media_player_entity_id": "media_player.test_entry_a", "active_entity_id": ENTITY_A}

    st = hass.states.get("media_player.test_entry_a")
    assert st is not None
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_TITLE] == "So What"
    assert st.attributes[ATTR_MEDIA_ARTIST] == "Miles Davis"
    assert st.attributes[ATTR_MEDIA_ALBUM_NAME] == "Kind of Blue"
    assert st.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.4
    assert st.attributes[ATTR_MEDIA_VOLUME_MUTED] is False
    assert st.attributes[ATTR_MEDIA_SHUFFLE] is True
    assert st.attributes[ATTR_MEDIA_REPEAT] == "all"
    assert st.attributes[ATTR_ENTITY_PICTURE] == "/api/media_player_proxy/cover.jpg"
    assert st.attributes[ATTR_ACTIVE_ENTITY_ID] == ENTITY_A
    assert st.attributes[ATTR_ACTIVE_PLAYER_ID] == PLAYER_A

    sensor = hass.states.get("sensor.test_entry_a_active_speaker")
    assert sensor is not None
    assert sensor.state == ENTITY_A
    assert sensor.attributes[ATTR_ACTIVE_SPEAKER_NAME] == "Test Speaker 1"
    assert sensor.attributes["available"] is True
    assert sensor.attributes[ATTR_MEDIA_PLAYER_ENTITY_ID] == "media_player.test_entry_a"

    # Switch to speaker group via WS -> immediately mirrors group
    await ws.send_json({
        "id": 2,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": ENTITY_G,
    })
    assert (await ws.receive_json())["success"] is True

    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "paused"
    assert st.attributes[ATTR_MEDIA_TITLE] == "Take Five"
    assert st.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.65
    assert st.attributes[ATTR_MEDIA_VOLUME_MUTED] is True
    assert st.attributes[ATTR_GROUP_MEMBERS] == [ENTITY_A, ENTITY_B]
    assert st.attributes[ATTR_ACTIVE_ENTITY_ID] == ENTITY_G
    assert st.attributes[ATTR_ACTIVE_PLAYER_ID] == SYNCGROUP
    assert hass.states.get("sensor.test_entry_a_active_speaker").state == ENTITY_G

    # Member speaker dropped from active group + group volume changes -> proxy stays synced
    _set_speaker_state(
        hass,
        ENTITY_G,
        "playing",
        friendly_name="Test Group",
        title="Take Five",
        artist="Dave Brubeck",
        album="Time Out",
        volume=0.5,
        muted=False,
        group_members=[ENTITY_A],
    )
    await hass.async_block_till_done()
    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.5
    assert st.attributes[ATTR_MEDIA_VOLUME_MUTED] is False
    assert st.attributes[ATTR_GROUP_MEMBERS] == [ENTITY_A]

    # Active speaker group becomes unavailable -> proxy immediately unavailable with no stale track info
    hass.states.async_set(ENTITY_G, STATE_UNAVAILABLE, {})
    await hass.async_block_till_done()
    st = hass.states.get("media_player.test_entry_a")
    assert st.state == STATE_UNAVAILABLE
    assert ATTR_MEDIA_TITLE not in st.attributes
    assert ATTR_MEDIA_ARTIST not in st.attributes
    assert ATTR_MEDIA_VOLUME_LEVEL not in st.attributes
    assert st.attributes.get(ATTR_SUPPORTED_FEATURES, 0) == 0
    assert hass.states.get("sensor.test_entry_a_active_speaker").attributes["available"] is False

    # Dropped speaker group comes back online while still selected -> resumes mirroring automatically
    _set_speaker_state(hass, ENTITY_G, "playing", friendly_name="Test Group", title="Blue Rondo", volume=0.7)
    await hass.async_block_till_done()
    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_TITLE] == "Blue Rondo"
    assert st.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.7
    assert hass.states.get("sensor.test_entry_a_active_speaker").attributes["available"] is True

    # Active speaker removed completely from HA states -> proxy immediately unavailable
    hass.states.async_remove(ENTITY_G)
    await hass.async_block_till_done()
    assert hass.states.get("media_player.test_entry_a").state == STATE_UNAVAILABLE

    # Newly added MA speaker appears and is selected -> immediately mirrored
    new_entity = "media_player.test_speaker_3"
    er.async_get(hass).async_get_or_create(
        "media_player", MA_DOMAIN, "player_test_speaker_3_placeholder", suggested_object_id="test_speaker_3"
    )
    _set_speaker_state(hass, new_entity, "playing", friendly_name="Test Speaker 3", title="Autumn Leaves")
    await ws.send_json({
        "id": 3,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": new_entity,
    })
    assert (await ws.receive_json())["success"] is True
    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_TITLE] == "Autumn Leaves"
    assert st.attributes[ATTR_ACTIVE_ENTITY_ID] == new_entity


async def test_command_forwarding(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any) -> None:
    """Commands sent to the Media Player Entity are forwarded directly to the active speaker or group."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(hass, ENTITY_A, "playing", friendly_name="Test Speaker 1")

    ws = await hass_ws_client(hass)
    await ws.send_json({
        "id": 1,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": ENTITY_A,
    })
    assert (await ws.receive_json())["success"] is True

    recorded: list[tuple[str, dict[str, Any]]] = []

    async def _recorder(call: ServiceCall) -> None:
        recorded.append((call.service, dict(call.data)))

    # Intercept forwarded calls to ENTITY_A by wrapping media_player services
    services_to_test = [
        ("media_play", {}),
        ("media_pause", {}),
        ("media_play_pause", {}),
        ("media_stop", {}),
        ("media_next_track", {}),
        ("media_previous_track", {}),
        ("media_seek", {"seek_position": 42.5}),
        ("volume_set", {"volume_level": 0.35}),
        ("volume_up", {}),
        ("volume_down", {}),
        ("volume_mute", {"is_volume_muted": True}),
        ("shuffle_set", {"shuffle": False}),
        ("repeat_set", {"repeat": RepeatMode.ONE}),
        ("play_media", {"media_content_type": "music", "media_content_id": "library://track/99", "enqueue": "play"}),
        ("turn_on", {}),
        ("turn_off", {}),
        ("select_source", {"source": "Line In"}),
        ("clear_playlist", {}),
    ]

    events = async_capture_events(hass, EVENT_CALL_SERVICE)
    for service, extra in services_to_test:
        await hass.services.async_call(
            MEDIA_PLAYER_DOMAIN,
            service,
            {ATTR_ENTITY_ID: "media_player.test_entry_a", **extra},
            blocking=True,
        )
    await hass.async_block_till_done()

    recorded = [
        (ev.data["service"], dict(ev.data["service_data"]))
        for ev in events
        if ev.data["domain"] == MEDIA_PLAYER_DOMAIN
        and ev.data["service_data"].get(ATTR_ENTITY_ID) == ENTITY_A
    ]
    assert len(recorded) == len(services_to_test)
    for (svc, extra), (got_svc, got_data) in zip(services_to_test, recorded, strict=True):
        assert got_svc == svc
        assert got_data[ATTR_ENTITY_ID] == ENTITY_A
        for k, v in extra.items():
            assert str(got_data[k]) == str(v)

    # When active target becomes unavailable, no service call is forwarded to the unavailable target
    hass.states.async_set(ENTITY_A, STATE_UNAVAILABLE, {})
    await hass.async_block_till_done()
    before_count = len(events)
    await hass.services.async_call(
        MEDIA_PLAYER_DOMAIN,
        "media_play",
        {ATTR_ENTITY_ID: "media_player.test_entry_a"},
        blocking=True,
    )
    await hass.async_block_till_done()
    forwarded_after = [
        ev for ev in events[before_count:]
        if ev.data["domain"] == MEDIA_PLAYER_DOMAIN
        and ev.data["service_data"].get(ATTR_ENTITY_ID) == ENTITY_A
    ]
    assert forwarded_after == []


async def test_multiple_independent_entries(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any) -> None:
    """Two integration entries operate completely independently."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    await _add_subentry(hass, kiosk.entry_id, "Workshop")

    _set_speaker_state(hass, ENTITY_A, "playing", friendly_name="Test Speaker 1", title="Track A", volume=0.3)
    _set_speaker_state(hass, ENTITY_B, "paused", friendly_name="Test Speaker 2", title="Track B", volume=0.8)

    ws = await hass_ws_client(hass)
    await ws.send_json({
        "id": 1,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": ENTITY_A,
    })
    assert (await ws.receive_json())["success"] is True

    await ws.send_json({
        "id": 2,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.workshop",
        "target_entity_id": ENTITY_B,
    })
    assert (await ws.receive_json())["success"] is True

    st_g = hass.states.get("media_player.test_entry_a")
    st_w = hass.states.get("media_player.workshop")
    assert st_g.attributes[ATTR_MEDIA_TITLE] == "Track A"
    assert st_g.attributes[ATTR_ACTIVE_ENTITY_ID] == ENTITY_A
    assert st_w.attributes[ATTR_MEDIA_TITLE] == "Track B"
    assert st_w.attributes[ATTR_ACTIVE_ENTITY_ID] == ENTITY_B

    # Switching Test Entry A to Test Group does not affect Workshop
    _set_speaker_state(hass, ENTITY_G, "playing", friendly_name="Test Group", title="Group Track")
    await ws.send_json({
        "id": 3,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": "media_player.test_entry_a",
        "target_entity_id": ENTITY_G,
    })
    assert (await ws.receive_json())["success"] is True
    assert hass.states.get("media_player.test_entry_a").attributes[ATTR_MEDIA_TITLE] == "Group Track"
    assert hass.states.get("media_player.workshop").attributes[ATTR_MEDIA_TITLE] == "Track B"
    assert hass.states.get("sensor.workshop_active_speaker").state == ENTITY_B


async def test_restart_persistence_and_reconnect(hass: HomeAssistant, ma_entry: MockConfigEntry) -> None:
    """After a restart, the Media Player Entity restores its last speaker and reconnects when MA is ready."""
    await mark_frontend_loaded(hass)
    hass.states.async_remove(ENTITY_G)
    sub = ConfigSubentry(
        data={CONF_NAME: "Test Entry A"},
        subentry_type=SUBENTRY_TYPE_PLAYER,
        title="Test Entry A",
        unique_id=None,
    )
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Jukebox Kiosk",
        data={CONF_MA_ENTRY_ID: MA_ENTRY_ID},
        options={CONF_GUEST_USERS: [], CONF_NON_ADMINS_ARE_GUESTS: True, CONF_GUEST_CLASSES: ["read"]},
        subentries_data=[
            {
                "data": {CONF_NAME: "Test Entry A"},
                "subentry_type": SUBENTRY_TYPE_PLAYER,
                "title": "Test Entry A",
                "unique_id": None,
            }
        ],
    )
    entry.add_to_hass(hass)

    # Simulate HA restore cache containing last selected speaker (ENTITY_G) before MA has created its state
    mock_restore_cache(
        hass,
        [
            State(
                "media_player.test_entry_a",
                "playing",
                {ATTR_ACTIVE_ENTITY_ID: ENTITY_G},
            )
        ],
    )

    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    # Before MA creates ENTITY_G state, proxy remembers ENTITY_G and shows unavailable (Active Speaker sensor reports it)
    st = hass.states.get("media_player.test_entry_a")
    assert st is not None
    assert st.state == STATE_UNAVAILABLE
    assert hass.states.get("sensor.test_entry_a_active_speaker").state == ENTITY_G
    assert hass.states.get("sensor.test_entry_a_active_speaker").attributes["available"] is False

    # Once Music Assistant finishes startup and publishes ENTITY_G, proxy reconnects automatically
    _set_speaker_state(hass, ENTITY_G, "playing", friendly_name="Test Group", title="Restored Song", volume=0.55)
    await hass.async_block_till_done()

    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_TITLE] == "Restored Song"
    assert st.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.55


async def test_ws_validation_and_loop_prevention(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """WS command rejects unknown proxy, non-media_player, self-target, other proxy, and non-MA media_player."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    await _add_subentry(hass, kiosk.entry_id, "Workshop")

    # Register a non-MA media_player (e.g. sonos)
    er.async_get(hass).async_get_or_create(
        "media_player", "sonos", "sonos_1", suggested_object_id="sonos_living"
    )

    ws = await hass_ws_client(hass)

    cases = [
        ("media_player.does_not_exist", ENTITY_A, "not_found"),
        ("media_player.test_entry_a", "light.test_speaker_1", "invalid_target"),
        ("media_player.test_entry_a", "media_player.test_entry_a", "invalid_target"),
        ("media_player.test_entry_a", "media_player.workshop", "invalid_target"),
        ("media_player.test_entry_a", "media_player.sonos_living", "invalid_target"),
    ]
    for idx, (proxy_id, target_id, expected_code) in enumerate(cases, start=1):
        await ws.send_json({
            "id": idx,
            "type": f"{DOMAIN}/set_active_speaker",
            "media_player_entity_id": proxy_id,
            "target_entity_id": target_id,
        })
        resp = await ws.receive_json()
        assert resp["success"] is False
        assert resp["error"]["code"] == expected_code


async def test_restart_persistence_when_unavailable_at_shutdown(hass: HomeAssistant, ma_entry: MockConfigEntry) -> None:
    """Restores last active speaker from extra_restore_state_data even if it was unavailable at shutdown."""
    await mark_frontend_loaded(hass)
    hass.states.async_remove(ENTITY_A)
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Jukebox Kiosk",
        data={CONF_MA_ENTRY_ID: MA_ENTRY_ID},
        options={CONF_GUEST_USERS: [], CONF_NON_ADMINS_ARE_GUESTS: True, CONF_GUEST_CLASSES: ["read"]},
        subentries_data=[
            {
                "data": {CONF_NAME: "Test Entry A"},
                "subentry_type": SUBENTRY_TYPE_PLAYER,
                "title": "Test Entry A",
                "unique_id": None,
            }
        ],
    )
    entry.add_to_hass(hass)

    mock_restore_cache_with_extra_data(
        hass,
        [
            (
                State("media_player.test_entry_a", STATE_UNAVAILABLE, {}),
                {ATTR_ACTIVE_ENTITY_ID: ENTITY_A},
            )
        ],
    )

    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    assert hass.states.get("media_player.test_entry_a").state == STATE_UNAVAILABLE
    assert hass.states.get("sensor.test_entry_a_active_speaker").state == ENTITY_A

    _set_speaker_state(hass, ENTITY_A, "playing", friendly_name="Test Speaker 1", title="Recovered Track")
    await hass.async_block_till_done()
    st = hass.states.get("media_player.test_entry_a")
    assert st.state == "playing"
    assert st.attributes[ATTR_MEDIA_TITLE] == "Recovered Track"


PROXY = "media_player.test_entry_a"
HTTP_ART = "http://192.0.2.10:8095/imageproxy/abc123?size=512&fmt=jpg"
HTTP_ART_2 = "http://192.0.2.10:8095/imageproxy/def456?size=512&fmt=jpg"
LOCAL_ART = "/api/media_player_proxy/media_player.test_speaker?token=abc&cache=123"
HTTPS_ART = "https://example.com/art.jpg"


async def _select(ws: Any, msg_id: int, target: str) -> None:
    await ws.send_json({
        "id": msg_id,
        "type": f"{DOMAIN}/set_active_speaker",
        "media_player_entity_id": PROXY,
        "target_entity_id": target,
    })
    assert (await ws.receive_json())["success"] is True


def _proxy_attrs(hass: HomeAssistant) -> dict[str, Any]:
    st = hass.states.get(PROXY)
    assert st is not None
    return dict(st.attributes)


async def test_artwork_http_with_local_uses_target_proxy_url(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """Speaker with plaintext http artwork plus entity_picture_local: proxy shows the relative proxy URL."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(
        hass, ENTITY_A, "playing",
        extra={ATTR_ENTITY_PICTURE: HTTP_ART, "entity_picture_local": LOCAL_ART},
    )
    ws = await hass_ws_client(hass)
    await _select(ws, 1, ENTITY_A)
    attrs = _proxy_attrs(hass)
    assert attrs[ATTR_ENTITY_PICTURE] == LOCAL_ART
    assert not attrs[ATTR_ENTITY_PICTURE].startswith("http://")


async def test_artwork_http_only_served_through_own_ha_proxy(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, hass_client: Any
) -> None:
    """Speaker with only plaintext http artwork: proxy serves it via its own /api/media_player_proxy URL."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(hass, ENTITY_A, "playing", extra={ATTR_ENTITY_PICTURE: HTTP_ART})
    ws = await hass_ws_client(hass)
    await _select(ws, 1, ENTITY_A)
    pic = _proxy_attrs(hass)[ATTR_ENTITY_PICTURE]
    assert pic.startswith(f"/api/media_player_proxy/{PROXY}?token=")
    assert "http://" not in pic

    fetched: list[str] = []

    async def _fake_fetch(_logger: Any, _hass: HomeAssistant, url: str) -> tuple[bytes, str]:
        fetched.append(url)
        return b"\xff\xd8jpegbytes", "image/jpeg"

    client = await hass_client()
    with patch("homeassistant.components.media_player.async_fetch_image", side_effect=_fake_fetch):
        resp = await client.get(pic)
        assert resp.status == 200
        assert await resp.read() == b"\xff\xd8jpegbytes"
    assert fetched == [HTTP_ART]


async def test_artwork_relative_and_https_passed_through(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """Relative and https artwork URLs are mirrored unchanged."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    ws = await hass_ws_client(hass)

    _set_speaker_state(hass, ENTITY_A, "playing", extra={ATTR_ENTITY_PICTURE: "/api/media_player_proxy/cover.jpg"})
    await _select(ws, 1, ENTITY_A)
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE] == "/api/media_player_proxy/cover.jpg"

    _set_speaker_state(hass, ENTITY_A, "playing", extra={ATTR_ENTITY_PICTURE: HTTPS_ART})
    await hass.async_block_till_done()
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE] == HTTPS_ART


async def test_artwork_none_when_off_unavailable_or_no_speaker(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """No artwork when no speaker is selected, or the active speaker is off or unavailable."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    assert ATTR_ENTITY_PICTURE not in _proxy_attrs(hass)

    _set_speaker_state(hass, ENTITY_A, "playing", extra={ATTR_ENTITY_PICTURE: HTTP_ART})
    ws = await hass_ws_client(hass)
    await _select(ws, 1, ENTITY_A)
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE].startswith("/api/media_player_proxy/")

    _set_speaker_state(hass, ENTITY_A, "off", extra={ATTR_ENTITY_PICTURE: HTTP_ART})
    await hass.async_block_till_done()
    assert ATTR_ENTITY_PICTURE not in _proxy_attrs(hass)

    hass.states.async_set(ENTITY_A, STATE_UNAVAILABLE, {})
    await hass.async_block_till_done()
    assert ATTR_ENTITY_PICTURE not in _proxy_attrs(hass)

    hass.states.async_remove(ENTITY_A)
    await hass.async_block_till_done()
    assert ATTR_ENTITY_PICTURE not in _proxy_attrs(hass)


async def test_artwork_updates_when_switching_speakers(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any
) -> None:
    """Switching the active speaker updates the artwork URL immediately, including proxy cache keys."""
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(
        hass, ENTITY_A, "playing",
        extra={ATTR_ENTITY_PICTURE: HTTP_ART, "entity_picture_local": LOCAL_ART},
    )
    _set_speaker_state(hass, ENTITY_B, "playing", friendly_name="Test Speaker 2", extra={ATTR_ENTITY_PICTURE: HTTP_ART_2})
    _set_speaker_state(
        hass, ENTITY_G, "playing", friendly_name="Test Group",
        extra={ATTR_ENTITY_PICTURE: HTTPS_ART}, group_members=[ENTITY_A, ENTITY_B],
    )
    ws = await hass_ws_client(hass)

    await _select(ws, 1, ENTITY_A)
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE] == LOCAL_ART

    await _select(ws, 2, ENTITY_B)
    pic_b = _proxy_attrs(hass)[ATTR_ENTITY_PICTURE]
    assert pic_b.startswith(f"/api/media_player_proxy/{PROXY}?token=")

    # Same speaker, new track art: the proxied URL changes (new cache key)
    _set_speaker_state(hass, ENTITY_B, "playing", friendly_name="Test Speaker 2", extra={ATTR_ENTITY_PICTURE: HTTP_ART})
    await hass.async_block_till_done()
    pic_b2 = _proxy_attrs(hass)[ATTR_ENTITY_PICTURE]
    assert pic_b2.startswith(f"/api/media_player_proxy/{PROXY}?token=")
    assert pic_b2 != pic_b

    await _select(ws, 3, ENTITY_G)
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE] == HTTPS_ART

    await _select(ws, 4, ENTITY_A)
    assert _proxy_attrs(hass)[ATTR_ENTITY_PICTURE] == LOCAL_ART
