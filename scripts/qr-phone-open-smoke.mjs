#!/usr/bin/env node
/**
 * STORE 311 home QR must open this origin's phone.html and carry real punches.
 * Never encode a shop LAN URL. Never change the admin PIN.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log("OK:", msg);
}

const appJs = fs.readFileSync(path.join(root, "tablet-demo/app.js"), "utf8");
const phoneHtml = fs.readFileSync(path.join(root, "tablet-demo/phone.html"), "utf8");
const swJs = fs.readFileSync(path.join(root, "tablet-demo/sw.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(root, "tablet-demo/index.html"), "utf8");
const leJardinIndex = fs.readFileSync(path.join(root, "le-jardin/index.html"), "utf8");
const kioskHtml = fs.readFileSync(path.join(root, "kiosk/index.html"), "utf8");

assert(!appJs.includes("10.0.0.97"), "STORE 311 app.js has no shop LAN QR host");
assert(!appJs.includes("shopPhone"), "STORE 311 app.js does not force a shopPhone URL");
assert(appJs.includes("packPhonePunches"), "home QR packs real tablet punches");
assert(appJs.includes('phonePageBase() + "?h="'), "phone URL carries the punch snapshot");
assert(appJs.includes("renderHomeQr()"), "home QR refreshes after returning home");
assert(phoneHtml.includes("Οι ώρες μου"), "phone.html is the employee hours page");
assert(phoneHtml.includes("unpackPunches"), "phone.html reads punches from the scanned QR");
assert(phoneHtml.includes("σε βάρδια"), "open arrivals show as still on shift");
assert(phoneHtml.includes("parousiologio-offline-demo-v2"), "phone.html can read tablet storage on the same device");
assert(!phoneHtml.includes("localStorage.setItem(TABLET_KEY"), "phone.html never writes tablet attendance");
assert(swJs.includes("parousiologio-tablet-r4-v30"), "STORE 311 SW cache bumped for punch QR");
assert(swJs.includes("./phone.html"), "SW still precaches phone.html");
assert(indexHtml.includes('id="home-qr-img"'), "STORE 311 home still shows the phone QR");
assert(!leJardinIndex.includes("home-qr"), "Le Jardin has no home QR");
assert(!kioskHtml.toLowerCase().includes("qr"), "kiosk how-to has no QR");
assert(appJs.includes('const DEFAULT_PIN = "3111"'), "admin PIN stays 3111");

if (process.exitCode) {
  console.error("\nqr phone open smoke FAILED");
  process.exit(1);
}
console.log("\nqr phone open smoke PASSED");
