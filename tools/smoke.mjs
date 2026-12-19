/* Browser smoke test for the audit fixes.
   Serves the project over HTTP (service workers need a real origin) and drives
   the real UI with Chrome. Run: node tools/smoke.mjs */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { findChrome, loadChromium } from "./browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const chromium = loadChromium();
const chromePath = findChrome();
if (!chromePath) {
  console.error("Chrome was not found. Set CHROME_PATH to your Chrome executable.");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const rel = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = join(ROOT, rel.replace(/^\/+/, ""));
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] || "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}/`;

const DEBUG_PORT = 9371;
const chrome = spawn(
  chromePath,
  [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${join(tmpdir(), `mct-smoke-${process.pid}`)}`,
    "--headless=new",
    "--no-sandbox",
    "--no-first-run",
    "--disable-dev-shm-usage",
    "about:blank",
  ],
  { detached: true, stdio: "ignore" },
);
chrome.unref();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i += 1) {
  try {
    const r = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    if (r.ok) break;
  } catch {
    /* retry */
  }
  await wait(200);
}

const results = [];
const check = (name, pass, extra = "") => {
  results.push({ name, pass, extra });
  console.log(
    `${pass ? "  OK  " : " FAIL "} ${name}${extra ? ` — ${extra}` : ""}`,
  );
};

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
const ctx = browser.contexts()[0] ?? (await browser.newContext());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text().slice(0, 200));
});

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });

// 1. Route status live region announces navigation.
await page.click('.nav-link[data-route="members"]');
await wait(400);
const status = await page.locator("#route-status").innerText();
check("route-status announces page", status.includes("اعضا"), status);

// 2. Header theme button exposes aria-pressed and stays in sync with Settings.
const pressedBefore = await page.getAttribute("#theme-toggle", "aria-pressed");
await page.click("#theme-toggle");
await wait(300);
const pressedAfter = await page.getAttribute("#theme-toggle", "aria-pressed");
check(
  "theme toggle flips aria-pressed",
  pressedBefore !== pressedAfter,
  `${pressedBefore} -> ${pressedAfter}`,
);

await page.click('.nav-link[data-route="settings"]');
await page.waitForSelector(".segmented", { timeout: 5000 });
const themeNow = await page.evaluate(
  () => document.documentElement.dataset.theme,
);
// Click the opposite theme segment inside the first segmented control.
await page.evaluate(() => {
  const seg = document.querySelector(".segmented");
  const target = [...seg.querySelectorAll(".segmented__item")].find(
    (b) => !b.classList.contains("is-active"),
  );
  target.click();
});
await wait(400);
const pressedAfterSettings = await page.getAttribute(
  "#theme-toggle",
  "aria-pressed",
);
const themeChanged = await page.evaluate(
  () => document.documentElement.dataset.theme,
);
const expectedPressed = themeChanged === "dark" ? "true" : "false";
check(
  "settings theme keeps header in sync",
  pressedAfterSettings === expectedPressed,
  `theme=${themeChanged} aria-pressed=${pressedAfterSettings} (was ${themeNow})`,
);

// 3. Birthday validation: 31 Farvardin is kept, impossible dates are rejected.
await page.click('.nav-link[data-route="members"]');
await page.waitForSelector(".btn", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("افزودن عضو"))
    .click(),
);
await page.waitForSelector(".dialog--form", { timeout: 5000 });
await page.fill('.dialog--form input[type="text"]', "علی تستی");
await page.fill('.dialog--form input[type="tel"]', "۰۹۱۲۳۴۵۶۷۸۹");
// Open the Jalali picker and select Farvardin (always 31 days) via the month
// dropdown, then pick day 31. This also exercises the new year/month selectors.
await page.click('.dialog--form .date-trigger');
await page.waitForSelector('.datepicker__grid', { timeout: 5000 });

const hasYearSelect = await page.locator('.datepicker__select--year').count();
check('picker exposes a year selector', hasYearSelect === 1, String(hasYearSelect));
const yearOptionCount = await page.locator('.datepicker__select--year option').count();
check('year selector has a usable range', yearOptionCount > 10, `${yearOptionCount} years`);

await page.selectOption('.datepicker__select:not(.datepicker__select--year)', '1');
await wait(150);
const monthLabel = await page.locator('.datepicker__select:not(.datepicker__select--year) option:checked').innerText();

const dayClicked = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.datepicker__day')];
  const b = btns.find((x) => x.textContent.trim() === '۳۱');
  if (!b) return false;
  b.click();
  return true;
});
check('picker offers day 31 in Farvardin', dayClicked, monthLabel);
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(600);

const saved = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  const m = d?.members?.find((x) => x.name === "علی تستی");
  return m ? { phone: m.phone, birth: m.birth } : null;
});
check("member saved", !!saved, JSON.stringify(saved));
check(
  "Persian phone normalised to latin",
  saved?.phone === "09123456789",
  saved?.phone,
);
check(
  "31-day birthday preserved (not clamped to 29)",
  saved?.birth?.jd === 31,
  JSON.stringify(saved?.birth),
);

// 4. Period change must not lose member data (atomic startNewPeriod).
await page.evaluate(() => {
  const btns = [...document.querySelectorAll("button")];
  const b = btns.find((x) => x.textContent.includes("دوره جدید"));
  if (b) b.click();
});
await page.waitForSelector(".dialog--form .period-row", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(700);
const afterPeriod = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  const m = d?.members?.find((x) => x.name === "علی تستی");
  return {
    name: m?.name,
    phone: m?.phone,
    jd: m?.birth?.jd,
    periods: d?.periods?.length,
  };
});
check(
  "member intact after new period",
  afterPeriod.name === "علی تستی" && afterPeriod.jd === 31,
  JSON.stringify(afterPeriod),
);
check(
  "period archived",
  afterPeriod.periods === 1,
  String(afterPeriod.periods),
);

// 5. Offline: the service worker must serve the shell with the network down.
await ctx.setOffline(true);
await page.reload({ waitUntil: "domcontentloaded" });
await wait(1200);
const offlineOk = await page.locator(".nav-link").count();
const offlineTitle = await page
  .locator(".page-title")
  .innerText()
  .catch(() => "");
check(
  "app loads offline from cache",
  offlineOk === 8 && !!offlineTitle,
  `${offlineOk} nav links, "${offlineTitle}"`,
);
await ctx.setOffline(false);

check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));

// 6. Door mode: the bulk «همه حاضرند» action must record everyone still pending.
await ctx.setOffline(false);
await page.evaluate(() => {
  localStorage.setItem("mct:data", JSON.stringify({
    version: 1, sessions: [], payments: [], homeworks: [], classSchedule: [],
    periods: [], meta: {},
    members: [
      { id: "m1", name: "الف", phone: "09120000001", roles: [], birth: null, note: "", active: true },
      { id: "m2", name: "ب", phone: "09120000002", roles: [], birth: null, note: "", active: true },
      { id: "m3", name: "ج", phone: "09120000003", roles: [], birth: null, note: "", active: true },
    ],
  }));
});
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="attendance"]');
await page.waitForSelector(".attend-card", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("حالت پشت در"))
    .click(),
);
await page.waitForSelector(".door-screen", { timeout: 5000 });
const doorCards = await page.locator(".door-card").count();
check("door mode lists all members", doorCards === 3, String(doorCards));

await page.evaluate(() =>
  [...document.querySelectorAll(".door__footer button")]
    .find((b) => b.textContent.includes("همه حاضرند"))
    .click(),
);
await page.waitForSelector(".dialog", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.textContent.includes("حاضرند"))
    .click(),
);
await wait(500);
const allPresent = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  const slot2 = d?.sessions?.[0]?.slots?.["2"] || {};
  const ids = Object.keys(slot2);
  return { count: ids.length, allPresent: ids.every((k) => slot2[k].status === "present") };
});
check("bulk action records everyone present", allPresent.count === 3 && allPresent.allPresent,
  JSON.stringify(allPresent));

// Tapping one card must not rebuild the whole list.
const beforeTap = await page.evaluate(() => {
  document.querySelectorAll(".door-card")[0].dataset.probe = "kept";
  return document.querySelectorAll(".door-card").length;
});
await page.evaluate(() => {
  const btn = [...document.querySelectorAll(".door-card")[1].querySelectorAll(".door-btn")]
    .find((b) => b.textContent.includes("غایب"));
  btn.click();
});
await wait(300);
const afterTap = await page.evaluate(() => ({
  probe: document.querySelectorAll(".door-card")[0]?.dataset.probe,
  count: document.querySelectorAll(".door-card").length,
}));
check("door tap re-renders one card, not the list",
  afterTap.probe === "kept" && afterTap.count === beforeTap, JSON.stringify(afterTap));

check("no console errors after upgrades", errors.length === 0, errors.slice(0, 3).join(" | "));

// 7. Reminders: create one, confirm it is persisted and rendered.
await page.evaluate(() => localStorage.removeItem("mct:data"));
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="reminders"]');
await page.waitForSelector(".page-title", { timeout: 5000 });
const remindersEmpty = await page.locator(".empty-state").count();
check("reminders page shows empty state", remindersEmpty === 1, String(remindersEmpty));

await page.locator(".empty-state button").first().click();
await page.waitForSelector(".dialog--form", { timeout: 5000 });
await page.fill('.dialog--form input[type="text"]', "واریز شهریه");
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(500);
const remState = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  return { count: d?.reminders?.length, title: d?.reminders?.[0]?.title, hasAt: !!d?.reminders?.[0]?.at };
});
check("reminder persisted", remState.count === 1 && remState.hasAt, JSON.stringify(remState));
const remCards = await page.locator(".list-item").count();
check("reminder rendered in list", remCards >= 1, String(remCards));

// 8. Avatar: initials fallback renders for a member without a photo.
await page.click('.nav-link[data-route="members"]');
await page.waitForSelector(".btn", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("افزودن عضو"))
    .click(),
);
await page.waitForSelector(".dialog--form", { timeout: 5000 });
const hasPicker = await page.locator(".avatar-picker").count();
check("member form has avatar picker", hasPicker === 1, String(hasPicker));
const initials = await page.locator(".avatar-picker .avatar__initials").innerText();
check("avatar picker shows initials fallback", initials.trim().length > 0, initials);

await page.fill('.dialog--form input[type="text"]', "مریم احمدی");
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(500);
const avatarHue = await page.evaluate(() => {
  const a = document.querySelector(".list-item .avatar");
  return a ? { initials: a.textContent.trim(), hue: a.style.getPropertyValue("--avatar-hue") } : null;
});
check("member list renders an avatar", !!avatarHue && avatarHue.initials.length > 0,
  JSON.stringify(avatarHue));

check("no console errors after new features", errors.length === 0, errors.slice(0, 3).join(" | "));

// 9. Events: create a seminar and confirm it is persisted and rendered.
await page.evaluate(() => localStorage.removeItem("mct:data"));
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="events"]');
await page.waitForSelector(".page-title", { timeout: 5000 });
const eventEmpty = await page.locator(".empty-state").count();
check("events page shows empty state", eventEmpty === 1, String(eventEmpty));

await page.locator(".empty-state button").first().click();
await page.waitForSelector(".dialog--form", { timeout: 5000 });
await page.fill('.dialog--form input[type="text"]', "سمینار تستی");

// The date is required: the picker lives inside the form.
await page.click('.dialog--form .date-trigger');
await page.waitForSelector('.datepicker__grid', { timeout: 5000 });
await page.locator('.datepicker__day:not(.datepicker__day--muted)').first().click();
await wait(200);

await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(500);
const eventState = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  const e = d?.events?.[0];
  return { count: d?.events?.length, title: e?.title, type: e?.type, hasDate: !!e?.jy };
});
check("event persisted with a type and date",
  eventState.count === 1 && eventState.type === "seminar" && eventState.hasDate,
  JSON.stringify(eventState));
const eventCards = await page.locator(".event-card").count();
check("event rendered as a card", eventCards === 1, String(eventCards));

// Editing must update in place, not add a second event.
await page.evaluate(() => {
  const card = document.querySelector(".event-card");
  const btn = [...card.querySelectorAll("button")].find((b) => b.textContent.includes("ویرایش"));
  btn.click();
});
await page.waitForSelector(".dialog--form", { timeout: 5000 });
await page.fill('.dialog--form input[type="text"]', "سمینار ویرایش‌شده");
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(500);
const afterEventEdit = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  return { count: d?.events?.length, title: d?.events?.[0]?.title };
});
check("event edit updates in place",
  afterEventEdit.count === 1 && afterEventEdit.title === "سمینار ویرایش‌شده",
  JSON.stringify(afterEventEdit));

check("no console errors after events", errors.length === 0, errors.slice(0, 3).join(" | "));

// 10. The birthday picker must reach decades back, not just the last 15 years.
await page.evaluate(() => localStorage.removeItem("mct:data"));
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="members"]');
await page.waitForSelector(".btn", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("افزودن عضو"))
    .click(),
);
await page.waitForSelector(".dialog--form", { timeout: 5000 });
await page.click('.dialog--form .date-trigger');
await page.waitForSelector('.datepicker__grid', { timeout: 5000 });

// Type a birth year 70 years back and confirm the view jumps there.
const yearInput = page.locator('.datepicker__year-input');
const hasYearInput = await yearInput.count();
check('birthday picker has a year entry field', hasYearInput === 1, String(hasYearInput));

await yearInput.fill('۱۳۳۵');
await yearInput.press('Enter');
await wait(300);
const jumpedYear = await page.locator('.datepicker__select--year').inputValue();
check('year entry jumps to an old birth year', jumpedYear === '1335', jumpedYear);

// An out-of-range year must be refused rather than silently accepted.
await yearInput.fill('۱۲۰۰');
await yearInput.press('Enter');
await wait(200);
const afterBadYear = await page.locator('.datepicker__select--year').inputValue();
check('out-of-range year is refused', afterBadYear === '1335', afterBadYear);

// Pick a day and save, then confirm the stored birth is the old year.
await page.locator('.datepicker__day:not(.datepicker__day--muted)').first().click();
await wait(200);
await page.fill('.dialog--form input[type="text"]', 'عضو مسن');
await page.evaluate(() =>
  [...document.querySelectorAll(".dialog__actions button")]
    .find((b) => b.type === "submit")
    .click(),
);
await wait(500);
const storedBirth = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("mct:data") || "null");
  const m = d?.members?.find((x) => x.name === "عضو مسن");
  return m?.birth || null;
});
check('old birth year is saved', storedBirth?.jy === 1335, JSON.stringify(storedBirth));

check("no console errors after calendar fix", errors.length === 0, errors.slice(0, 3).join(" | "));

// 11. Timer: firing, reload persistence and clean teardown when leaving.
await page.evaluate(() => {
  localStorage.removeItem("mct:data");
  localStorage.removeItem("mct:timer-target");
  localStorage.removeItem("mct:timer-fired");
});
const schedule = await page.evaluate(() => {
  const start = new Date(Date.now() + 14 * 60000);
  const weekday = (start.getDay() + 1) % 7;
  const pad = (n) => String(n).padStart(2, "0");
  const startStr = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  localStorage.setItem("mct:data", JSON.stringify({
    version: 3, sessions: [], payments: [], homeworks: [], periods: [], reminders: [],
    events: [], meta: {},
    classSchedule: [{ id: "c1", weekday, start: startStr, end: startStr }],
    members: [
      { id: "m1", name: "الف", phone: "09120000001", roles: [], birth: null, note: "", active: true },
    ],
  }));
  return { weekday, startStr };
});
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="attendance"]');
await page.waitForSelector(".attend-card", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("تایمر پشت در"))
    .click(),
);
await page.waitForSelector(".timer-screen", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll(".timer-screen button")]
    .find((b) => b.textContent.includes("شروع تایمر"))
    .click(),
);
await page.waitForSelector(".alarm-overlay", { timeout: 5000 });
const alarmText = await page.locator(".alarm-overlay__message").innerText();
check(
  "catch-up alarm shows the 15-minute message",
  alarmText.includes("۱۵ دقیقه مانده"),
  alarmText,
);
const targetSaved = await page.evaluate(() => localStorage.getItem("mct:timer-target"));
check("timer target is persisted", !!targetSaved, targetSaved || "(none)");

await page.evaluate(() =>
  [...document.querySelectorAll(".alarm-overlay button")]
    .find((b) => b.textContent.includes("متوجه شدم"))
    .click(),
);
check("alarm overlay dismisses", (await page.locator(".alarm-overlay").count()) === 0);

// Reloading must keep the running timer without replaying the fired alarm.
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".nav-link", { timeout: 15000 });
await page.click('.nav-link[data-route="attendance"]');
await page.waitForSelector(".attend-card", { timeout: 5000 });
await page.evaluate(() =>
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("تایمر پشت در"))
    .click(),
);
await page.waitForSelector(".timer-screen", { timeout: 5000 });
const timerStatus = await page.locator(".timer__status").innerText();
const startLabel = await page.locator(".timer__controls .btn--primary").innerText();
const replayed = await page.locator(".alarm-overlay").count();
check(
  "timer resumes after reload without replaying the alarm",
  timerStatus.includes("در حال شمارش") && startLabel.includes("توقف") && replayed === 0,
  `${timerStatus} / "${startLabel.trim()}" / overlays=${replayed}`,
);

await page.evaluate(() =>
  [...document.querySelectorAll(".timer__controls button")]
    .find((b) => b.textContent.includes("توقف تایمر"))
    .click(),
);
await wait(200);
const afterStop = await page.evaluate(() => ({
  target: localStorage.getItem("mct:timer-target"),
  status: document.querySelector(".timer__status")?.textContent || "",
}));
check(
  "stopping the timer clears the persisted target",
  afterStop.target === null && afterStop.status.includes("متوقف شد"),
  JSON.stringify(afterStop),
);

await page.click(".timer__back");
await wait(300);
const afterBack = await page.evaluate(() => ({
  timer: document.querySelectorAll(".timer-screen").length,
  overlay: document.querySelectorAll(".alarm-overlay").length,
  route: location.hash,
}));
check(
  "leaving the timer removes the screen and any overlay",
  afterBack.timer === 0 && afterBack.overlay === 0 && afterBack.route === "#/attendance",
  JSON.stringify(afterBack),
);
check("no console errors after timer checks", errors.length === 0, errors.slice(0, 3).join(" | "));

const failed = results.filter((r) => !r.pass);
console.log(
  `\n${failed.length === 0 ? "ALL SMOKE CHECKS PASSED" : `${failed.length} SMOKE CHECK(S) FAILED`}\n`,
);

await browser.close().catch(() => {});
server.close();
try { process.kill(-chrome.pid); } catch { /* already gone */ }
// Force exit: the CDP connection and the detached Chrome can keep the event loop alive.
process.exit(failed.length === 0 ? 0 : 1);
