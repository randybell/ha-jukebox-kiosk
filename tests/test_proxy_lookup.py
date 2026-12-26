"""Jukebox Kiosk Media Player Entities resolve to the Music Assistant speaker they point at, everywhere inside Jukebox Kiosk."""

from __future__ import annotations
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from custom_components.jukebox_kiosk.const import DOMAIN, SUBENTRY_TYPE_PLAYER
from custom_components.jukebox_kiosk.players import (
    PlayerNotFound,
    ProxyUnassigned,
    player_id_for_entity,
    player_ids,
    queue_id_for_entity,)
from custom_components.jukebox_kiosk.proxy import validate_target_entity

from .conftest import ENTITY_A, ENTITY_B, PLAYER_A, PLAYER_B, FakeMa, seed_playing
from .test_media_player_entity import _add_subentry
from .test_tv import _playing_queue, _setup_tv_entry

PROXY = "media_player.test_proxy"
PROXY_B = "media_player.test_proxy_b"


async def _make_proxy(hass: HomeAssistant, entry: MockConfigEntry, name: str = "Test Proxy") -> str:
    await _add_subentry(hass, entry.entry_id, name)
    sub_id = next(sid for sid, s in entry.subentries.items() if s.title == name and s.subentry_type == SUBENTRY_TYPE_PLAYER)
    entity_id = er.async_get(hass).async_get_entity_id("media_player", DOMAIN, f"{sub_id}_media_player")
    assert entity_id is not None
    return entity_id


def _point(entry: MockConfigEntry, proxy: str, target: str) -> None:
    entry.runtime_data.proxies_by_entity[proxy].async_set_active_entity(target)


# ---------------------------------------------------------------- shared lookup


