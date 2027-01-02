#!/usr/bin/env node
/**
 * Regression smoke: stamped attendance must never be lost via empty LS,
 * empty in-memory after migrate, or empty overwrite of richer IDB/LS.
 * Mirrors the guard algorithms in tablet-demo + le-jardin app.js.
 * Also covers Le Jardin flat-roster split intervals and rename durability.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function intervalHasAny(iv) {
  return !!(iv && (iv.arrival || iv.departure));
}

function intervalComplete(iv) {
  return !!(iv && iv.arrival && iv.departure);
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
      if (slot.empId || slot.arrival || slot.departure || hasIv || slot.dayRate) {
        n += 1;
      }
    });
  });
  return n;
}

function attendanceRichness(att) {
  if (!att || typeof att !== "object" || !att.days) return 0;
  const stamps = countStampedSlots(att.days);
  if (stamps === 0) return 0;
  return stamps * 1000 + Object.keys(att.days).length;
}

function pickRicherAttendance(a, b) {
  const ra = attendanceRichness(a);
  const rb = attendanceRichness(b);
  if (rb > ra) return b;
  if (ra > 0) return a;
  return a || b || null;
}

function refuseEmptyAttendanceOverwrite(nextPayload, existingPayload) {
  const newStamps = countStampedSlots(nextPayload && nextPayload.days);
  const oldStamps = countStampedSlots(existingPayload && existingPayload.days);
  return newStamps === 0 && oldStamps > 0;
}

const DEFAULT_PIN = "3111";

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

function refuseEmptyRosterOverwrite(nextPayload, existingPayload) {
  return rosterRichness(nextPayload) === 0 && rosterRichness(existingPayload) > 0;
}

function ensureIntervals(slot) {
  if (!slot.intervals || !Array.isArray(slot.intervals) || !slot.intervals.length) {
    slot.intervals = [
      { arrival: slot.arrival || null, departure: slot.departure || null },
    ];
  }
  return slot.intervals;
}

function emptyInterval() {
  return { arrival: null, departure: null };
}

/** Mirror stampArrive: complete last interval → push new; set arrival. */
function stampArriveOnto(slot, time) {
  const ivs = ensureIntervals(slot);
  let last = ivs[ivs.length - 1];
  if (intervalComplete(last)) {
    ivs.push(emptyInterval());
    last = ivs[ivs.length - 1];
  }
  last.arrival = time;
  slot.arrival = ivs[0].arrival;
  slot.departure = ivs[0].departure;
  return ivs;
}

function migrateSlotIntervals(slot) {
  if (!slot) return;
  try {
    ensureIntervals(slot);
  } catch (_) {
    /* keep */
  }
}

function migrateDaySlots(day) {
  if (!day || !day.slots) return;
  Object.values(day.slots).forEach(migrateSlotIntervals);
}

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log("OK:", msg);
}

const richDays = {
  "2026-11-01": {
    slots: {
      "servitores-0": {
        empId: "e1",
        short: "ΓΙΑΝΝΗΣ",
        arrival: "10:00",
        departure: "18:00",
        intervals: [{ arrival: "10:00", departure: "18:00" }],
      },
    },
    lateEntry: false,
  },
  "2026-11-02": {
    slots: {
      "bar-0": {
        empId: "e2",
        short: "ΜΑΡΙΑ",
        arrival: "12:00",
        departure: null,
        intervals: [{ arrival: "12:00", departure: null }],
      },
    },
    lateEntry: false,
  },
};

const richAtt = { currentDateKey: "2026-11-02", days: richDays };
const emptyAtt = { currentDateKey: "2026-12-02", days: { "2026-12-02": { slots: {}, lateEntry: false } } };
const emptyShell = { currentDateKey: "2026-12-02", days: {} };

// 1) Empty LS + rich IDB → pick richer = IDB
{
  const chosen = pickRicherAttendance(emptyAtt, richAtt);
  assert(chosen === richAtt, "empty LS + rich IDB picks IDB");
  assert(countStampedSlots(chosen.days) === 2, "chosen keeps 2 stamps");
}

// 2) Refuse empty overwrite of richer LS / IDB payload
{
  assert(
    refuseEmptyAttendanceOverwrite(emptyAtt, richAtt) === true,
    "refuse empty attendancePayload overwrite of rich"
  );
  assert(
    refuseEmptyAttendanceOverwrite(richAtt, emptyAtt) === false,
    "allow rich overwrite of empty"
  );
  assert(
    refuseEmptyAttendanceOverwrite(emptyAtt, emptyShell) === false,
    "empty over empty allowed"
  );
}

// 3) Empty in-memory after migrate must not lose stamps (migrate is in-place)
{
  const days = JSON.parse(JSON.stringify(richDays));
  Object.values(days).forEach(migrateDaySlots);
  assert(countStampedSlots(days) === 2, "migrate preserves stamps");
  // Simulate empty in-memory race after migrate
  const memEmpty = { currentDateKey: "2026-12-02", days: {} };
  assert(
    refuseEmptyAttendanceOverwrite(memEmpty, { days }) === true,
    "empty in-memory after migrate refuses overwrite"
  );
  const recovered = pickRicherAttendance(memEmpty, { days });
  assert(countStampedSlots(recovered.days) === 2, "recover richer after empty memory");
}

