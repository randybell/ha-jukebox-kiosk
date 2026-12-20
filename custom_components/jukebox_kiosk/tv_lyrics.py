"""Server-side lyrics lookup, LRC parsing, and in-memory cache for the TV screensaver.

Uses the exact same lookup steps, library-track safety rule, LRC parsing rules, and
in-memory caching rules as the card's src/lyrics/store.ts and src/lyrics/lrc.ts.
Lyric text is kept in memory only (max 50 tracks) and is never written to disk.
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
import re
import time
import unicodedata
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN, LOGGER

MEM_MAX = 50
NEG_TTL = 86_400.0
ERR_BACKOFF = 60.0
LOOKUP_TIMEOUT = 60.0
SEARCH_TIMEOUT = 30.0

_LEAD_RE = re.compile(r"^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
_ID_TAG_RE = re.compile(r"^\s*\[([a-z#]+)\s*:(.*)\]\s*$", re.IGNORECASE)
_WORD_RE = re.compile(r"<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>")
_LRC_LINE_RE = re.compile(r"^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]", re.MULTILINE)
_WS_RE = re.compile(r"[\s\u00a0]+")
_MA_TRACK_RE = re.compile(r"^[a-z0-9_\-]+://track/", re.IGNORECASE)
_MA_RADIO_RE = re.compile(r"^[a-z0-9_\-]+://radio/", re.IGNORECASE)
_RADIO_SPLIT_RE = re.compile(r"^(.+?)\s+[-\u2013\u2014]\s+(.+)$")

_NORM_PAREN_RE = re.compile(
    r"\s*[(\[]\s*[^)\]]*(?:feat\.?|ft\.?|featuring|remaster(?:ed)?|live|version|edit|mono|stereo|deluxe)[^)\]]*[)\]]",
    re.IGNORECASE,
)
_NORM_DASH_RE = re.compile(
    r"\s+[-\u2013\u2014]\s+.*(?:remaster(?:ed)?|live|version|edit|mono|stereo).*$",
    re.IGNORECASE,
)
_NORM_FEAT_RE = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s+.*$", re.IGNORECASE)
_NON_ALNUM_RE = re.compile(r"[^\w]+", re.UNICODE)


def _clean_line(s: str) -> str:
    return _WS_RE.sub(" ", _WORD_RE.sub("", s)).strip()


def clean_name(s: Any) -> str:
    """Normalize whitespace in a track/artist name."""
    return _WS_RE.sub(" ", s).strip() if isinstance(s, str) else ""


def norm_key(s: str) -> str:
    """Normalize artist/title for cache keys and search matching (matches src/lyrics/store.ts)."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower()
    s = _NORM_PAREN_RE.sub("", s)
    s = _NORM_DASH_RE.sub("", s)
    s = _NORM_FEAT_RE.sub("", s)
    s = s.replace("&", " and ")
    # Replace non-letter/non-number (including underscores) with spaces
    s = "".join(ch if ch.isalnum() else " " for ch in s)
    return _WS_RE.sub(" ", s).strip()


def looks_like_lrc(s: Any) -> bool:
    """True if s contains at least one LRC timestamp."""
    return isinstance(s, str) and bool(_LRC_LINE_RE.search(s))


def parse_lrc(src: str | None) -> list[dict[str, Any]]:
    """Parse LRC text into [{t, text}, ...] matching src/lyrics/lrc.ts."""
    if not src or not isinstance(src, str):
        return []
    offset_ms = 0.0
    out: list[tuple[float, int, str]] = []
    idx = 0
    for raw in src.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        rest = raw
        stamps: list[float] = []
        while m := _LEAD_RE.match(rest):
            frac = float("0." + m.group(3)) if m.group(3) else 0.0
            stamps.append(int(m.group(1)) * 60 + int(m.group(2)) + frac)
            rest = rest[m.end() :]
        if not stamps:
            id_m = _ID_TAG_RE.match(raw)
            if id_m and id_m.group(1).lower() == "offset":
                try:
                    val = float(id_m.group(2).strip())
                except ValueError:
                    pass
                else:
                    offset_ms = val
            continue
        text = _clean_line(rest)
        for t in stamps:
            out.append((t, idx, text))
            idx += 1

    shift = offset_ms / 1000.0
    shifted = [(max(0.0, t - shift), i, text) for t, i, text in out]
    shifted.sort(key=lambda x: (x[0], x[1]))

    res: list[dict[str, Any]] = []
    for t, _i, text in shifted:
        if not text and res and not res[-1]["text"]:
            continue
        res.append({"t": round(t, 3), "text": text})
    while res and not res[-1]["text"]:
        res.pop()
    return res


