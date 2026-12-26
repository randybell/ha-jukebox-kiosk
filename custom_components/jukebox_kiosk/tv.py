"""Standalone local-network TV screensaver HTTP views (read-only).

Serves:
  GET /api/jukebox_kiosk/tv?player=<player>[&lyrics=0]
  GET /api/jukebox_kiosk/tv/state?player=<player>
  GET /api/jukebox_kiosk/tv/lyrics?player=<player>&track=<track_key>
  GET /api/jukebox_kiosk/tv/art?player=<player>&track=<track_key>

All views require no HA auth token, are gated by the opt-in tv_screensaver option
(default off), and allow only local-network / loopback / link-local callers (never
Home Assistant Cloud or public/CGNAT addresses).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
import ipaddress
import json
import re
import time
from typing import Any
from urllib.parse import quote

from aiohttp import ClientError, ClientTimeout, web

from homeassistant.components.http import HomeAssistantView
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.hass_dict import HassKey

from . import format as fmt
from .const import CONF_TV_SCREENSAVER, DOMAIN, LOGGER, TV_URL
from .link import async_get_link
from .players import PlayerNotFound, ProxyUnassigned, active_queue_id, player_id_for_entity, proxy_controller_for_entity
from .tv_lyrics import TrackLookupInfo, async_get_tv_lyrics, build_track_lookup

DATA_TV_REGISTERED: HassKey[bool] = HassKey(f"{DOMAIN}_tv_views_registered")

MAX_PLAYER_LEN = 255
MAX_ART_BYTES = 10 * 1024 * 1024
ART_FETCH_TIMEOUT = ClientTimeout(total=15)

_MA_RADIO_RE = re.compile(r"^[a-z0-9_\-]+://radio/", re.IGNORECASE)

_NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}
_ART_HEADERS = {
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}

_LOCAL_V4 = (
    ipaddress.IPv4Network("10.0.0.0/8"),
    ipaddress.IPv4Network("172.16.0.0/12"),
    ipaddress.IPv4Network("192.168.0.0/16"),
    ipaddress.IPv4Network("127.0.0.0/8"),
    ipaddress.IPv4Network("169.254.0.0/16"),
)
_LOCAL_V6 = (
    ipaddress.IPv6Network("::1/128"),
    ipaddress.IPv6Network("fc00::/7"),
    ipaddress.IPv6Network("fe80::/10"),
)

# Locales whose default clock is 12-hour; everything else defaults to 24-hour (h23).
_H12_LANGS = frozenset({"ar", "bn", "el", "fil", "hi", "ko", "tl", "ur"})
_H12_EN_REGIONS = frozenset({"", "US", "AU", "CA", "NZ", "PH", "IN", "MY", "SG", "ZA"})


def _default_hour_cycle(language: str) -> str:
    """Default hour cycle ('h12' or 'h23') for an HA server language."""
    norm = (language or "en").replace("_", "-")
    parts = [p for p in norm.split("-") if p]
    base = parts[0].lower() if parts else "en"
    region = parts[1].upper() if len(parts) > 1 and len(parts[1]) == 2 else ""
    if base == "en":
        return "h12" if region in _H12_EN_REGIONS else "h23"
    if base == "es" and region == "US":
        return "h12"
    if base == "zh" and region in ("TW", "HK"):
        return "h12"
    return "h12" if base in _H12_LANGS else "h23"


def _is_cloud_request() -> bool:
    """True when the current request arrived via Home Assistant Cloud remote access."""
    try:
        from hass_nabucasa.remote import is_cloud_request
    except ImportError:
        return False
    val = is_cloud_request.get() if hasattr(is_cloud_request, "get") else is_cloud_request()
    return bool(val)


def is_local_ip(remote: str | None) -> bool:
    """Allow only RFC1918, loopback, link-local, and IPv6 ULA; refuse public, CGNAT, and invalid."""
    if not remote or not isinstance(remote, str):
        return False
    try:
        ip = ipaddress.ip_address(remote.strip())
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if isinstance(ip, ipaddress.IPv4Address):
        return any(ip in net for net in _LOCAL_V4)
    return any(ip in net for net in _LOCAL_V6)


def _forbidden() -> web.Response:
    return web.Response(status=403, text="Forbidden", content_type="text/plain", headers=_NO_STORE_HEADERS)


def _json_response(payload: dict[str, Any], status: int = 200) -> web.Response:
    return web.Response(
        status=status,
        text=json.dumps(payload, separators=(",", ":")),
        content_type="application/json",
        headers=_NO_STORE_HEADERS,
    )


def _check_access(
    hass: HomeAssistant, request: web.Request, *, plain_503: bool = False
) -> tuple[Any | None, web.Response | None]:
    """Run SOW section 4 access checks in exact order: local network -> option -> loaded."""
    # 1. Local network check
    if _is_cloud_request() or not is_local_ip(request.remote):
        return None, _forbidden()

    # 2. Option check & 3. Integration loaded check
    entries = hass.config_entries.async_entries(DOMAIN)
    entry = entries[0] if entries else None
    if entry is None:
        if plain_503:
            return None, web.Response(
                status=503, text="Not loaded", content_type="text/plain", headers=_NO_STORE_HEADERS
            )
        return None, _json_response({"error": "not_loaded"}, status=503)

    if not bool(entry.options.get(CONF_TV_SCREENSAVER, False)):
        return None, _forbidden()

    if entry.state is not ConfigEntryState.LOADED or getattr(entry, "runtime_data", None) is None:
        if plain_503:
            return None, web.Response(
                status=503, text="Not loaded", content_type="text/plain", headers=_NO_STORE_HEADERS
            )
        return None, _json_response({"error": "not_loaded"}, status=503)

    return entry.runtime_data, None


def _field(obj: Any, key: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _to_dict(obj: Any) -> Any:
    """Convert an MA model (or nested structure) into plain dicts/lists for formatting."""
    if obj is None or isinstance(obj, (str, int, float, bool)):
        return obj
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, dict):
        return {k: _to_dict(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_to_dict(v) for v in obj]
    if hasattr(obj, "to_dict") and callable(obj.to_dict):
        try:
            return _to_dict(obj.to_dict())
        except Exception:  # noqa: BLE001
            pass
    if hasattr(obj, "__dict__"):
        return {k: _to_dict(v) for k, v in vars(obj).items() if not k.startswith("_")}
    return obj


def _norm_state(raw: Any) -> str:
    if isinstance(raw, Enum):
        raw = raw.value
    s = str(raw or "").lower()
    if s == "playing":
        return "playing"
    if s == "paused":
        return "paused"
    return "idle"


def _resolve_player(
    hass: HomeAssistant, data: Any, raw_player: str | None
) -> tuple[Any, str, Any] | tuple[None, None, web.Response]:
    """Resolve player query param to (ma_client, player_id, ma_player) or error response."""
    if not raw_player or len(raw_player) > MAX_PLAYER_LEN:
        return None, None, _json_response({"error": "player_not_found"}, status=404)

    is_entity = raw_player.startswith("media_player.")
    idle_proxy = False
    if is_entity:
        try:
            player_id = player_id_for_entity(hass, raw_player)
        except ProxyUnassigned:
            # A Jukebox Kiosk Media Player Entity with no usable speaker yet: the normal idle screen, not an error.
            player_id = ""
            idle_proxy = True
        except PlayerNotFound:
            return None, None, _json_response({"error": "player_not_found"}, status=404)
        else:
            controller = proxy_controller_for_entity(hass, raw_player)
            if controller is not None and not controller.is_target_available:
                # Its speaker is offline or unavailable: idle, the same as the proxy entity itself reports.
                idle_proxy = True
    else:
        player_id = raw_player

    client = async_get_link(hass, data.ma_entry_id).client
    if client is None:
        return None, None, _json_response({"error": "ma_offline"}, status=503)

    if idle_proxy:
        return client, "", None

    players_coll = getattr(client, "players", None)
    ma_player = players_coll.get(player_id) if players_coll is not None else None
    if not is_entity and ma_player is None:
        return None, None, _json_response({"error": "player_not_found"}, status=404)

    return client, player_id, ma_player


def _image_url_from_candidate(client: Any, img: Any) -> str:
    """Resolve a single MediaItemImage (dict or object) to a fetchable URL."""
    if img is None:
        return ""
    if isinstance(img, str):
        return img if img.startswith(("https://", "http://")) else ""
    img_dict = _to_dict(img) if not isinstance(img, dict) else img
    if not isinstance(img_dict, dict):
        return ""
    path = img_dict.get("path")
    if not isinstance(path, str) or not path:
        return ""
    if img_dict.get("remotely_accessible") and path.startswith(("https://", "http://")):
        return path
    get_img = getattr(client, "get_image_url", None)
    if callable(get_img):
        try:
            url = get_img(img)
            if isinstance(url, str) and url.startswith(("https://", "http://")):
                return url
        except Exception:  # noqa: BLE001
            pass
    if path.startswith(("https://", "http://")) and img_dict.get("remotely_accessible") is not False:
        return path
    provider = img_dict.get("provider")
    base_url = getattr(getattr(client, "server_info", None), "base_url", None)
    if isinstance(provider, str) and provider and isinstance(base_url, str) and base_url:
        return f"{base_url.rstrip('/')}/imageproxy?path={quote(path, safe='')}&provider={quote(provider, safe='')}"
    return ""


def _first_image_url(client: Any, images: Any) -> str:
    if isinstance(images, (list, tuple)):
        for img in images:
            url = _image_url_from_candidate(client, img)
            if url:
                return url
    return ""


def _resolve_art_url(client: Any, queue_item: Any, current_media: Any) -> str:
    """Pick the best image URL using the same order as format.find_image."""
    if queue_item is not None:
        qi = _to_dict(queue_item)
        if isinstance(qi, dict):
            media = qi.get("media_item") if isinstance(qi.get("media_item"), dict) else qi
            candidates: list[Any] = [
                _image_url_from_candidate(client, qi.get("image")),
                _image_url_from_candidate(client, media.get("image")),
                _first_image_url(client, (media.get("metadata") or {}).get("images")),
                _first_image_url(client, ((media.get("album") or {}).get("metadata") or {}).get("images")),
                _image_url_from_candidate(client, (media.get("album") or {}).get("image")),
            ]
            for artist in media.get("artists") or ():
                if isinstance(artist, dict):
                    candidates.append(_image_url_from_candidate(client, artist.get("image")))
            for c in candidates:
                if c:
                    return c
        return ""
    if current_media is not None:
        url = _field(current_media, "image_url")
        if isinstance(url, str) and url.startswith(("https://", "http://")):
            return url
    return ""


def _corrected_position(
    *,
    state: str,
    elapsed_time: Any,
    elapsed_updated: Any,
    duration: float,
    now: float,
    speed: float = 1.0,
) -> float:
    """Compute elapsed position matching Music Assistant's corrected_elapsed_time."""
    try:
        pos = float(elapsed_time or 0.0)
    except (TypeError, ValueError):
        pos = 0.0
    if state == "playing" and elapsed_updated is not None:
        try:
            upd = float(elapsed_updated)
        except (TypeError, ValueError):
            upd = 0.0
        if upd > 0:
            delta = now - upd
            if delta > 0:
                pos += delta * speed
    if duration > 0:
        pos = min(duration, pos)
    return round(max(0.0, pos), 3)


