"""Play on a paused Music Assistant sync group resumes the group's own queue (proxy Media Player Entity).

Placeholder ids and generic names only.
"""

from __future__ import annotations

from typing import Any

import pytest

from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import async_capture_events

from custom_components.jukebox_kiosk.const import DOMAIN

from .conftest import ENTITY_A, ENTITY_G, PLAYER_A, SYNCGROUP, FakeMa
from .test_media_player_entity import _add_subentry, _set_speaker_state

PROXY = "media_player.test_entry_a"


def _seed(fake_ma: FakeMa, group_source: str | None = SYNCGROUP) -> None:
    """The group plays its own queue; Test Speaker 1 plays its own."""
    fake_ma.players[SYNCGROUP] = {"player_id": SYNCGROUP, "provider": "sync_group", "type": "group", "active_source": group_source}
    fake_ma.player_queues[SYNCGROUP] = {"queue_id": SYNCGROUP, "active": True}
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "provider": "wiim", "type": "player", "active_source": PLAYER_A}
    fake_ma.player_queues[PLAYER_A] = {"queue_id": PLAYER_A, "active": True}


async def _setup(hass: HomeAssistant, kiosk: Any, ws_client: Any, target: str, state: str) -> None:
    await _add_subentry(hass, kiosk.entry_id, "Test Entry A")
    _set_speaker_state(hass, ENTITY_G, state, friendly_name="Test Group", group_members=[ENTITY_G, ENTITY_A])
    _set_speaker_state(hass, ENTITY_A, state, friendly_name="Test Speaker 1")
    ws = await ws_client(hass)
    await ws.send_json({"id": 1, "type": f"{DOMAIN}/set_active_speaker", "media_player_entity_id": PROXY, "target_entity_id": target})
    assert (await ws.receive_json())["success"] is True


async def _press(hass: HomeAssistant, service: str) -> list[tuple[str, Any]]:
    events = async_capture_events(hass, EVENT_CALL_SERVICE)
    await hass.services.async_call("media_player", service, {"entity_id": PROXY}, blocking=True)
    await hass.async_block_till_done()
    return [
        (ev.data["service"], ev.data["service_data"].get("entity_id"))
        for ev in events
        if ev.data["domain"] == "media_player" and ev.data["service_data"].get("entity_id") != PROXY
    ]


def _resumes(fake_ma: FakeMa) -> list[dict[str, Any]]:
    return [args for cmd, args in fake_ma.calls if cmd == "player_queues/resume"]


@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_paused_group_resumes_its_own_queue(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, service: str) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    forwarded = await _press(hass, service)
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == []


async def test_paused_group_whose_active_source_is_the_leader_still_resumes_the_group_queue(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa
) -> None:
    _seed(fake_ma, group_source=PLAYER_A)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    forwarded = await _press(hass, "media_play")
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == []


@pytest.mark.parametrize("state", ["idle", "playing"])
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_group_not_paused_forwards_play(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, state: str, service: str) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, state)
    forwarded = await _press(hass, service)
    assert _resumes(fake_ma) == []
    assert forwarded == [(service, ENTITY_G)]


@pytest.mark.parametrize("state", ["paused", "idle"])
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_single_speaker_forwards_play(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, state: str, service: str) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_A, state)
    forwarded = await _press(hass, service)
    assert _resumes(fake_ma) == []
    assert forwarded == [(service, ENTITY_A)]


async def test_paused_group_without_active_queue_forwards_play(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa) -> None:
    _seed(fake_ma, group_source="line_in")
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    forwarded = await _press(hass, "media_play")
    assert _resumes(fake_ma) == []
    assert forwarded == [("media_play", ENTITY_G)]


@pytest.mark.parametrize("service", ["media_pause", "media_next_track", "media_previous_track"])
async def test_pause_next_previous_unchanged_on_paused_group(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, service: str) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    forwarded = await _press(hass, service)
    assert _resumes(fake_ma) == []
    assert forwarded == [(service, ENTITY_G)]


async def test_play_pause_on_playing_group_forwards(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "playing")
    forwarded = await _press(hass, "media_play_pause")
    assert _resumes(fake_ma) == []
    assert forwarded == [("media_play_pause", ENTITY_G)]


async def test_resume_failure_falls_back_to_media_play(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, caplog: pytest.LogCaptureFixture
) -> None:
    _seed(fake_ma)
    original = fake_ma.send_command

    async def failing(command: str, **kwargs: Any) -> Any:
        if command == "player_queues/resume":
            fake_ma.calls.append((command, kwargs))
            raise RuntimeError("resume refused")
        return await original(command, **kwargs)

    fake_ma.send_command = failing  # type: ignore[method-assign]
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    forwarded = await _press(hass, "media_play")
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == [("media_play", ENTITY_G)]
    assert "sending play instead" in caplog.text


async def test_music_assistant_offline_forwards_play(hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, ma_entry: Any) -> None:
    from homeassistant.config_entries import ConfigEntryState

    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    ma_entry.mock_state(hass, ConfigEntryState.SETUP_RETRY)
    await hass.async_block_till_done()
    forwarded = await _press(hass, "media_play")
    assert _resumes(fake_ma) == []
    assert forwarded == [("media_play", ENTITY_G)]
