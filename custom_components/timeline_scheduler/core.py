"""Logique métier de Timeline Scheduler (validation, application, stockage)."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from typing import Any

import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN, PRESETS, SLOTS_PER_DAY

_LOGGER = logging.getLogger(__name__)

SIGNAL_SCHEDULES_UPDATED = f"{DOMAIN}_schedules_updated"
CLIMATE_HVAC_FALLBACK = ("heat", "auto", "heat_cool", "cool", "dry")
# Noms alternatifs de preset_mode selon les intégrations climate.
CLIMATE_PRESET_ALIASES = {
    "eco": ("eco", "economy", "away", "sleep"),
    "comfort": ("comfort", "home", "none", "boost"),
}


def current_slot(now: datetime | None = None) -> tuple[str, int]:
    """Retourne (jour, créneau) selon le fuseau horaire de Home Assistant."""
    now = now or dt_util.now()
    return str(now.weekday()), now.hour * 2 + (1 if now.minute >= 30 else 0)


def validate_schedule(raw: dict[str, Any]) -> dict[str, Any]:
    """Valide et normalise un planning. Lève vol.Invalid si incorrect."""
    domain = raw.get("domain")
    if domain not in PRESETS:
        raise vol.Invalid(f"Domaine non supporté : {domain}")
    presets = PRESETS[domain]

    name = raw.get("name")
    if not isinstance(name, str) or not name.strip():
        raise vol.Invalid("Le nom du planning est obligatoire")

    entities = raw.get("entities", [])
    if not isinstance(entities, list):
        raise vol.Invalid("entities doit être une liste")
    for entity_id in entities:
        if not isinstance(entity_id, str) or not entity_id.startswith(f"{domain}."):
            raise vol.Invalid(f"Entité invalide pour le domaine {domain} : {entity_id}")

    days = raw.get("days")
    if not isinstance(days, dict):
        raise vol.Invalid("days doit être un objet")
    clean_days: dict[str, list[str]] = {}
    for d in range(7):
        slots = days.get(str(d))
        if not isinstance(slots, list) or len(slots) != SLOTS_PER_DAY:
            raise vol.Invalid(f"Le jour {d} doit contenir {SLOTS_PER_DAY} créneaux")
        for slot in slots:
            if slot not in presets:
                raise vol.Invalid(f"Preset inconnu '{slot}' pour le domaine {domain}")
        clean_days[str(d)] = list(slots)

    return {
        "id": str(raw.get("id") or ""),
        "name": name.strip(),
        "domain": domain,
        "entities": list(dict.fromkeys(entities)),
        "enabled": bool(raw.get("enabled", True)),
        "days": clean_days,
    }


async def save_store(hass: HomeAssistant) -> None:
    store: Store = hass.data[DOMAIN]["store"]
    await store.async_save({"schedules": hass.data[DOMAIN]["schedules"]})


async def _apply_entity(
    hass: HomeAssistant, domain: str, preset_key: str, preset: dict[str, Any], entity_id: str
) -> None:
    call = hass.services.async_call
    try:
        if domain == "switch":
            service = "turn_on" if preset_key == "on" else "turn_off"
            await call("switch", service, {"entity_id": entity_id}, blocking=True)
        elif domain == "climate":
            if preset_key == "off":
                await call(
                    "climate",
                    "set_hvac_mode",
                    {"entity_id": entity_id, "hvac_mode": "off"},
                    blocking=True,
                )
                return
            state = hass.states.get(entity_id)
            if state and state.state == "off":
                hvac_modes = state.attributes.get("hvac_modes") or []
                target = preset.get("hvac_mode")
                if not target or target not in hvac_modes:
                    target = next((m for m in CLIMATE_HVAC_FALLBACK if m in hvac_modes), None)
                if target:
                    await call(
                        "climate",
                        "set_hvac_mode",
                        {"entity_id": entity_id, "hvac_mode": target},
                        blocking=True,
                    )
                    await asyncio.sleep(0.5)
            preset_mode = preset.get("preset_mode")
            if preset_mode:
                state = hass.states.get(entity_id)
                available = (state.attributes.get("preset_modes") or []) if state else []
                if available and preset_mode not in available:
                    aliases = CLIMATE_PRESET_ALIASES.get(preset_key, (preset_mode,))
                    resolved = next((m for m in aliases if m in available), None)
                    if resolved is None:
                        _LOGGER.warning(
                            "%s ne supporte pas le preset '%s' (modes disponibles : %s)",
                            entity_id,
                            preset_mode,
                            ", ".join(available),
                        )
                        return
                    preset_mode = resolved
                await call(
                    "climate",
                    "set_preset_mode",
                    {"entity_id": entity_id, "preset_mode": preset_mode},
                    blocking=True,
                )
        elif domain == "fan":
            if preset_key == "off":
                await call("fan", "turn_off", {"entity_id": entity_id}, blocking=True)
            else:
                data: dict[str, Any] = {"entity_id": entity_id}
                if preset.get("percentage") is not None:
                    data["percentage"] = preset["percentage"]
                await call("fan", "turn_on", data, blocking=True)
    except Exception as err:  # noqa: BLE001
        _LOGGER.warning("Échec de %s (%s) sur %s : %s", domain, preset_key, entity_id, err)


async def apply_schedule(
    hass: HomeAssistant, sched: dict[str, Any], day_idx: str, slot_idx: int
) -> None:
    """Applique le créneau donné à toutes les entités du planning, en parallèle."""
    domain = sched.get("domain")
    entities = sched.get("entities", [])
    day_slots = sched.get("days", {}).get(day_idx, [])
    if not entities or slot_idx >= len(day_slots):
        return
    preset_key = day_slots[slot_idx]
    preset = PRESETS.get(domain, {}).get(preset_key, {})
    await asyncio.gather(
        *(_apply_entity(hass, domain, preset_key, preset, e) for e in entities)
    )


async def apply_all_now(hass: HomeAssistant, now: datetime | None = None) -> None:
    """Applique le créneau courant de tous les plannings actifs."""
    day_idx, slot_idx = current_slot(now)
    schedules = [
        s for s in hass.data.get(DOMAIN, {}).get("schedules", []) if s.get("enabled", True)
    ]
    await asyncio.gather(*(apply_schedule(hass, s, day_idx, slot_idx) for s in schedules))
