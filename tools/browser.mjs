/* ============================================================
   tools/browser.mjs — shared Chrome automation helpers
   Used only by the local smoke/screenshot tools, never shipped.
   Finds the Playwright-compatible module and a Chrome binary
   without hard-coding any machine-specific paths.
   ============================================================ */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";

/**
 * Load a Playwright-compatible Chromium driver.
 * Looked up in the local project first, then in the environment:
 * `MCT_BROWSER_MODULE` may point at an installed package/path.
 */
export function loadChromium() {
  const require = createRequire(import.meta.url);
  const candidates = [
    process.env.MCT_BROWSER_MODULE,
    "patchright",
    "playwright-core",
    "playwright",
  ].filter(Boolean);
  for (const name of candidates) {
    try {
      const mod = require(name);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch {
      /* try the next candidate */
    }
  }
  throw new Error(
    "Chrome automation module not found. Install patchright or playwright-core, " +
      "or set MCT_BROWSER_MODULE to its path.",
  );
}

/**
 * Locate a Chrome/Chromium executable for the current platform.
 * `CHROME_PATH` (or `CHROME_BIN`) overrides the default locations.
 */
export function findChrome() {
  const candidates = [process.env.CHROME_PATH, process.env.CHROME_BIN];
  if (process.platform === "win32") {
    candidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium",
    );
  }
  return candidates.find((p) => p && existsSync(p)) || null;
}