def parse_plain(src: str | None) -> list[dict[str, Any]]:
    """Parse plain lyrics into [{t: line_index, text}, ...] matching src/lyrics/lrc.ts."""
    if not src or not isinstance(src, str):
        return []
    lines = [
        _WS_RE.sub(" ", line).strip()
        for line in src.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    ]
    res: list[str] = []
    for line in lines:
        if not line and (not res or not res[-1]):
            continue
        res.append(line)
    while res and not res[-1]:
        res.pop()
    return [{"t": i, "text": text} for i, text in enumerate(res)]


def to_lyrics(plain: Any, lrc: Any) -> tuple[str, list[dict[str, Any]]] | None:
    """Pick synced LRC first (even if in plain field), then plain."""
    for s in (lrc, plain):
        if looks_like_lrc(s):
            lines = parse_lrc(s)
            if any(line["text"] for line in lines):
                return ("synced", lines)
    for s in (plain, lrc):
        if isinstance(s, str) and not looks_like_lrc(s):
            lines = parse_plain(s)
            if any(line["text"] for line in lines):
                return ("plain", lines)
    return None


def best_match(tracks: list[Any], artist: str, title: str) -> dict[str, Any] | None:
    """Best track match in a search result for artist + title (matches src/lyrics/store.ts)."""
    nt = norm_key(title)
    na = norm_key(artist)
    best: dict[str, Any] | None = None
    best_score = 0
    for t in tracks or ():
        if not isinstance(t, dict):
            continue
        raw_name = str(t.get("name") or "")
        tt = norm_key(raw_name)
        if tt == nt and nt:
            ts = 5 if clean_name(raw_name).lower() == clean_name(title).lower() else 4
        elif tt and nt and (tt.startswith(nt) or nt.startswith(tt)):
            ts = 2
        else:
            ts = 0
        if not ts:
            continue
        artists = t.get("artists") if isinstance(t.get("artists"), list) else []
        names = [
            norm_key(x if isinstance(x, str) else str(x.get("name") or ""))
            for x in artists
            if isinstance(x, (str, dict))
        ]
        if not na:
            a_score = 1
        elif any(n == na for n in names):
            a_score = 4
        elif any(n and (na in n or n in na) for n in names):
            a_score = 2
        else:
            a_score = 0
        if not a_score:
            continue
        score = ts + a_score
        if score > best_score:
            best = t
            best_score = score
    return best


def is_library_item(item: Any) -> bool:
    """True when item is an MA library copy (must never be sent to metadata/get_track_lyrics)."""
    if not isinstance(item, dict):
        return False
    return item.get("provider") == "library" or str(item.get("uri") or "").startswith("library://")


@dataclass(slots=True)
class TrackLookupInfo:
    """What the server needs to look up lyrics for a track."""

    cache_key: str
    uri: str | None
    artist: str
    title: str
    radio: bool
    media_item: dict[str, Any] | None


def build_track_lookup(
    *,
    title: str,
    artist: str,
    uri: str,
    radio: bool,
    media_item: dict[str, Any] | None,
) -> TrackLookupInfo | None:
    """Build a lookup descriptor matching src/lyrics/store.ts trackRef."""
    t = clean_name(title)
    a = clean_name(artist)
    if not t:
        return None
    is_radio = radio or bool(_MA_RADIO_RE.match(uri))
    if not is_radio and _MA_TRACK_RE.match(uri):
        return TrackLookupInfo(
            cache_key=f"u:{uri}",
            uri=uri,
            artist=a,
            title=t,
            radio=False,
            media_item=media_item,
        )
    if not a:
        m = _RADIO_SPLIT_RE.match(t)
        if m:
            a = m.group(1).strip()
            t = m.group(2).strip()
    return TrackLookupInfo(
        cache_key=f"q:{norm_key(a)}|{norm_key(t)}",
        uri=None,
        artist=a,
        title=t,
        radio=is_radio,
        media_item=media_item,
    )


