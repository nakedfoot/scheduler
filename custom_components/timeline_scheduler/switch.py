from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .core import SIGNAL_SCHEDULES_UPDATED, apply_schedule, current_slot, save_store


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Timeline Scheduler switch entities from a config entry."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    entities_map: dict[str, ScheduleSwitch] = domain_data.setdefault("switch_entities", {})

    @callback
    def _sync_entities() -> None:
        schedules: list[dict[str, Any]] = domain_data.get("schedules", [])
        current_ids = {s["id"] for s in schedules if s.get("id")}

        to_add: list[ScheduleSwitch] = []
        for sched in schedules:
            sid = sched.get("id")
            if not sid:
                continue
            if sid not in entities_map:
                ent = ScheduleSwitch(sched)
                entities_map[sid] = ent
                to_add.append(ent)
            else:
                entities_map[sid].update_schedule(sched)

        if to_add:
            async_add_entities(to_add)

        removed_ids = [sid for sid in entities_map if sid not in current_ids]
        if removed_ids:
            ent_reg = er.async_get(hass)
            for sid in removed_ids:
                entities_map.pop(sid)
                entity_id = ent_reg.async_get_entity_id(
                    "switch", DOMAIN, f"{DOMAIN}_schedule_{sid}"
                )
                if entity_id:
                    ent_reg.async_remove(entity_id)

    domain_data["sync_switches"] = _sync_entities
    _sync_entities()

    entry.async_on_unload(
        async_dispatcher_connect(hass, SIGNAL_SCHEDULES_UPDATED, _sync_entities)
    )


class ScheduleSwitch(SwitchEntity):
    """Switch entity representing a Timeline Scheduler schedule enabled state."""

    _attr_has_entity_name = False
    _attr_should_poll = False

    def __init__(self, schedule: dict[str, Any]) -> None:
        self._schedule_id: str = schedule["id"]
        self._schedule: dict[str, Any] = schedule
        self._attr_unique_id = f"{DOMAIN}_schedule_{self._schedule_id}"
        self._set_from_schedule(schedule)

    def _set_from_schedule(self, schedule: dict[str, Any]) -> None:
        self._schedule = schedule
        self._attr_name = f"Planning {schedule.get('name', self._schedule_id)}"
        self._attr_is_on = bool(schedule.get("enabled", True))

    @property
    def icon(self) -> str:
        domain = self._schedule.get("domain", "switch")
        if domain == "climate":
            return "mdi:thermostat"
        if domain == "fan":
            return "mdi:fan"
        return "mdi:calendar-clock"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            "schedule_id": self._schedule_id,
            "schedule_name": self._schedule.get("name"),
            "domain": self._schedule.get("domain"),
            "entities": self._schedule.get("entities", []),
            "entity_count": len(self._schedule.get("entities", [])),
        }

    @callback
    def update_schedule(self, schedule: dict[str, Any]) -> None:
        self._set_from_schedule(schedule)
        if self.hass is not None and self.entity_id:
            self.async_write_ha_state()

    async def _set_enabled(self, enabled: bool) -> None:
        updated = next(
            (
                s
                for s in self.hass.data[DOMAIN].get("schedules", [])
                if s.get("id") == self._schedule_id
            ),
            None,
        )
        if updated is None:
            return
        updated["enabled"] = enabled
        await save_store(self.hass)
        if enabled:
            day_idx, slot_idx = current_slot()
            await apply_schedule(self.hass, updated, day_idx, slot_idx)

        self.update_schedule(updated)
        async_dispatcher_send(self.hass, SIGNAL_SCHEDULES_UPDATED)

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._set_enabled(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._set_enabled(False)
