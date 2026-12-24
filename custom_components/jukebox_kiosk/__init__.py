"""Jukebox Kiosk: Music Assistant backend and bundled card for touch kiosks."""

from __future__ import annotations

from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv, issue_registry as ir
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from . import frontend, tv, websocket_api
from .const import CONF_MA_ENTRY_ID, DOMAIN, ISSUE_MA_ENTRY_MISSING, MA_DOMAIN, SUBENTRY_TYPE_PLAYER
from .permissions import Policy
from .proxy import ProxyPlayerController

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS: list[Platform] = [Platform.MEDIA_PLAYER, Platform.SENSOR]


@dataclass(slots=True)
class KioskData:
    """Runtime data."""

    ma_entry_id: str
    policy: Policy
    version: str
    proxies: dict[str, ProxyPlayerController] = field(default_factory=dict)
    proxies_by_entity: dict[str, ProxyPlayerController] = field(default_factory=dict)


type KioskConfigEntry = ConfigEntry[KioskData]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register websocket commands once."""
    websocket_api.async_register(hass)
    tv.async_register(hass)
    return True


async def _async_update_listener(hass: HomeAssistant, entry: KioskConfigEntry) -> None:
    """Reload when options or subentries change."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_setup_entry(hass: HomeAssistant, entry: KioskConfigEntry) -> bool:
    """Set up from a config entry."""
    integration = await async_get_integration(hass, DOMAIN)
    version = str(integration.version or "0")
    ma_entry_id = entry.data[CONF_MA_ENTRY_ID]

    ma = hass.config_entries.async_get_entry(ma_entry_id)
    if ma is None or ma.domain != MA_DOMAIN:
        ir.async_create_issue(
            hass,
            DOMAIN,
            ISSUE_MA_ENTRY_MISSING,
            is_fixable=False,
            severity=ir.IssueSeverity.ERROR,
            translation_key=ISSUE_MA_ENTRY_MISSING,
        )
    else:
        ir.async_delete_issue(hass, DOMAIN, ISSUE_MA_ENTRY_MISSING)

    proxies = {
        subentry.subentry_id: ProxyPlayerController(
            hass,
            subentry_id=subentry.subentry_id,
            name=subentry.title,
            ma_entry_id=ma_entry_id,
        )
        for subentry in entry.subentries.values()
        if subentry.subentry_type == SUBENTRY_TYPE_PLAYER
    }

    entry.runtime_data = KioskData(
        ma_entry_id=ma_entry_id,
        policy=Policy.from_entry(entry),
        version=version,
        proxies=proxies,
    )

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))

    await frontend.async_register_static(hass)
    frontend.async_add_card(hass, version)
    frontend.async_schedule_cleanup(hass)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: KioskConfigEntry) -> bool:
    """Unload."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        frontend.async_remove_card(hass, entry.runtime_data.version)
    return unload_ok