async def test_lookup_direct_ma_player(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    assert player_id_for_entity(hass, ENTITY_A) == PLAYER_A
    assert player_id_for_entity(hass, ENTITY_B) == PLAYER_B


async def test_lookup_proxy_follows_active_speaker(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk)
    assert proxy == PROXY
    _point(kiosk, proxy, ENTITY_A)
    assert player_id_for_entity(hass, proxy) == PLAYER_A
    _point(kiosk, proxy, ENTITY_B)
    assert player_id_for_entity(hass, proxy) == PLAYER_B


async def test_lookup_proxy_without_target_is_unassigned(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk)
    with pytest.raises(ProxyUnassigned):
        player_id_for_entity(hass, proxy)
    # Still a PlayerNotFound, so existing error handling keeps working.
    with pytest.raises(PlayerNotFound):
        queue_id_for_entity(hass, None, proxy)


async def test_lookup_proxy_with_missing_target_is_unassigned(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk)
    controller = kiosk.runtime_data.proxies_by_entity[proxy]
    controller._active_entity_id = "media_player.removed_speaker"  # noqa: SLF001 - target removed after it was chosen
    with pytest.raises(ProxyUnassigned):
        player_id_for_entity(hass, proxy)


async def test_lookup_unknown_and_non_ma_entities(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    er.async_get(hass).async_get_or_create("media_player", "sonos", "sonos_1", suggested_object_id="test_other")
    for bad in ("media_player.does_not_exist", "media_player.test_other"):
        with pytest.raises(PlayerNotFound) as err:
            player_id_for_entity(hass, bad)
        assert not isinstance(err.value, ProxyUnassigned)


async def test_lookup_never_follows_proxy_to_proxy(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk, "Test Proxy")
    other = await _make_proxy(hass, kiosk, "Test Proxy B")
    assert other == PROXY_B
    _point(kiosk, other, ENTITY_A)
    # Force a bad target past validation, as stale stored data might.
    kiosk.runtime_data.proxies_by_entity[proxy]._active_entity_id = other  # noqa: SLF001
    with pytest.raises(ProxyUnassigned):
        player_id_for_entity(hass, proxy)
    kiosk.runtime_data.proxies_by_entity[proxy]._active_entity_id = proxy  # noqa: SLF001
    with pytest.raises(ProxyUnassigned):
        player_id_for_entity(hass, proxy)


async def test_lookup_proxy_after_entity_rename(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk)
    _point(kiosk, proxy, ENTITY_B)
    renamed = er.async_get(hass).async_update_entity(proxy, new_entity_id="media_player.test_proxy_renamed").entity_id
    await hass.async_block_till_done()
    assert player_id_for_entity(hass, renamed) == PLAYER_B


async def test_player_ids_lists_only_ma_players(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk)
    _point(kiosk, proxy, ENTITY_A)
    ids = player_ids(hass)
    assert proxy not in ids
    assert ids[ENTITY_A] == PLAYER_A


async def test_queue_id_for_proxy(hass: HomeAssistant, kiosk: MockConfigEntry, fake_ma: FakeMa) -> None:
    proxy = await _make_proxy(hass, kiosk)
    seed_playing(fake_ma, PLAYER_A, PLAYER_B)
    _point(kiosk, proxy, ENTITY_B)
    assert queue_id_for_entity(hass, fake_ma, proxy) == PLAYER_B
    assert queue_id_for_entity(hass, fake_ma, proxy) == queue_id_for_entity(hass, fake_ma, ENTITY_B)


# ---------------------------------------------------------------- websocket commands


async def test_ws_active_queue_accepts_proxy(
    hass: HomeAssistant, kiosk: MockConfigEntry, hass_ws_client: Any, admin_token: Any, fake_ma: FakeMa
) -> None:
    proxy = await _make_proxy(hass, kiosk)
    seed_playing(fake_ma, PLAYER_A, PLAYER_B)
    ws = await hass_ws_client(hass, admin_token[1])

    await ws.send_json({"id": 1, "type": f"{DOMAIN}/active_queue", "entity_id": proxy})
    resp = await ws.receive_json()
    assert resp["success"] is False
    assert resp["error"]["code"] == "not_found"

    _point(kiosk, proxy, ENTITY_A)
    await ws.send_json({"id": 2, "type": f"{DOMAIN}/active_queue", "entity_id": proxy})
    resp = await ws.receive_json()
    assert resp["success"] is True
    assert resp["result"] == {"queue_id": PLAYER_A}

    _point(kiosk, proxy, ENTITY_B)
    await ws.send_json({"id": 3, "type": f"{DOMAIN}/active_queue", "entity_id": proxy})
    resp = await ws.receive_json()
    assert resp["result"] == {"queue_id": PLAYER_B}

    await ws.send_json({"id": 4, "type": f"{DOMAIN}/queue_items", "entity_id": proxy})
    resp = await ws.receive_json()
    assert resp["success"] is True
    assert resp["result"]["queue_id"] == PLAYER_B


# ---------------------------------------------------------------- loop protection


async def test_proxy_target_validation_rejects_proxies(hass: HomeAssistant, kiosk: MockConfigEntry) -> None:
    proxy = await _make_proxy(hass, kiosk, "Test Proxy")
    other = await _make_proxy(hass, kiosk, "Test Proxy B")
    with pytest.raises(ValueError):
        validate_target_entity(hass, proxy, self_entity_id=proxy)
    with pytest.raises(ValueError):
        validate_target_entity(hass, other, self_entity_id=proxy)
    with pytest.raises(ValueError):
        kiosk.runtime_data.proxies_by_entity[proxy].async_set_active_entity(other)
    assert validate_target_entity(hass, ENTITY_A, self_entity_id=proxy) == ENTITY_A


# ---------------------------------------------------------------- TV screensaver


def _two_speakers(fake_ma: FakeMa) -> None:
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.players[PLAYER_B] = {"player_id": PLAYER_B, "active_source": PLAYER_B, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(
        PLAYER_A, qi_id="aaa1", uri="spotify://track/aaa1", title="Song A", lrc_lyrics="[00:01.00]Line A"
    )
    fake_ma.player_queues[PLAYER_B] = _playing_queue(
        PLAYER_B, qi_id="bbb2", uri="spotify://track/bbb2", title="Song B", lrc_lyrics="[00:01.00]Line B"
    )


def _fake_image_session(body: bytes) -> MagicMock:
    class _Resp:
        status = 200
        content_type = "image/png"
        content_length = len(body)

        class content:
            @staticmethod
            async def iter_chunked(_size: int):
                yield body

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    session = MagicMock()
    session.get = MagicMock(return_value=_Resp())
    return session


async def _assert_idle(client: Any, proxy: str) -> None:
    page = await client.get(f"/api/jukebox_kiosk/tv?player={proxy}")
    assert page.status == 200
    assert "text/html" in page.content_type
    r = await client.get(f"/api/jukebox_kiosk/tv/state?player={proxy}")
    assert r.status == 200
    body = await r.json()
    assert body["player"] == proxy
    assert body["state"] == "idle"
    assert body["track_key"] is None
    assert body["title"] is None
    assert body["lyrics"] == "none"
    assert "clock" in body
    lyr = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={proxy}&track=qi:aaa1")
    assert lyr.status == 409
    art = await client.get(f"/api/jukebox_kiosk/tv/art?player={proxy}&track=qi:aaa1")
    assert art.status == 404


async def test_tv_proxy_plays_and_follows_switch(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    entry = await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    proxy = await _make_proxy(hass, entry)
    _two_speakers(fake_ma)
    client = await hass_client_no_auth()

    _point(entry, proxy, ENTITY_A)
    page = await client.get(f"/api/jukebox_kiosk/tv?player={proxy}")
    assert page.status == 200
    st = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={proxy}")).json()
    direct = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert st["player"] == proxy
    assert st["state"] == "playing"
    assert st["track_key"] == "qi:aaa1" == direct["track_key"]
    assert st["title"] == "Song A"

    await hass.async_block_till_done()
    lyr = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={proxy}&track=qi:aaa1")
    assert lyr.status == 200
    assert (await lyr.json())["lines"][0]["text"] == "Line A"

    png = b"\x89PNG\r\n\x1a\nfake"
    with patch("custom_components.jukebox_kiosk.tv.async_get_clientsession", return_value=_fake_image_session(png)):
        art = await client.get(f"/api/jukebox_kiosk/tv/art?player={proxy}&track=qi:aaa1")
        assert art.status == 200
        assert await art.read() == png

    # Switch the proxy to speaker B: same TV link, everything now reflects speaker B.
    _point(entry, proxy, ENTITY_B)
    st = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={proxy}")).json()
    assert st["track_key"] == "qi:bbb2"
    assert st["title"] == "Song B"
    await hass.async_block_till_done()
    lyr = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={proxy}&track=qi:bbb2")
    assert lyr.status == 200
    assert (await lyr.json())["lines"][0]["text"] == "Line B"
    old = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={proxy}&track=qi:aaa1")
    assert old.status == 409
    with patch("custom_components.jukebox_kiosk.tv.async_get_clientsession", return_value=_fake_image_session(png)):
        art = await client.get(f"/api/jukebox_kiosk/tv/art?player={proxy}&track=qi:bbb2")
        assert art.status == 200
        old_art = await client.get(f"/api/jukebox_kiosk/tv/art?player={proxy}&track=qi:aaa1")
        assert old_art.status == 404


async def test_tv_proxy_without_target_is_idle(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    entry = await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    proxy = await _make_proxy(hass, entry)
    _two_speakers(fake_ma)
    client = await hass_client_no_auth()
    await _assert_idle(client, proxy)

    # As soon as the proxy gets a speaker, the same link shows it.
    _point(entry, proxy, ENTITY_A)
    st = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={proxy}")).json()
    assert st["track_key"] == "qi:aaa1"


async def test_tv_proxy_with_unavailable_target_is_idle(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    entry = await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    proxy = await _make_proxy(hass, entry)
    _two_speakers(fake_ma)
    _point(entry, proxy, ENTITY_A)
    client = await hass_client_no_auth()

    hass.states.async_set(ENTITY_A, "unavailable")
    await hass.async_block_till_done()
    await _assert_idle(client, proxy)

    hass.states.async_set(ENTITY_A, "playing")
    await hass.async_block_till_done()
    st = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={proxy}")).json()
    assert st["track_key"] == "qi:aaa1"

    # Target removed from the registry entirely: still idle, not 404.
    er.async_get(hass).async_remove(ENTITY_A)
    await _assert_idle(client, proxy)


async def test_tv_unknown_entity_still_404(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    client = await hass_client_no_auth()
    for url in ("/api/jukebox_kiosk/tv/state", "/api/jukebox_kiosk/tv/lyrics", "/api/jukebox_kiosk/tv/art"):
        r = await client.get(f"{url}?player=media_player.does_not_exist&track=qi:1")
        assert r.status == 404
        assert await r.json() == {"error": "player_not_found"}
