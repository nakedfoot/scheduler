DOMAIN = "timeline_scheduler"
PANEL_URL = "timeline-scheduler"
STATIC_URL = "/timeline_scheduler_static"
STORAGE_KEY = "timeline_scheduler_store"
STORAGE_VERSION = 1
SLOTS_PER_DAY = 48

PRESETS = {
    "switch": {
        "on": {"label": "Actif", "color": "#10b981"},
        "off": {"label": "Arrêt", "color": "#94a3b8"},
    },
    "climate": {
        "off": {"label": "Arrêt", "color": "#94a3b8"},
        "eco": {"label": "Éco", "color": "#22c55e", "preset_mode": "eco", "hvac_mode": "heat"},
        "comfort": {"label": "Confort", "color": "#f97316", "preset_mode": "comfort", "hvac_mode": "heat"},
    },
    "fan": {
        "off": {"label": "Arrêt", "color": "#94a3b8"},
        "low": {"label": "Bas", "color": "#14b8a6", "percentage": 33},
        "medium": {"label": "Moyen", "color": "#0d9488", "percentage": 66},
        "high": {"label": "Haut", "color": "#0f766e", "percentage": 100},
    },
}