@dataclass(slots=True)
class _PlayerSnapshot:
    available: bool
    state: str
    track_key: str | None
    title: str | None
    artist: str | None
    album: str | None
    duration: float
    position: float
    art_url: str
    radio: bool
    lookup_info: TrackLookupInfo | None
    server_time: float


def _build_snapshot(
    client: Any, player_id: str, ma_player: Any
) -> _PlayerSnapshot:
    now = time.time()
    available = (
        ma_player is not None
        and _field(ma_player, "available", True) is not False
        and _field(ma_player, "enabled", True) is not False
    )
    if not available:
        return _PlayerSnapshot(
            available=False,
            state="idle",
            track_key=None,
            title=None,
            artist=None,
            album=None,
            duration=0,
            position=0,
            art_url="",
            radio=False,
            lookup_info=None,
            server_time=round(now, 3),
        )

    qid = active_queue_id(client, player_id)
    queues_coll = getattr(client, "player_queues", None)
    queue = queues_coll.get(qid) if (qid and queues_coll is not None) else None

    if queue is not None:
        ended = _field(queue, "ended") is True
        state = "idle" if ended else _norm_state(_field(queue, "state"))
        current_item = _field(queue, "current_item")
        if state == "idle" or current_item is None:
            return _PlayerSnapshot(
                available=True,
                state="idle",
                track_key=None,
                title=None,
                artist=None,
                album=None,
                duration=0,
                position=0,
                art_url="",
                radio=False,
                lookup_info=None,
                server_time=round(now, 3),
            )
        qi_dict = _to_dict(current_item)
        media = qi_dict.get("media_item") if isinstance(qi_dict.get("media_item"), dict) else {}
        qi_id = qi_dict.get("queue_item_id")
        track_key = f"qi:{qi_id}" if qi_id else None
        title = str(media.get("name") or qi_dict.get("name") or "")
        artist = fmt.artist_names(media)
        album = fmt.album_name(media)
        uri = str(media.get("uri") or qi_dict.get("uri") or "")
        media_type = str(media.get("media_type") or "").lower()
        radio = media_type == "radio" or bool(_MA_RADIO_RE.match(uri))
        raw_dur = qi_dict.get("duration") or media.get("duration") or 0
        duration = 0.0 if radio else float(raw_dur or 0)
        speed_raw = qi_dict.get("playback_speed") or _field(queue, "playback_speed") or 1.0
        try:
            speed = float(speed_raw)
        except (TypeError, ValueError):
            speed = 1.0
        position = _corrected_position(
            state=state,
            elapsed_time=_field(queue, "elapsed_time"),
            elapsed_updated=_field(queue, "elapsed_time_last_updated"),
            duration=duration,
            now=now,
            speed=speed,
        )
        art_url = _resolve_art_url(client, current_item, None)
        lookup_info = build_track_lookup(
            title=title,
            artist=artist,
            uri=uri,
            radio=radio,
            media_item=media if media else None,
        )
        return _PlayerSnapshot(
            available=True,
            state=state,
            track_key=track_key,
            title=title,
            artist=artist,
            album=album,
            duration=int(duration) if duration == int(duration) else duration,
            position=position,
            art_url=art_url,
            radio=radio,
            lookup_info=lookup_info,
            server_time=round(now, 3),
        )

    # No active queue: check player's own playback_state & current_media (external source)
    p_state = _norm_state(_field(ma_player, "playback_state") or _field(ma_player, "state"))
    current_media = _field(ma_player, "current_media")
    if p_state == "idle" or current_media is None:
        return _PlayerSnapshot(
            available=True,
            state="idle",
            track_key=None,
            title=None,
            artist=None,
            album=None,
            duration=0,
            position=0,
            art_url="",
            radio=False,
            lookup_info=None,
            server_time=round(now, 3),
        )
    cm_uri = str(_field(current_media, "uri") or "")
    cm_title = str(_field(current_media, "title") or "")
    cm_artist = str(_field(current_media, "artist") or "")
    cm_album = str(_field(current_media, "album") or "")
    cm_type = str(_field(current_media, "media_type") or "").lower()
    radio = cm_type == "radio" or bool(_MA_RADIO_RE.match(cm_uri))
    raw_dur = _field(current_media, "duration") or 0
    duration = 0.0 if radio else float(raw_dur or 0)
    track_key = f"cm:{cm_uri}|{cm_title}" if (cm_uri or cm_title) else None
    position = _corrected_position(
        state=p_state,
        elapsed_time=_field(current_media, "elapsed_time") or _field(ma_player, "elapsed_time"),
        elapsed_updated=_field(current_media, "elapsed_time_last_updated")
        or _field(ma_player, "elapsed_time_last_updated"),
        duration=duration,
        now=now,
    )
    art_url = _resolve_art_url(client, None, current_media)
    lookup_info = build_track_lookup(
        title=cm_title,
        artist=cm_artist,
        uri=cm_uri,
        radio=radio,
        media_item=None,
    )
    return _PlayerSnapshot(
        available=True,
        state=p_state,
        track_key=track_key,
        title=cm_title,
        artist=cm_artist,
        album=cm_album,
        duration=int(duration) if duration == int(duration) else duration,
        position=position,
        art_url=art_url,
        radio=radio,
        lookup_info=lookup_info,
        server_time=round(now, 3),
    )


