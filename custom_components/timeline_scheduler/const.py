DOMAIN = "timeline_scheduler"
PANEL_URL = "timeline-scheduler"
STATIC_URL = "/timeline_scheduler_static"
STORAGE_KEY = "timeline_scheduler_store"
STORAGE_VERSION = 1
SLOTS_PER_DAY = 48

PRESETS = {
    "switch": {
        "on": {"label": "Actif"},
        "off": {"label": "Arrêt"},
    },
    "climate": {
        "off": {"label": "Arrêt"},
        "eco": {"label": "Éco", "preset_mode": "eco", "hvac_mode": "heat"},
        "comfort": {"label": "Confort", "preset_mode": "comfort", "hvac_mode": "heat"},
    },
    "fan": {
        "off": {"label": "Arrêt"},
        "low": {"label": "Bas", "percentage": 33},
        "medium": {"label": "Moyen", "percentage": 66},
        "high": {"label": "Haut", "percentage": 100},
    },
}
