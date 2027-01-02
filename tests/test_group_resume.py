"""Play on a paused Music Assistant sync group resumes the group's own queue (proxy Media Player Entity).

Placeholder ids and generic names only.
"""

from __future__ import annotations

import asyncio

from typing import Any

import pytest

from music_assistant_client.exceptions import ConnectionClosed, ConnectionFailed, InvalidServerVersion, InvalidState, NotConnected, TransportError
from music_assistant_models.errors import InvalidCommand, MusicAssistantError, PlayerCommandFailed, QueueEmpty, UnsupportedFeaturedException

from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.exceptions import HomeAssistantError, Unauthorized, UnknownUser
from homeassistant.core import Context, HomeAssistant
from pytest_homeassistant_custom_component.common import async_capture_events

from custom_components.jukebox_kiosk import websocket_api
from custom_components.jukebox_kiosk.const import DOMAIN
from custom_components.jukebox_kiosk.websocket_api import forward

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
            raise PlayerCommandFailed("resume refused")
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


def _user_policy(user: Any, group: dict[str, bool] | bool) -> None:
    user.mock_policy({
        "entities": {
            "entity_ids": {
                PROXY: True,
                ENTITY_A: True,
                ENTITY_G: group,
            }
        }
    })


async def _press_as(hass: HomeAssistant, service: str, context: Context, error: type[Exception] | None = None) -> tuple[list[Any], Any]:
    events = async_capture_events(hass, EVENT_CALL_SERVICE)
    caught = None
    if error is not None:
        with pytest.raises(error) as raised:
            await hass.services.async_call("media_player", service, {"entity_id": PROXY}, blocking=True, context=context)
        caught = raised.value
    else:
        await hass.services.async_call("media_player", service, {"entity_id": PROXY}, blocking=True, context=context)
    await hass.async_block_till_done()
    forwarded = [
        (ev.data["service"], ev.data["service_data"].get("entity_id"))
        for ev in events
        if ev.data["domain"] == "media_player" and ev.data["service_data"].get("entity_id") != PROXY
    ]
    return forwarded, caught


def _fail_resume(fake_ma: FakeMa, error: BaseException | None) -> None:
    original = fake_ma.send_command

    async def failing(command: str, **kwargs: Any) -> Any:
        if command == "player_queues/resume":
            fake_ma.calls.append((command, kwargs))
            if error is None:
                await asyncio.Event().wait()
            raise error
        return await original(command, **kwargs)

    fake_ma.send_command = failing  # type: ignore[method-assign]


@pytest.mark.parametrize("group_policy", [False, {"read": True}])
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_user_without_group_control_cannot_resume(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, user_token: Any, service: str, group_policy: Any
) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    user = user_token[0]
    _user_policy(user, group_policy)
    assert not user.is_admin
    assert user.permissions.check_entity(PROXY, POLICY_CONTROL)
    context = Context(user_id=user.id)
    forwarded, err = await _press_as(hass, service, context, Unauthorized)
    assert err.entity_id == ENTITY_G
    assert err.permission == POLICY_CONTROL
    assert err.context == context
    assert _resumes(fake_ma) == []
    assert forwarded == []


@pytest.mark.parametrize("who", ["admin", "none", "permitted_user"])
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_authorized_contexts_resume(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, user_token: Any, hass_admin_user: Any, service: str, who: str
) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    user = user_token[0]
    _user_policy(user, True)
    context = {
        "admin": Context(user_id=hass_admin_user.id),
        "none": Context(),
        "permitted_user": Context(user_id=user.id),
    }[who]
    forwarded, _ = await _press_as(hass, service, context)
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == []


@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_unknown_user_cannot_resume(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, service: str
) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    # Call the entity directly: Home Assistant itself refuses an unknown user before the entity is reached.
    entity = hass.data["entity_components"]["media_player"].get_entity(PROXY)
    entity.async_set_context(Context(user_id="unknown_user_placeholder"))
    with pytest.raises(UnknownUser):
        await getattr(entity, "async_" + service)()
    assert _resumes(fake_ma) == []


REFUSALS = {
    "failed": lambda: PlayerCommandFailed("Test Group could not resume"),
    "empty": lambda: QueueEmpty("The queue of Test Group is empty"),
    "unknown": lambda: InvalidCommand("Unknown command player_queues/resume"),
    "unsupported": lambda: UnsupportedFeaturedException("Not supported"),
    "generic": lambda: MusicAssistantError("Resume failed"),
    "not_connected_before_send": lambda: InvalidState("Not connected"),
    "disconnected_before_send": lambda: NotConnected(),
    "old_server": lambda: InvalidServerVersion("Command not available"),
}

