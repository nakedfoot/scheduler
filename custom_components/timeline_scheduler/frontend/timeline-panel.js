const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const DAYS_FULL = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

const DOMAIN_THEMES = {
  switch: {
    grad1: "#ecfdf5",
    grad2: "#d1fae5",
    border: "#a7f3d0",
    accent: "#047857",
    accentBg: "rgba(4, 120, 87, 0.12)",
    accentBorder: "rgba(4, 120, 87, 0.22)",
    icon: "mdi:power",
    svg: `<svg width="54" height="66" viewBox="0 0 54 66" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="11" y="10" width="32" height="46" rx="16" fill="#047857" fill-opacity="0.18" stroke="#047857" stroke-width="2"/>
      <circle cx="27" cy="26" r="10" fill="#10b981"/>
      <path d="M27 21V26M23.5 23.5A5 5 0 1 0 30.5 23.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
      <rect x="19" y="42" width="16" height="4" rx="2" fill="#047857" fill-opacity="0.4"/>
    </svg>`,
  },
  climate: {
    grad1: "#eff6ff",
    grad2: "#dbeafe",
    border: "#bfdbfe",
    accent: "#1d4ed8",
    accentBg: "rgba(29, 78, 216, 0.12)",
    accentBorder: "rgba(29, 78, 216, 0.22)",
    icon: "mdi:thermostat",
    svg: `<svg width="54" height="66" viewBox="0 0 54 66" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="21" y="8" width="12" height="32" rx="6" fill="#1d4ed8" fill-opacity="0.16" stroke="#1d4ed8" stroke-width="2"/>
      <circle cx="27" cy="46" r="11" fill="#2563eb"/>
      <rect x="24.5" y="20" width="5" height="22" rx="2.5" fill="#2563eb"/>
      <circle cx="27" cy="46" r="5" fill="#93c5fd"/>
    </svg>`,
  },
  fan: {
    grad1: "#f0fdfa",
    grad2: "#ccfbf1",
    border: "#99f6e4",
    accent: "#0f766e",
    accentBg: "rgba(15, 118, 110, 0.12)",
    accentBorder: "rgba(15, 118, 110, 0.22)",
    icon: "mdi:fan",
    svg: `<svg width="58" height="62" viewBox="0 0 58 62" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="29" cy="31" r="22" fill="#0f766e" fill-opacity="0.10" stroke="#0f766e" stroke-width="2"/>
      <path d="M29 31C29 22 36 16 40 20C44 24 38 31 29 31Z" fill="#0d9488"/>
      <path d="M29 31C38 31 44 38 40 42C36 46 29 40 29 31Z" fill="#14b8a6"/>
      <path d="M29 31C29 40 22 46 18 42C14 38 20 31 29 31Z" fill="#0d9488"/>
      <path d="M29 31C20 31 14 24 18 20C22 16 29 22 29 31Z" fill="#14b8a6"/>
      <circle cx="29" cy="31" r="5" fill="#0f766e"/>
      <circle cx="29" cy="31" r="2.2" fill="#ccfbf1"/>
    </svg>`,
  },
};

class TimelineSchedulerPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._schedules = [];
    this._presets = {};
    this._selected = null;
    this._activeBrush = "off";
    this._isPainting = false;
    this._paintDay = null;
    this._lastPaintedSlot = null;
    this._initialized = false;
    this._entitySearch = "";
    this._dropdownOpen = false;
    this._saveFeedback = "";
    this._onPointerUp = () => {
      if (this._isPainting) {
        this._isPainting = false;
        this._paintDay = null;
        this._lastPaintedSlot = null;
        this._refreshTimelineDOM();
      }
    };
  }

  connectedCallback() {
    window.addEventListener("pointerup", this._onPointerUp);
  }

  disconnectedCallback() {
    window.removeEventListener("pointerup", this._onPointerUp);
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._initialized) {
      this._initialized = true;
      this._load();
    }
  }

  async _load() {
    const res = await this._hass.callWS({ type: "timeline_scheduler/list" });
    this._schedules = Array.isArray(res.schedules) ? res.schedules : Object.values(res.schedules || {});
    this._presets = res.presets || {};
    if (!this._selected && this._schedules.length > 0) {
      this._selected = structuredClone(this._schedules[0]);
      const keys = Object.keys(this._presets[this._selected.domain] || {});
      this._activeBrush = keys[1] || keys[0] || "off";
    }
    this._render();
  }

  _newSchedule(domain = "switch") {
    const days = {};
    for (let d = 0; d < 7; d++) days[String(d)] = Array(48).fill("off");
    this._selected = {
      id: "",
      name: domain === "climate" ? "Nouveau chauffage" : domain === "fan" ? "Nouveau ventilateur" : "Nouveau switch",
      domain,
      entities: [],
      enabled: true,
      days,
    };
    this._entitySearch = "";
    this._dropdownOpen = false;
    const keys = Object.keys(this._presets[domain] || {});
    this._activeBrush = keys[1] || keys[0] || "off";
    this._render();
  }

  _getEntityLabel(id) {
    if (!this._hass || !this._hass.states[id]) return id;
    return this._hass.states[id].attributes.friendly_name || id;
  }

  _getAvailableEntities(domain) {
    if (!this._hass) return [];
    const q = this._entitySearch.trim().toLowerCase();
    const selectedSet = new Set(this._selected ? this._selected.entities : []);
    return Object.keys(this._hass.states)
      .filter((id) => id.startsWith(domain + ".") && !selectedSet.has(id))
      .map((id) => ({ id, name: this._getEntityLabel(id) }))
      .filter((e) => {
        if (!q) return true;
        return e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name, "fr"))
      .slice(0, 30);
  }

  _getCurrentDayAndSlot() {
    const now = new Date();
    const day = (now.getDay() + 6) % 7;
    const slot = now.getHours() * 2 + (now.getMinutes() >= 30 ? 1 : 0);
    return { day, slot };
  }

  _getNowPercent() {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    return (mins / 1440) * 100;
  }

  _slotToTime(slotIdx) {
    const h = String(Math.floor(slotIdx / 2) % 24).padStart(2, "0");
    const m = slotIdx % 2 === 0 ? "00" : "30";
    return `${h}:${m}`;
  }

  _computeSegments(daySlots) {
    const segs = [];
    if (!daySlots || daySlots.length === 0) return segs;
    let start = 0;
    let curr = daySlots[0];
    for (let i = 1; i < daySlots.length; i++) {
      if (daySlots[i] !== curr) {
        segs.push({ start, end: i, preset: curr });
        start = i;
        curr = daySlots[i];
      }
    }
    segs.push({ start, end: daySlots.length, preset: curr });
    return segs;
  }

  _getSlotStyle(pKey, presets) {
    if (pKey === "off") {
      return {
        bg: "#f1f5f9",
        text: "#64748b",
        border: "#e2e8f0",
      };
    }
    const p = presets[pKey] || { color: "#94a3b8" };
    return {
      bg: p.color,
      text: "#ffffff",
      border: p.color,
    };
  }

  async _save() {
    if (!this._selected) return;
    let saved;
    try {
      saved = await this._hass.callWS({
        type: "timeline_scheduler/save",
        schedule: this._selected,
      });
    } catch (err) {
      alert(`Enregistrement impossible : ${err && err.message ? err.message : err}`);
      return;
    }
    const idx = this._schedules.findIndex((s) => s.id === saved.id);
    if (idx >= 0) this._schedules[idx] = saved;
    else this._schedules.push(saved);
    this._selected = structuredClone(saved);
    this._saveFeedback = "Enregistré ✓";
    this._render();
    setTimeout(() => {
      this._saveFeedback = "";
      const btn = this.shadowRoot.getElementById("btn-save");
      if (btn) btn.textContent = "Enregistrer & Appliquer";
    }, 2200);
  }

  async _delete() {
    if (!this._selected || !this._selected.id) return;
    if (!confirm(`Supprimer le planning "${this._selected.name}" ?`)) return;
    await this._hass.callWS({
      type: "timeline_scheduler/delete",
      schedule_id: this._selected.id,
    });
    this._schedules = this._schedules.filter((s) => s.id !== this._selected.id);
    this._selected = this._schedules.length ? structuredClone(this._schedules[0]) : null;
    this._render();
  }

  async _toggle(schedule) {
    const updated = await this._hass.callWS({
      type: "timeline_scheduler/toggle",
      schedule_id: schedule.id,
      enabled: !schedule.enabled,
    });
    const idx = this._schedules.findIndex((s) => s.id === updated.id);
    if (idx >= 0) this._schedules[idx] = updated;
    if (this._selected && this._selected.id === updated.id) {
      this._selected.enabled = updated.enabled;
    }
    this._render();
  }

  _copyMonToWeek() {
    if (!this._selected) return;
    const mon = this._selected.days["0"];
    for (let d = 1; d <= 4; d++) this._selected.days[String(d)] = [...mon];
    this._refreshTimelineDOM();
  }

  _copySatToSun() {
    if (!this._selected) return;
    this._selected.days["6"] = [...this._selected.days["5"]];
    this._refreshTimelineDOM();
  }

  _copyMonToAll() {
    if (!this._selected) return;
    const mon = this._selected.days["0"];
    for (let d = 1; d < 7; d++) this._selected.days[String(d)] = [...mon];
    this._refreshTimelineDOM();
  }

  _copyDayToNext(dIdx) {
    if (!this._selected || dIdx >= 6) return;
    this._selected.days[String(dIdx + 1)] = [...this._selected.days[String(dIdx)]];
    this._refreshTimelineDOM();
  }

  _clearAll() {
    if (!this._selected) return;
    for (let d = 0; d < 7; d++) this._selected.days[String(d)] = Array(48).fill("off");
    this._refreshTimelineDOM();
  }

  _escape(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  _renderSelectedEntities() {
    const container = this.shadowRoot.getElementById("selected-entities");
    const countEl = this.shadowRoot.getElementById("entities-count");
    if (!container || !this._selected) return;

    const list = this._selected.entities || [];
    if (countEl) {
      countEl.textContent = `${list.length} sélectionnée${list.length > 1 ? "s" : ""}`;
    }

    if (list.length === 0) {
      container.innerHTML = `<div class="empty-entities">Aucune entité sélectionnée. Utilise la recherche ci-dessus pour en ajouter.</div>`;
      return;
    }

    const theme = DOMAIN_THEMES[this._selected.domain] || DOMAIN_THEMES.climate;
    container.innerHTML = list
      .map(
        (eid) => `
      <span class="entity-chip" title="${this._escape(eid)}"
        style="background:${theme.accentBg}; color:${theme.accent}; border-color:${theme.accentBorder};">
        <span class="chip-name">${this._escape(this._getEntityLabel(eid))}</span>
        <button type="button" class="chip-remove" data-eid="${this._escape(eid)}" title="Retirer">×</button>
      </span>`
      )
      .join("");

    container.querySelectorAll(".chip-remove").forEach((btn) => {
      btn.addEventListener("click", () => {
        const eid = btn.dataset.eid;
        this._selected.entities = this._selected.entities.filter((x) => x !== eid);
        this._renderSelectedEntities();
        this._renderSearchResults();
      });
    });
  }

  _renderSearchResults() {
    const dropdown = this.shadowRoot.getElementById("search-dropdown");
    if (!dropdown || !this._selected) return;

    if (!this._dropdownOpen) {
      dropdown.style.display = "none";
      dropdown.innerHTML = "";
      return;
    }

    const matches = this._getAvailableEntities(this._selected.domain);
    dropdown.style.display = "block";

    if (matches.length === 0) {
      dropdown.innerHTML = `<div class="dropdown-empty">Aucun résultat disponible</div>`;
      return;
    }

    dropdown.innerHTML = matches
      .map(
        (e) => `
      <button type="button" class="dropdown-item" data-eid="${this._escape(e.id)}">
        <span class="dropdown-name">${this._escape(e.name)}</span>
        <span class="dropdown-id">${this._escape(e.id)}</span>
      </button>`
      )
      .join("");

    dropdown.querySelectorAll(".dropdown-item").forEach((item) => {
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const eid = item.dataset.eid;
        if (!this._selected.entities.includes(eid)) {
          this._selected.entities.push(eid);
        }
        this._entitySearch = "";
        const input = this.shadowRoot.getElementById("entity-search");
        if (input) input.value = "";
        this._renderSelectedEntities();
        this._renderSearchResults();
      });
    });
  }

  _buildTimelineRowsHTML() {
    const s = this._selected;
    if (!s) return "";
    const presets = this._presets[s.domain] || {};
    const { day: nowDay } = this._getCurrentDayAndSlot();
    const nowPct = this._getNowPercent();

    return DAYS.map((dayName, dIdx) => {
      const slots = s.days[String(dIdx)] || Array(48).fill("off");
      const segs = this._computeSegments(slots);
      const isToday = dIdx === nowDay;

      const pillsHTML = segs
        .map((seg) => {
          const leftPct = (seg.start / 48) * 100;
          const widthPct = ((seg.end - seg.start) / 48) * 100;
          const preset = presets[seg.preset] || { label: seg.preset, color: "#94a3b8" };
          const st = this._getSlotStyle(seg.preset, presets);
          const span = seg.end - seg.start;
          const showLabel = seg.preset !== "off" && span >= 3;
          const startStr = this._slotToTime(seg.start);
          const endStr = seg.end === 48 ? "24:00" : this._slotToTime(seg.end);

          return `<div class="seg-pill ${seg.preset === "off" ? "is-off" : ""}"
            style="left:calc(${leftPct}% + 1.5px); width:calc(${widthPct}% - 3px); background:${st.bg}; color:${st.text}; border-color:${st.border};"
            title="${DAYS_FULL[dIdx]} ${startStr}–${endStr} · ${this._escape(preset.label)}">
            ${showLabel ? `<span class="seg-lbl">${this._escape(preset.label)}</span>` : ""}
          </div>`;
        })
        .join("");

      const hitSlotsHTML = slots
        .map(
          (pKey, slotIdx) =>
            `<div class="hit-slot" data-day="${dIdx}" data-slot="${slotIdx}"></div>`
        )
        .join("");

      return `
        <div class="tl-row ${isToday ? "is-today" : ""}">
          <div class="day-cell">
            <span class="day-pill ${isToday ? "today" : ""}" title="${DAYS_FULL[dIdx]}">${dayName}</span>
            ${
              dIdx < 6
                ? `<button type="button" class="copy-next" data-copy-day="${dIdx}" title="Copier ${DAYS_FULL[dIdx]} vers ${DAYS_FULL[dIdx + 1]}">▾</button>`
                : `<span class="copy-spacer"></span>`
            }
          </div>
          <div class="track">
            <div class="track-gridlines">
              ${Array.from({ length: 24 }, (_, h) => `<div class="gl ${h % 6 === 0 ? "major" : ""}"></div>`).join("")}
            </div>
            <div class="track-pills" id="track-pills-${dIdx}">${pillsHTML}</div>
            ${isToday ? `<div class="now-line" style="left:${nowPct}%;"></div>` : ""}
            <div class="track-hits">${hitSlotsHTML}</div>
          </div>
        </div>`;
    }).join("");
  }

  _refreshTimelineDOM() {
    const body = this.shadowRoot.getElementById("tl-body");
    if (!body || !this._selected) return;
    body.innerHTML = this._buildTimelineRowsHTML();
    this._bindTimelineEvents();
  }

  _updateDayPills(dIdx) {
    const container = this.shadowRoot.getElementById(`track-pills-${dIdx}`);
    if (!container || !this._selected) return;
    const presets = this._presets[this._selected.domain] || {};
    const slots = this._selected.days[String(dIdx)] || [];
    const segs = this._computeSegments(slots);

    container.innerHTML = segs
      .map((seg) => {
        const leftPct = (seg.start / 48) * 100;
        const widthPct = ((seg.end - seg.start) / 48) * 100;
        const preset = presets[seg.preset] || { label: seg.preset, color: "#94a3b8" };
        const st = this._getSlotStyle(seg.preset, presets);
        const span = seg.end - seg.start;
        const showLabel = seg.preset !== "off" && span >= 3;
        const startStr = this._slotToTime(seg.start);
        const endStr = seg.end === 48 ? "24:00" : this._slotToTime(seg.end);

        return `<div class="seg-pill ${seg.preset === "off" ? "is-off" : ""}"
          style="left:calc(${leftPct}% + 1.5px); width:calc(${widthPct}% - 3px); background:${st.bg}; color:${st.text}; border-color:${st.border};"
          title="${DAYS_FULL[dIdx]} ${startStr}–${endStr} · ${this._escape(preset.label)}">
          ${showLabel ? `<span class="seg-lbl">${this._escape(preset.label)}</span>` : ""}
        </div>`;
      })
      .join("");
  }

  _bindTimelineEvents() {
    const root = this.shadowRoot;
    root.querySelectorAll(".copy-next").forEach((btn) => {
      btn.addEventListener("click", () => this._copyDayToNext(Number(btn.dataset.copyDay)));
    });

    const paintRange = (dStr, fromSlot, toSlot) => {
      const arr = this._selected.days[dStr];
      if (!arr) return;
      const start = Math.max(0, Math.min(fromSlot, toSlot));
      const end = Math.min(47, Math.max(fromSlot, toSlot));
      let changed = false;
      for (let i = start; i <= end; i++) {
        if (arr[i] !== this._activeBrush) {
          arr[i] = this._activeBrush;
          changed = true;
        }
      }
      if (changed) this._updateDayPills(Number(dStr));
    };

    root.querySelectorAll(".hit-slot").forEach((slot) => {
      slot.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        const dStr = slot.dataset.day;
        const sl = Number(slot.dataset.slot);
        if (dStr === undefined || Number.isNaN(sl)) return;
        this._isPainting = true;
        this._paintDay = dStr;
        this._lastPaintedSlot = sl;
        paintRange(dStr, sl, sl);
      });
      slot.addEventListener("pointerenter", () => {
        if (!this._isPainting) return;
        const dStr = slot.dataset.day;
        const sl = Number(slot.dataset.slot);
        if (dStr === undefined || Number.isNaN(sl)) return;
        if (this._paintDay === dStr && this._lastPaintedSlot !== null) {
          paintRange(dStr, this._lastPaintedSlot, sl);
        } else {
          this._paintDay = dStr;
          paintRange(dStr, sl, sl);
        }
        this._lastPaintedSlot = sl;
      });
    });
  }

  _render() {
    const s = this._selected;
    const theme = s ? DOMAIN_THEMES[s.domain] || DOMAIN_THEMES.climate : DOMAIN_THEMES.climate;
    const presets = s ? this._presets[s.domain] || {} : {};
    const { day: nowDay, slot: nowSlot } = this._getCurrentDayAndSlot();
    const nowPresetKey = s ? (s.days[String(nowDay)] || [])[nowSlot] || "off" : "off";
    const nowPreset = presets[nowPresetKey] || { label: nowPresetKey, color: "#94a3b8" };

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          height: 100vh;
          box-sizing: border-box;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
          background: var(--primary-background-color, #f4f6f9);
          color: #1e293b;
        }
        * { box-sizing: border-box; }
        .layout {
          display: grid;
          grid-template-columns: 300px 1fr;
          height: 100%;
        }
        @media (max-width: 900px) {
          .layout {
            grid-template-columns: 1fr;
            grid-template-rows: auto 1fr;
          }
          .sidebar {
            border-right: none !important;
            border-bottom: 1px solid rgba(0,0,0,0.06);
            max-height: 260px;
          }
        }
        .sidebar {
          background: #f8fafc;
          border-right: 1px solid rgba(0, 0, 0, 0.06);
          padding: 18px 14px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .sidebar-header {
          background: #ffffff;
          border-radius: 20px;
          border: 1px solid rgba(0, 0, 0, 0.06);
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
          overflow: hidden;
        }
        .sidebar-header-top {
          height: 68px;
          padding: 0 14px;
          background: linear-gradient(135deg, #eff6ff 0%, #e0e7ff 100%);
          border-bottom: 1px solid #c7d2fe;
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .icon-circle-sm {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background: rgba(29, 78, 216, 0.12);
          border: 1px solid rgba(29, 78, 216, 0.22);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #1d4ed8;
          flex-shrink: 0;
        }
        .sidebar-header-top h2 { margin: 0; font-size: 15px; font-weight: 700; color: #1e293b; }
        .sidebar-header-top .sub { font-size: 10px; font-weight: 600; color: #1d4ed8; }
        .btn-row { padding: 10px; display: flex; }
        button {
          cursor: pointer;
          border: 1px solid #e2e8f0;
          background: #ffffff;
          color: #1e293b;
          padding: 7px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          transition: all 0.15s ease;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
        }
        button:hover { background: #f8fafc; }
        button.primary {
          background: #1d4ed8;
          color: #ffffff;
          border-color: transparent;
          padding: 8px 16px;
          font-size: 13px;
        }
        button.primary:hover { filter: brightness(1.07); }
        button.danger {
          color: #dc2626;
          border-color: rgba(220, 38, 38, 0.25);
          background: rgba(220, 38, 38, 0.08);
          padding: 8px 14px;
          font-size: 13px;
        }
        button.danger:hover { background: rgba(220, 38, 38, 0.14); }
        button.ghost {
          padding: 4px 10px;
          font-size: 11px;
          font-weight: 600;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          color: #475569;
        }
        button.ghost:hover { background: #f1f5f9; }

        .sched-list { display: flex; flex-direction: column; gap: 10px; }
        .sched-card {
          background: #ffffff;
          border-radius: 20px;
          border: 1px solid rgba(0, 0, 0, 0.06);
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
          padding: 12px 14px;
          display: flex;
          align-items: center;
          gap: 10px;
          cursor: pointer;
          transition: transform 0.12s ease;
        }
        .sched-card:hover { transform: translateY(-1px); }
        .sched-card.active { border: 1px solid rgba(29, 78, 216, 0.4); background: #f8fbff; }
        .sched-info { min-width: 0; flex: 1; }
        .sched-title { font-size: 13px; font-weight: 700; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sched-meta { margin-top: 4px; display: flex; align-items: center; gap: 6px; font-size: 10px; color: #64748b; font-weight: 600; }
        .status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 600; }
        .status-dot { width: 5px; height: 5px; border-radius: 50%; display: inline-block; }

        /* Toggle */
        .switch-toggle { position: relative; display: inline-block; width: 34px; height: 19px; flex-shrink: 0; }
        .switch-toggle input { opacity: 0; width: 0; height: 0; }
        .slider { position: absolute; inset: 0; background: #cbd5e1; border-radius: 999px; transition: 0.2s; cursor: pointer; }
        .slider::before { content: ""; position: absolute; height: 13px; width: 13px; left: 3px; bottom: 3px; background: #ffffff; border-radius: 50%; transition: 0.2s; }
        .switch-toggle input:checked + .slider { background: #16a34a; }
        .switch-toggle input:checked + .slider::before { transform: translateX(15px); }

        /* Main */
        .main { padding: 20px 22px; overflow: auto; display: flex; flex-direction: column; gap: 16px; }
        .card {
          background: #ffffff;
          border-radius: 22px;
          border: 1px solid rgba(0, 0, 0, 0.06);
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
          width: 100%;
        }
        .card-header {
          height: 84px;
          padding: 0 18px;
          border-radius: 22px 22px 0 0;
          display: flex;
          align-items: center;
          gap: 14px;
          position: relative;
          overflow: hidden;
        }
        .icon-wrap { position: relative; flex-shrink: 0; }
        .icon-circle { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
        .icon-mini-badge {
          position: absolute; right: -3px; bottom: -3px; width: 18px; height: 18px; border-radius: 6px;
          background: #ffffff; box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
          display: flex; align-items: center; justify-content: center; color: #1e293b;
        }
        .header-center { display: flex; flex-direction: column; gap: 4px; min-width: 0; z-index: 1; }
        .header-title { font-size: 16px; font-weight: 700; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .header-badges { display: flex; align-items: center; gap: 8px; }
        .header-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; }
        .header-pill-dot { width: 6px; height: 6px; border-radius: 50%; }
        .header-svg { position: absolute; right: 14px; bottom: 5px; filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.14)); pointer-events: none; }
        .header-actions { margin-left: auto; margin-right: 70px; display: flex; gap: 8px; z-index: 2; }
        .card-body { padding: 16px 18px; }

        .form-row { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; padding-bottom: 14px; border-bottom: 1px solid #f1f5f9; }
        label.field { display: flex; flex-direction: column; gap: 5px; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
        input[type="text"], input[type="search"], select {
          padding: 7px 12px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 13px; background: #f8fafc; color: #0f172a; outline: none;
        }
        input[type="text"]:focus, input[type="search"]:focus, select:focus { border-color: #1d4ed8; background: #ffffff; }

        /* Entities combobox */
        .entities-header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; margin-bottom: 8px; }
        .entities-title { font-size: 13px; font-weight: 700; color: #1e293b; }
        .entities-count { font-size: 11px; font-weight: 600; color: #64748b; background: #f8fafc; border: 1px solid #e2e8f0; padding: 2px 9px; border-radius: 999px; }
        .search-combobox { position: relative; margin-left: auto; width: 300px; max-width: 100%; }
        .search-combobox input[type="search"] { width: 100%; padding: 6px 14px; border-radius: 999px; }
        .search-dropdown {
          display: none; position: absolute; top: calc(100% + 6px); left: 0; right: 0;
          background: #ffffff; border: 1px solid rgba(0, 0, 0, 0.08); border-radius: 14px;
          box-shadow: 0 10px 26px rgba(15, 23, 42, 0.12); max-height: 240px; overflow-y: auto; z-index: 50; padding: 6px;
        }
        .dropdown-item { width: 100%; border: none; background: transparent; border-radius: 10px; padding: 7px 10px; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; text-align: left; cursor: pointer; }
        .dropdown-item:hover { background: #f1f5f9; }
        .dropdown-name { font-size: 13px; font-weight: 600; color: #1e293b; }
        .dropdown-id { font-size: 11px; font-weight: 500; color: #64748b; }
        .dropdown-empty { padding: 12px; text-align: center; font-size: 12px; color: #94a3b8; }
        .selected-entities { display: flex; flex-wrap: wrap; gap: 7px; min-height: 26px; align-items: center; }
        .entity-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 7px 4px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid transparent; }
        .chip-remove { border: none; background: rgba(255, 255, 255, 0.7); color: inherit; width: 17px; height: 17px; padding: 0; border-radius: 50%; font-size: 13px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
        .chip-remove:hover { background: #ffffff; }
        .empty-entities { font-size: 12px; color: #94a3b8; }

        /* Timeline Card */
        .tl-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
          margin-bottom: 12px;
        }
        .brushes { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .brush {
          display: inline-flex; align-items: center; gap: 6px;
          padding: 4px 12px; border-radius: 999px;
          border: 1.5px solid #e2e8f0; background: #f8fafc;
          font-size: 12px; font-weight: 700; color: #334155;
          cursor: pointer; transition: all 0.12s ease;
        }
        .brush.active {
          border-color: #0f172a;
          background: #ffffff;
          color: #0f172a;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08);
        }
        .dot { width: 8px; height: 8px; border-radius: 50%; }
        .quick-actions { margin-left: auto; display: flex; flex-wrap: wrap; gap: 6px; }

        .timeline-wrap { overflow-x: auto; user-select: none; }
        .tl-inner { min-width: 780px; }
        .tl-header {
          display: grid;
          grid-template-columns: 74px 1fr;
          align-items: center;
          margin-bottom: 6px;
          padding-right: 2px;
        }
        .tl-hours {
          display: grid;
          grid-template-columns: repeat(24, 1fr);
          font-size: 10px;
          font-weight: 600;
          color: #94a3b8;
        }
        .tl-hour { padding-left: 2px; }
        .tl-hour.major { color: #64748b; font-weight: 700; }

        .tl-row {
          display: grid;
          grid-template-columns: 74px 1fr;
          align-items: center;
          gap: 6px;
          padding: 3px 0;
        }
        .tl-row.is-today .day-pill {
          background: #1d4ed8;
          color: #ffffff;
        }
        .day-cell {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 2px;
        }
        .day-pill {
          font-size: 11px;
          font-weight: 700;
          color: #475569;
          background: #f1f5f9;
          padding: 2px 8px;
          border-radius: 999px;
          min-width: 42px;
          text-align: center;
        }
        .copy-next {
          border: none;
          background: transparent;
          color: #94a3b8;
          padding: 0 4px;
          font-size: 11px;
          border-radius: 6px;
          height: 20px;
        }
        .copy-next:hover { background: #f1f5f9; color: #0f172a; }
        .copy-spacer { width: 18px; display: inline-block; }

        .track {
          position: relative;
          height: 22px;
          border-radius: 999px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          overflow: hidden;
        }
        .track-gridlines {
          position: absolute;
          inset: 0;
          display: grid;
          grid-template-columns: repeat(24, 1fr);
          pointer-events: none;
        }
        .gl {
          border-left: 1px solid rgba(15, 23, 42, 0.04);
        }
        .gl.major {
          border-left: 1px solid rgba(15, 23, 42, 0.1);
        }
        .gl:first-child { border-left: none; }

        .track-pills {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .seg-pill {
          position: absolute;
          top: 2px;
          bottom: 2px;
          border-radius: 999px;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          border: 1px solid transparent;
          transition: left 0.06s ease, width 0.06s ease;
        }
        .seg-pill.is-off {
          border-color: rgba(148, 163, 184, 0.18);
        }
        .seg-lbl {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.01em;
          white-space: nowrap;
          padding: 0 6px;
          text-overflow: ellipsis;
          overflow: hidden;
        }
        .now-line {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 2px;
          background: #0f172a;
          pointer-events: none;
          z-index: 3;
          opacity: 0.8;
        }
        .track-hits {
          position: absolute;
          inset: 0;
          display: grid;
          grid-template-columns: repeat(48, 1fr);
          z-index: 4;
        }
        .hit-slot {
          height: 100%;
          cursor: crosshair;
        }
        .hit-slot:hover {
          background: rgba(15, 23, 42, 0.08);
        }

        .hint {
          margin-top: 10px;
          font-size: 11px;
          color: #94a3b8;
          display: flex;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
        }
        .empty-state { padding: 54px 20px; text-align: center; color: #64748b; }
      </style>

      <div class="layout">
        <aside class="sidebar">
          <div class="sidebar-header">
            <div class="sidebar-header-top">
              <div class="icon-circle-sm">
                <ha-icon icon="mdi:calendar-clock" style="--mdc-icon-size:16px;"></ha-icon>
              </div>
              <div>
                <h2>Plannings</h2>
                <div class="sub">Récurrence hebdo · 30 min</div>
              </div>
            </div>
            <div class="btn-row">
              <button id="new-schedule" class="primary" style="width:100%;">+ Créer</button>
            </div>
          </div>

          <div class="sched-list">
            ${
              this._schedules.length === 0
                ? `<div style="font-size:12px; color:#94a3b8; padding:6px 10px;">Aucun planning configuré.</div>`
                : this._schedules
                    .map((item) => {
                      const t = DOMAIN_THEMES[item.domain] || DOMAIN_THEMES.climate;
                      return `
                      <div class="sched-card ${s && s.id === item.id ? "active" : ""}" data-id="${this._escape(item.id)}">
                        <div class="icon-circle-sm" style="background:${t.accentBg}; border-color:${t.accentBorder}; color:${t.accent};">
                          <ha-icon icon="${t.icon}" style="--mdc-icon-size:16px;"></ha-icon>
                        </div>
                        <div class="sched-info">
                          <div class="sched-title">${this._escape(item.name)}</div>
                          <div class="sched-meta">
                            <span class="status-pill" style="background:${item.enabled ? "rgba(22, 163, 74, 0.12)" : "#f1f5f9"}; color:${item.enabled ? "#15803d" : "#64748b"};">
                              <span class="status-dot" style="background:${item.enabled ? "#16a34a" : "#94a3b8"};"></span>
                              ${item.enabled ? "Actif" : "En pause"}
                            </span>
                            <span>${item.entities.length} entité${item.entities.length > 1 ? "s" : ""}</span>
                          </div>
                        </div>
                        <label class="switch-toggle" title="${item.enabled ? "Actif" : "En pause"}">
                          <input type="checkbox" class="toggle-cb" data-id="${this._escape(item.id)}" ${item.enabled ? "checked" : ""} />
                          <span class="slider"></span>
                        </label>
                      </div>`;
                    })
                    .join("")
            }
          </div>
        </aside>

        <main class="main">
          ${
            !s
              ? `<div class="card empty-state">
                  <h3 style="margin:0 0 8px; color:#1e293b;">Sélectionne ou crée un planning</h3>
                  <p style="margin:0; font-size:13px;">Clique sur <strong>+ Créer</strong> dans la colonne de gauche.</p>
                </div>`
              : `
            <section class="card">
              <div class="card-header" style="background:linear-gradient(135deg, ${theme.grad1} 0%, ${theme.grad2} 100%); border-bottom:1px solid ${theme.border};">
                <div class="icon-wrap">
                  <div class="icon-circle" style="background:${theme.accentBg}; border:1px solid ${theme.accentBorder}; color:${theme.accent};">
                    <ha-icon icon="${theme.icon}" style="--mdc-icon-size:21px;"></ha-icon>
                  </div>
                  <div class="icon-mini-badge">
                    <ha-icon icon="mdi:clock-outline" style="--mdc-icon-size:11px;"></ha-icon>
                  </div>
                </div>
                <div class="header-center">
                  <div class="header-title">${this._escape(s.name)}</div>
                  <div class="header-badges">
                    <span class="header-pill" style="background:${s.enabled ? "rgba(22, 163, 74, 0.12)" : "rgba(100, 116, 139, 0.14)"}; color:${s.enabled ? "#15803d" : "#475569"};">
                      <span class="header-pill-dot" style="background:${s.enabled ? "#16a34a" : "#64748b"};"></span>
                      ${s.enabled ? "Actif" : "En pause"}
                    </span>
                    <span class="header-pill" style="background:${theme.accentBg}; color:${theme.accent};">
                      <span class="header-pill-dot" style="background:${nowPreset.color};"></span>
                      Maintenant : ${this._escape(nowPreset.label)}
                    </span>
                  </div>
                </div>
                <div class="header-actions">
                  ${s.id ? `<button class="danger" id="btn-delete">Supprimer</button>` : ""}
                  <button class="primary" id="btn-save" style="background:${theme.accent};">${this._saveFeedback || "Enregistrer & Appliquer"}</button>
                </div>
                <div class="header-svg">${theme.svg}</div>
              </div>

              <div class="card-body">
                <div class="form-row">
                  <label class="field" style="flex:1; min-width:220px;">
                    Nom du planning
                    <input type="text" id="sched-name" value="${this._escape(s.name)}" placeholder="Ex : Chauffage salon" />
                  </label>
                  <label class="field">
                    Domaine
                    <select id="sched-domain">
                      <option value="switch" ${s.domain === "switch" ? "selected" : ""}>Switch</option>
                      <option value="climate" ${s.domain === "climate" ? "selected" : ""}>Climate</option>
                      <option value="fan" ${s.domain === "fan" ? "selected" : ""}>Fan</option>
                    </select>
                  </label>
                </div>

                <div class="entities-header">
                  <span class="entities-title">Entités cibles</span>
                  <span class="entities-count" id="entities-count"></span>
                  <div class="search-combobox">
                    <input type="search" id="entity-search" value="${this._escape(this._entitySearch)}" placeholder="+ Rechercher et ajouter une entité…" autocomplete="off" />
                    <div class="search-dropdown" id="search-dropdown"></div>
                  </div>
                </div>
                <div class="selected-entities" id="selected-entities"></div>
              </div>
            </section>

            <section class="card">
              <div class="card-body">
                <div class="tl-toolbar">
                  <div class="brushes">
                    <span style="font-size:12px; font-weight:700; color:#64748b;">Pinceau :</span>
                    ${Object.entries(presets)
                      .map(
                        ([key, p]) => `
                      <div class="brush ${this._activeBrush === key ? "active" : ""}" data-brush="${this._escape(key)}">
                        <span class="dot" style="background:${key === "off" ? "#94a3b8" : p.color};"></span>
                        ${this._escape(p.label)}
                      </div>`
                      )
                      .join("")}
                  </div>
                  <div class="quick-actions">
                    <button class="ghost" id="btn-copy-mon">Lun → Mar–Ven</button>
                    <button class="ghost" id="btn-copy-sat">Sam → Dim</button>
                    <button class="ghost" id="btn-copy-all">Lun → Semaine</button>
                    <button class="ghost" id="btn-clear">Tout à off</button>
                  </div>
                </div>

                <div class="timeline-wrap">
                  <div class="tl-inner">
                    <div class="tl-header">
                      <div></div>
                      <div class="tl-hours">
                        ${Array.from(
                          { length: 24 },
                          (_, h) => `<div class="tl-hour ${h % 6 === 0 ? "major" : ""}">${h % 2 === 0 ? String(h).padStart(2, "0") + "h" : ""}</div>`
                        ).join("")}
                      </div>
                    </div>
                    <div id="tl-body">${this._buildTimelineRowsHTML()}</div>
                  </div>
                </div>

                <div class="hint">
                  <span>Clique-glisse sur une journée pour peindre une plage continue.</span>
                  <span>Repère vertical : ${DAYS[nowDay]} ${this._slotToTime(nowSlot)}</span>
                </div>
              </div>
            </section>
          `
          }
        </main>
      </div>
    `;

    this._renderSelectedEntities();
    this._renderSearchResults();
    this._bindEvents();
  }

  _bindEvents() {
    const root = this.shadowRoot;
    root.getElementById("new-schedule")?.addEventListener("click", () => this._newSchedule("switch"));

    root.querySelectorAll(".sched-card").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest(".switch-toggle")) return;
        const found = this._schedules.find((x) => x.id === el.dataset.id);
        if (found) {
          this._selected = structuredClone(found);
          this._entitySearch = "";
          this._dropdownOpen = false;
          const keys = Object.keys(this._presets[this._selected.domain] || {});
          this._activeBrush = keys[1] || keys[0] || "off";
          this._render();
        }
      });
    });

    root.querySelectorAll(".toggle-cb").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        e.stopPropagation();
        const found = this._schedules.find((x) => x.id === cb.dataset.id);
        if (found) this._toggle(found);
      });
    });

    if (!this._selected) return;

    root.getElementById("sched-name")?.addEventListener("input", (e) => {
      this._selected.name = e.target.value;
    });
    root.getElementById("sched-domain")?.addEventListener("change", (e) => {
      this._selected.domain = e.target.value;
      this._selected.entities = [];
      this._entitySearch = "";
      this._dropdownOpen = false;
      for (let d = 0; d < 7; d++) this._selected.days[String(d)] = Array(48).fill("off");
      const keys = Object.keys(this._presets[this._selected.domain] || {});
      this._activeBrush = keys[1] || keys[0] || "off";
      this._render();
    });

    const searchInput = root.getElementById("entity-search");
    searchInput?.addEventListener("focus", () => {
      this._dropdownOpen = true;
      this._renderSearchResults();
    });
    searchInput?.addEventListener("input", (e) => {
      this._entitySearch = e.target.value;
      this._dropdownOpen = true;
      this._renderSearchResults();
    });
    searchInput?.addEventListener("blur", () => {
      setTimeout(() => {
        this._dropdownOpen = false;
        this._renderSearchResults();
      }, 150);
    });

    root.getElementById("btn-save")?.addEventListener("click", () => this._save());
    root.getElementById("btn-delete")?.addEventListener("click", () => this._delete());
    root.getElementById("btn-copy-mon")?.addEventListener("click", () => this._copyMonToWeek());
    root.getElementById("btn-copy-sat")?.addEventListener("click", () => this._copySatToSun());
    root.getElementById("btn-copy-all")?.addEventListener("click", () => this._copyMonToAll());
    root.getElementById("btn-clear")?.addEventListener("click", () => this._clearAll());

    root.querySelectorAll(".brush").forEach((b) => {
      b.addEventListener("click", () => {
        this._activeBrush = b.dataset.brush;
        root.querySelectorAll(".brush").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
      });
    });

    this._bindTimelineEvents();
  }
}

customElements.define("timeline-scheduler-panel", TimelineSchedulerPanel);
