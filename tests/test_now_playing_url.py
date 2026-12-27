"""Now Playing URL: reading and admin-only switching of the tv_screensaver option over websocket."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest

from homeassistant.core import HomeAssistant

from custom_components.jukebox_kiosk.const import CONF_TV_SCREENSAVER, DOMAIN

from .conftest import ENTITY_G

pytestmark = pytest.mark.usefixtures("kiosk")

ROOT = Path(__file__).resolve().parents[1] / "custom_components" / "jukebox_kiosk"


async def _ws(hass_ws_client: Any, token: str) -> Any:
    return await hass_ws_client(access_token=token)


async def _call(ws: Any, **msg: Any) -> dict[str, Any]:
    await ws.send_json_auto_id(msg)
    return await ws.receive_json()


def _entry(hass: HomeAssistant) -> Any:
    return hass.config_entries.async_entries(DOMAIN)[0]


async def test_read_default_off(hass: HomeAssistant, hass_ws_client: Any, admin_token: Any) -> None:
    ws = await _ws(hass_ws_client, admin_token[1])
    res = await _call(ws, type="jukebox_kiosk/now_playing_url")
    assert res["success"]
    assert res["result"] == {"enabled": False, "can_change": True}


async def test_read_non_admin(hass: HomeAssistant, hass_ws_client: Any, user_token: Any, kiosk: Any) -> None:
    hass.config_entries.async_update_entry(kiosk, options={**kiosk.options, CONF_TV_SCREENSAVER: True})
    await hass.async_block_till_done()
    ws = await _ws(hass_ws_client, user_token[1])
    res = await _call(ws, type="jukebox_kiosk/now_playing_url")
    assert res["success"]
    assert res["result"] == {"enabled": True, "can_change": False}


async def test_admin_toggle_on_and_off_keeps_other_options(
    hass: HomeAssistant, hass_ws_client: Any, admin_token: Any
) -> None:
    entry = _entry(hass)
    before = dict(entry.options)
    ws = await _ws(hass_ws_client, admin_token[1])

    res = await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled=True)
    assert res["success"] and res["result"] == {"enabled": True}
    await hass.async_block_till_done()
    entry = _entry(hass)
    assert entry.options[CONF_TV_SCREENSAVER] is True
    for k, v in before.items():
        if k != CONF_TV_SCREENSAVER:
            assert entry.options[k] == v, k

    assert (await _call(ws, type="jukebox_kiosk/now_playing_url"))["result"]["enabled"] is True

    res = await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled=False)
    assert res["success"] and res["result"] == {"enabled": False}
    await hass.async_block_till_done()
    entry = _entry(hass)
    assert entry.options[CONF_TV_SCREENSAVER] is False
    for k, v in before.items():
        if k != CONF_TV_SCREENSAVER:
            assert entry.options[k] == v, k


async def test_non_admin_cannot_toggle(hass: HomeAssistant, hass_ws_client: Any, user_token: Any) -> None:
    ws = await _ws(hass_ws_client, user_token[1])
    res = await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled=True)
    assert not res["success"]
    assert res["error"]["code"] == "unauthorized"
    await hass.async_block_till_done()
    assert bool(_entry(hass).options.get(CONF_TV_SCREENSAVER, False)) is False


async def test_set_requires_boolean(hass: HomeAssistant, hass_ws_client: Any, admin_token: Any) -> None:
    ws = await _ws(hass_ws_client, admin_token[1])
    res = await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled="yes")
    assert not res["success"]


async def test_tv_page_follows_toggle_without_restart(
    hass: HomeAssistant, hass_ws_client: Any, admin_token: Any, hass_client_no_auth: Any
) -> None:
    # Open the websocket before the HTTP client starts the server (the router is frozen after that).
    ws = await _ws(hass_ws_client, admin_token[1])
    client = await hass_client_no_auth()
    url = f"/api/jukebox_kiosk/tv?player={ENTITY_G}"
    assert (await client.get(url)).status == 403

    # Saving options reloads the entry. The test server's router is frozen, so the static file registration is patched
    # during the reload exactly as the kiosk fixture patches it during setup.
    with (
        patch("custom_components.jukebox_kiosk.frontend.async_register_static"),
        patch("custom_components.jukebox_kiosk.frontend.async_schedule_cleanup"),
    ):
        assert (await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled=True))["success"]
        await hass.async_block_till_done()
        resp = await client.get(url)
        assert resp.status == 200
        assert "text/html" in resp.headers["Content-Type"]

        assert (await _call(ws, type="jukebox_kiosk/set_now_playing_url", enabled=False))["success"]
        await hass.async_block_till_done()
        assert (await client.get(url)).status == 403


def test_now_playing_url_strings() -> None:
    docs = [json.loads((ROOT / rel).read_text(encoding="utf-8")) for rel in ("strings.json", "translations/en.json")]
    assert docs[0] == docs[1]
    for doc in docs:
        step = doc["options"]["step"]["init"]
        assert step["data"]["tv_screensaver"] == "Now Playing URL"
        d = step["data_description"]["tv_screensaver"]
        assert "full-screen, read-only Now Playing display" in d
        assert "without signing in" in d
        assert "Off by default." in d
        assert "TV screensaver" not in d
