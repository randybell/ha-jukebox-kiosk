"""Integration tests for the standalone TV screensaver HTTP views (SOW section 13.1)."""

from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from aiohttp import web
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from custom_components.jukebox_kiosk.const import (
    CONF_GUEST_CLASSES,
    CONF_GUEST_USERS,
    CONF_MA_ENTRY_ID,
    CONF_NON_ADMINS_ARE_GUESTS,
    CONF_TV_SCREENSAVER,
    DOMAIN,
)
from custom_components.jukebox_kiosk.tv import _render_tv_html, is_local_ip
from custom_components.jukebox_kiosk.tv_lyrics import parse_lrc, parse_plain
from tests.conftest import (
    ENTITY_A,
    ENTITY_B,
    ENTITY_G,
    MA_ENTRY_ID,
    PLAYER_A,
    PLAYER_B,
    SYNCGROUP,
    FakeMa,
    mark_frontend_loaded,
)

TV_URLS = (
    "/api/jukebox_kiosk/tv",
    "/api/jukebox_kiosk/tv/state",
    "/api/jukebox_kiosk/tv/lyrics",
    "/api/jukebox_kiosk/tv/art",
)


def _playing_queue(
    queue_id: str,
    *,
    state: str = "playing",
    ended: bool = False,
    qi_id: str = "0123abcd",
    uri: str = "spotify://track/t1",
    provider: str = "spotify",
    title: str = "Test Track",
    artist: str = "Test Artist",
    album: str = "Test Album",
    duration: int = 245,
    elapsed: float = 60.0,
    elapsed_updated: float | None = None,
    image_url: str | None = "https://art.example/cover.jpg",
    lyrics: str | None = None,
    lrc_lyrics: str | None = None,
    media_type: str = "track",
    provider_mappings: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    metadata: dict[str, Any] = {}
    if lyrics is not None:
        metadata["lyrics"] = lyrics
    if lrc_lyrics is not None:
        metadata["lrc_lyrics"] = lrc_lyrics
    if image_url:
        metadata["images"] = [{"path": image_url, "remotely_accessible": True}]
    media: dict[str, Any] = {
        "uri": uri,
        "name": title,
        "provider": provider,
        "media_type": media_type,
        "artists": [{"name": artist}] if artist else [],
        "album": {"name": album} if album else None,
        "metadata": metadata,
    }
    if provider_mappings is not None:
        media["provider_mappings"] = provider_mappings
    return {
        "queue_id": queue_id,
        "active": True,
        "state": state,
        "ended": ended,
        "elapsed_time": elapsed,
        "elapsed_time_last_updated": elapsed_updated if elapsed_updated is not None else time.time(),
        "current_item": {
            "queue_item_id": qi_id,
            "name": title,
            "duration": duration,
            "media_item": media,
        },
    }


async def _setup_tv_entry(
    hass: HomeAssistant,
    ma_entry: MockConfigEntry,
    *,
    tv_enabled: bool | None = True,
    use_xff: bool = False,
) -> MockConfigEntry:
    if use_xff:
        assert await async_setup_component(
            hass,
            "http",
            {"http": {"use_x_forwarded_for": True, "trusted_proxies": ["127.0.0.1"]}},
        )
        hass.config.components.add("frontend")
        hass.data.setdefault("frontend_extra_module_url", MagicMock())
    else:
        await mark_frontend_loaded(hass)

    opts: dict[str, Any] = {
        CONF_GUEST_USERS: [],
        CONF_NON_ADMINS_ARE_GUESTS: True,
        CONF_GUEST_CLASSES: ["read", "playback", "queue", "library"],
    }
    if tv_enabled is not None:
        opts[CONF_TV_SCREENSAVER] = tv_enabled

    entry = MockConfigEntry(domain=DOMAIN, data={CONF_MA_ENTRY_ID: MA_ENTRY_ID}, options=opts)
    entry.add_to_hass(hass)
    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    return entry


@pytest.mark.parametrize("tv_opt", [False, None])
async def test_option_default_off_returns_403(
    hass: HomeAssistant, ma_entry: MockConfigEntry, hass_client_no_auth, tv_opt: bool | None
) -> None:
    """Option off (explicit False or legacy entry without key) answers 403 on all TV addresses."""
    await _setup_tv_entry(hass, ma_entry, tv_enabled=tv_opt)
    client = await hass_client_no_auth()
    for url in TV_URLS:
        resp = await client.get(f"{url}?player={ENTITY_A}&track=qi:1")
        assert resp.status == 403, f"{url} returned {resp.status}"
        assert await resp.text() == "Forbidden"
        assert resp.headers.get("Cache-Control") == "no-store"
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("Referrer-Policy") == "no-referrer"


@pytest.mark.parametrize(
    "addr",
    [
        "192.168.1.50",
        "10.0.0.15",
        "172.16.4.2",
        "127.0.0.1",
        "::1",
        "fd00::1234",
        "fe80::1",
        "::ffff:192.168.1.50",
    ],
)
def test_local_ip_allowed(addr: str) -> None:
    assert is_local_ip(addr) is True


@pytest.mark.parametrize(
    "addr",
    [
        "198.51.100.7",
        "100.64.1.5",
        "::ffff:198.51.100.7",
        "8.8.8.8",
        "0.0.0.0",
        "::",
        "",
        None,
        "not-an-ip",
    ],
)
def test_non_local_ip_refused(addr: str | None) -> None:
    assert is_local_ip(addr) is False


async def test_cloud_request_refused_403(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A)
    client = await hass_client_no_auth()

    with patch("custom_components.jukebox_kiosk.tv._is_cloud_request", return_value=True):
        for url in TV_URLS:
            resp = await client.get(f"{url}?player={ENTITY_A}&track=qi:0123abcd")
            assert resp.status == 403
            assert await resp.text() == "Forbidden"


async def test_proxied_xff_public_403_local_200(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True, use_xff=True)
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, lrc_lyrics="[00:05.00]Test line")
    client = await hass_client_no_auth()

    # Public client IP behind trusted proxy -> 403
    resp_pub = await client.get(
        f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}",
        headers={"X-Forwarded-For": "198.51.100.7"},
    )
    assert resp_pub.status == 403
    assert await resp_pub.text() == "Forbidden"

    # CGNAT client IP behind trusted proxy -> 403
    resp_cgnat = await client.get(
        f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}",
        headers={"X-Forwarded-For": "100.64.2.9"},
    )
    assert resp_cgnat.status == 403

    # Local client IP behind trusted proxy -> 200
    resp_lan = await client.get(
        f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}",
        headers={"X-Forwarded-For": "192.168.50.10"},
    )
    assert resp_lan.status == 200
    body = await resp_lan.json()
    assert body["title"] == "Test Track"


