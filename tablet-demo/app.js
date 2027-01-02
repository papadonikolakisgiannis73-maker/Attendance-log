(() => {
  // Stable data keys — never rename/bump these on SW/cache updates (r4-vN etc.).
  // Cache version bumps must only refresh the app shell, never wipe attendance.
  const STORAGE_KEY = "parousiologio-offline-demo-v2";
  const LEGACY_KEY = "parousiologio-offline-demo-v1";
  const ROSTER_KEY = "parousiologio-offline-roster-v1";
  const IDB_NAME = "parousiologio-offline-db";
  const IDB_STORE = "kv";
  const IDB_BACKUP_KEY = "full-backup-v1";
  // High-water backup: only grows. Used for admin restore / last-resort boot
  // when both localStorage and full-backup-v1 are empty — never auto-clobber.
  const IDB_SAFE_BACKUP_KEY = "full-backup-safe-v1";
  const DEFAULT_PIN = "3111";
  // Blocks save/mirror until load() finishes so empty boot state cannot wipe storage.
  let storageReady = false;
  const FREE_MANUAL_EDITS = 2;
  const DAYRATE_DEPTS = new Set(["DJ", "ΥΠΕΥΘΥΝΟΙ"]);

  const POSTS = [
    { id: "servitores", title: "Σερβιτόροι", slots: 16, depts: ["SERVICE"] },
    { id: "paso", title: "Πάσο", slots: 4, depts: ["SERVICE"] },
    { id: "voithei", title: "Βοηθοί", slots: 6, depts: ["SERVICE"] },
    { id: "boufes", title: "Μπουφές", slots: 3, depts: ["ΜΠΟΥΦΕ-ΜΠΑΡ"] },
    { id: "ypodochi", title: "Υποδοχή", slots: 6, depts: ["ΥΠΟΔΟΧΗ"] },
    { id: "dj", title: "DJ", slots: 2, depts: ["DJ"] },
    { id: "bar", title: "Bar", slots: 4, depts: ["ΜΠΟΥΦΕ-ΜΠΑΡ"] },
    { id: "fota", title: "Φώτα", slots: 2, depts: ["ΥΠΟΔΟΧΗ", "ΜΠΟΥΦΕ-ΜΠΑΡ", "ΑΛΛΟ"] },
    { id: "check", title: "Check", slots: 2, depts: ["ΥΠΟΔΟΧΗ"] },
    { id: "ypeyth", title: "Υπεύθ. βάρδιας", slots: 4, depts: ["ΥΠΕΥΘΥΝΟΙ"] },
  ];

  const DEPTS = [
    "SERVICE",
    "ΜΠΟΥΦΕ-ΜΠΑΡ",
    "ΥΠΟΔΟΧΗ",
    "DJ",
    "ΥΠΕΥΘΥΝΟΙ",
    "ΚΟΥΖΙΝΑ",
    "ΑΛΛΟ",
  ];

  const DAYS_EL = [
    "Κυριακή",
    "Δευτέρα",
    "Τρίτη",
    "Τετάρτη",
    "Πέμπτη",
    "Παρασκευή",
    "Σάββατο",
  ];

  const MONTHS_EL = [
    "Ιανουαρίου",
    "Φεβρουαρίου",
    "Μαρτίου",
    "Απριλίου",
    "Μαΐου",
    "Ιουνίου",
    "Ιουλίου",
    "Αυγούστου",
    "Σεπτεμβρίου",
    "Οκτωβρίου",
    "Νοεμβρίου",
    "Δεκεμβρίου",
  ];

  const TIME_STEP = 5;
  const TIME_OPTIONS = buildTimeOptions();
  // Must be declared before state init — todayKey() reads this (TDZ if below).
  // Business day rolls at 05:00 local (shop tablets, Europe/Athens).
  const DAY_ROLLOVER_HOUR = 5;

  const state = {
    view: "home",
    dateKey: todayKey(),
    slots: {},
    days: {},
    lateEntry: false,
    // In-memory only: clocking out a previous business day's open arrival
    // after the 05:00 roll. Never persisted as lateEntry.
    overnightClose: false,
    customEmployees: [],
    // Seed renames keyed by stable employee id (never wipe on boot).
    overrides: {},
    deactivatedIds: [],
    pin: DEFAULT_PIN,
    pickSlot: null,
    pickPost: null,
    pickMode: "new",
    activeSlot: null,
    timeField: null,
    intervalFocus: null,
    pinAction: null,
    deferredInstall: null,
  };

  const els = {
    screens: {
      home: document.getElementById("screen-home"),
      day: document.getElementById("screen-day"),
      person: document.getElementById("screen-person"),
      names: document.getElementById("screen-names"),
      month: document.getElementById("screen-month"),
    },
    homeDate: document.getElementById("home-date"),
    homeTime: document.getElementById("home-time"),
    btnToday: document.getElementById("btn-today"),
    btnContinue: document.getElementById("btn-continue"),
    btnOtherDay: document.getElementById("btn-other-day"),
    btnMonth: document.getElementById("btn-month"),
    btnNames: document.getElementById("btn-names"),
    btnInstall: document.getElementById("btn-install"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    dayDate: document.getElementById("day-date"),
    dayClock: document.getElementById("day-clock"),
    lateBanner: document.getElementById("late-banner"),
    overnightBanner: document.getElementById("overnight-banner"),
    overnightBoard: document.getElementById("overnight-board"),
    personOvernightBanner: document.getElementById("person-overnight-banner"),
    board: document.getElementById("board"),
    btnBackHome: document.getElementById("btn-back-home"),
    btnBackHome2: document.getElementById("btn-back-home-2"),
    btnPrint: document.getElementById("btn-print"),
    btnExport: document.getElementById("btn-export"),
    btnEmail: document.getElementById("btn-email"),
    btnClearDay: document.getElementById("btn-clear-day"),
    datePicker: document.getElementById("date-picker"),
    otherDate: document.getElementById("other-date"),
    btnCloseDate: document.getElementById("btn-close-date"),
    btnOpenDate: document.getElementById("btn-open-date"),
    pinOverlay: document.getElementById("pin-overlay"),
    pinTitle: document.getElementById("pin-title"),
    pinReason: document.getElementById("pin-reason"),
    pinInput: document.getElementById("pin-input"),
    btnClosePin: document.getElementById("btn-close-pin"),
    btnPinOk: document.getElementById("btn-pin-ok"),
    picker: document.getElementById("picker"),
    pickerTitle: document.getElementById("picker-title"),
    pickerSub: document.getElementById("picker-sub"),
    pickerSearch: document.getElementById("picker-search"),
    nameList: document.getElementById("name-list"),
    btnClosePicker: document.getElementById("btn-close-picker"),
    timePicker: document.getElementById("time-picker"),
    timePickerTitle: document.getElementById("time-picker-title"),
    timePickerSub: document.getElementById("time-picker-sub"),
    timeList: document.getElementById("time-list"),
    btnCloseTime: document.getElementById("btn-close-time"),
    btnClearTime: document.getElementById("btn-clear-time"),
    personPost: document.getElementById("person-post"),
    personName: document.getElementById("person-name"),
    personDept: document.getElementById("person-dept"),
    personArrive: document.getElementById("person-arrive"),
    personLeave: document.getElementById("person-leave"),
    personHours: document.getElementById("person-hours"),
    hoursLabel: document.getElementById("hours-label"),
    personNotes: document.getElementById("person-notes"),
    pinHint: document.getElementById("pin-hint"),
    dayratePanel: document.getElementById("dayrate-panel"),
    dayrateStatus: document.getElementById("dayrate-status"),
    btnDayrate: document.getElementById("btn-dayrate"),
    intervalsPanel: document.getElementById("intervals-panel"),
    intervalsList: document.getElementById("intervals-list"),
    btnNewShift: document.getElementById("btn-new-shift"),
    clockBlock: document.getElementById("clock-block"),
    clockBlockLeave: document.getElementById("clock-block-leave"),
    btnArrive: document.getElementById("btn-arrive"),
    btnLeave: document.getElementById("btn-leave"),
    btnEditArrive: document.getElementById("btn-edit-arrive"),
    btnEditLeave: document.getElementById("btn-edit-leave"),
    btnChangeName: document.getElementById("btn-change-name"),
    btnBackDay: document.getElementById("btn-back-day"),
    btnRemove: document.getElementById("btn-remove"),
    btnBackNames: document.getElementById("btn-back-names"),
    adminPinCurrent: document.getElementById("admin-pin-current"),
    adminPinNew: document.getElementById("admin-pin-new"),
    btnChangePin: document.getElementById("btn-change-pin"),
    btnBackupRaw: document.getElementById("btn-backup-raw"),
    btnRestoreIdb: document.getElementById("btn-restore-idb"),
    backupFileInput: document.getElementById("backup-file-input"),
    newName: document.getElementById("new-name"),
    newShort: document.getElementById("new-short"),
    newDept: document.getElementById("new-dept"),
    newDayrate: document.getElementById("new-dayrate"),
    btnAddName: document.getElementById("btn-add-name"),
    adminSearch: document.getElementById("admin-search"),
    adminList: document.getElementById("admin-list"),
    btnBackMonth: document.getElementById("btn-back-month"),
    monthPicker: document.getElementById("month-picker"),
    monthBody: document.getElementById("month-body"),
    btnMonthEmail: document.getElementById("btn-month-email"),
    btnMonthEmail2: document.getElementById("btn-month-email-2"),
    btnMonthPdf: document.getElementById("btn-month-pdf"),
    btnMonthExcel: document.getElementById("btn-month-excel"),
    btnMonthJson: document.getElementById("btn-month-json"),
    toast: document.getElementById("toast"),
    printRoot: document.getElementById("print-root"),
  };

  function buildTimeOptions() {
    const out = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += TIME_STEP) {
        out.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
      }
    }
    return out;
  }

  function dateKeyFromDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // Before 05:00 still counts as the previous calendar date.
  // Year wrap is handled by Date (1 Jan 04:00 → 31 Dec previous year).
  function todayKey(d = new Date()) {
    const shifted = new Date(d.getTime());
    if (shifted.getHours() < DAY_ROLLOVER_HOUR) {
      shifted.setDate(shifted.getDate() - 1);
    }
    return dateKeyFromDate(shifted);
  }

  function previousBusinessKey(fromKey) {
    const d = parseKey(fromKey || todayKey());
    d.setDate(d.getDate() - 1);
    return dateKeyFromDate(d);
  }

  function isDatePickerOpen() {
    return !!(els.datePicker && els.datePicker.classList.contains("open"));
  }

  /** Persist stale day and switch to business-today. Skips intentional lateEntry and open date picker. */
  function rollToBusinessToday() {
    const today = todayKey();
    if (!state.dateKey || state.dateKey === today) return false;
    if (isDatePickerOpen()) return false;
    // Admin late-entry for another date stays until they leave / start today.
    if (state.lateEntry) return false;
    // Overnight ΑΠΟΧΩΡΗΣΗ writes to the previous business day — do not roll away.
    if (state.overnightClose) return false;

    persistCurrentDayIntoHistory();
    if (!state.days[today]) state.days[today] = emptyDay();
    loadDayIntoState(today);
    state.lateEntry = false;
    state.activeSlot = null;
    save();
    return true;
  }

  /** Auto-correct after 05:00 boundary (clock / focus / visibility / stamp). */
  function ensureBusinessDay() {
    if (!rollToBusinessToday()) return false;
    if (state.view === "day" || state.view === "person") {
      els.dayDate.textContent = formatLongDate(state.dateKey);
      els.lateBanner.hidden = !state.lateEntry;
      renderOvernightBoard();
      renderBoard();
      setView("day");
    }
    updateContinueVisibility();
    showToast("Η ημέρα άλλαξε σε σήμερα");
    return true;
  }

  function parseKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatLongDate(key) {
    const d = parseKey(key);
    return `${DAYS_EL[d.getDay()]}, ${d.getDate()} ${MONTHS_EL[d.getMonth()]} ${d.getFullYear()}`;
  }

  function slotHasOpenArrival(slot) {
    if (!slot || !slot.empId || slot.dayRate) return false;
    return ensureIntervals(slot).some((iv) => iv && iv.arrival && !iv.departure);
  }

  function openIntervalIndex(slot) {
    const ivs = ensureIntervals(slot);
    for (let i = ivs.length - 1; i >= 0; i--) {
      if (ivs[i] && ivs[i].arrival && !ivs[i].departure) return i;
    }
    return -1;
  }

  function previousDayRecord() {
    const key = previousBusinessKey(todayKey());
    const day = state.days[key];
    if (day) migrateDaySlots(day);
    return { key, slots: (day && day.slots) || {} };
  }

  function listOvernightOpenEntries() {
    if (state.lateEntry || state.overnightClose) return [];
    if (state.dateKey !== todayKey()) return [];
    const { key, slots } = previousDayRecord();
    return Object.entries(slots)
      .filter(([, slot]) => slotHasOpenArrival(slot))
      .map(([slotKey, slot]) => ({ dateKey: key, slotKey, slot }));
  }

  function employeeHasOpenOvernight(empId) {
    if (!empId) return false;
    return listOvernightOpenEntries().some(
      (row) => row.slot && row.slot.empId === empId
    );
  }

  function exitOvernightCloseToToday() {
    if (!state.overnightClose) return false;
    persistCurrentDayIntoHistory();
    state.overnightClose = false;
    const today = todayKey();
    if (!state.days[today]) state.days[today] = emptyDay();
    loadDayIntoState(today);
    state.lateEntry = false;
    state.activeSlot = null;
    save();
    return true;
  }

  function openOvernightPerson(slotKey) {
    const { key, slots } = previousDayRecord();
    const slot = slots[slotKey];
    if (!slot || !slot.empId) {
      showToast("Δεν βρέθηκε ανοιχτή βάρδια");
      return;
    }
    persistCurrentDayIntoHistory();
    if (!state.days[key]) state.days[key] = emptyDay();
    loadDayIntoState(key);
    state.overnightClose = true;
    state.lateEntry = false;
    save();
    const idx = openIntervalIndex(state.slots[slotKey]);
    if (idx >= 0) state.intervalFocus = idx;
    openPerson(slotKey);
  }

  function renderOvernightBoard() {
    if (!els.overnightBoard) return;
    els.overnightBoard.innerHTML = "";
    const rows = listOvernightOpenEntries();
    const show = rows.length > 0;
    els.overnightBoard.hidden = !show;
    if (els.overnightBanner) {
      els.overnightBanner.hidden = !show;
      if (show) {
        els.overnightBanner.textContent =
          "Ανοιχτές βάρδιες προηγούμενης ημέρας — πάτα για ΑΠΟΧΩΡΗΣΗ. Η αποχώρηση μένει στην ημέρα που ξεκίνησε η βάρδια.";
      }
    }
    if (!show) return;
    const section = document.createElement("section");
    section.className = "post overnight-open";
    const prevLabel = formatDayMonth(rows[0].dateKey);
    section.innerHTML = `<h2 class="post-title">Ανοιχτές βάρδιες ${escapeHtml(prevLabel)} — ΑΠΟΧΩΡΗΣΗ</h2>`;
    const slotsEl = document.createElement("div");
    slotsEl.className = "slots";
    rows.forEach(({ slotKey, slot }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slot filled overnight-slot";
      const post = postForSlot(slotKey);
      const times = formatIntervalsCompact(slot);
      const postBit = post ? `${post.title} · ` : "";
      btn.innerHTML = `
        <span class="slot-main">
          <span class="slot-name">${escapeHtml(slot.short)}</span>
          <span class="slot-times">${escapeHtml(postBit + times)}</span>
        </span>
        <span class="slot-hours">ΑΠΟΧΩΡΗΣΗ</span>
      `;
      btn.addEventListener("click", () => openOvernightPerson(slotKey));
      slotsEl.appendChild(btn);
    });
    section.appendChild(slotsEl);
    els.overnightBoard.appendChild(section);
  }

  function formatClock(d = new Date()) {
    return d.toLocaleTimeString("el-GR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }

  function nowStamp() {
    return formatClock(new Date());
  }

  function nearestStep(t) {
    if (!t) return null;
    const mins = parseHHMM(t);
    if (mins == null) return null;
    const rounded = Math.round(mins / TIME_STEP) * TIME_STEP;
    const norm = ((rounded % (24 * 60)) + 24 * 60) % (24 * 60);
    const h = Math.floor(norm / 60);
    const m = norm % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function parseHHMM(t) {
    if (!t) return null;
    const parts = String(t).split(":");
    if (parts.length < 2) return null;
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function calcHours(arrival, departure) {
    const a = parseHHMM(arrival);
    const b = parseHHMM(departure);
    if (a == null || b == null) return null;
    let diff = b - a;
    if (diff < 0) diff += 24 * 60;
    return Math.round((diff / 60) * 100) / 100;
  }

  function formatHours(h) {
    if (h == null) return "—";
    const whole = Math.floor(h);
    const mins = Math.round((h - whole) * 60);
    if (mins === 0) return `${whole} ώρ.`;
    return `${whole}:${String(mins).padStart(2, "0")}`;
  }

  function emptyInterval() {
    return { arrival: null, departure: null };
  }

  function intervalHasAny(iv) {
    return !!(iv && (iv.arrival || iv.departure));
  }

  function intervalComplete(iv) {
    return !!(iv && iv.arrival && iv.departure);
  }

  /** Migrate legacy arrival/departure → intervals[0]; keep dual-read. */
  function ensureIntervals(slot) {
    if (!slot) return [];
    if (!Array.isArray(slot.intervals) || slot.intervals.length === 0) {
      if (slot.arrival || slot.departure) {
        slot.intervals = [
          {
            arrival: slot.arrival || null,
            departure: slot.departure || null,
          },
        ];
      } else {
        slot.intervals = [emptyInterval()];
      }
    } else {
      slot.intervals = slot.intervals.map((iv) => ({
        arrival: (iv && iv.arrival) || null,
        departure: (iv && iv.departure) || null,
      }));
      if (!slot.intervals.length) slot.intervals = [emptyInterval()];
    }
    return slot.intervals;
  }

  /** Dual-write: top-level arrival/departure mirror intervals[0] for old readers. */
  function syncLegacyTimes(slot) {
    if (!slot) return;
    const ivs = ensureIntervals(slot);
    const first = ivs[0] || emptyInterval();
    slot.arrival = first.arrival || null;
    slot.departure = first.departure || null;
  }

  function pruneEmptyTrailingIntervals(slot) {
    const ivs = ensureIntervals(slot);
    while (ivs.length > 1 && !intervalHasAny(ivs[ivs.length - 1])) {
      ivs.pop();
    }
  }

  function calcSlotHours(slot) {
    if (!slot || slot.dayRate) return null;
    const ivs = ensureIntervals(slot);
    let total = 0;
    let any = false;
    ivs.forEach((iv) => {
      const h = calcHours(iv.arrival, iv.departure);
      if (h != null) {
        total += h;
        any = true;
      }
    });
    return any ? Math.round(total * 100) / 100 : null;
  }

  function formatIntervalsCompact(slot) {
    if (!slot) return "χωρίς ώρες ακόμα";
    const ivs = ensureIntervals(slot).filter(intervalHasAny);
    if (!ivs.length) return "χωρίς ώρες ακόμα";
    return ivs
      .map((iv) => `${iv.arrival || "—"} → ${iv.departure || "—"}`)
      .join(" · ");
  }

  function slotIntervalsPayload(slot) {
    return ensureIntervals(slot)
      .filter(intervalHasAny)
      .map((iv) => ({
        arrival: iv.arrival || null,
        departure: iv.departure || null,
        hours: calcHours(iv.arrival, iv.departure),
      }));
  }

  function focusIntervalIndex(slot, preferred) {
    const ivs = ensureIntervals(slot);
    let idx =
      preferred == null || preferred < 0 || preferred >= ivs.length
        ? ivs.length - 1
        : preferred;
    state.intervalFocus = idx;
    return ivs[idx];
  }

  function focusedInterval(slot) {
    return focusIntervalIndex(slot, state.intervalFocus);
  }

  function startNewShift(slot) {
    const ivs = ensureIntervals(slot);
    const last = ivs[ivs.length - 1];
    if (!intervalComplete(last)) {
      if (!intervalHasAny(last)) {
        state.intervalFocus = ivs.length - 1;
        return { ok: true, created: false };
      }
      return { ok: false, reason: "finish" };
    }
    ivs.push(emptyInterval());
    state.intervalFocus = ivs.length - 1;
    syncLegacyTimes(slot);
    return { ok: true, created: true };
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function emptyDay() {
    return { slots: {}, lateEntry: false };
  }

  function persistCurrentDayIntoHistory() {
    if (!state.dateKey) return;
    state.days[state.dateKey] = {
      slots: state.slots,
      lateEntry: !!state.lateEntry,
    };
  }

  function migrateSlotIntervals(slot) {
    if (!slot) return;
    try {
      ensureIntervals(slot);
      syncLegacyTimes(slot);
    } catch (_) {
      /* keep legacy arrival/departure if intervals migrate fails */
    }
  }

  function migrateDaySlots(day) {
    if (!day || !day.slots) return;
    Object.values(day.slots).forEach(migrateSlotIntervals);
  }

  function loadDayIntoState(key) {
    if (!state.days[key]) state.days[key] = emptyDay();
    const day = state.days[key];
    migrateDaySlots(day);
    state.dateKey = key;
    state.slots = day.slots || {};
    day.slots = state.slots;
    state.lateEntry = !!day.lateEntry;
  }

  function attendancePayload() {
    persistCurrentDayIntoHistory();
    Object.values(state.days || {}).forEach(migrateDaySlots);
    return {
      currentDateKey: state.dateKey,
      days: state.days,
    };
  }

  function rosterPayload() {
    return {
      customEmployees: state.customEmployees,
      overrides: state.overrides,
      deactivatedIds: state.deactivatedIds,
      pin: state.pin,
    };
  }

  function rosterRichness(roster) {
    if (!roster || typeof roster !== "object") return 0;
    const custom = Array.isArray(roster.customEmployees)
      ? roster.customEmployees.length
      : 0;
    const deactivated = Array.isArray(roster.deactivatedIds)
      ? roster.deactivatedIds.length
      : 0;
    const overrides =
      roster.overrides && typeof roster.overrides === "object"
        ? Object.keys(roster.overrides).length
        : 0;
    const pinBonus =
      roster.pin && String(roster.pin) !== DEFAULT_PIN ? 1 : 0;
    return custom + deactivated + overrides + pinBonus;
  }

  function pickRicherRoster(a, b) {
    const ra = rosterRichness(a);
    const rb = rosterRichness(b);
    if (rb > ra) return b;
    if (ra > 0) return a;
    return a || b || null;
  }

  function attendanceRichness(att) {
    if (!att || typeof att !== "object" || !att.days) return 0;
    // Stamped slots dominate. Empty day shells (rollover) must NOT count as rich
    // or empty boot payloads would bypass the refuse-wipe guard.
    const stamps = countStampedSlots(att.days);
    if (stamps === 0) return 0;
    const dayCount = Object.keys(att.days).length;
    return stamps * 1000 + dayCount;
  }

  function pickRicherAttendance(a, b) {
    const ra = attendanceRichness(a);
    const rb = attendanceRichness(b);
    if (rb > ra) return b;
    if (ra > 0) return a;
    return a || b || null;
  }

  function backupAttendance(backup) {
    return backup && backup.attendance ? backup.attendance : null;
  }

  function backupRoster(backup) {
    return backup && backup.roster ? backup.roster : null;
  }

  function normalizeOverrides(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    Object.keys(raw).forEach((id) => {
      const row = raw[id];
      if (!row || typeof row !== "object") return;
      const name = row.name != null ? String(row.name).trim() : "";
      const short = row.short != null ? String(row.short).trim() : "";
      if (!name && !short) return;
      out[id] = {
        name: name || short,
        short: short || name.split(/\s+/)[0] || name,
      };
      if (row.dept != null && String(row.dept).trim()) {
        out[id].dept = String(row.dept).trim();
      }
      if (typeof row.dayRate === "boolean") out[id].dayRate = row.dayRate;
    });
    return out;
  }

  function fullBackupPayload() {
    return {
      version: 1,
      store: "STORE 311",
      savedAt: new Date().toISOString(),
      attendance: attendancePayload(),
      roster: rosterPayload(),
    };
  }

  function countStampedSlots(days) {
    if (!days || typeof days !== "object") return 0;
    let n = 0;
    Object.values(days).forEach((day) => {
      Object.values((day && day.slots) || {}).forEach((slot) => {
        if (!slot) return;
        const hasIv =
          Array.isArray(slot.intervals) &&
          slot.intervals.some((iv) => intervalHasAny(iv));
        if (
          slot.empId ||
          slot.arrival ||
          slot.departure ||
          hasIv ||
          slot.dayRate
        ) {
          n += 1;
        }
      });
    });
    return n;
  }

  function safeParseJson(raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function writeLocalAttendance(payload) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function writeLocalRoster(payload) {
    localStorage.setItem(ROSTER_KEY, JSON.stringify(payload));
  }

  /**
   * Never replace a stamped localStorage history with an empty payload
   * (boot race / failed migrate / empty save). Intentional single-day clear
   * that still leaves other days stamped is allowed.
   */
  function refuseEmptyAttendanceOverwrite(nextPayload, existingPayload) {
    const newStamps = countStampedSlots(nextPayload && nextPayload.days);
    const oldStamps = countStampedSlots(existingPayload && existingPayload.days);
    return newStamps === 0 && oldStamps > 0;
  }

  function writeLocalAttendanceGuarded(payload) {
    const existing = readLocalAttendance();
    if (refuseEmptyAttendanceOverwrite(payload, existing)) {
      return { wrote: false, refused: true };
    }
    writeLocalAttendance(payload);
    return { wrote: true, refused: false };
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("no-idb"));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb-open-failed"));
    });
  }

  function idbGet(key) {
    return openIdb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const store = tx.objectStore(IDB_STORE);
          const req = store.get(key);
          req.onsuccess = () => {
            db.close();
            resolve(req.result || null);
          };
          req.onerror = () => {
            db.close();
            reject(req.error);
          };
        })
    );
  }

  function idbSet(key, value) {
    return openIdb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, "readwrite");
          const store = tx.objectStore(IDB_STORE);
          const req = store.put(value, key);
          req.onsuccess = () => {
            db.close();
            resolve();
          };
          req.onerror = () => {
            db.close();
            reject(req.error);
          };
        })
    );
  }

  function combinedRichness(attendance, roster) {
    return attendanceRichness(attendance) + rosterRichness(roster);
  }

  function backupCombinedRichness(backup) {
    if (!backup || typeof backup !== "object") return 0;
    return combinedRichness(backup.attendance, backup.roster);
  }

  /**
   * Mirror in-memory truth to IDB — but NEVER replace a richer backup with an
   * empty/weaker one (boot race / failed migrate must not wipe history).
   * Also advances the monotonic safe high-water copy when richness grows.
   * On refuse-empty, promote existing main → safe if safe is weaker.
   */
  function mirrorBackupToIdb() {
    if (!storageReady) return Promise.resolve(null);
    const payload = fullBackupPayload();
    const newRich = combinedRichness(payload.attendance, payload.roster);
    return openIdb()
      .then(
        (db) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readwrite");
            const store = tx.objectStore(IDB_STORE);
            const readMain = store.get(IDB_BACKUP_KEY);
            readMain.onsuccess = () => {
              const existing = readMain.result || null;
              const oldRich = backupCombinedRichness(existing);
              // Refuse empty clobber of stamped history (boot race / bad migrate).
              const newStamps = countStampedSlots(
                payload.attendance && payload.attendance.days
              );
              const oldStamps = countStampedSlots(
                existing && existing.attendance && existing.attendance.days
              );
              const refuseEmpty = newStamps === 0 && oldStamps > 0;
              if (!refuseEmpty && (newRich > 0 || oldRich === 0)) {
                store.put(payload, IDB_BACKUP_KEY);
              }
              const readSafe = store.get(IDB_SAFE_BACKUP_KEY);
              readSafe.onsuccess = () => {
                const safe = readSafe.result || null;
                const safeRich = backupCombinedRichness(safe);
                if (refuseEmpty) {
                  // Protect richer main into safe high-water; never write empty.
                  if (existing && oldRich > safeRich) {
                    store.put(existing, IDB_SAFE_BACKUP_KEY);
                  }
                  return;
                }
                if (newRich >= safeRich && newRich > 0) {
                  store.put(payload, IDB_SAFE_BACKUP_KEY);
                }
              };
            };
            tx.oncomplete = () => {
              db.close();
              resolve({ ok: true });
            };
            tx.onerror = () => {
              db.close();
              reject(tx.error);
            };
          })
      )
      .catch(() => null);
  }

  function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(() => {});
      }
    } catch (_) {
      /* ignore */
    }
  }

  function save() {
    if (!storageReady) return;
    const payload = attendancePayload();
    try {
      writeLocalAttendanceGuarded(payload);
    } catch (_) {
      showToast("Αποθήκευση localStorage απέτυχε — δοκιμάστε αντίγραφο JSON");
    }
    mirrorBackupToIdb();
    scheduleShopSync();
  }

  function saveRoster() {
    if (!storageReady) return;
    const payload = rosterPayload();
    try {
      writeLocalRoster(payload);
    } catch (_) {
      showToast("Αποθήκευση ονομάτων απέτυχε");
    }
    mirrorBackupToIdb();
    scheduleShopSync();
  }

  function applyAttendanceData(data) {
    if (!data || !data.days || typeof data.days !== "object") return false;
    state.days = data.days;
    const key = data.currentDateKey || todayKey();
    loadDayIntoState(key);
    return true;
  }

  function applyRosterData(data) {
    if (!data || typeof data !== "object") return false;
    const seedIds = new Set((window.EMPLOYEES || []).map((e) => e.id));
    const incoming = Array.isArray(data.customEmployees)
      ? data.customEmployees
      : [];
    // Split legacy "custom" rows that actually rename a seed id into overrides.
    const custom = [];
    const overrides = normalizeOverrides(data.overrides);
    incoming.forEach((row) => {
      if (!row || !row.id) return;
      if (seedIds.has(row.id) && !overrides[row.id]) {
        overrides[row.id] = {
          name: String(row.name || "").trim(),
          short: String(row.short || row.name || "")
            .trim()
            .split(/\s+/)[0],
        };
        if (row.dept) overrides[row.id].dept = row.dept;
        if (typeof row.dayRate === "boolean") {
          overrides[row.id].dayRate = row.dayRate;
        }
        return;
      }
      custom.push(row);
    });
    state.customEmployees = custom;
    state.overrides = overrides;
    state.deactivatedIds = Array.isArray(data.deactivatedIds)
      ? data.deactivatedIds
      : [];
    if (data.pin) state.pin = String(data.pin);
    return true;
  }

  function readLocalAttendance() {
    const data = safeParseJson(localStorage.getItem(STORAGE_KEY));
    if (data && data.days) return data;
    const legacy = safeParseJson(localStorage.getItem(LEGACY_KEY));
    if (legacy && legacy.dateKey && legacy.slots) {
      return {
        currentDateKey: legacy.dateKey,
        days: {
          [legacy.dateKey]: { slots: legacy.slots, lateEntry: false },
        },
      };
    }
    return null;
  }

  function readLocalRoster() {
    const data = safeParseJson(localStorage.getItem(ROSTER_KEY));
    return data && typeof data === "object" ? data : null;
  }

  async function load() {
    requestPersistentStorage();
    let attendance = readLocalAttendance();
    let roster = readLocalRoster();
    let idbBackup = null;
    let idbSafe = null;
    try {
      idbBackup = await idbGet(IDB_BACKUP_KEY);
      idbSafe = await idbGet(IDB_SAFE_BACKUP_KEY);
    } catch (_) {
      idbBackup = null;
      idbSafe = null;
    }

    // Prefer richer of LS vs main IDB. Safe high-water is last resort only
    // (when both are empty) so intentional day clears are not undone on boot.
    const idbAtt = backupAttendance(idbBackup);
    const safeAtt = backupAttendance(idbSafe);
    let chosen = pickRicherAttendance(attendance, idbAtt);
    if (attendanceRichness(chosen) === 0 && attendanceRichness(safeAtt) > 0) {
      chosen = safeAtt;
    }
    attendance = chosen;

    const idbRoster = backupRoster(idbBackup);
    const safeRoster = backupRoster(idbSafe);
    let chosenRoster = pickRicherRoster(roster, idbRoster);
    if (rosterRichness(chosenRoster) === 0 && rosterRichness(safeRoster) > 0) {
      chosenRoster = safeRoster;
    }
    roster = chosenRoster;

    if (attendance) applyAttendanceData(attendance);
    if (roster) applyRosterData(roster);

    // Migrate intervals in place (per-slot try/catch — never clear days on failure).
    try {
      Object.values(state.days || {}).forEach(migrateDaySlots);
    } catch (_) {
      /* keep raw days */
    }

    storageReady = true;

    // Rewrite LS only when recovered truth is at least as rich (never empty over rich).
    try {
      const payload = attendancePayload();
      const existingLs = readLocalAttendance();
      if (
        !refuseEmptyAttendanceOverwrite(payload, existingLs) &&
        attendanceRichness(payload) >= attendanceRichness(existingLs)
      ) {
        writeLocalAttendance(payload);
      }
      const rosterPay = rosterPayload();
      const existingRoster = readLocalRoster();
      if (rosterRichness(rosterPay) >= rosterRichness(existingRoster)) {
        writeLocalRoster(rosterPay);
      }
    } catch (_) {
      /* ignore */
    }

    // Mirror only via guarded path (refuses empty wipe of richer IDB).
    if (
      rosterRichness(rosterPayload()) > 0 ||
      countStampedSlots(attendancePayload().days) > 0
    ) {
      await mirrorBackupToIdb();
    }
    scheduleShopSync();
  }

  async function exportRawBackup() {
    const backup = fullBackupPayload();
    const text = JSON.stringify(backup, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    await deliverBlob({
      blob,
      filename: `parousiologio-backup-${todayKey()}.json`,
      mime: "application/json",
      text,
      startLabel: "Ετοιμασία αντιγράφου…",
      successLabel: "Αντίγραφο JSON αποθηκεύτηκε",
    });
  }

  function applyFullBackupObject(backup) {
    if (!backup || typeof backup !== "object") return { ok: false, stamps: 0 };
    const att = backup.attendance && backup.attendance.days
      ? backup.attendance
      : backup.days
        ? backup
        : null;
    if (!att || !att.days) return { ok: false, stamps: 0 };
    applyAttendanceData(att);
    if (backup.roster) applyRosterData(backup.roster);
    try {
      Object.values(state.days || {}).forEach(migrateDaySlots);
    } catch (_) {
      /* keep */
    }
    const stamps = countStampedSlots(state.days);
    try {
      writeLocalAttendance(attendancePayload());
      writeLocalRoster(rosterPayload());
    } catch (_) {
      /* ignore */
    }
    mirrorBackupToIdb();
    updateContinueVisibility();
    return { ok: stamps > 0 || Object.keys(state.days || {}).length > 0, stamps };
  }

  async function restoreFromIdbBackup() {
    askPin("PIN admin για επαναφορά από αντίγραφο IndexedDB.", async () => {
      try {
        const main = await idbGet(IDB_BACKUP_KEY);
        const safe = await idbGet(IDB_SAFE_BACKUP_KEY);
        const bestAtt = pickRicherAttendance(
          backupAttendance(main),
          backupAttendance(safe)
        );
        const bestRoster = pickRicherRoster(
          backupRoster(main),
          backupRoster(safe)
        );
        if (!bestAtt || attendanceRichness(bestAtt) === 0) {
          showToast("Δεν βρέθηκε αντίγραφο με παρουσίες στο IndexedDB");
          return;
        }
        const result = applyFullBackupObject({
          attendance: bestAtt,
          roster: bestRoster,
        });
        showToast(
          result.ok
            ? `Επαναφορά OK — ${result.stamps} καταχωρήσεις`
            : "Το αντίγραφο ήταν κενό"
        );
        if (state.view === "day" || state.view === "person") {
          showDayScreen();
        }
      } catch (_) {
        showToast("Αποτυχία επαναφοράς από IndexedDB");
      }
    });
  }

  function importBackupFromFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || ""));
        const result = applyFullBackupObject(data);
        showToast(
          result.ok
            ? `Εισαγωγή OK — ${result.stamps} καταχωρήσεις`
            : "Το αρχείο δεν είχε παρουσίες"
        );
        if (result.ok && (state.view === "day" || state.view === "person")) {
          showDayScreen();
        }
      } catch (_) {
        showToast("Άκυρο αρχείο JSON");
      }
    };
    reader.onerror = () => showToast("Αποτυχία ανάγνωσης αρχείου");
    reader.readAsText(file);
  }

  function flushPersist() {
    if (!storageReady) return;
    try {
      persistNotesIfNeeded();
      const payload = attendancePayload();
      writeLocalAttendanceGuarded(payload);
      writeLocalRoster(rosterPayload());
    } catch (_) {
      /* ignore */
    }
    mirrorBackupToIdb();
    scheduleShopSync();
  }

  const BACKUP_NUDGE_DAY_KEY = "parousiologio-backup-nudge-day";

  /** Once per business day after the first stamp — remind admin JSON backup. */
  function maybeNudgeBackupAfterFirstStamp() {
    const day = state.dateKey;
    if (!day) return;
    const dayStamps = countStampedSlots({
      [day]: state.days[day] || { slots: state.slots },
    });
    if (dayStamps < 1) return;
    try {
      if (localStorage.getItem(BACKUP_NUDGE_DAY_KEY) === day) return;
      localStorage.setItem(BACKUP_NUDGE_DAY_KEY, day);
    } catch (_) {
      /* still nudge once in-session */
      if (maybeNudgeBackupAfterFirstStamp._done === day) return;
      maybeNudgeBackupAfterFirstStamp._done = day;
    }
    showToast(
      "Σημαντικό: Ονόματα / PIN → Αντίγραφο δεδομένων (JSON) — φύλαξη εκτός tablet",
      5000
    );
  }

  function nudgeBackupOnAdmin() {
    showToast(
      "Κάντε Αντίγραφο δεδομένων (JSON) και φυλάξτε το — μην διαγράφετε δεδομένα ιστότοπου",
      4500
    );
  }

  function isDayRateEligible(empOrSlot) {
    if (!empOrSlot) return false;
    if (empOrSlot.dayRate === true || empOrSlot.dayRateFlag === true) return true;
    return DAYRATE_DEPTS.has(empOrSlot.dept);
  }

  function allEmployees(includeInactive = false) {
    const byId = new Map();
    (window.EMPLOYEES || []).forEach((e) => {
      const over = state.overrides[e.id] || {};
      const dept = over.dept || e.dept;
      byId.set(e.id, {
        ...e,
        ...over,
        id: e.id,
        dept,
        source: "seed",
        active: !state.deactivatedIds.includes(e.id),
        dayRate:
          typeof over.dayRate === "boolean"
            ? over.dayRate
            : DAYRATE_DEPTS.has(dept),
        renamed: !!(over.name || over.short),
      });
    });
    state.customEmployees.forEach((e) => {
      if (!e || !e.id) return;
      if (byId.has(e.id)) {
        // Same stable id as seed → treat as rename override, do not duplicate.
        const prev = byId.get(e.id);
        byId.set(e.id, {
          ...prev,
          name: e.name || prev.name,
          short: e.short || prev.short,
          dept: e.dept || prev.dept,
          dayRate:
            typeof e.dayRate === "boolean" ? e.dayRate : prev.dayRate,
          renamed: true,
          active:
            e.active === false
              ? false
              : !state.deactivatedIds.includes(e.id),
        });
        return;
      }
      byId.set(e.id, {
        ...e,
        source: "custom",
        active: e.active !== false,
        dayRate: !!e.dayRate || DAYRATE_DEPTS.has(e.dept),
        renamed: false,
      });
    });
    const merged = Array.from(byId.values());
    if (includeInactive) return merged;
    return merged.filter((e) => e.active);
  }

  function showToast(msg, ms = 2500) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => els.toast.classList.remove("show"), ms);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function tryAnchorDownload(url, filename) {
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  /**
   * Android Chrome / installed PWA often ignore <a download> + blob URLs
   * (and immediate revokeObjectURL can cancel the download). Chain:
   * anchor download → Web Share(File) → open tab → clipboard «αντιγράφηκε».
   */
  async function deliverBlob({
    blob,
    filename,
    mime,
    text,
    startLabel,
    successLabel,
  }) {
    showToast(startLabel || "Ετοιμασία αρχείου…", 3000);
    const type = mime || blob.type || "application/octet-stream";
    const url = URL.createObjectURL(blob);
    let keepAliveMs = 4000;

    try {
      tryAnchorDownload(url, filename);
      await sleep(300);

      const file = new File([blob], filename, { type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: filename });
          showToast(successLabel || "Έτοιμο — μοιράστηκε", 3500);
          return "shared";
        } catch (err) {
          if (err && err.name === "AbortError") {
            showToast("Ακυρώθηκε", 2500);
            return "aborted";
          }
        }
      }

      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;
      const android = /Android/i.test(navigator.userAgent || "");

      // Desktop browsers usually honor <a download>; toast success there.
      if (!android && !standalone) {
        showToast(successLabel || "Αποθηκεύτηκε", 3000);
        return "download";
      }

      let win = null;
      try {
        win = window.open(url, "_blank", "noopener,noreferrer");
      } catch (_) {
        win = null;
      }
      if (win) {
        keepAliveMs = 60000;
        showToast("Άνοιξε καρτέλα — Αποθήκευση / Κοινή χρήση", 4500);
        return "tab";
      }

      const payload =
        text != null
          ? text
          : typeof blob.text === "function"
            ? await blob.text()
            : "";
      if (payload && (await copyText(payload))) {
        showToast("αντιγράφηκε — επικολλήστε σε αρχείο", 4500);
        return "clipboard";
      }

      showToast("Αποτυχία εξαγωγής — δοκιμάστε Chrome", 4000);
      return "fail";
    } catch (_) {
      showToast("Αποτυχία εξαγωγής", 4000);
      return "fail";
    } finally {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {
          /* ignore */
        }
      }, keepAliveMs);
    }
  }

  function setView(view) {
    state.view = view;
    Object.entries(els.screens).forEach(([name, el]) => {
      el.classList.toggle("active", name === view);
    });
  }

  function postForSlot(slotKey) {
    return POSTS.find((p) => slotKey.startsWith(`${p.id}-`));
  }

  function usedEmpIds(exceptSlot) {
    const used = new Set();
    Object.entries(state.slots).forEach(([key, slot]) => {
      if (key !== exceptSlot && slot && slot.empId) used.add(slot.empId);
    });
    return used;
  }

  function filteredEmployees(post, query) {
    const used = usedEmpIds(state.pickSlot);
    const q = (query || "").trim().toLocaleLowerCase("el");
    return allEmployees(false)
      .filter((e) => post.depts.includes(e.dept))
      .filter((e) => !used.has(e.id))
      .filter((e) => {
        if (!q) return true;
        return (
          e.short.toLocaleLowerCase("el").includes(q) ||
          e.name.toLocaleLowerCase("el").includes(q)
        );
      })
      .sort((a, b) => a.short.localeCompare(b.short, "el"));
  }

  function askPin(reason, onOk) {
    state.pinAction = onOk;
    els.pinReason.textContent = reason;
    els.pinInput.value = "";
    els.pinOverlay.classList.add("open");
    setTimeout(() => els.pinInput.focus(), 80);
  }

  function closePin() {
    els.pinOverlay.classList.remove("open");
    state.pinAction = null;
    els.pinInput.value = "";
  }

  function submitPin() {
    const entered = (els.pinInput.value || "").trim();
    if (entered !== String(state.pin)) {
      showToast("Λάθος PIN");
      return;
    }
    const action = state.pinAction;
    closePin();
    if (typeof action === "function") action();
  }

  function slotManualEdits(slot) {
    return (slot && slot.manualEdits) || 0;
  }

  function withManualTimeGuard(fn) {
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    if (slotManualEdits(slot) < FREE_MANUAL_EDITS) {
      fn();
      return;
    }
    askPin(
      `Οι ${FREE_MANUAL_EDITS} δωρεάν διορθώσεις ώρας για αυτό το άτομο χρησιμοποιήθηκαν. Βάλτε PIN admin.`,
      fn
    );
  }

  function openPicker(slotKey, post, mode = "new") {
    state.pickSlot = slotKey;
    state.pickPost = post;
    state.pickMode = mode;
    els.pickerTitle.textContent =
      mode === "change" ? "Αλλαγή ονόματος" : "Επιλογή ονόματος";
    els.pickerSub.textContent = post.title;
    els.pickerSearch.value = "";
    renderNameList();
    els.picker.classList.add("open");
    setTimeout(() => els.pickerSearch.focus(), 80);
  }

  function closePicker() {
    els.picker.classList.remove("open");
    state.pickSlot = null;
    state.pickPost = null;
    state.pickMode = "new";
  }

  function renderNameList() {
    const post = state.pickPost;
    if (!post) return;
    const list = filteredEmployees(post, els.pickerSearch.value);
    els.nameList.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "sheet-sub";
      empty.textContent = "Δεν βρέθηκαν ονόματα για αυτό το πόστο.";
      els.nameList.appendChild(empty);
      return;
    }
    list.forEach((emp) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "name-item";
      const tag = emp.dayRate ? " · ημερομίσθιο" : "";
      btn.innerHTML = `<strong>${escapeHtml(emp.short)}</strong><span>${escapeHtml(emp.name)} · ${escapeHtml(emp.dept)}${tag}</span>`;
      btn.addEventListener("click", () => assignEmployee(emp));
      els.nameList.appendChild(btn);
    });
  }

  function assignEmployee(emp) {
    const key = state.pickSlot;
    if (!key) return;
    const existing = state.slots[key];
    if (state.pickMode === "change" && existing) {
      state.slots[key] = {
        ...existing,
        empId: emp.id,
        short: emp.short,
        name: emp.name,
        dept: emp.dept,
        dayRateEligible: isDayRateEligible(emp),
      };
      save();
      closePicker();
      openPerson(key);
      showToast(`Όνομα: ${emp.short}`);
      return;
    }
    if (employeeHasOpenOvernight(emp.id)) {
      showToast(`${emp.short} έχει ανοιχτή βάρδια από χθες — πρώτα ΑΠΟΧΩΡΗΣΗ`);
      return;
    }
    state.slots[key] = {
      empId: emp.id,
      short: emp.short,
      name: emp.name,
      dept: emp.dept,
      arrival: null,
      departure: null,
      intervals: [emptyInterval()],
      notes: "",
      dayRate: false,
      dayRateEligible: isDayRateEligible(emp),
      manualEdits: 0,
    };
    save();
    closePicker();
    openPerson(key);
    showToast(`${emp.short} προστέθηκε`);
  }

  function renderIntervalsList(slot) {
    const ivs = ensureIntervals(slot);
    const showList = ivs.some(intervalHasAny) || ivs.length > 1;
    els.intervalsPanel.hidden = !!slot.dayRate || !showList;
    els.intervalsList.innerHTML = "";
    if (els.intervalsPanel.hidden) return;
    ivs.forEach((iv, idx) => {
      if (!intervalHasAny(iv) && idx !== state.intervalFocus) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "interval-row" + (idx === state.intervalFocus ? " active" : "");
      const h = calcHours(iv.arrival, iv.departure);
      btn.innerHTML = `
        <span class="iv-index">${idx + 1}</span>
        <span class="iv-range">${escapeHtml(iv.arrival || "—")} → ${escapeHtml(iv.departure || "—")}</span>
        <span class="iv-hours">${escapeHtml(h != null ? formatHours(h) : "—")}</span>
      `;
      btn.addEventListener("click", () => {
        state.intervalFocus = idx;
        openPerson(state.activeSlot);
      });
      els.intervalsList.appendChild(btn);
    });
  }

  function openPerson(slotKey) {
    const slot = state.slots[slotKey];
    if (!slot) return;
    const switching = state.activeSlot !== slotKey;
    state.activeSlot = slotKey;
    ensureIntervals(slot);
    syncLegacyTimes(slot);
    // Opening another person (or invalid focus) → current/last βάρδια.
    if (state.overnightClose) {
      const openIdx = openIntervalIndex(slot);
      if (openIdx >= 0) state.intervalFocus = openIdx;
    } else if (
      switching ||
      state.intervalFocus == null ||
      state.intervalFocus < 0 ||
      state.intervalFocus >= slot.intervals.length
    ) {
      state.intervalFocus = slot.intervals.length - 1;
    }
    const focused = focusedInterval(slot);
    const post = postForSlot(slotKey);
    els.personPost.textContent = post ? post.title : "";
    els.personName.textContent = slot.short;
    els.personDept.textContent = slot.name;
    els.personArrive.textContent = focused.arrival || "—";
    els.personLeave.textContent = focused.departure || "—";
    els.personNotes.value = slot.notes || "";
    renderIntervalsList(slot);

    const eligible = slot.dayRateEligible || isDayRateEligible(slot);
    els.dayratePanel.hidden = !eligible;
    els.dayrateStatus.textContent = "ΑΝ ΕΙΣΑΙ ΗΜΕΡΟΜΙΣΘΙΟ";
    const last = slot.intervals[slot.intervals.length - 1];
    const canNewShift =
      !state.overnightClose && !slot.dayRate && intervalComplete(last);
    if (els.btnNewShift) els.btnNewShift.hidden = !canNewShift;
    if (els.personOvernightBanner) {
      els.personOvernightBanner.hidden = !state.overnightClose;
      if (state.overnightClose) {
        els.personOvernightBanner.textContent = `Ανοιχτή βάρδια ${formatDayMonth(state.dateKey)} — η αποχώρηση γράφεται σε αυτή την ημέρα, όχι στη σημερινή.`;
      }
    }
    if (state.overnightClose) els.dayratePanel.hidden = true;
    if (els.btnChangeName) els.btnChangeName.hidden = !!state.overnightClose;
    if (els.btnRemove) els.btnRemove.hidden = !!state.overnightClose;
    if (slot.dayRate) {
      els.hoursLabel.textContent = "Παρουσία";
      els.personHours.textContent = "1 ημέρα";
      els.btnDayrate.textContent = "Ακύρωση ημερομισθίου";
      els.clockBlock.style.opacity = "0.45";
      els.clockBlockLeave.style.opacity = "0.45";
    } else {
      els.hoursLabel.textContent = "Σύνολο ωρών (και overnight)";
      els.personHours.textContent = formatHours(calcSlotHours(slot));
      els.btnDayrate.textContent = "Ημερομίσθιο (1)";
      els.clockBlock.style.opacity = state.overnightClose ? "0.45" : "1";
      els.clockBlockLeave.style.opacity = "1";
    }

    const used = slotManualEdits(slot);
    const left = Math.max(0, FREE_MANUAL_EDITS - used);
    els.pinHint.textContent =
      left > 0
        ? `Η άφιξη μένει κλειδωμένη. Για αποχώρηση απομένουν ${left} δωρεάν διορθώσεις· μετά PIN υπεύθυνου.`
        : "Η άφιξη μένει κλειδωμένη. Για νέα διόρθωση αποχώρησης χρειάζεται PIN υπεύθυνου.";

    setView("person");
  }

  function persistNotes() {
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    slot.notes = els.personNotes.value;
    save();
  }

  function toggleDayRate() {
    if (state.overnightClose) {
      showToast("Η ανοιχτή βάρδια κλείνει με ΑΠΟΧΩΡΗΣΗ — όχι ημερομίσθιο σήμερα");
      return;
    }
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    slot.dayRate = !slot.dayRate;
    if (slot.dayRate) {
      slot.arrival = null;
      slot.departure = null;
      slot.intervals = [emptyInterval()];
      state.intervalFocus = 0;
      showToast("Ημερομίσθιο = 1");
    } else {
      ensureIntervals(slot);
      showToast("Ώρες ενεργές");
    }
    save();
    openPerson(state.activeSlot);
  }

  function stampArrive() {
    if (state.overnightClose) {
      showToast(
        "Η ανοιχτή βάρδια είναι της προηγούμενης ημέρας — πάτα ΑΠΟΧΩΡΗΣΗ. Νέα άφιξη από τη σημερινή ημέρα."
      );
      return;
    }
    if (ensureBusinessDay()) return;
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    if (slot.dayRate) {
      showToast("Ακυρώστε πρώτα το ημερομίσθιο");
      return;
    }
    const ivs = ensureIntervals(slot);
    let last = ivs[ivs.length - 1];
    if (intervalComplete(last)) {
      ivs.push(emptyInterval());
      last = ivs[ivs.length - 1];
    }
    last.arrival = nowStamp();
    state.intervalFocus = ivs.length - 1;
    syncLegacyTimes(slot);
    save();
    openPerson(state.activeSlot);
    showToast(
      ivs.length > 1
        ? `Άφιξη βάρδιας ${ivs.length}: ${last.arrival}`
        : `Άφιξη ${last.arrival}`
    );
    maybeNudgeBackupAfterFirstStamp();
  }

  function stampLeave() {
    if (!state.overnightClose && ensureBusinessDay()) return;
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    if (slot.dayRate) {
      showToast("Ακυρώστε πρώτα το ημερομίσθιο");
      return;
    }
    const ivs = ensureIntervals(slot);
    let idx = ivs.length - 1;
    if (!(ivs[idx] && ivs[idx].arrival && !ivs[idx].departure)) {
      const openIdx = openIntervalIndex(slot);
      if (openIdx >= 0) idx = openIdx;
    }
    const last = ivs[idx];
    if (intervalComplete(last)) {
      showToast("Ολοκληρωμένη βάρδια — πάτα Νέα βάρδια ή ΑΦΙΞΗ");
      return;
    }
    if (!last.arrival) {
      showToast("Πρώτα άφιξη");
      return;
    }
    last.departure = nowStamp();
    state.intervalFocus = idx;
    syncLegacyTimes(slot);
    save();
    openPerson(state.activeSlot);
    showToast(
      state.overnightClose
        ? `Αποχώρηση ${last.departure} · βάρδια ${formatDayMonth(state.dateKey)}`
        : `Αποχώρηση ${last.departure}`
    );
    maybeNudgeBackupAfterFirstStamp();
  }

  function newShift() {
    if (state.overnightClose) {
      showToast("Νέα βάρδια μόνο στη σημερινή ημέρα, μετά την ΑΠΟΧΩΡΗΣΗ");
      return;
    }
    if (ensureBusinessDay()) return;
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    if (slot.dayRate) {
      showToast("Ακυρώστε πρώτα το ημερομίσθιο");
      return;
    }
    const res = startNewShift(slot);
    if (!res.ok) {
      showToast("Ολοκλήρωσε πρώτα την τρέχουσα βάρδια");
      return;
    }
    save();
    openPerson(state.activeSlot);
    showToast(res.created ? "Νέα βάρδια — πάτα ΑΦΙΞΗ" : "Έτοιμο για άφιξη");
  }

  function openTimePicker(field) {
    const slot = state.slots[state.activeSlot];
    if (!slot) return;
    if (slot.dayRate) {
      showToast("Ακυρώστε πρώτα το ημερομίσθιο");
      return;
    }
    const open = () => {
      state.timeField = field;
      const focused = focusedInterval(slot);
      const label = field === "arrival" ? "Ώρα άφιξης" : "Ώρα αποχώρησης";
      const n = (state.intervalFocus || 0) + 1;
      els.timePickerTitle.textContent = label;
      els.timePickerSub.textContent = `${slot.short} · βάρδια ${n} · κάθε ${TIME_STEP} λεπτά`;
      renderTimeList(focused[field]);
      els.timePicker.classList.add("open");
      requestAnimationFrame(() => {
        const selected = els.timeList.querySelector(".time-item.selected");
        if (selected) selected.scrollIntoView({ block: "center" });
      });
    };
    if (field === "arrival") {
      askPin("Η ώρα άφιξης ανοίγει μόνο με PIN υπεύθυνου.", open);
      return;
    }
    withManualTimeGuard(open);
  }

  function closeTimePicker() {
    els.timePicker.classList.remove("open");
    state.timeField = null;
  }

  function renderTimeList(current) {
    const selected = nearestStep(current) || current;
    els.timeList.innerHTML = "";
    TIME_OPTIONS.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "time-item" + (t === selected ? " selected" : "");
      btn.textContent = t;
      btn.addEventListener("click", () => applyTime(t));
      els.timeList.appendChild(btn);
    });
  }

  function bumpManualEdit(slot) {
    slot.manualEdits = slotManualEdits(slot) + 1;
  }

  function applyTime(t) {
    const slot = state.slots[state.activeSlot];
    const field = state.timeField;
    if (!slot || !field) return;
    const focused = focusedInterval(slot);
    focused[field] = t;
    syncLegacyTimes(slot);
    bumpManualEdit(slot);
    save();
    closeTimePicker();
    openPerson(state.activeSlot);
    showToast(field === "arrival" ? `Άφιξη ${t}` : `Αποχώρηση ${t}`);
  }

  function clearTimeField() {
    const slot = state.slots[state.activeSlot];
    if (!slot || !state.timeField) return;
    const focused = focusedInterval(slot);
    focused[state.timeField] = null;
    pruneEmptyTrailingIntervals(slot);
    syncLegacyTimes(slot);
    bumpManualEdit(slot);
    save();
    closeTimePicker();
    openPerson(state.activeSlot);
    showToast("Η ώρα καθαρίστηκε");
  }

  function changeName() {
    if (state.overnightClose) {
      showToast("Η χθεσινή βάρδια κλείνει με ΑΠΟΧΩΡΗΣΗ");
      return;
    }
    if (!state.activeSlot) return;
    const post = postForSlot(state.activeSlot);
    if (!post) return;
    openPicker(state.activeSlot, post, "change");
  }

  function removePerson() {
    if (state.overnightClose) {
      showToast("Μην αφαιρείς ανοιχτή χθεσινή βάρδια — πρώτα ΑΠΟΧΩΡΗΣΗ");
      return;
    }
    if (!state.activeSlot) return;
    if (!confirm("Αφαίρεση αυτού του ατόμου από το πόστο;")) return;
    delete state.slots[state.activeSlot];
    save();
    state.activeSlot = null;
    renderBoard();
    setView("day");
    showToast("Αφαιρέθηκε");
  }

  function showDayScreen() {
    exitOvernightCloseToToday();
    const rolled = rollToBusinessToday();
    els.dayDate.textContent = formatLongDate(state.dateKey);
    els.lateBanner.hidden = !state.lateEntry;
    renderOvernightBoard();
    renderBoard();
    setView("day");
    updateContinueVisibility();
    if (rolled) showToast("Η ημέρα άλλαξε σε σήμερα");
  }

  function startToday() {
    state.overnightClose = false;
    persistCurrentDayIntoHistory();
    const key = todayKey();
    if (!state.days[key]) state.days[key] = emptyDay();
    loadDayIntoState(key);
    state.lateEntry = false;
    save();
    showDayScreen();
  }

  function continueDay() {
    if (!state.dateKey) state.dateKey = todayKey();
    // Past date without lateEntry auto-corrects to business-today on the day board.
    showDayScreen();
  }

  function openDateSheet() {
    askPin("PIN admin για άνοιγμα άλλης ημερομηνίας.", () => {
      els.otherDate.value = state.dateKey || todayKey();
      els.datePicker.classList.add("open");
    });
  }

  function closeDateSheet() {
    els.datePicker.classList.remove("open");
  }

  function openSelectedDate() {
    const key = els.otherDate.value;
    if (!key) {
      showToast("Διαλέξτε ημερομηνία");
      return;
    }
    persistCurrentDayIntoHistory();
    state.overnightClose = false;
    if (!state.days[key]) state.days[key] = emptyDay();
    loadDayIntoState(key);
    if (key !== todayKey()) {
      state.lateEntry = true;
    } else {
      state.lateEntry = !!state.days[key].lateEntry;
    }
    save();
    closeDateSheet();
    showDayScreen();
    showToast(
      key === todayKey() ? "Σημερινή ημέρα" : "Εκπρόθεσμη καταχώρηση"
    );
  }

  function clearDay() {
    askPin("PIN admin για καθαρισμό ημέρας.", () => {
      if (
        !confirm(
          "Καθαρισμός ημέρας; Θα σβηστούν όλα τα ονόματα και οι ώρες αυτής της ημέρας σε αυτό το tablet. Οι άλλες ημέρες / μήνας μένουν."
        )
      ) {
        return;
      }
      const key = state.dateKey;
      if (!key) return;
      // Only the current day — never wipe state.days wholesale / other months.
      const preserved = { ...state.days };
      state.slots = {};
      state.lateEntry = false;
      preserved[key] = { slots: state.slots, lateEntry: false };
      state.days = preserved;
      save();
      renderBoard();
      showToast("Η ημέρα καθαρίστηκε (μόνο σήμερα)");
      updateContinueVisibility();
    });
  }

  function renderBoard() {
    els.board.innerHTML = "";
    POSTS.forEach((post) => {
      const section = document.createElement("section");
      section.className = "post";
      section.innerHTML = `<h2 class="post-title">${post.title}</h2>`;
      const slotsEl = document.createElement("div");
      slotsEl.className = "slots";
      for (let i = 0; i < post.slots; i++) {
        const key = `${post.id}-${i}`;
        const data = state.slots[key];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "slot" + (data ? " filled" : "");
        if (!data) {
          btn.innerHTML = `<span class="slot-empty">＋ Προσθήκη</span>`;
          btn.addEventListener("click", () => openPicker(key, post, "new"));
        } else {
          let times;
          let hoursLabel;
          if (data.dayRate) {
            times = "ημερομίσθιο";
            hoursLabel = "1 ημέρα";
          } else {
            ensureIntervals(data);
            times = formatIntervalsCompact(data);
            hoursLabel = formatHours(calcSlotHours(data));
          }
          const noteMark = data.notes && data.notes.trim() ? " · σημ." : "";
          btn.innerHTML = `
            <span class="slot-main">
              <span class="slot-name">${escapeHtml(data.short)}</span>
              <span class="slot-times">${escapeHtml(times)}${noteMark}</span>
            </span>
            <span class="slot-hours">${escapeHtml(hoursLabel)}</span>
          `;
          btn.addEventListener("click", () => openPerson(key));
        }
        slotsEl.appendChild(btn);
      }
      section.appendChild(slotsEl);
      els.board.appendChild(section);
    });
  }

  function fillDeptSelect() {
    els.newDept.innerHTML = "";
    DEPTS.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      els.newDept.appendChild(opt);
    });
  }

  function openNames() {
    askPin("PIN admin για Ονόματα / PIN.", () => {
      els.adminSearch.value = "";
      els.newName.value = "";
      els.newShort.value = "";
      els.newDayrate.checked = false;
      els.adminPinCurrent.value = "";
      els.adminPinNew.value = "";
      renderAdminList();
      setView("names");
      nudgeBackupOnAdmin();
    });
  }

  function changePin() {
    const current = (els.adminPinCurrent.value || "").trim();
    const next = (els.adminPinNew.value || "").trim();
    if (current !== String(state.pin)) {
      showToast("Λάθος τρέχον PIN");
      return;
    }
    if (!/^\d{4,8}$/.test(next)) {
      showToast("Νέο PIN: 4–8 ψηφία");
      return;
    }
    state.pin = next;
    saveRoster();
    els.adminPinCurrent.value = "";
    els.adminPinNew.value = "";
    showToast("Το PIN άλλαξε");
  }

  function renderAdminList() {
    const q = (els.adminSearch.value || "").trim().toLocaleLowerCase("el");
    const list = allEmployees(true)
      .filter((e) => {
        if (!q) return true;
        return (
          e.short.toLocaleLowerCase("el").includes(q) ||
          e.name.toLocaleLowerCase("el").includes(q) ||
          e.dept.toLocaleLowerCase("el").includes(q)
        );
      })
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return a.short.localeCompare(b.short, "el");
      });

    els.adminList.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "sheet-sub";
      empty.textContent = "Κανένα όνομα.";
      els.adminList.appendChild(empty);
      return;
    }

    list.forEach((emp) => {
      const row = document.createElement("div");
      row.className = "admin-item" + (emp.active ? "" : " inactive");
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const tags = [
        emp.dept,
        emp.dayRate ? "ημερομίσθιο" : null,
        emp.source === "custom" ? "δικό σας" : null,
        emp.renamed ? "μετονομασία" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      main.innerHTML = `<strong>${escapeHtml(emp.short)}</strong><span>${escapeHtml(emp.name)} · ${escapeHtml(tags)}</span>`;
      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn btn-ghost btn-sm";
      renameBtn.textContent = "Μετονομασία";
      renameBtn.addEventListener("click", () => renameEmployee(emp));
      const action = document.createElement("button");
      action.type = "button";
      action.className = "btn btn-ghost btn-sm";
      if (emp.active) {
        action.textContent = "Απενεργοποίηση";
        action.addEventListener("click", () => deactivateEmployee(emp));
      } else {
        action.textContent = "Ενεργοποίηση";
        action.addEventListener("click", () => activateEmployee(emp));
      }
      actions.appendChild(renameBtn);
      actions.appendChild(action);
      row.appendChild(main);
      row.appendChild(actions);
      els.adminList.appendChild(row);
    });
  }

  function renameEmployee(emp) {
    const nextName = window.prompt("Πλήρες όνομα", emp.name || "");
    if (nextName == null) return;
    const name = String(nextName).trim();
    if (!name) {
      showToast("Γράψτε όνομα");
      return;
    }
    const nextShort = window.prompt(
      "Σύντομο όνομα (εμφάνιση)",
      emp.short || name.split(/\s+/)[0]
    );
    if (nextShort == null) return;
    const short =
      String(nextShort).trim() || name.split(/\s+/)[0] || name;
    const upperName = name.toLocaleUpperCase("el");
    const upperShort = short.toLocaleUpperCase("el");

    if (emp.source === "custom") {
      const found = state.customEmployees.find((e) => e.id === emp.id);
      if (found) {
        found.name = upperName;
        found.short = upperShort;
      }
    } else {
      state.overrides[emp.id] = {
        ...(state.overrides[emp.id] || {}),
        name: upperName,
        short: upperShort,
      };
    }
    saveRoster();
    renderAdminList();
    showToast(`Μετονομάστηκε: ${upperShort}`);
  }

  function addEmployee() {
    const name = (els.newName.value || "").trim();
    if (!name) {
      showToast("Γράψτε όνομα");
      return;
    }
    const short = (els.newShort.value || "").trim() || name.split(/\s+/)[0];
    const dept = els.newDept.value || "ΑΛΛΟ";
    const id = `C${Date.now().toString(36).toUpperCase()}`;
    state.customEmployees.push({
      id,
      name: name.toLocaleUpperCase("el"),
      short: short.toLocaleUpperCase("el"),
      dept,
      dayRate: !!els.newDayrate.checked || DAYRATE_DEPTS.has(dept),
      active: true,
    });
    saveRoster();
    els.newName.value = "";
    els.newShort.value = "";
    els.newDayrate.checked = false;
    renderAdminList();
    showToast(`${short} προστέθηκε`);
  }

  function deactivateEmployee(emp) {
    if (emp.source === "custom") {
      const found = state.customEmployees.find((e) => e.id === emp.id);
      if (found) found.active = false;
    } else if (!state.deactivatedIds.includes(emp.id)) {
      state.deactivatedIds.push(emp.id);
    }
    saveRoster();
    renderAdminList();
    showToast("Απενεργοποιήθηκε");
  }

  function activateEmployee(emp) {
    if (emp.source === "custom") {
      const found = state.customEmployees.find((e) => e.id === emp.id);
      if (found) found.active = true;
    } else {
      state.deactivatedIds = state.deactivatedIds.filter((id) => id !== emp.id);
    }
    saveRoster();
    renderAdminList();
    showToast("Ενεργοποιήθηκε");
  }

  function openMonth() {
    askPin("PIN admin για άνοιγμα Μήνα.", () => {
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      if (!els.monthPicker.value) els.monthPicker.value = ym;
      renderMonth();
      setView("month");
    });
  }

  function formatDayMonth(dateKey) {
    const parts = String(dateKey || "").split("-");
    if (parts.length < 3) return dateKey || "";
    return `${Number(parts[2])}/${Number(parts[1])}`;
  }

  function formatHoursBreakdown(h) {
    if (h == null) return "—";
    const whole = Math.floor(h);
    const mins = Math.round((h - whole) * 60);
    if (mins === 0) return `${whole} ώρες`;
    return `${whole}:${String(mins).padStart(2, "0")} ώρες`;
  }

  function collectMonthRows(ym) {
    const totals = {};
    Object.entries(state.days).forEach(([dateKey, day]) => {
      if (!dateKey.startsWith(ym)) return;
      // One stamp group per employee per calendar day (merge multi-slot same day).
      const byEmp = {};
      Object.values(day.slots || {}).forEach((slot) => {
        if (!slot || !slot.empId) return;
        if (!byEmp[slot.empId]) {
          byEmp[slot.empId] = {
            short: slot.short,
            name: slot.name,
            hours: 0,
            dayRate: false,
            stamped: false,
          };
        }
        const e = byEmp[slot.empId];
        e.short = slot.short || e.short;
        e.name = slot.name || e.name;
        if (slot.dayRate) {
          e.dayRate = true;
          e.stamped = true;
        } else {
          ensureIntervals(slot);
          const h = calcSlotHours(slot);
          if (h != null && h > 0) {
            e.hours += h;
            e.stamped = true;
          } else if (
            slot.arrival ||
            slot.departure ||
            slot.intervals.some(intervalHasAny)
          ) {
            e.stamped = true;
          }
        }
      });

      Object.entries(byEmp).forEach(([empId, dayEmp]) => {
        if (!dayEmp.stamped) return;
        if (!totals[empId]) {
          totals[empId] = {
            id: empId,
            short: dayEmp.short,
            name: dayEmp.name,
            days: 0,
            hours: 0,
            dayRates: 0,
            dayParts: [],
          };
        }
        const row = totals[empId];
        row.short = dayEmp.short || row.short;
        row.name = dayEmp.name || row.name;
        row.days += 1;
        const dm = formatDayMonth(dateKey);
        if (dayEmp.dayRate) {
          row.dayRates += 1;
          row.dayParts.push({ dateKey, dm, label: "1 ημέρα" });
        } else {
          const h = Math.round(dayEmp.hours * 100) / 100;
          if (h > 0) {
            row.hours += h;
            row.dayParts.push({
              dateKey,
              dm,
              label: formatHoursBreakdown(h),
            });
          } else {
            row.dayParts.push({ dateKey, dm, label: "—" });
          }
        }
      });
    });
    return Object.values(totals)
      .map((r) => {
        const dayParts = r.dayParts
          .slice()
          .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
        return {
          ...r,
          hours: Math.round(r.hours * 100) / 100,
          dayParts,
          dayBreakdown: dayParts.map((p) => `${p.dm} ${p.label}`).join(", "),
        };
      })
      .sort((a, b) => a.short.localeCompare(b.short, "el"));
  }

  function phoneMonthPayload(ym) {
    const month = monthPayload(ym);
    const seen = new Set((month.employees || []).map((employee) => employee.id));
    allEmployees().forEach((employee) => {
      if (!employee || employee.active === false || seen.has(employee.id)) return;
      month.employees.push({
        id: employee.id,
        short: employee.short,
        name: employee.name,
        daysCount: 0,
        hours: 0,
        dayRates: 0,
        dayBreakdown: "",
        days: [],
      });
    });
    return month;
  }

  function monthPayload(ym) {
    const rows = collectMonthRows(ym);
    return {
      store: "STORE 311",
      yearMonth: ym,
      month: Number(String(ym).split("-")[1]),
      exportedAt: new Date().toISOString(),
      format: "payroll-month-v1",
      employees: rows.map((r) => ({
        id: r.id,
        short: r.short,
        name: r.name,
        daysCount: r.days,
        hours: r.hours,
        dayRates: r.dayRates,
        dayBreakdown: r.dayBreakdown,
        days: (r.dayParts || []).map((p) => {
          const day = Number(String(p.dateKey || "").split("-")[2]);
          const dayRate = p.label === "1 ημέρα";
          let hours = null;
          if (dayRate) hours = 1;
          else {
            const m = String(p.label || "").match(/(\d+)(?::(\d{2}))?/);
            if (m) {
              hours = Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0);
              hours = Math.round(hours * 100) / 100;
            }
          }
          return {
            dateKey: p.dateKey,
            day,
            label: p.label,
            dayRate,
            hours,
          };
        }),
      })),
    };
  }

  function renderMonth() {
    const ym = els.monthPicker.value;
    els.monthBody.innerHTML = "";
    if (!ym) return;
    const rows = collectMonthRows(ym);
    if (!rows.length) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="5">Καμία καταχώρηση για αυτόν τον μήνα σε αυτό το tablet.</td>`;
      els.monthBody.appendChild(tr);
      return;
    }
    rows.forEach((r) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(r.short)}<br><span style="color:var(--muted);font-size:0.85rem">${escapeHtml(r.name || "")}</span></td>
        <td>${r.days}</td>
        <td>${r.hours ? formatHours(r.hours) : "—"}</td>
        <td>${r.dayRates || "—"}</td>
        <td style="font-size:0.85rem;max-width:14rem">${escapeHtml(r.dayBreakdown || "—")}</td>
      `;
      els.monthBody.appendChild(tr);
    });
  }

  function exportMonthPdf() {
    const ym = els.monthPicker.value;
    if (!ym) {
      showToast("Διαλέξτε μήνα");
      return;
    }
    const rows = collectMonthRows(ym);
    els.printRoot.innerHTML = `
      <h1>ΕΣΩΤΕΡΙΚΟ ΣΥΣΤΗΜΑ ΔΙΑΧΕΙΡΙΣΗΣ — STORE 311</h1>
      <p>Σύνοψη μήνα ${escapeHtml(ym)}</p>
      <table>
        <thead>
          <tr><th>Όνομα</th><th>Πλήρες</th><th>Ημέρες</th><th>Ώρες</th><th>Ημερομίσθια</th><th>Ανά ημέρα</th></tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) =>
                `<tr><td>${escapeHtml(r.short)}</td><td>${escapeHtml(r.name || "")}</td><td>${r.days}</td><td>${r.hours || ""}</td><td>${r.dayRates || ""}</td><td>${escapeHtml(r.dayBreakdown || "")}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
    window.print();
  }

  async function exportMonthExcel() {
    const ym = els.monthPicker.value;
    if (!ym) {
      showToast("Διαλέξτε μήνα");
      return;
    }
    const rows = collectMonthRows(ym);
    const empty = !rows.length;
    const lines = [
      "Κωδικός;Όνομα;Πλήρες;Ημέρες;Ώρες;Ημερομίσθια;Ανά ημέρα",
      ...rows.map(
        (r) =>
          `${csvCell(r.id || "")};${csvCell(r.short)};${csvCell(r.name || "")};${r.days};${r.hours || ""};${r.dayRates || ""};${csvCell(r.dayBreakdown || "")}`
      ),
    ];
    const text = "\uFEFF" + lines.join("\n");
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    await deliverBlob({
      blob,
      filename: `parousiologio-month-${ym}.csv`,
      mime: "text/csv;charset=utf-8",
      text,
      startLabel: empty ? "Κενός μήνας — ετοιμασία CSV…" : "Ετοιμασία Excel / CSV…",
      successLabel: "Excel / CSV",
    });
  }

  async function exportMonthJson() {
    const ym = els.monthPicker.value;
    if (!ym) {
      showToast("Διαλέξτε μήνα");
      return;
    }
    const payload = monthPayload(ym);
    const empty = !payload.employees || !payload.employees.length;
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    await deliverBlob({
      blob,
      filename: `parousiologio-month-${ym}.json`,
      mime: "application/json",
      text,
      startLabel: empty ? "Κενός μήνας — ετοιμασία JSON…" : "Ετοιμασία JSON μισθοδ.…",
      successLabel: "JSON μισθοδοσίας",
    });
  }

  function csvCell(v) {
    const s = String(v ?? "");
    if (/[;"\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function emailMonth() {
    const ym = els.monthPicker.value;
    if (!ym) {
      showToast("Διαλέξτε μήνα");
      return;
    }
    const rows = collectMonthRows(ym);
    const lines = [
      `ΕΣΩΤΕΡΙΚΟ ΣΥΣΤΗΜΑ ΔΙΑΧΕΙΡΙΣΗΣ STORE 311 — μήνας ${ym}`,
      "",
      ...rows.map((r) => {
        const total =
          r.hours > 0
            ? `σύνολο ${formatHoursBreakdown(r.hours)}`
            : r.dayRates > 0
              ? `ημερομ. ${r.dayRates}`
              : `ημέρες ${r.days}`;
        const detail = r.dayBreakdown ? ` — ${r.dayBreakdown}` : "";
        return `${r.short}: ${total}${detail}`;
      }),
      "",
      "Σημείωση: mailto μόνο — όχι αυτόματη αποστολή χωρίς server.",
    ];
    const subject = encodeURIComponent(`Εσωτερικό σύστημα διαχείρισης μήνας ${ym} — STORE 311`);
    let body = encodeURIComponent(lines.join("\n"));
    if (body.length > 1800) {
      body = encodeURIComponent(
        lines.slice(0, 40).join("\n") + "\n\n(κομμένο — χρησιμοποιήστε Excel/PDF)"
      );
    }
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    showToast("Άνοιγμα email…");
  }

  function updateClocks() {
    const now = new Date();
    els.homeDate.textContent = formatLongDate(todayKey(now));
    els.homeTime.textContent = formatClock(now);
    if (els.dayClock) els.dayClock.textContent = formatClock(now);
    ensureBusinessDay();
  }

  function updateContinueVisibility() {
    const has =
      state.dateKey &&
      state.days[state.dateKey] &&
      Object.keys(state.days[state.dateKey].slots || {}).length > 0;
    els.btnContinue.hidden = !has;
    if (has) {
      els.btnContinue.textContent =
        state.dateKey === todayKey()
          ? "Συνέχεια σημερινής"
          : `Άνοιγμα ${state.dateKey}`;
    }
  }

  function collectDayRows() {
    const rows = [];
    POSTS.forEach((post) => {
      for (let i = 0; i < post.slots; i++) {
        const key = `${post.id}-${i}`;
        const data = state.slots[key];
        if (!data) continue;
        ensureIntervals(data);
        syncLegacyTimes(data);
        const intervals = slotIntervalsPayload(data);
        const first = intervals[0] || {};
        rows.push({
          post: post.title,
          postId: post.id,
          slot: i,
          empId: data.empId,
          short: data.short,
          name: data.name,
          dept: data.dept,
          // Legacy single pair = intervals[0] (E0xx / old readers).
          arrival: first.arrival || null,
          departure: first.departure || null,
          intervals,
          intervalsLabel: data.dayRate ? "" : formatIntervalsCompact(data),
          hours: data.dayRate ? null : calcSlotHours(data),
          dayRate: !!data.dayRate,
          dayUnits: data.dayRate ? 1 : 0,
          notes: data.notes || "",
        });
      }
    });
    return rows;
  }

  function buildPrint() {
    const rows = collectDayRows();
    els.printRoot.innerHTML = `
      <h1>ΕΣΩΤΕΡΙΚΟ ΣΥΣΤΗΜΑ ΔΙΑΧΕΙΡΙΣΗΣ — STORE 311</h1>
      <p>${formatLongDate(state.dateKey)}</p>
      <p>${state.lateEntry ? "Εκπρόθεσμη καταχώρηση · " : ""}Αποθήκευση: localStorage + IndexedDB σε αυτό το tablet</p>
      <table>
        <thead>
          <tr><th>Πόστο</th><th>Όνομα</th><th>Βάρδιες</th><th>Ώρες / 1</th><th>Σημειώσεις</th></tr>
        </thead>
        <tbody>
          ${rows
            .map((r) => {
              const unit = r.dayRate
                ? "1 ημέρα"
                : r.hours == null
                  ? ""
                  : String(r.hours);
              const blocks = r.dayRate
                ? "ημερομίσθιο"
                : r.intervalsLabel ||
                  `${r.arrival || "—"} → ${r.departure || "—"}`;
              return `<tr><td>${escapeHtml(r.post)}</td><td>${escapeHtml(r.short)}</td><td>${escapeHtml(blocks)}</td><td>${escapeHtml(unit)}</td><td>${escapeHtml(r.notes)}</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>
    `;
  }

  function printDay() {
    buildPrint();
    window.print();
  }

  function dayPayload() {
    return {
      store: "STORE 311",
      dateKey: state.dateKey,
      lateEntry: !!state.lateEntry,
      exportedAt: new Date().toISOString(),
      storage: "localStorage + IndexedDB mirror on this tablet",
      entries: collectDayRows(),
    };
  }

  async function exportDayJson() {
    const payload = dayPayload();
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    await deliverBlob({
      blob,
      filename: `parousiologio-${state.dateKey}.json`,
      mime: "application/json",
      text,
      startLabel: "Ετοιμασία JSON…",
      successLabel: "Εξαγωγή JSON",
    });
  }

  function emailDay() {
    const payload = dayPayload();
    const lines = [
      `ΕΣΩΤΕΡΙΚΟ ΣΥΣΤΗΜΑ ΔΙΑΧΕΙΡΙΣΗΣ STORE 311 — ${state.dateKey}`,
      state.lateEntry ? "Εκπρόθεσμη καταχώρηση" : "",
      "",
      ...payload.entries.map((r) => {
        const unit = r.dayRate
          ? "1 ημέρα"
          : `${r.intervalsLabel || `${r.arrival || "—"}→${r.departure || "—"}`} (${r.hours ?? "—"})`;
        return `${r.post}: ${r.short} ${unit}${r.notes ? " · " + r.notes : ""}`;
      }),
      "",
      "JSON:",
      JSON.stringify(payload),
      "",
      "Σημείωση: αυτό ανοίγει μόνο το email app (mailto). Αυτόματη αποστολή χωρίς server έρχεται αργότερα.",
    ].filter((x, i, arr) => !(x === "" && arr[i - 1] === ""));

    const subject = encodeURIComponent(
      `Εσωτερικό σύστημα διαχείρισης ${state.dateKey} — STORE 311`
    );
    let body = encodeURIComponent(lines.join("\n"));
    // keep under common mailto length limits
    if (body.length > 1800) {
      body = encodeURIComponent(
        lines.slice(0, -3).join("\n") +
          "\n\n(JSON κομμένο — χρησιμοποιήστε Εξαγωγή ⬇ στο tablet)"
      );
    }
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    showToast("Άνοιγμα email…");
  }

  function goHome() {
    persistNotesIfNeeded();
    exitOvernightCloseToToday();
    updateContinueVisibility();
    renderHomeQr();
    setView("home");
  }

  function persistNotesIfNeeded() {
    if (state.view === "person" && state.activeSlot) persistNotes();
  }

  function isStandaloneDisplay() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      window.navigator.standalone === true
    );
  }

  function isDocumentFullscreen() {
    return !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement
    );
  }

  function updateFullscreenButton() {
    if (!els.btnFullscreen) return;
    // Offer fullscreen helper when running as installed app / PWA without OS fullscreen.
    // Does not replace Android screen pinning (lock task).
    const show =
      isStandaloneDisplay() &&
      !isDocumentFullscreen() &&
      !!(document.documentElement.requestFullscreen ||
        document.documentElement.webkitRequestFullscreen);
    els.btnFullscreen.hidden = !show;
  }

  function tryEnterFullscreen() {
    const root = document.documentElement;
    const req =
      root.requestFullscreen ||
      root.webkitRequestFullscreen ||
      root.msRequestFullscreen;
    if (!req || isDocumentFullscreen()) return Promise.resolve(false);
    try {
      const result = req.call(root);
      return Promise.resolve(result).then(() => true).catch(() => false);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function closeAnyOverlay() {
    if (els.pinOverlay && els.pinOverlay.classList.contains("open")) {
      closePin();
      return true;
    }
    if (els.picker && els.picker.classList.contains("open")) {
      closePicker();
      return true;
    }
    if (els.timePicker && els.timePicker.classList.contains("open")) {
      closeTimePicker();
      return true;
    }
    if (els.datePicker && els.datePicker.classList.contains("open")) {
      closeDateSheet();
      return true;
    }
    return false;
  }

  function navigateBackInApp() {
    if (closeAnyOverlay()) return;
    if (state.view === "person") {
      persistNotesIfNeeded();
      showDayScreen();
      return;
    }
    if (state.view === "day" || state.view === "names" || state.view === "month") {
      goHome();
      return;
    }
    // Already on home — stay; soft history trap keeps browser from exiting the PWA.
  }

  function setupKioskGuards() {
    // Soft web hardening only. True Android lock-task / screen pin is OS-level
    // (see ../kiosk/). Do not fake lock-task from JavaScript.
    try {
      if (!history.state || !history.state.kiosk) {
        history.replaceState({ kiosk: true, view: state.view || "home" }, "");
      }
      history.pushState({ kiosk: true, view: state.view || "home" }, "");
    } catch (_) {
      /* ignore */
    }

    window.addEventListener("popstate", () => {
      navigateBackInApp();
      try {
        history.pushState({ kiosk: true, view: state.view || "home" }, "");
      } catch (_) {
        /* ignore */
      }
    });

    document.addEventListener("fullscreenchange", updateFullscreenButton);
    document.addEventListener("webkitfullscreenchange", updateFullscreenButton);
    updateFullscreenButton();

    // First staff tap: try browser fullscreen when installed as app (gesture required).
    let triedFs = false;
    document.addEventListener(
      "pointerdown",
      () => {
        if (triedFs || !isStandaloneDisplay() || isDocumentFullscreen()) return;
        triedFs = true;
        tryEnterFullscreen().finally(updateFullscreenButton);
      },
      { passive: true, once: true }
    );
  }

  function registerPwa() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
    if (isStandaloneDisplay()) {
      if (els.btnInstall) els.btnInstall.hidden = true;
    } else {
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        state.deferredInstall = e;
        if (els.btnInstall) els.btnInstall.hidden = false;
      });
    }
    window.addEventListener("appinstalled", () => {
      state.deferredInstall = null;
      if (els.btnInstall) els.btnInstall.hidden = true;
      updateFullscreenButton();
      showToast("Εγκαταστάθηκε ως εφαρμογή");
    });
    if (els.btnInstall) {
      els.btnInstall.addEventListener("click", async () => {
        if (!state.deferredInstall) {
          showToast("Χρησιμοποιήστε «Προσθήκη στην αρχική οθόνη» στο Chrome");
          return;
        }
        state.deferredInstall.prompt();
        await state.deferredInstall.userChoice;
        state.deferredInstall = null;
        els.btnInstall.hidden = true;
      });
    }
    if (els.btnFullscreen) {
      els.btnFullscreen.addEventListener("click", async () => {
        const ok = await tryEnterFullscreen();
        updateFullscreenButton();
        if (!ok) {
          showToast("Για κλείδωμα tablet: καρφίτσωμα οθόνης (οδηγίες kiosk)");
        }
      });
    }
    setupKioskGuards();
  }

  let shopSyncTimer = 0;

  function phonePageBase() {
    const path = location.pathname.replace(/index\.html$/i, "");
    const base = location.origin + (path.endsWith("/") ? path : path + "/");
    return base + "phone.html";
  }

  function packPhonePunches(dayLimit) {
    persistCurrentDayIntoHistory();
    const rows = [];
    Object.keys(state.days || {})
      .sort()
      .forEach((dateKey) => {
        const day = state.days[dateKey];
        Object.values((day && day.slots) || {}).forEach((slot) => {
          if (!slot || !slot.empId) return;
          if (slot.dayRate) {
            rows.push([dateKey, slot.empId + "*" + dateKey + "*DAY"]);
            return;
          }
          ensureIntervals(slot);
          const ivs = (slot.intervals || [])
            .filter(intervalHasAny)
            .map((iv) => (iv.arrival || "") + "-" + (iv.departure || ""));
          if (!ivs.length && (slot.arrival || slot.departure)) {
            ivs.push((slot.arrival || "") + "-" + (slot.departure || ""));
          }
          if (!ivs.length) return;
          rows.push([dateKey, slot.empId + "*" + dateKey + "*" + ivs.join("+")]);
        });
      });
    const keepDates = new Set(
      Array.from(new Set(rows.map((row) => row[0])))
        .sort()
        .slice(dayLimit ? -dayLimit : 0)
    );
    const kept = dayLimit ? rows.filter((row) => keepDates.has(row[0])) : rows;
    if (!kept.length) return "";
    const ym = String(state.dateKey || todayKey()).slice(0, 7);
    return "v1|" + ym + "|" + kept.map((row) => row[1]).join("|");
  }

  function phonePageUrl(dayLimit) {
    const packed = packPhonePunches(dayLimit);
    return packed ? phonePageBase() + "?h=" + encodeURIComponent(packed) : phonePageBase();
  }

  function paintHomeQr(url) {
    const label = document.getElementById("home-qr-url");
    const img = document.getElementById("home-qr-img");
    if (label) label.textContent = url;
    if (!img || typeof qrcode !== "function") return false;
    const levels = ["M", "L"];
    for (let i = 0; i < levels.length; i += 1) {
      try {
        const qr = qrcode(0, levels[i]);
        qr.addData(url);
        qr.make();
        img.src = qr.createDataURL(5, 2);
        return true;
      } catch (_) {
        /* try a lighter error level, then a shorter punch snapshot */
      }
    }
    return false;
  }

  function renderHomeQr() {
    // GitHub Pages has no month API. The QR carries this tablet's real punches
    // so a phone can show what was stamped without reading tablet storage.
    const limits = [0, 14, 7, 2, 1];
    for (let i = 0; i < limits.length; i += 1) {
      if (paintHomeQr(phonePageUrl(limits[i] || 0))) return;
    }
    paintHomeQr(phonePageBase());
  }

  function scheduleShopSync() {
    if (!storageReady) return;
    clearTimeout(shopSyncTimer);
    shopSyncTimer = setTimeout(syncShop, 500);
  }

  async function syncShop() {
    if (!storageReady) return;
    let month;
    try {
      const ym = String(state.dateKey || todayKey()).slice(0, 7);
      month = phoneMonthPayload(ym);
    } catch (_) {
      return;
    }
    let url = "api/sync";
    if (location.hostname.endsWith("github.io")) {
      try {
        const response = await fetch("sync.json?ts=" + Date.now(), { cache: "no-store" });
        const cfg = response.ok ? await response.json() : null;
        if (!cfg || !cfg.syncUrl) return;
        url = cfg.syncUrl;
      } catch (_) {
        return;
      }
    }
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ month }),
    }).catch(() => {});
    if (state.view === "home") renderHomeQr();
  }

  function bindUi() {
    fillDeptSelect();
    updateClocks();
    renderHomeQr();
    updateContinueVisibility();
    registerPwa();
    setInterval(updateClocks, 1000);
    setInterval(syncShop, 5000);

    els.btnToday.addEventListener("click", startToday);
    els.btnContinue.addEventListener("click", continueDay);
    els.btnOtherDay.addEventListener("click", openDateSheet);
    els.btnMonth.addEventListener("click", openMonth);
    els.btnNames.addEventListener("click", openNames);
    els.btnBackHome.addEventListener("click", goHome);
    els.btnBackHome2.addEventListener("click", goHome);
    els.btnBackNames.addEventListener("click", goHome);
    els.btnBackMonth.addEventListener("click", goHome);
    els.btnBackDay.addEventListener("click", () => {
      persistNotes();
      state.intervalFocus = null;
      showDayScreen();
    });
    els.btnArrive.addEventListener("click", stampArrive);
    els.btnLeave.addEventListener("click", stampLeave);
    if (els.btnNewShift) {
      els.btnNewShift.addEventListener("click", newShift);
    }
    els.btnEditArrive.addEventListener("click", () => openTimePicker("arrival"));
    els.btnEditLeave.addEventListener("click", () => openTimePicker("departure"));
    els.btnDayrate.addEventListener("click", toggleDayRate);
    els.btnChangeName.addEventListener("click", changeName);
    els.btnRemove.addEventListener("click", removePerson);
    els.btnClosePicker.addEventListener("click", closePicker);
    els.picker.addEventListener("click", (e) => {
      if (e.target === els.picker) closePicker();
    });
    els.pickerSearch.addEventListener("input", renderNameList);
    els.btnCloseTime.addEventListener("click", closeTimePicker);
    els.btnClearTime.addEventListener("click", clearTimeField);
    els.timePicker.addEventListener("click", (e) => {
      if (e.target === els.timePicker) closeTimePicker();
    });
    els.btnCloseDate.addEventListener("click", closeDateSheet);
    els.datePicker.addEventListener("click", (e) => {
      if (e.target === els.datePicker) closeDateSheet();
    });
    els.btnOpenDate.addEventListener("click", openSelectedDate);
    els.btnClosePin.addEventListener("click", closePin);
    els.pinOverlay.addEventListener("click", (e) => {
      if (e.target === els.pinOverlay) closePin();
    });
    els.btnPinOk.addEventListener("click", submitPin);
    els.pinInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitPin();
    });
    els.btnPrint.addEventListener("click", printDay);
    els.btnExport.addEventListener("click", exportDayJson);
    els.btnEmail.addEventListener("click", emailDay);
    els.btnClearDay.addEventListener("click", clearDay);
    els.btnAddName.addEventListener("click", addEmployee);
    els.btnChangePin.addEventListener("click", changePin);
    if (els.btnBackupRaw) {
      els.btnBackupRaw.addEventListener("click", exportRawBackup);
    }
    if (els.btnRestoreIdb) {
      els.btnRestoreIdb.addEventListener("click", restoreFromIdbBackup);
    }
    if (els.backupFileInput) {
      els.backupFileInput.addEventListener("change", () => {
        const file = els.backupFileInput.files && els.backupFileInput.files[0];
        els.backupFileInput.value = "";
        if (!file) return;
        askPin("PIN admin για εισαγωγή JSON αντιγράφου.", () => {
          importBackupFromFile(file);
        });
      });
    }
    els.adminSearch.addEventListener("input", renderAdminList);
    els.personNotes.addEventListener("change", persistNotes);
    els.personNotes.addEventListener("blur", persistNotes);
    els.monthPicker.addEventListener("change", renderMonth);
    els.btnMonthPdf.addEventListener("click", exportMonthPdf);
    els.btnMonthExcel.addEventListener("click", exportMonthExcel);
    if (els.btnMonthJson) {
      els.btnMonthJson.addEventListener("click", exportMonthJson);
    }
    els.btnMonthEmail.addEventListener("click", emailMonth);
    els.btnMonthEmail2.addEventListener("click", emailMonth);

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPersist();
      else ensureBusinessDay();
    });
    window.addEventListener("focus", () => ensureBusinessDay());
    window.addEventListener("pagehide", flushPersist);
    window.addEventListener("beforeunload", flushPersist);
    window.addEventListener("freeze", flushPersist);
  }

  window.__DEMO__ = {
    state,
    startToday,
    continueDay,
    renderBoard,
    save,
    setView,
    openPerson,
    POSTS,
    calcHours,
    calcSlotHours,
    formatHours,
    ensureIntervals,
    allEmployees,
    exportRawBackup,
    restoreFromIdbBackup,
    importBackupFromFile,
    applyFullBackupObject,
    flushPersist,
    todayKey,
    previousBusinessKey,
    ensureBusinessDay,
    rollToBusinessToday,
    listOvernightOpenEntries,
    openOvernightPerson,
    slotHasOpenArrival,
    attendanceRichness,
    pickRicherAttendance,
    refuseEmptyAttendanceOverwrite,
    writeLocalAttendanceGuarded,
    countStampedSlots,
    clearDay,
  };

  load()
    .catch(() => null)
    .then(() => bindUi());
})();
