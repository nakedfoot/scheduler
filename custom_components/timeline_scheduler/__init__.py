from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime
from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import DOMAIN, PANEL_URL, PRESETS, STATIC_URL, STORAGE_KEY, STORAGE_VERSION
from .core import (
    SIGNAL_SCHEDULES_UPDATED,
    apply_all_now,
    apply_schedule,
    current_slot,
    save_store,
    validate_schedule,
)

_LOGGER = logging.getLogger(__name__)
PLATFORMS: list[Platform] = [Platform.SWITCH]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up the integration (config entry only)."""
    return True


async def _register_once(hass: HomeAssistant) -> dict[str, Any]:
    """Enregistre une seule fois pour la durée de vie du process (store, statique, websocket).

    Home Assistant ne permet pas de désenregistrer les commandes WebSocket ni les
    chemins statiques : ils ne doivent donc pas être réenregistrés lors d'un rechargement.
    """
    domain_data = hass.data.setdefault(DOMAIN, {})
    if domain_data.get("registered"):
        return domain_data

    store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
    data = await store.async_load() or {"schedules": []}
    raw_schedules = data.get("schedules", [])
    if isinstance(raw_schedules, dict):
        raw_schedules = list(raw_schedules.values())
    elif not isinstance(raw_schedules, list):
        raw_schedules = []
    domain_data["store"] = store
    domain_data["schedules"] = raw_schedules

    frontend_path = os.path.join(os.path.dirname(__file__), "frontend")
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL, frontend_path, False)]
    )

    websocket_api.async_register_command(hass, ws_list)
    websocket_api.async_register_command(hass, ws_save)
    websocket_api.async_register_command(hass, ws_delete)
    websocket_api.async_register_command(hass, ws_toggle)

    domain_data["registered"] = True
    return domain_data


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Timeline Scheduler from a config entry."""
    domain_data = await _register_once(hass)

    integration = await async_get_integration(hass, DOMAIN)
    # Évite une erreur si un panneau résiduel existe encore (rechargement partiel).
    frontend.async_remove_panel(hass, PANEL_URL, warn_if_unknown=False)
    await panel_custom.async_register_panel(
        hass,
        webcomponent_name="timeline-scheduler-panel",
        frontend_url_path=PANEL_URL,
        sidebar_title="Plannings",
        sidebar_icon="mdi:calendar-clock",
        module_url=f"{STATIC_URL}/timeline-panel.js?v={integration.version}",
        require_admin=False,
    )

    async def _on_tick(now: datetime) -> None:
        await apply_all_now(hass, now)

    domain_data["unsub_timer"] = async_track_time_change(
        hass, _on_tick, minute=[0, 30], second=0
    )

    # Rattrapage : applique le créneau courant dès que HA est démarré,
    # sans attendre le prochain hh:00 / hh:30.
    async def _catch_up(_hass: HomeAssistant) -> None:
        await apply_all_now(hass)

    entry.async_on_unload(async_at_started(hass, _catch_up))

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if not unload_ok:
        return False
    domain_data = hass.data.get(DOMAIN, {})
    unsub = domain_data.pop("unsub_timer", None)
    if unsub:
        unsub()
    domain_data.pop("switch_entities", None)
    domain_data.pop("sync_switches", None)
    try:
        frontend.async_remove_panel(hass, PANEL_URL)
    except Exception:  # noqa: BLE001
        _LOGGER.debug("Panneau déjà retiré", exc_info=True)
    return True


def _get_schedules(hass: HomeAssistant) -> list[dict[str, Any]]:
    return hass.data[DOMAIN]["schedules"]


@websocket_api.websocket_command({vol.Required("type"): "timeline_scheduler/list"})
@websocket_api.async_response
async def ws_list(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    connection.send_result(
        msg["id"], {"schedules": _get_schedules(hass), "presets": PRESETS}
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "timeline_scheduler/save",
        vol.Required("schedule"): dict,
    }
)
@websocket_api.async_response
async def ws_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    try:
        sched = validate_schedule(msg["schedule"])
    except vol.Invalid as err:
        connection.send_error(msg["id"], "invalid_schedule", str(err))
        return
    if not sched["id"]:
        sched["id"] = str(uuid.uuid4())

    schedules = _get_schedules(hass)
    for i, existing in enumerate(schedules):
        if existing.get("id") == sched["id"]:
            schedules[i] = sched
            break
    else:
        schedules.append(sched)
    await save_store(hass)
    async_dispatcher_send(hass, SIGNAL_SCHEDULES_UPDATED)

    if sched["enabled"]:
        day_idx, slot_idx = current_slot()
        await apply_schedule(hass, sched, day_idx, slot_idx)

    connection.send_result(msg["id"], sched)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "timeline_scheduler/delete",
        vol.Required("schedule_id"): str,
    }
)
@websocket_api.async_response
async def ws_delete(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    sid = msg["schedule_id"]
    hass.data[DOMAIN]["schedules"] = [s for s in _get_schedules(hass) if s.get("id") != sid]
    await save_store(hass)
    async_dispatcher_send(hass, SIGNAL_SCHEDULES_UPDATED)
    connection.send_result(msg["id"], {"deleted": sid})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "timeline_scheduler/toggle",
        vol.Required("schedule_id"): str,
        vol.Required("enabled"): bool,
    }
)
@websocket_api.async_response
async def ws_toggle(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    sid = msg["schedule_id"]
    enabled = msg["enabled"]
    updated = next((s for s in _get_schedules(hass) if s.get("id") == sid), None)
    if updated is None:
        connection.send_error(msg["id"], "not_found", f"Planning introuvable : {sid}")
        return
    updated["enabled"] = enabled
    await save_store(hass)
    async_dispatcher_send(hass, SIGNAL_SCHEDULES_UPDATED)
    if enabled:
        day_idx, slot_idx = current_slot()
        await apply_schedule(hass, updated, day_idx, slot_idx)
    connection.send_result(msg["id"], updated)
