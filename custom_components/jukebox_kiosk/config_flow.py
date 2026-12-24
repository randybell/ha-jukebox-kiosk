"""Config, options, and subentry flows."""

from __future__ import annotations

from typing import Any

import probatio

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    ConfigSubentryFlow,
    OptionsFlow,
    SubentryFlowResult,
)
from homeassistant.const import CONF_NAME
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import (
    CONF_GUEST_CLASSES,
    CONF_GUEST_USERS,
    CONF_MA_ENTRY_ID,
    CONF_NON_ADMINS_ARE_GUESTS,
    CONF_TV_SCREENSAVER,
    DEFAULT_GUEST_CLASSES,
    DOMAIN,
    GUEST_ASSIGNABLE,
    MA_DOMAIN,
    SUBENTRY_TYPE_PLAYER,
)


class JukeboxKioskConfigFlow(ConfigFlow, domain=DOMAIN):
    """Pick the Music Assistant entry to use."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Auto-pick a single MA entry, else ask."""
        entries = self.hass.config_entries.async_entries(MA_DOMAIN)
        if not entries:
            return self.async_abort(reason="no_music_assistant")
        if user_input is not None:
            return self._create(user_input[CONF_MA_ENTRY_ID])
        if len(entries) == 1:
            return self._create(entries[0].entry_id)
        return self.async_show_form(
            step_id="user",
            data_schema=probatio.Schema(
                {
                    probatio.Required(CONF_MA_ENTRY_ID): selector.ConfigEntrySelector(
                        selector.ConfigEntrySelectorConfig(integration=MA_DOMAIN)
                    )
                }
            ),
        )

    def _create(self, ma_entry_id: str) -> ConfigFlowResult:
        ma = self.hass.config_entries.async_get_entry(ma_entry_id)
        title = f"Jukebox Kiosk ({ma.title})" if ma else "Jukebox Kiosk"
        return self.async_create_entry(
            title=title,
            data={CONF_MA_ENTRY_ID: ma_entry_id},
            options={
                CONF_GUEST_USERS: [],
                CONF_NON_ADMINS_ARE_GUESTS: True,
                CONF_GUEST_CLASSES: [c.value for c in DEFAULT_GUEST_CLASSES],
                CONF_TV_SCREENSAVER: False,
            },
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> JukeboxKioskOptionsFlow:
        """Options."""
        return JukeboxKioskOptionsFlow()

    @classmethod
    @callback
    def async_get_supported_subentry_types(
        cls, config_entry: ConfigEntry
    ) -> dict[str, type[ConfigSubentryFlow]]:
        """Return subentry types supported by Jukebox Kiosk."""
        return {SUBENTRY_TYPE_PLAYER: JukeboxPlayerSubentryFlow}


class JukeboxPlayerSubentryFlow(ConfigSubentryFlow):
    """Add or rename a named Jukebox Kiosk Media Player Entity subentry."""

    def _name_exists(self, name: str, *, exclude_subentry_id: str | None = None) -> bool:
        entry = self._get_entry()
        target = name.casefold()
        for subentry in entry.subentries.values():
            if subentry.subentry_type != SUBENTRY_TYPE_PLAYER:
                continue
            if exclude_subentry_id and subentry.subentry_id == exclude_subentry_id:
                continue
            if subentry.title.strip().casefold() == target:
                return True
        return False

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> SubentryFlowResult:
        """Add a named Media Player Entity entry."""
        errors: dict[str, str] = {}
        if user_input is not None:
            name = str(user_input.get(CONF_NAME, "")).strip()
            if not name:
                errors[CONF_NAME] = "empty_name"
            elif self._name_exists(name):
                errors[CONF_NAME] = "name_exists"
            else:
                return self.async_create_entry(title=name, data={CONF_NAME: name})

        return self.async_show_form(
            step_id="user",
            data_schema=probatio.Schema(
                {probatio.Required(CONF_NAME): selector.TextSelector()}
            ),
            errors=errors,
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        """Rename an existing Media Player Entity entry."""
        errors: dict[str, str] = {}
        subentry = self._get_reconfigure_subentry()
        if user_input is not None:
            name = str(user_input.get(CONF_NAME, "")).strip()
            if not name:
                errors[CONF_NAME] = "empty_name"
            elif self._name_exists(name, exclude_subentry_id=subentry.subentry_id):
                errors[CONF_NAME] = "name_exists"
            else:
                return self.async_update_and_abort(
                    self._get_entry(),
                    subentry,
                    title=name,
                    data={CONF_NAME: name},
                )

        return self.async_show_form(
            step_id="reconfigure",
            data_schema=probatio.Schema(
                {probatio.Required(CONF_NAME, default=subentry.title): selector.TextSelector()}
            ),
            errors=errors,
        )


class JukeboxKioskOptionsFlow(OptionsFlow):
    """Guest users and what guests may do."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Show the options form."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        users = [
            selector.SelectOptionDict(value=u.id, label=u.name or u.id)
            for u in await self.hass.auth.async_get_users()
            if not u.system_generated and u.is_active
        ]
        opts = self.config_entry.options
        schema = probatio.Schema(
            {
                probatio.Optional(CONF_GUEST_USERS, default=list(opts.get(CONF_GUEST_USERS, []))): (
                    selector.SelectSelector(selector.SelectSelectorConfig(options=users, multiple=True))
                ),
                probatio.Optional(
                    CONF_NON_ADMINS_ARE_GUESTS, default=bool(opts.get(CONF_NON_ADMINS_ARE_GUESTS, True))
                ): selector.BooleanSelector(),
                probatio.Optional(
                    CONF_GUEST_CLASSES,
                    default=list(opts.get(CONF_GUEST_CLASSES, [c.value for c in DEFAULT_GUEST_CLASSES])),
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=sorted(c.value for c in GUEST_ASSIGNABLE),
                        multiple=True,
                        translation_key=CONF_GUEST_CLASSES,
                    )
                ),
                probatio.Optional(
                    CONF_TV_SCREENSAVER, default=bool(opts.get(CONF_TV_SCREENSAVER, False))
                ): selector.BooleanSelector(),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