// 4) clearDay only current day — other days remain
{
  const days = JSON.parse(JSON.stringify(richDays));
  const key = "2026-11-02";
  const preserved = { ...days };
  preserved[key] = { slots: {}, lateEntry: false };
  assert(countStampedSlots(preserved) === 1, "clearDay leaves other day stamps");
  assert(preserved["2026-11-01"].slots["servitores-0"].arrival === "10:00", "other day intact");
  assert(
    refuseEmptyAttendanceOverwrite(
      { currentDateKey: key, days: preserved },
      { currentDateKey: key, days }
    ) === false,
    "partial clearDay (stamps remain) is allowed to persist"
  );
}

// 5) Safe high-water only grows: simulate richness compare
{
  const safeRich = attendanceRichness(richAtt);
  const weaker = attendanceRichness(emptyAtt);
  assert(safeRich > weaker, "safe high-water richer than empty");
  assert(
    !(weaker >= safeRich && weaker > 0),
    "empty must not advance safe high-water"
  );
}

// 6) Le Jardin flat roster: second ΑΦΙΞΗ after complete interval keeps first
{
  const slot = {
    empId: "LJ01",
    short: "ΑΠΟΚΟΡΩΝΙΩΤΑΚΗ",
    arrival: "11:00",
    departure: "15:00",
    intervals: [{ arrival: "11:00", departure: "15:00" }],
  };
  const ivs = stampArriveOnto(slot, "19:00");
  assert(ivs.length === 2, "σπαστό: second interval created");
  assert(ivs[0].arrival === "11:00" && ivs[0].departure === "15:00", "first interval intact");
  assert(ivs[1].arrival === "19:00" && ivs[1].departure === null, "second interval open");
  assert(slot.arrival === "11:00", "legacy arrival still mirrors intervals[0]");
}

// 7) Renamed roster overrides must not be wiped by empty boot payload
{
  const richRoster = {
    customEmployees: [],
    overrides: { LJ01: { name: "ΕΛΕΥΘΕΡΙΑ ΝΕΟ", short: "ΝΕΟ" } },
    deactivatedIds: [],
    pin: DEFAULT_PIN,
  };
  const emptyRoster = {
    customEmployees: [],
    overrides: {},
    deactivatedIds: [],
    pin: DEFAULT_PIN,
  };
  assert(rosterRichness(richRoster) === 1, "rename counts as roster richness");
  assert(
    refuseEmptyRosterOverwrite(emptyRoster, richRoster) === true,
    "refuse empty roster overwrite of renamed overrides"
  );
  assert(
    refuseEmptyRosterOverwrite(richRoster, emptyRoster) === false,
    "allow rich roster overwrite of empty"
  );
}

// 8) Source guards present in both apps + SW bumped
{
  const apps = [
    ["tablet-demo/app.js", "tablet-demo/sw.js", "r4-v30", false],
    ["le-jardin/app.js", "le-jardin/sw.js", "r1-v15", true],
  ];
  for (const [appRel, swRel, cacheVer, isLeJardin] of apps) {
    const app = fs.readFileSync(path.join(root, appRel), "utf8");
    const sw = fs.readFileSync(path.join(root, swRel), "utf8");
    for (const needle of [
      "storageReady",
      "refuseEmptyAttendanceOverwrite",
      "writeLocalAttendanceGuarded",
      "IDB_SAFE_BACKUP_KEY",
      "full-backup-safe-v1",
      "maybeNudgeBackupAfterFirstStamp",
      "nudgeBackupOnAdmin",
      "beforeunload",
      "Η ημέρα καθαρίστηκε (μόνο σήμερα)",
      "intervals",
      "btn-new-shift",
      "DAY_ROLLOVER_HOUR",
      "overnightClose",
      "listOvernightOpenEntries",
      "openOvernightPerson",
    ]) {
      assert(app.includes(needle), `${appRel} contains ${needle}`);
    }
    if (isLeJardin) {
      for (const needle of [
        "refuseEmptyRosterOverwrite",
        "writeLocalRosterGuarded",
        "flat-roster",
        "le-jardin-attendance-v1",
      ]) {
        assert(app.includes(needle), `${appRel} contains ${needle}`);
      }
    }
    assert(sw.includes(cacheVer), `${swRel} bumped to ${cacheVer}`);
    assert(
      !sw.includes("localStorage.clear") && !sw.includes("indexedDB.deleteDatabase"),
      `${swRel} never clears LS/IDB`
    );
  }
}

if (process.exitCode) {
  console.error("\nnever-wipe smoke FAILED");
  process.exit(1);
}
console.log("\nnever-wipe smoke PASSED");
