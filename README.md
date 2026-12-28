# Timeline Scheduler

Intégration personnalisée Home Assistant : un panneau latéral **Plannings** pour programmer
des appareils sur une grille hebdomadaire (7 jours × 48 créneaux de 30 min), en « peignant »
les créneaux à la souris.

## Domaines pris en charge

| Domaine | Presets |
|---|---|
| `switch` | Actif, Arrêt |
| `climate` | Arrêt, Éco, Confort (allume l'appareil si nécessaire) |
| `fan` | Arrêt, Bas (33 %), Moyen (66 %), Haut (100 %) |

## Installation

1. Copier le dossier `custom_components/timeline_scheduler` dans `config/custom_components/`
   (ou ajouter `https://github.com/nakedfoot/scheduler` comme dépôt personnalisé HACS).
2. Redémarrer Home Assistant.
3. *Paramètres → Appareils et services → Ajouter une intégration → Timeline Scheduler*.

## Fonctionnement

- Les plannings sont stockés dans `.storage/timeline_scheduler_store`.
- Le créneau courant est appliqué à chaque hh:00 et hh:30, à l'enregistrement d'un planning,
  à son activation, et au démarrage de Home Assistant (rattrapage).
- Les heures suivent le fuseau horaire configuré dans Home Assistant.
- Chaque planning expose une entité `switch.planning_*` pour l'activer/désactiver
  (utilisable dans les automatisations et les tableaux de bord).
- Les entités d'un planning sont pilotées en parallèle ; un échec sur une entité est journalisé
  sans bloquer les autres.

## API WebSocket

`timeline_scheduler/list`, `timeline_scheduler/save`, `timeline_scheduler/delete`,
`timeline_scheduler/toggle`. `save` valide le planning (domaine, 7 jours × 48 créneaux,
presets, entités du bon domaine) et renvoie l'erreur `invalid_schedule` sinon.

## Structure

```
__init__.py      setup, panneau, commandes WebSocket, timer
core.py          validation, application des presets, stockage
switch.py        entités switch « Planning X »
config_flow.py   config flow (instance unique)
const.py         constantes et presets
frontend/        web component du panneau
translations/    fr, en
```

## Limites connues

- Les presets climat ne définissent pas de température cible : seuls le mode HVAC et le
  `preset_mode` sont appliqués.
- Les libellés des presets et du panneau sont en français.