def _safe_json_for_html(obj: Any) -> str:
    """Serialize obj as JSON with <, >, & escaped so it cannot break out of a <script> tag."""
    return (
        json.dumps(obj, separators=(",", ":"))
        .replace("&", "\\u0026")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
    )


def _render_tv_html(player: str, lyrics: bool, version: str) -> str:
    cfg = _safe_json_for_html({"player": player, "lyrics": lyrics})
    script_url = f"{TV_URL}?v={quote(version, safe='')}"
    return (
        "<!doctype html>"
        "<html lang=\"en\"><head>"
        "<meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<meta name=\"referrer\" content=\"no-referrer\">"
        "<title>Jukebox</title>"
        "<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}"
        "jb-tv-page{display:block;width:100%;height:100%;}</style>"
        "</head><body>"
        "<jb-tv-page></jb-tv-page>"
        f"<script>window.__JB_TV_CONFIG__={cfg};</script>"
        f"<script type=\"module\" src=\"{script_url}\"></script>"
        "</body></html>"
    )


class TvPageView(HomeAssistantView):
    """Serve the standalone TV screensaver HTML page."""

    url = "/api/jukebox_kiosk/tv"
    name = "api:jukebox_kiosk:tv"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        data, err = _check_access(hass, request, plain_503=True)
        if err is not None:
            return err
        player = request.query.get("player", "")
        lyrics = request.query.get("lyrics") != "0"
        html = _render_tv_html(player, lyrics, data.version)
        return web.Response(
            status=200,
            text=html,
            content_type="text/html",
            charset="utf-8",
            headers=_NO_STORE_HEADERS,
        )