async def test_non_get_methods_return_405(
    hass: HomeAssistant, ma_entry: MockConfigEntry, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    client = await hass_client_no_auth()
    for url in TV_URLS:
        for method in ("POST", "PUT", "DELETE"):
            resp = await client.request(method, f"{url}?player={ENTITY_A}")
            assert resp.status == 405, f"{method} {url} returned {resp.status}"


async def test_not_loaded_returns_503(
    hass: HomeAssistant, ma_entry: MockConfigEntry, hass_client_no_auth
) -> None:
    entry = await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()

    client = await hass_client_no_auth()
    resp_page = await client.get(f"/api/jukebox_kiosk/tv?player={ENTITY_A}")
    assert resp_page.status == 503
    assert resp_page.content_type == "text/plain"

    for url in TV_URLS[1:]:
        resp = await client.get(f"{url}?player={ENTITY_A}&track=qi:1")
        assert resp.status == 503
        assert await resp.json() == {"error": "not_loaded"}


async def test_player_resolution_and_page_html(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, lrc_lyrics="[00:01.00]Hello")
    client = await hass_client_no_auth()

    # Entity id
    r1 = await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    assert r1.status == 200
    assert (await r1.json())["player"] == ENTITY_A

    # Raw MA player id
    r2 = await client.get(f"/api/jukebox_kiosk/tv/state?player={PLAYER_A}")
    assert r2.status == 200
    assert (await r2.json())["player"] == PLAYER_A

    # Unknown entity, unknown raw id, missing, >255 chars -> 404 on state/lyrics/art
    for bad in ("media_player.unknown_speaker", "unknown_ma_id", "", "a" * 256):
        q = f"player={bad}" if bad else ""
        for url in TV_URLS[1:]:
            r = await client.get(f"{url}?{q}&track=qi:1")
            assert r.status == 404, f"{url}?{q} returned {r.status}"
            assert await r.json() == {"error": "player_not_found"}

    # Page still answers 200 even when player is missing or crafted, with <, >, & escaped
    r_missing = await client.get("/api/jukebox_kiosk/tv")
    assert r_missing.status == 200
    assert "text/html" in r_missing.content_type
    assert r_missing.headers.get("Cache-Control") == "no-store"

    r_lyr0 = await client.get("/api/jukebox_kiosk/tv", params={"player": "a&b<c>d", "lyrics": "0"})
    assert r_lyr0.status == 200
    html = await r_lyr0.text()
    assert "a&b<c>d" not in html
    assert "a\\u0026b\\u003cc\\u003ed" in html
    assert '"lyrics":false' in html
    assert "/jukebox_kiosk_static/jukebox-tv.js?v=" in html

    crafted_html = _render_tv_html("</script><img src=x onerror=alert(1)>&foo", False, "1.6.0-dev.7")
    assert "</script><img" not in crafted_html
    assert "\\u003c/script\\u003e" in crafted_html
    assert "\\u0026foo" in crafted_html


async def test_group_member_returns_group_track(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    # PLAYER_B is synced/grouped into SYNCGROUP; MA sets active_source = SYNCGROUP
    fake_ma.players[PLAYER_B] = {"player_id": PLAYER_B, "active_source": SYNCGROUP, "available": True}
    fake_ma.players[SYNCGROUP] = {"player_id": SYNCGROUP, "active_source": SYNCGROUP, "available": True}
    fake_ma.player_queues[SYNCGROUP] = _playing_queue(
        SYNCGROUP, qi_id="grp99", title="Group Track", artist="Group Artist", album="Group Album"
    )
    client = await hass_client_no_auth()

    r = await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_B}")
    assert r.status == 200
    body = await r.json()
    assert body["state"] == "playing"
    assert body["track_key"] == "qi:grp99"
    assert body["title"] == "Group Track"
    assert body["artist"] == "Group Artist"
    assert body["album"] == "Group Album"


async def test_states_playing_paused_idle_ended_external_unavailable(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    client = await hass_client_no_auth()

    # 1. Playing (with elapsed time correction)
    t0 = time.time() - 5.0
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, state="playing", elapsed=10.0, elapsed_updated=t0)
    r = await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    b = await r.json()
    assert b["available"] is True
    assert b["state"] == "playing"
    assert 14.0 <= b["position"] <= 17.5
    assert b["clock"]["language"] == (hass.config.language or "en")
    assert b["clock"]["time_zone"] == (hass.config.time_zone or "UTC")
    assert b["clock"]["hour_cycle"] in ("h12", "h23")
    assert isinstance(b["server_time"], float)

    # 2. Paused (position stays still)
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, state="paused", elapsed=42.5, elapsed_updated=t0)
    b = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert b["state"] == "paused"
    assert b["position"] == 42.5

    # 3. Idle queue
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, state="idle")
    b = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert b["state"] == "idle"
    assert b["track_key"] is None
    assert b["title"] is None
    assert b["artist"] is None
    assert b["album"] is None
    assert b["position"] == 0
    assert b["lyrics"] == "none"

    # 4. Ended queue counts as idle
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, state="playing", ended=True)
    b = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert b["state"] == "idle"
    assert b["track_key"] is None

    # 5. Outside source with no active queue (current_media)
    fake_ma.players[PLAYER_A] = {
        "player_id": PLAYER_A,
        "active_source": "airplay",
        "available": True,
        "playback_state": "playing",
        "current_media": {
            "uri": "airplay://stream/1",
            "title": "External Song",
            "artist": "External Artist",
            "album": "External Album",
            "duration": 200,
            "elapsed_time": 30.0,
            "elapsed_time_last_updated": time.time(),
            "image_url": "https://art.example/ext.jpg",
        },
    }
    b = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert b["state"] == "playing"
    assert b["track_key"].startswith("cm:")
    assert b["title"] == "External Song"
    assert b["artist"] == "External Artist"
    assert b["art"] is True

    # 6. Player not available
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": False}
    b = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert b["available"] is False
    assert b["state"] == "idle"
    assert b["track_key"] is None


