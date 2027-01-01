#!/usr/bin/env node
/**
 * Overnight / year-roll clock-out smoke for tablet-demo + le-jardin.
 * Business day still rolls at 05:00. Open arrivals from the previous
 * business day stay punchable; departure is saved on the shift that started.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/local/bin/google-chrome"].find(
    (p) => fs.existsSync(p)
  );

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log("OK:", msg);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.join(root, rel.replace(/^\//, ""));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

async function withPage(browser, port, appPath, storageKey, run) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.evaluateOnNewDocument(() => {
    const iso = sessionStorage.getItem("__TEST_NOW__");
    if (!iso) return;
    const frozen = new Date(iso).getTime();
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(frozen);
        else super(...args);
      }
      static now() {
        return frozen;
      }
    }
    window.Date = FakeDate;
  });
  const url = `http://127.0.0.1:${port}${appPath}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  // Keep IndexedDB from leaking stamps across cases on this origin.
  await page.evaluate(async () => {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    await Promise.all(
      dbs.map(
        (db) =>
          new Promise((resolve) => {
            const req = indexedDB.deleteDatabase(db.name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          })
      )
    );
  });

  async function setNow(iso) {
    await page.evaluate((value) => sessionStorage.setItem("__TEST_NOW__", value), iso);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__DEMO__ && window.__DEMO__.todayKey);
    // load() is async (IndexedDB); bindUi runs after it.
    await page.waitForFunction(() => {
      const btn = document.getElementById("btn-today");
      return !!(btn && window.__DEMO__ && window.__DEMO__.state);
    });
    await new Promise((r) => setTimeout(r, 400));
  }

  async function readDays() {
    return page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, storageKey);
  }

  try {
    await run({ page, setNow, readDays });
  } finally {
    await page.close();
  }
}

async function clickToday(page) {
  await page.click("#btn-today");
  await page.waitForSelector("#screen-day.active");
}

async function addFirstPerson(page, isLeJardin) {
  if (isLeJardin) {
    await page.click("#board .slot");
  } else {
    await page.click("#board .slot");
  }
  await page.waitForSelector("#picker.open .name-item");
  await page.click("#picker.open .name-item");
  await page.waitForSelector("#screen-person.active");
}

async function stampArrive(page) {
  await page.click("#btn-arrive");
  await page.waitForFunction(() => {
    const v = document.getElementById("person-arrive");
    return v && v.textContent && v.textContent !== "—";
  });
}

async function stampLeave(page) {
  await page.click("#btn-leave");
  await page.waitForFunction(() => {
    const v = document.getElementById("person-leave");
    return v && v.textContent && v.textContent !== "—";
  });
}

function slotIntervals(day) {
  const slots = (day && day.slots) || {};
  const first = Object.values(slots).find((s) => s && s.empId);
  if (!first) return [];
  if (Array.isArray(first.intervals) && first.intervals.length) return first.intervals;
  return [{ arrival: first.arrival || null, departure: first.departure || null }];
}

async function runApp(browser, port, cfg) {
  const { appPath, storageKey, isLeJardin, label } = cfg;
  await withPage(browser, port, appPath, storageKey, async ({ page, setNow, readDays }) => {
    // Year wrap: 1 Jan 04:30 still belongs to 31 Dec business day.
    await setNow("2027-01-01T04:30:00");
    const beforeRoll = await page.evaluate(() => window.__DEMO__.todayKey());
    assert(beforeRoll === "2026-12-31", `${label}: 04:30 on 1/1 stays business day 31/12`);

    await setNow("2026-12-31T20:00:00");
    await clickToday(page);
    await addFirstPerson(page, isLeJardin);
    await stampArrive(page);
    const afterArrive = await readDays();
    const eve = slotIntervals(afterArrive.days["2026-12-31"])[0];
    assert(eve && eve.arrival === "20:00" && !eve.departure, `${label}: 31/12 evening arrival saved`);

    // Split shift on the same evening: close first block, open second.
    await stampLeave(page);
    await page.click("#btn-new-shift");
    await stampArrive(page);
    const afterSplit = await readDays();
    const splitIvs = slotIntervals(afterSplit.days["2026-12-31"]);
    assert(splitIvs.length >= 2, `${label}: split shift created second interval`);
    assert(splitIvs[0].arrival && splitIvs[0].departure, `${label}: first interval kept`);
    assert(splitIvs[1].arrival && !splitIvs[1].departure, `${label}: second interval still open`);

    // After 05:00 on 1/1 the board rolls, but the open arrival stays punchable.
    await setNow("2027-01-01T05:05:00");
    assert(
      (await page.evaluate(() => window.__DEMO__.todayKey())) === "2027-01-01",
      `${label}: 05:05 on 1/1 is business day 1/1`
    );
    await clickToday(page);
    await page.waitForSelector("#overnight-board .overnight-slot");
    const overnightVisible = await page.$eval("#overnight-board", (el) => !el.hidden);
    assert(overnightVisible, `${label}: overnight open arrival visible after 05:00 roll`);

    await setNow("2027-01-01T07:00:00");
    await clickToday(page);
    await page.waitForSelector("#overnight-board .overnight-slot");
    await page.click("#overnight-board .overnight-slot");
    await page.waitForSelector("#screen-person.active");
    const banner = await page.$eval("#person-overnight-banner", (el) => el.hidden);
    assert(!banner, `${label}: overnight person banner shown`);
    await stampLeave(page);
    const afterLeave = await readDays();
    const closed = slotIntervals(afterLeave.days["2026-12-31"]);
    assert(closed[0].arrival && closed[0].departure, `${label}: first 31/12 interval still complete`);
    assert(closed[1].arrival && closed[1].departure === "07:00", `${label}: 07:00 departure saved on 31/12 shift`);
    const jan1 = afterLeave.days["2027-01-01"];
    const jan1Open = jan1 ? slotIntervals(jan1).some((iv) => iv.arrival && !iv.departure) : false;
    assert(!jan1Open, `${label}: overnight leave was not stored as a 1/1 arrival`);

    // New arrival on 1/1 still works after the overnight close.
    await page.click("#btn-back-day");
    await page.waitForSelector("#screen-day.active");
    await addFirstPerson(page, isLeJardin);
    await stampArrive(page);
    const afterNew = await readDays();
    const neu = slotIntervals(afterNew.days["2027-01-01"])[0];
    assert(neu && neu.arrival === "07:00" && !neu.departure, `${label}: new 1/1 arrival works`);
    const stillClosed = slotIntervals(afterNew.days["2026-12-31"]);
    assert(
      stillClosed[1].departure === "07:00",
      `${label}: 31/12 departure unchanged after new 1/1 arrival`
    );

    // Soft reload must keep stamps (never wipe).
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__DEMO__ && window.__DEMO__.todayKey);
    const afterReload = await readDays();
    assert(
      slotIntervals(afterReload.days["2026-12-31"])[1].departure === "07:00",
      `${label}: reload keeps 31/12 departure`
    );
    assert(
      slotIntervals(afterReload.days["2027-01-01"])[0].arrival === "07:00",
      `${label}: reload keeps 1/1 arrival`
    );
  });
}

const { server, port } = await startServer();
if (!CHROME) {
  console.error("No Chrome binary found");
  process.exit(1);
}
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});

try {
  await runApp(browser, port, {
    label: "STORE 311",
    appPath: "/tablet-demo/",
    storageKey: "parousiologio-offline-demo-v2",
    isLeJardin: false,
  });
  await runApp(browser, port, {
    label: "Le Jardin",
    appPath: "/le-jardin/",
    storageKey: "le-jardin-attendance-v1",
    isLeJardin: true,
  });
} finally {
  await browser.close();
  server.close();
}

if (process.exitCode) {
  console.error("\novernight clock-out smoke FAILED");
  process.exit(1);
}
console.log("\novernight clock-out smoke PASSED");