class TvStateView(HomeAssistantView):
    """Serve now-playing state JSON for one player."""

    url = "/api/jukebox_kiosk/tv/state"
    name = "api:jukebox_kiosk:tv_state"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        data, err = _check_access(hass, request)
        if err is not None:
            return err
        raw_player = request.query.get("player")
        client, player_id, res = _resolve_player(hass, data, raw_player)
        if client is None:
            return res

        snap = _build_snapshot(client, player_id, res)
        if snap.state == "idle":
            lyrics_status = "none"
        else:
            lyrics_store = async_get_tv_lyrics(hass)
            lyrics_status = lyrics_store.status_and_start(hass, client, snap.lookup_info)

        lang = hass.config.language or "en"
        tz = hass.config.time_zone or "UTC"
        payload: dict[str, Any] = {
            "player": raw_player,
            "available": snap.available,
            "state": snap.state,
            "track_key": snap.track_key,
            "title": snap.title,
            "artist": snap.artist,
            "album": snap.album,
            "duration": snap.duration,
            "position": snap.position,
            "art": bool(snap.art_url),
            "radio": snap.radio,
            "lyrics": lyrics_status,
            "clock": {
                "language": lang,
                "time_zone": tz,
                "hour_cycle": _default_hour_cycle(lang),
            },
            "server_time": snap.server_time,
        }
        return _json_response(payload, status=200)


