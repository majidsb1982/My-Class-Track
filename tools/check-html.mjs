#!/usr/bin/env node
/* ============================================================
   tools/check-html.mjs — dependency-free PWA markup assertions
   Run with:  node tools/check-html.mjs
   Exits non-zero (1) when a required tag / manifest field is missing.
   No npm packages: the checks are plain string/regex lookups.
   ============================================================ */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const failures = [];
const passes = [];

/** Assert that `pattern` matches `text`, otherwise record a failure. */
function expect(name, text, pattern) {
  const ok =
    typeof pattern === "boolean"
      ? pattern
      : pattern instanceof RegExp
        ? pattern.test(text)
        : text.includes(pattern);
  if (ok) passes.push(name);
  else failures.push(name);
}

let html;
let manifestRaw;
let styles;
let ui;
let reports;
let homework;
let offlineHtml;
let portableBuilder;
let pagesWorkflow;
let readme;
let nojekyll;
let app;
let home;
let members;
let store;
let prefs;
let settings;
try {
  html = readFileSync(resolve(ROOT, "index.html"), "utf8");
  manifestRaw = readFileSync(resolve(ROOT, "manifest.webmanifest"), "utf8");
  styles = readFileSync(resolve(ROOT, "src/styles.css"), "utf8");
  ui = readFileSync(resolve(ROOT, "src/ui.js"), "utf8");
  reports = readFileSync(resolve(ROOT, "src/reports.js"), "utf8");
  homework = readFileSync(resolve(ROOT, "src/pages/homework.js"), "utf8");
  offlineHtml = readFileSync(resolve(ROOT, "offline.html"), "utf8");
  portableBuilder = readFileSync(resolve(ROOT, "tools/build-single-file.mjs"), "utf8");
  pagesWorkflow = readFileSync(resolve(ROOT, ".github/workflows/pages.yml"), "utf8");
  readme = readFileSync(resolve(ROOT, "README.md"), "utf8");
  nojekyll = readFileSync(resolve(ROOT, ".nojekyll"), "utf8");
  app = readFileSync(resolve(ROOT, "src/app.js"), "utf8");
  home = readFileSync(resolve(ROOT, "src/pages/home.js"), "utf8");
  members = readFileSync(resolve(ROOT, "src/pages/members.js"), "utf8");
  store = readFileSync(resolve(ROOT, "src/store.js"), "utf8");
  prefs = readFileSync(resolve(ROOT, "src/prefs.js"), "utf8");
  settings = readFileSync(resolve(ROOT, "src/pages/settings.js"), "utf8");
} catch (err) {
  console.error("✖ فایل‌های پروژه خوانده نشد:", err.message);
  process.exit(1);
}