@dataclass(slots=True)
class _CacheEntry:
    kind: str  # "synced" | "plain" | "none"
    lines: list[dict[str, Any]]
    at: float


class TvLyricsStore:
    """In-memory lyrics cache and background lookup coordinator shared across all TVs."""

    def __init__(self) -> None:
        self._cache: OrderedDict[str, _CacheEntry] = OrderedDict()
        self._errors: dict[str, float] = {}
        self._inflight: dict[str, asyncio.Task[None]] = {}

    def _get_cached(self, key: str, now: float) -> _CacheEntry | None:
        entry = self._cache.get(key)
        if entry is None:
            return None
        if entry.kind == "none" and now - entry.at >= NEG_TTL:
            self._cache.pop(key, None)
            return None
        self._cache.move_to_end(key)
        return entry

    def _put_cached(self, key: str, entry: _CacheEntry) -> None:
        self._cache.pop(key, None)
        self._cache[key] = entry
        while len(self._cache) > MEM_MAX:
            self._cache.popitem(last=False)

    def status_and_start(
        self, hass: HomeAssistant, client: Any, info: TrackLookupInfo | None
    ) -> str:
        """Return 'ready' | 'none' | 'loading' | 'error' and start background lookup if needed."""
        if info is None:
            return "none"
        now = time.monotonic()
        cached = self._get_cached(info.cache_key, now)
        if cached is not None:
            return "none" if cached.kind == "none" else "ready"
        if info.cache_key in self._inflight:
            return "loading"
        err_at = self._errors.get(info.cache_key)
        if err_at is not None and now - err_at < ERR_BACKOFF:
            return "error"
        if info.cache_key.startswith("q:") and (not info.artist or not info.title):
            self._put_cached(info.cache_key, _CacheEntry(kind="none", lines=[], at=now))
            return "none"
        # Kick off background lookup without blocking the response.
        task = hass.async_create_task(self._run_lookup(client, info))
        if not task.done():
            self._inflight[info.cache_key] = task
            return "loading"
        # Eager-started task already finished before returning: report its result immediately.
        cached = self._get_cached(info.cache_key, time.monotonic())
        if cached is not None:
            return "none" if cached.kind == "none" else "ready"
        return "error" if info.cache_key in self._errors else "none"

    def get_payload(
        self, hass: HomeAssistant, client: Any, info: TrackLookupInfo | None
    ) -> tuple[int, str, list[dict[str, Any]] | None]:
        """Return (http_status, kind, lines_or_none) for /tv/lyrics."""
        status = self.status_and_start(hass, client, info)
        if info is None:
            return (200, "none", [])
        if status == "loading":
            return (202, "loading", None)
        if status == "error":
            return (502, "error", None)
        cached = self._get_cached(info.cache_key, time.monotonic())
        if cached is None or cached.kind == "none":
            return (200, "none", [])
        return (200, cached.kind, cached.lines)

    async def _run_lookup(self, client: Any, info: TrackLookupInfo) -> None:
        try:
            kind, lines = await self._fetch(client, info)
            self._errors.pop(info.cache_key, None)
            self._put_cached(info.cache_key, _CacheEntry(kind=kind, lines=lines, at=time.monotonic()))
        except Exception as err:  # noqa: BLE001
            self._errors[info.cache_key] = time.monotonic()
            LOGGER.debug("TV lyrics lookup failed for %s: %s", info.cache_key, err)
        finally:
            self._inflight.pop(info.cache_key, None)

    async def _send(self, client: Any, command: str, timeout: float, **kwargs: Any) -> Any:
        return await asyncio.wait_for(client.send_command(command, **kwargs), timeout=timeout)

    async def _provider_track(
        self, client: Any, item: dict[str, Any], queue_media: dict[str, Any] | None
    ) -> dict[str, Any] | None:
        # 1. Provider copy already on the queue's current item media_item
        if (
            isinstance(queue_media, dict)
            and not is_library_item(queue_media)
            and norm_key(clean_name(queue_media.get("name"))) == norm_key(clean_name(item.get("name")))
        ):
            return queue_media
        # 2. Look up provider_mappings with music/item_by_uri (read-only: allow_update_metadata=False)
        mappings = item.get("provider_mappings")
        if isinstance(mappings, list):
            for pm in mappings:
                if not isinstance(pm, dict):
                    continue
                item_id = pm.get("item_id")
                provider_inst = pm.get("provider_instance")
                if not item_id or not provider_inst or pm.get("available") is False:
                    continue
                try:
                    it = await self._send(
                        client,
                        "music/item_by_uri",
                        SEARCH_TIMEOUT,
                        uri=f"{provider_inst}://track/{item_id}",
                        allow_update_metadata=False,
                    )
                except Exception:  # noqa: BLE001
                    continue
                if isinstance(it, dict) and not is_library_item(it):
                    return it
        return None

    async def _from_item(
        self, client: Any, item: dict[str, Any], queue_media: dict[str, Any] | None
    ) -> tuple[str, list[dict[str, Any]]]:
        md = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
        ly = to_lyrics(md.get("lyrics"), md.get("lrc_lyrics"))
        if ly is None:
            track: dict[str, Any] | None = (
                await self._provider_track(client, item, queue_media)
                if is_library_item(item)
                else item
            )
            if track is not None:
                if track is not item:
                    tmd = track.get("metadata") if isinstance(track.get("metadata"), dict) else {}
                    ly = to_lyrics(tmd.get("lyrics"), tmd.get("lrc_lyrics"))
                # Safety rule: NEVER send a library copy to metadata/get_track_lyrics
                if ly is None and not is_library_item(track):
                    res = await self._send(
                        client, "metadata/get_track_lyrics", LOOKUP_TIMEOUT, track=track
                    )
                    if isinstance(res, (list, tuple)) and len(res) >= 2:
                        plain, lrc = res[0], res[1]
                    elif isinstance(res, dict):
                        plain = res.get("lyrics") or res.get("plain")
                        lrc = res.get("lrc_lyrics") or res.get("lrc")
                    else:
                        plain, lrc = None, None
                    ly = to_lyrics(plain, lrc)
        if ly is None:
            return ("none", [])
        return ly

    async def _fetch(self, client: Any, info: TrackLookupInfo) -> tuple[str, list[dict[str, Any]]]:
        # Step 1: check queue media item directly if present
        if isinstance(info.media_item, dict):
            md = info.media_item.get("metadata")
            if isinstance(md, dict):
                ly = to_lyrics(md.get("lyrics"), md.get("lrc_lyrics"))
                if ly is not None:
                    return ly

        if info.uri:
            if isinstance(info.media_item, dict) and not is_library_item(info.media_item):
                return await self._from_item(client, info.media_item, info.media_item)
            item = await self._send(
                client,
                "music/item_by_uri",
                SEARCH_TIMEOUT,
                uri=info.uri,
                allow_update_metadata=False,
            )
            if not isinstance(item, dict):
                return ("none", [])
            return await self._from_item(client, item, info.media_item)

        # Radio or no MA track uri: search by artist + title
        res = await self._send(
            client,
            "music/search",
            SEARCH_TIMEOUT,
            search_query=f"{info.artist} - {info.title}",
            media_types=["track"],
            limit=8,
        )
        tracks = res.get("tracks") if isinstance(res, dict) else res
        if not isinstance(tracks, list):
            return ("none", [])
        best = best_match(tracks, info.artist, info.title)
        if best is None:
            return ("none", [])
        return await self._from_item(client, best, info.media_item)


DATA_TV_LYRICS: HassKey[TvLyricsStore] = HassKey(f"{DOMAIN}_tv_lyrics")


def async_get_tv_lyrics(hass: HomeAssistant) -> TvLyricsStore:
    """Return the shared in-memory TV lyrics store."""
    store = hass.data.get(DATA_TV_LYRICS)
    if store is None:
        store = hass.data[DATA_TV_LYRICS] = TvLyricsStore()
    return store
