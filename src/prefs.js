/* ============================================================
   src/prefs.js — validated, backward-compatible local preferences
   The ONLY module that reads or writes the mct:prefs key.
   ============================================================ */
export const PREF_KEY = "mct:prefs";
const VALID_THEMES = ["light", "dark", "system"];
const VALID_FONT_SIZES = ["small", "medium", "large"];
const VALID_ACCENTS = ["violet", "blue", "teal", "rose"];
let cache = null;

function sanitize(value) {
  const next = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
  if (!VALID_THEMES.includes(next.theme)) delete next.theme;
  if (!VALID_FONT_SIZES.includes(next.fontSize)) delete next.fontSize;
  if (!VALID_ACCENTS.includes(next.accent)) delete next.accent;
  return next;
}
export function getPrefs() {
  if (cache) return cache;
  try { cache = sanitize(JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); }
  catch { cache = {}; }
  return cache;
}
export function setPrefs(patch) {
  const next = sanitize({ ...getPrefs(), ...(patch && typeof patch === "object" ? patch : {}) });
  cache = next;
  try { localStorage.setItem(PREF_KEY, JSON.stringify(next)); } catch { /* unavailable storage */ }
  return next;
}
export function getTheme() {
  const theme = getPrefs().theme;
  return VALID_THEMES.includes(theme) ? theme : "system";
}
export function getFontSize() {
  const size = getPrefs().fontSize;
  return VALID_FONT_SIZES.includes(size) ? size : "medium";
}
export function getAccentColor() {
  const accent = getPrefs().accent;
  return VALID_ACCENTS.includes(accent) ? accent : "violet";
}
export function applyTheme(theme = getTheme()) {
  const preference = VALID_THEMES.includes(theme) ? theme : "system";
  const prefersDark = !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const resolved = preference === "system" ? (prefersDark ? "dark" : "light") : preference;
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#101121" : "#5b5bd6");
  return resolved;
}
export function applyAccentColor(accent = getAccentColor()) {
  document.documentElement.dataset.accent = VALID_ACCENTS.includes(accent) ? accent : "violet";
  return document.documentElement.dataset.accent;
}
export function applyFontSize(size = getFontSize()) {
  if (size === "small" || size === "large") document.documentElement.dataset.fontsize = size;
  else document.documentElement.removeAttribute("data-fontsize");
}
export default { PREF_KEY, getPrefs, setPrefs, getTheme, getFontSize, getAccentColor, applyTheme, applyAccentColor, applyFontSize };