class TvLyricsView(HomeAssistantView):
    """Serve parsed lyrics JSON for the player's current track."""

    url = "/api/jukebox_kiosk/tv/lyrics"
    name = "api:jukebox_kiosk:tv_lyrics"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        data, err = _check_access(hass, request)
        if err is not None:
            return err
        raw_player = request.query.get("player")
        client, player_id, res = _resolve_player(hass, data, raw_player)
        if client is None:
            return res

        snap = _build_snapshot(client, player_id, res)
        want_track = request.query.get("track")
        if not want_track or snap.track_key is None or want_track != snap.track_key:
            return _json_response({"error": "track_changed"}, status=409)

        lyrics_store = async_get_tv_lyrics(hass)
        status, kind, lines = lyrics_store.get_payload(hass, client, snap.lookup_info)
        body: dict[str, Any] = {"track_key": snap.track_key, "kind": kind}
        if lines is not None:
            body["lines"] = lines
        return _json_response(body, status=status)


class TvArtView(HomeAssistantView):
    """Proxy cover art bytes for the player's current track (local network only)."""

    url = "/api/jukebox_kiosk/tv/art"
    name = "api:jukebox_kiosk:tv_art"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        data, err = _check_access(hass, request)
        if err is not None:
            return err
        raw_player = request.query.get("player")
        client, player_id, res = _resolve_player(hass, data, raw_player)
        if client is None:
            return res

        snap = _build_snapshot(client, player_id, res)
        want_track = request.query.get("track")
        if not want_track or snap.track_key is None or want_track != snap.track_key or not snap.art_url:
            return web.Response(status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS)

        session = async_get_clientsession(hass)
        try:
            async with session.get(snap.art_url, timeout=ART_FETCH_TIMEOUT) as resp:
                if resp.status != 200:
                    return web.Response(
                        status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS
                    )
                ct = (resp.content_type or "").lower()
                if not ct.startswith("image/"):
                    return web.Response(
                        status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS
                    )
                if resp.content_length is not None and resp.content_length > MAX_ART_BYTES:
                    return web.Response(
                        status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS
                    )
                buf = bytearray()
                async for chunk in resp.content.iter_chunked(65536):
                    buf.extend(chunk)
                    if len(buf) > MAX_ART_BYTES:
                        return web.Response(
                            status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS
                        )
        except (ClientError, TimeoutError) as fetch_err:
            LOGGER.debug("TV art fetch failed: %s", fetch_err)
            return web.Response(status=404, text="Not found", content_type="text/plain", headers=_NO_STORE_HEADERS)

        return web.Response(
            status=200,
            body=bytes(buf),
            content_type=ct,
            headers=_ART_HEADERS,
        )


def async_register(hass: HomeAssistant) -> None:
    """Register the TV HTTP views once per Home Assistant instance."""
    if hass.data.get(DATA_TV_REGISTERED):
        return
    hass.data[DATA_TV_REGISTERED] = True
    hass.http.register_view(TvPageView())
    hass.http.register_view(TvStateView())
    hass.http.register_view(TvLyricsView())
    hass.http.register_view(TvArtView())