async def test_ma_offline_returns_503(
    hass: HomeAssistant, ma_entry: MockConfigEntry, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    ma_entry.mock_state(hass, ConfigEntryState.SETUP_RETRY)
    client = await hass_client_no_auth()

    r = await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    assert r.status == 503
    assert await r.json() == {"error": "ma_offline"}


async def test_lyrics_synced_plain_none_loading_error_track_changed_and_library_safety(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    client = await hass_client_no_auth()

    # 1. Synced lyrics from item metadata
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(
        PLAYER_A, qi_id="sync1", uri="spotify://track/sync1", lrc_lyrics="[00:12.50]First line\n[00:16.00]Second line"
    )
    st = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert st["lyrics"] in ("loading", "ready")
    await hass.async_block_till_done()
    r = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:sync1")
    assert r.status == 200
    body = await r.json()
    assert body == {
        "track_key": "qi:sync1",
        "kind": "synced",
        "lines": [{"t": 12.5, "text": "First line"}, {"t": 16.0, "text": "Second line"}],
    }

    # 2. Track changed -> 409
    r_old = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:other")
    assert r_old.status == 409
    assert await r_old.json() == {"error": "track_changed"}

    # 3. Plain lyrics
    fake_ma.player_queues[PLAYER_A] = _playing_queue(
        PLAYER_A, qi_id="plain1", uri="spotify://track/plain1", lyrics="Line A\nLine B"
    )
    await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    await hass.async_block_till_done()
    r_plain = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:plain1")
    assert r_plain.status == 200
    assert await r_plain.json() == {
        "track_key": "qi:plain1",
        "kind": "plain",
        "lines": [{"t": 0, "text": "Line A"}, {"t": 1, "text": "Line B"}],
    }

    # 4. Loading (202) while background lookup runs, then library-item safety check
    gate = asyncio.Event()
    orig_send = fake_ma.send_command

    async def custom_send(command: str, require_schema: int | None = None, **kwargs: Any) -> Any:
        fake_ma.calls.append((command, kwargs))
        if command == "music/item_by_uri":
            assert kwargs.get("allow_update_metadata") is False
            await gate.wait()
            # Return a LIBRARY copy with no provider_mappings -> must NEVER call metadata/get_track_lyrics!
            return {
                "uri": kwargs["uri"],
                "name": "Library Song",
                "provider": "library",
                "metadata": {},
                "provider_mappings": [],
            }
        return await orig_send(command, require_schema=require_schema, **kwargs)

    fake_ma.send_command = custom_send  # type: ignore[method-assign]
    fake_ma.player_queues[PLAYER_A] = _playing_queue(
        PLAYER_A, qi_id="lib1", uri="library://track/lib1", provider="library", title="Library Song"
    )
    st_load = await (await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")).json()
    assert st_load["lyrics"] == "loading"
    r_202 = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:lib1")
    assert r_202.status == 202
    assert await r_202.json() == {"track_key": "qi:lib1", "kind": "loading"}

    gate.set()
    await hass.async_block_till_done()
    # Library track must NEVER reach metadata/get_track_lyrics
    assert not any(cmd == "metadata/get_track_lyrics" for cmd, _ in fake_ma.calls)
    r_none = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:lib1")
    assert r_none.status == 200
    assert await r_none.json() == {"track_key": "qi:lib1", "kind": "none", "lines": []}

    # 5. Lookup error -> 502
    async def fail_send(command: str, require_schema: int | None = None, **kwargs: Any) -> Any:
        raise RuntimeError("boom")

    fake_ma.send_command = fail_send  # type: ignore[method-assign]
    fake_ma.player_queues[PLAYER_A] = _playing_queue(
        PLAYER_A, qi_id="err1", uri="spotify://track/err1", title="Error Song"
    )
    await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    await hass.async_block_till_done()
    r_err = await client.get(f"/api/jukebox_kiosk/tv/lyrics?player={ENTITY_A}&track=qi:err1")
    assert r_err.status == 502
    assert await r_err.json() == {"track_key": "qi:err1", "kind": "error"}


async def test_art_proxy_200_404_and_no_tokens(
    hass: HomeAssistant, ma_entry: MockConfigEntry, fake_ma: FakeMa, hass_client_no_auth
) -> None:
    await _setup_tv_entry(hass, ma_entry, tv_enabled=True)
    fake_ma.players[PLAYER_A] = {"player_id": PLAYER_A, "active_source": PLAYER_A, "available": True}
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, qi_id="art1", image_url="https://art.example/c.png")
    client = await hass_client_no_auth()

    png_bytes = b"\x89PNG\r\n\x1a\nfake-png"

    class _FakeResp:
        status = 200
        content_type = "image/png"
        content_length = len(png_bytes)

        class content:
            @staticmethod
            async def iter_chunked(_size: int):
                yield png_bytes

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    fake_session = MagicMock()
    fake_session.get = MagicMock(return_value=_FakeResp())

    with patch("custom_components.jukebox_kiosk.tv.async_get_clientsession", return_value=fake_session):
        r = await client.get(f"/api/jukebox_kiosk/tv/art?player={ENTITY_A}&track=qi:art1")
        assert r.status == 200
        assert r.content_type == "image/png"
        assert r.headers.get("Cache-Control") == "private, max-age=3600"
        assert await r.read() == png_bytes

        # Wrong / old track key -> 404
        r_old = await client.get(f"/api/jukebox_kiosk/tv/art?player={ENTITY_A}&track=qi:old")
        assert r_old.status == 404

    # No art -> 404
    fake_ma.player_queues[PLAYER_A] = _playing_queue(PLAYER_A, qi_id="noart", image_url=None)
    r_noart = await client.get(f"/api/jukebox_kiosk/tv/art?player={ENTITY_A}&track=qi:noart")
    assert r_noart.status == 404

    # State response leaks no tokens, options, or other players
    r_state = await client.get(f"/api/jukebox_kiosk/tv/state?player={ENTITY_A}")
    raw_text = await r_state.text()
    data = json.loads(raw_text)
    assert set(data.keys()) == {
        "player",
        "available",
        "state",
        "track_key",
        "title",
        "artist",
        "album",
        "duration",
        "position",
        "art",
        "radio",
        "lyrics",
        "clock",
        "server_time",
    }
    assert "token" not in raw_text.lower()
    assert PLAYER_B not in raw_text
    assert "guest_users" not in raw_text


def test_lrc_parser_matches_card_rules() -> None:
    lines = parse_lrc("[offset:500]\n[00:10.00]One\n[00:12.00]\n[00:13.00]\n[00:15.00]<00:15.10>Two")
    assert lines == [{"t": 9.5, "text": "One"}, {"t": 11.5, "text": ""}, {"t": 14.5, "text": "Two"}]
    assert parse_plain("  First  \n\n\nSecond\n\n") == [
        {"t": 0, "text": "First"},
        {"t": 1, "text": ""},
        {"t": 2, "text": "Second"},
    ]


def test_tv_option_strings_present() -> None:
    from pathlib import Path

    root = Path(__file__).resolve().parents[1] / "custom_components" / "jukebox_kiosk"
    for rel in ("strings.json", "translations/en.json"):
        doc = json.loads((root / rel).read_text(encoding="utf-8"))
        step = doc["options"]["step"]["init"]
        assert step["data"]["tv_screensaver"] == "TV screensaver page on the local network"
        assert step["data_description"]["tv_screensaver"] == (
            "Lets devices on your local network open the Jukebox screensaver for one player without signing in, "
            "for example a TV overlay. Only reading is possible: nothing can be played or changed. Off by default."
        )