/* ---------- GitHub Pages root deployment ---------- */
expect("Pages root marker exists and is empty", nojekyll, "");
expect("Pages workflow validates root index", pagesWorkflow, /test -f index\.html/);
expect("Pages workflow validates app entry module", pagesWorkflow, /test -f src\/app\.js/);
expect("Pages workflow uploads repository root", pagesWorkflow, /uses: actions\/upload-pages-artifact@v3[\s\S]*?path: \./);
expect("Pages workflow deploys uploaded artifact", pagesWorkflow, /uses: actions\/deploy-pages@v4/);
expect("README CI badge targets main workflow", readme, /actions\/workflows\/ci\.yml\/badge\.svg\?branch=main/);
expect("README Deploy badge targets main workflow", readme, /actions\/workflows\/pages\.yml\/badge\.svg\?branch=main/);
expect("README badge links use valid technology heading", readme, /dependencies-0-[^)]*\)\]\(#فناوریها\)/);
expect("Home has no autofocus attribute", home, !/\bautofocus\b/i.test(home));
expect("Home startup does not programmatically focus main", app, /if \(focusMain && route\.id !== 'home'\) main\.focus/);
expect("bulk member screen exposes select-all control", members, "انتخاب همه");
expect("bulk member screen exposes clear-selection control", members, "پاک‌کردن انتخاب");
expect("bulk member screen calls store action", members, /bulkUpdateMemberRoles\(ids, roles\)/);
expect("member list supports six sort keys", members, /firstName.*lastName.*birth.*age.*birthMonth.*phone/);
expect("member form separates first and last name", members, /label: 'نام خانوادگی'/);
expect("WhatsApp action falls back to phone", members, /m\.whatsapp \|\| m\.phone/);
expect("birthday year list spans the complete allowed range", ui, /const windowStart = isBirth \? MIN_YEAR/);
expect("follow-up queues expose bulk return", readFileSync(resolve(ROOT, "src/pages/door.js"), "utf8"), /returnAllRound2/);
expect("payment queue exposes bulk return", readFileSync(resolve(ROOT, "src/pages/payment.js"), "utf8"), /بازگردانی همه به صف پرداخت‌نشده/);
expect("bulk role action enforces members permission", store, /export function bulkUpdateMemberRoles\(memberIds, roles\) \{[\s\S]*?requirePermission\('members'\)/);
expect("preferences support System theme", prefs, /VALID_THEMES = \["light", "dark", "system"\]/);
expect("preferences validate accent presets", prefs, /VALID_ACCENTS = \["violet", "blue", "teal", "rose"\]/);
expect("settings expose System theme and accent controls", settings, /key: 'system'[\s\S]*?رنگ تأکیدی/);
expect("font loading is offline-first", styles, !/https?:\/\/(?:cdn\.)?jsdelivr\.net|fonts\.googleapis\.com/i.test(styles));
expect("safe-area and scroll protections exist", styles, /env\(safe-area-inset-bottom[\s\S]*?overscroll-behavior: contain/);
expect("interactive controls meet touch minimum", styles, /--touch-min: 46px/);


/* ---------- index.html head ---------- */
expect('html lang="fa"', html, /<html[^>]*\blang="fa"/);
expect('html dir="rtl"', html, /<html[^>]*\bdir="rtl"/);
expect("static English brand text is isolated", html,
  /<span class="app-title__mark"[^>]*><bdi dir="ltr">MCT<\/bdi><\/span>[\s\S]*?<h1 class="app-title__text"><bdi dir="ltr">My-Class-Track<\/bdi><\/h1>/);
expect('offline html lang="fa" dir="rtl"', offlineHtml, /<html lang="fa" dir="rtl">/);
expect('portable html lang="fa" dir="rtl"', portableBuilder, /<html lang="fa" dir="rtl">/);
expect("charset UTF-8", html, /<meta\s+charset="UTF-8"/i);
expect("viewport meta", html, /<meta[^>]*name="viewport"/);
expect(
  "theme-color meta",
  html,
  /<meta[^>]*name="theme-color"[^>]*content="#[0-9a-fA-F]{6}"/,
);
expect("title My-Class-Track", html, /<title>My-Class-Track<\/title>/);
expect(
  "manifest link",
  html,
  /<link[^>]*rel="manifest"[^>]*href="manifest\.webmanifest"/,
);
expect("icon 192", html, /rel="icon"[^>]*icon-192\.png[^>]*sizes="192x192"/);
expect("apple-touch-icon", html, /rel="apple-touch-icon"/);
expect("styles.css link", html, /href="src\/styles\.css"/);
expect(
  "app.js module script",
  html,
  /<script[^>]*type="module"[^>]*src="src\/app\.js"/,
);
expect("noscript warning", html, /<noscript>/);
expect("skip link", html, /class="skip-link"/);
expect("no aria-live on main", html, !/<main[^>]*aria-live/.test(html));
expect("route-status live region", html, /id="route-status"[^>]*role="status"/);

/* ---------- RTL and mixed-direction behavior ---------- */
expect("mixed Latin/numeric text is wrapped in bdi auto", ui,
  /if \(\/\[A-Za-z0-9\]\/\.test\(text\)\) \{\s*const isolate = document\.createElement\('bdi'\);[\s\S]*?isolate\.dir = 'auto';[\s\S]*?isolate\.textContent = text;/);
expect("text fields default to auto direction", ui, /dir = type === 'tel' \? 'ltr' : 'auto'/);
expect("multiline user text defaults to auto direction", ui,
  /textAreaField\(\{[^}]*dir = 'auto'/s);
expect("numeric year field explicitly uses LTR direction", ui,
  /class: 'datepicker__year-input'[^}]*dir: 'ltr'/s);
expect("RTL stylesheet isolates auto-direction text", styles,
  /bdi,\s*\[dir="auto"\]\s*\{\s*unicode-bidi:\s*isolate;/);
expect("shared reports isolate member names and notes", reports,
  /const isolateBidi = \(value\) => `\\u2068[\s\S]*?\\u2069`/);
expect("attendance report excludes private notes", reports,
  !/record\?\.note/.test(reports));
expect("homework share text isolates user content", homework,
  /\\u2068\$\{hw\.text\}\\u2069/);
expect("numeric controls align in LTR reading order", styles,
  /input\[type="tel"\],[\s\S]*?input\[type="time"\],[\s\S]*?input\[inputmode="numeric"\]\s*\{\s*direction:\s*ltr;\s*text-align:\s*start;/);
expect("member cards wrap action controls on narrow screens", styles,
  /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.list-item--member\s*\{\s*flex-wrap:\s*wrap;\s*\}[\s\S]*?\.list-item--member \.list-item__body--avatar\s*\{\s*flex-basis:\s*100%;/);
expect("timer digits have no added letter spacing", styles,
  !/\.timer__time\s*\{[^}]*letter-spacing/s.test(styles));
expect("layout CSS avoids physical left/right properties", styles,
  !/\b(?:margin|padding|inset|border|scroll-margin|scroll-padding)-(?:left|right)\b|\b(?:left|right)\s*:/.test(styles));

/* ---------- manifest.webmanifest ---------- */
let manifest;
try {
  manifest = JSON.parse(manifestRaw);
} catch (err) {
  console.error("✖ manifest.webmanifest یک JSON معتبر نیست:", err.message);
  process.exit(1);
}

expect("manifest name", manifest.name, "My-Class-Track");
expect("manifest short_name", manifest.short_name, "My-Class-Track");
expect("manifest lang=fa", manifest.lang, "fa");
expect("manifest dir=rtl", manifest.dir, "rtl");
expect("manifest display=standalone", manifest.display, "standalone");
expect("manifest start_url", manifest.start_url, "./index.html");
expect("manifest theme_color", manifest.theme_color, /^#[0-9a-fA-F]{6}$/);
expect(
  "manifest background_color",
  manifest.background_color,
  /^#[0-9a-fA-F]{6}$/,
);

const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
if (!icons.some((i) => i.sizes === "192x192"))
  failures.push("manifest icon 192x192");
else passes.push("manifest icon 192x192");
if (!icons.some((i) => i.sizes === "512x512" && i.purpose === "any"))
  failures.push("manifest icon 512x512 (any)");
else passes.push("manifest icon 512x512 (any)");
if (!icons.some((i) => i.purpose === "maskable"))
  failures.push("manifest maskable icon");
else passes.push("manifest maskable icon");

/* ---------- report ---------- */
console.log(`✔ ${passes.length} بررسی موفق`);
if (failures.length) {
  console.error("✖ بررسی‌های ناموفق:");
  failures.forEach((name) => console.error(`   - ${name}`));
  process.exit(1);
}
console.log("همه بررسی‌های PWA درست است.");