UNCERTAIN = {
    "timeout": lambda: TimeoutError("Music Assistant did not answer"),
    "connection_closed": lambda: ConnectionClosed("Connection was closed."),
    "connection_failed": lambda: ConnectionFailed(),
    "transport": lambda: TransportError("Transport error"),
    "os_connection": lambda: ConnectionResetError("Connection reset"),
    "unknown": lambda: RuntimeError("Unexpected error"),
}


@pytest.mark.parametrize("kind", list(REFUSALS))
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_definite_resume_failure_falls_back(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, service: str, kind: str
) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    _fail_resume(fake_ma, REFUSALS[kind]())
    forwarded, _ = await _press_as(hass, service, Context())
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == [(service, ENTITY_G)]


@pytest.mark.parametrize("kind", list(UNCERTAIN))
@pytest.mark.parametrize("service", ["media_play", "media_play_pause"])
async def test_uncertain_resume_failure_raises_without_second_play(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, caplog: pytest.LogCaptureFixture, service: str, kind: str
) -> None:
    _seed(fake_ma)
    await _setup(hass, kiosk, hass_ws_client, ENTITY_G, "paused")
    _fail_resume(fake_ma, UNCERTAIN[kind]())
    forwarded, _ = await _press_as(hass, service, Context(), HomeAssistantError)
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
    assert forwarded == []
    assert "not sending play again" in caplog.text
    assert "sending play instead" not in caplog.text


@pytest.mark.parametrize("group_policy", [False, {"read": True}])
async def test_card_websocket_resume_requires_group_control(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, user_token: Any, admin_token: Any, group_policy: Any
) -> None:
    _seed(fake_ma)
    user, token = user_token
    ws = await hass_ws_client(access_token=token)

    async def resume(client: Any, queue_id: str = SYNCGROUP) -> dict[str, Any]:
        await client.send_json_auto_id({"type": f"{DOMAIN}/ma", "command": "player_queues/resume", "args": {"queue_id": queue_id}})
        return await client.receive_json()

    _user_policy(user, group_policy)
    denied = await resume(ws)
    assert denied["success"] is False
    assert denied["error"]["code"] == "unauthorized"
    unknown = await resume(ws, "syncgroup_unknown_placeholder")
    assert unknown["success"] is False
    assert unknown["error"]["code"] == "unauthorized"
    assert _resumes(fake_ma) == []

    _user_policy(user, True)
    allowed = await resume(ws)
    assert allowed["success"] is True
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]

    _user_policy(user, False)
    await forward(hass, admin_token[0], "player_queues/resume", {"queue_id": SYNCGROUP})
    assert len(_resumes(fake_ma)) == 2


@pytest.mark.parametrize(
    "kind,expected",
    [
        ("refusal", "resume_failed"),
        ("unknown_command", "resume_failed"),
        ("unsupported", "resume_failed"),
        ("not_connected_before_send", "resume_failed"),
        ("timeout", "timeout"),
        ("connection", "ma_error"),
        ("unexpected", "ma_error"),
    ],
)
async def test_card_websocket_distinguishes_resume_errors(
    hass: HomeAssistant, kiosk: Any, hass_ws_client: Any, fake_ma: FakeMa, user_token: Any, monkeypatch: pytest.MonkeyPatch, kind: str, expected: str
) -> None:
    _seed(fake_ma)
    ws = await hass_ws_client(access_token=user_token[1])
    errors: dict[str, BaseException | None] = {
        "refusal": PlayerCommandFailed("Test Group could not resume"),
        "unknown_command": InvalidCommand("Unknown command"),
        "unsupported": UnsupportedFeaturedException("Not supported"),
        "not_connected_before_send": InvalidState("Not connected"),
        "timeout": None,
        "connection": ConnectionClosed("Connection was closed."),
        "unexpected": RuntimeError("Unexpected error"),
    }
    monkeypatch.setattr(websocket_api, "COMMAND_TIMEOUT", 0.05)
    _fail_resume(fake_ma, errors[kind])
    await ws.send_json_auto_id({"type": f"{DOMAIN}/ma", "command": "player_queues/resume", "args": {"queue_id": SYNCGROUP}})
    result = await ws.receive_json()
    assert result["success"] is False
    assert result["error"]["code"] == expected
    assert _resumes(fake_ma) == [{"queue_id": SYNCGROUP}]
