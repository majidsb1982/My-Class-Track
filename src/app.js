/* ============================================================
   src/app.js — Router, bootstrap, theme, service worker
   Phase 1: shell + navigation + theme + empty pages.
   Phase 2: Jalali calendar wired in (self-test + demo).
   ============================================================ */

import { el, clear, icon, hydrateStaticIcons, toast, confirmDialog } from './ui.js';
import { runSelfTest } from './jalali.js';
import { load as loadStore, subscribe as subscribeStore } from './store.js';
import {
  getPrefs, setPrefs, getTheme, getFontSize, applyTheme, applyAccentColor, applyFontSize,
} from './prefs.js';
import { renderMembers } from './pages/members.js';
import { renderSettings } from './pages/settings.js';
import { renderAttendance } from './pages/attendance.js';
import { renderPayment } from './pages/payment.js';
import { renderHomework } from './pages/homework.js';
import { renderHome } from './pages/home.js';
import { renderReminders, startReminderScheduler } from './reminders.js';
import { renderEvents } from './pages/events.js';
import { hasManager, initializeManager, login, hasPermission, getLoginLockout } from './security.js';

/* ---------- Routes ---------- */

const ROUTES = [
  { id: 'home', label: 'خانه', icon: 'home', title: 'خانه', subtitle: 'نمای کلی کلاس و کارهای امروز' },
  { id: 'attendance', label: 'حضور', icon: 'attendance', title: 'حضور', subtitle: 'پیگیری حضور در دو نوبت' },
  { id: 'payment', label: 'شهریه', icon: 'payment', title: 'شهریه', subtitle: 'وضعیت پرداخت هر جلسه' },
  { id: 'homework', label: 'تکالیف', icon: 'homework', title: 'تکالیف', subtitle: 'تکلیف هر هفته و آرشیو' },
  { id: 'events', label: 'برنامه‌ها', icon: 'calendar', title: 'برنامه‌ها', subtitle: 'سمینار، گردهمایی و جشن' },
  { id: 'reminders', label: 'یادآور', icon: 'bell', title: 'یادآورها', subtitle: 'یادآور زمان و مکان' },
  { id: 'members', label: 'اعضا', icon: 'members', title: 'اعضا', subtitle: 'فهرست اعضا و نقش‌ها' },
  { id: 'settings', label: 'تنظیمات', icon: 'settings', title: 'تنظیمات', subtitle: 'کلاس، تم و پشتیبان‌گیری' },
];

const DEFAULT_ROUTE = 'home';

/* Each page receives the container and a small context object (navigate + route options). */
const PAGES = {
  home: (container, ctx) => renderHome(container, ctx),
  members: (container) => renderMembers(container),
  settings: (container) => renderSettings(container),
  attendance: (container, ctx) => renderAttendance(container, ctx),
  payment: (container, ctx) => renderPayment(container, ctx),
  homework: (container, ctx) => renderHomework(container, ctx),
  reminders: (container) => renderReminders(container),
  events: (container) => renderEvents(container),
};

/* ---------- Theme & preferences ---------- */

function currentResolvedTheme() {
  return document.documentElement.dataset.theme || 'light';
}

function toggleTheme() {
  const next = currentResolvedTheme() === 'dark' ? 'light' : 'dark';
  setPrefs({ theme: next });
  applyTheme(next);
  updateThemeButton();
  toast(next === 'dark' ? 'تم تیره فعال شد.' : 'تم روشن فعال شد.', 'info', 1600);
}

function updateThemeButton() {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const isDark = currentResolvedTheme() === 'dark';
  btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  btn.setAttribute('aria-label', isDark ? 'تغییر به تم روشن' : 'تغییر به تم تیره');
  btn.setAttribute('title', isDark ? 'تغییر به تم روشن' : 'تغییر به تم تیره');
}

/* ---------- Navigation ---------- */

function buildNav() {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;
  clear(nav);
  ROUTES.forEach((route) => {
    const permission = route.id === 'home' ? '' : route.id;
    if (permission && !hasPermission(permission)) return;
    const link = el('button', {
      type: 'button',
      class: 'nav-link',
      dataset: { route: route.id },
      'aria-label': route.label,
      onclick: () => navigate(route.id),
    }, [icon(route.icon), el('span', {}, route.label)]);
    nav.append(el('li', { class: 'bottom-nav__item' }, link));
  });
}

function setActiveNav(routeId) {
  document.querySelectorAll('.nav-link').forEach((link) => {
    if (link.dataset.route === routeId) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function currentRouteFromHash() {
  const id = (location.hash || '').replace(/^#\/?/, '');
  return ROUTES.some((r) => r.id === id) ? id : DEFAULT_ROUTE;
}

/* ---------- Rendering ---------- */

function renderRoute(routeId, { keepOptions = false, focusMain = false } = {}) {
  const requestedRoute = ROUTES.find((r) => r.id === routeId) || ROUTES[0];
  const requestedPermission = requestedRoute.id === 'home' ? '' : requestedRoute.id;
  if (requestedPermission && !hasPermission(requestedPermission)) {
    if (location.hash !== '#/home') location.hash = '#/home';
    routeId = DEFAULT_ROUTE;
    routeOptions = {};
  }
  const main = document.getElementById('main-content');
  if (!main) return;
  const route = ROUTES.find((r) => r.id === routeId) || ROUTES[0];

  // Android browsers can retain a soft keyboard when a focused field is
  // removed during a route change. Home has no editable controls, so blur any
  // outgoing field and never programmatically focus the Home welcome screen.
  const active = document.activeElement;
  if (route.id === 'home' && active && main.contains(active)
    && active.matches('input, textarea, select, [contenteditable="true"]')) {
    active.blur();
  }

  // Let the outgoing page release timers/listeners before its DOM disappears.
  main.dispatchEvent(new CustomEvent('mct:destroy', { bubbles: true }));
  clear(main);
  main.append(el('div', { class: 'page-enter' }, []));
  const page = main.firstElementChild;

  const renderPage = PAGES[route.id];
  const permission = route.id === 'home' ? '' : route.id;
  if (permission && !hasPermission(permission)) {
    page.append(el('section', { class: 'card' }, [el('h2', { class: 'card__title' }, 'دسترسی محدود است'), el('p', { class: 'muted' }, 'این حساب برای این بخش مجوز ندارد.')]));
  } else if (renderPage) renderPage(page, { navigate, ...routeOptions });
  if (!keepOptions) routeOptions = {};

  setActiveNav(route.id);
  document.title = `${route.title} — My-Class-Track`;
  const status = document.getElementById('route-status');
  if (status) status.textContent = `صفحه ${route.title} باز شد`;
  if (focusMain && route.id !== 'home') main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

let routeOptions = {};
let lastNavigateTarget = null;

function navigate(routeId, options) {
  const target = ROUTES.some((r) => r.id === routeId) ? routeId : DEFAULT_ROUTE;
  const permission = target === 'home' ? '' : target;
  if (permission && !hasPermission(permission)) {
    toast('این حساب برای این بخش مجوز ندارد.', 'error');
    if (location.hash !== '#/home') location.hash = '#/home';
    renderRoute('home');
    return;
  }
  routeOptions = options || {};
  lastNavigateTarget = target;
  if (currentRouteFromHash() === target) {
    renderRoute(target, { focusMain: true });
    return;
  }
  location.hash = `#/${target}`;
}

/* ---------- Quick help ---------- */

function showQuickHelp() {
  confirmDialog({
    title: 'راهنمای سریع',
    text: 'این برنامه برای پیگیری حضور، شهریه و تکالیف یک کلاس گروه‌درمانی هفتگی ساخته شده است. از نوار پایین بین بخش‌ها جابه‌جا شوید. برای شروع، اعضا و ساعت کلاس هفتگی را در تنظیمات وارد کنید.',
    confirmText: 'متوجه شدم',
    cancelText: 'بستن',
  });
}

/* ---------- Offline indicator ---------- */

function initOfflineIndicator() {
  const banner = el('div', {
    class: 'offline-banner', id: 'offline-banner', role: 'status', hidden: true,
  }, [
    icon('info'),
    el('span', {}, 'حالت آفلاین — اطلاعات شما روی همین دستگاه ذخیره شده است.'),
  ]);
  const header = document.querySelector('.app-header');
  if (header) header.after(banner);

  const update = () => { banner.hidden = navigator.onLine; };
  window.addEventListener('online', () => { update(); toast('اتصال اینترنت برقرار شد.', 'success', 1800); });
  window.addEventListener('offline', () => { update(); toast('حالت آفلاین فعال شد. برنامه همچنان کار می‌کند.', 'info', 2400); });
  update();
}

/* ---------- Service worker ---------- */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // A newly deployed worker takes control as soon as it activates (sw.js
      // calls skipWaiting), so offer a one-tap reload instead of waiting for
      // every tab to be closed.
      reg.addEventListener('updatefound', () => {
        const incoming = reg.installing;
        if (!incoming) return;
        incoming.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && navigator.serviceWorker.controller) {
            promptForUpdate();
          }
        });
      });
      // Check for a new version on every launch, so a long-lived install
      // does not stay on an old build.
      reg.update().catch(() => {});
    }).catch(() => {
      /* Offline support is best-effort; never break the app because of it. */
    });
  });
}

/** Offer to reload when a newer build has been installed in the background. */
let updatePrompted = false;
function promptForUpdate() {
  if (updatePrompted) return;
  updatePrompted = true;
  confirmDialog({
    title: 'نسخه جدید آماده است',
    text: 'نسخه تازه‌ای از برنامه دانلود شد. برای استفاده از آن، برنامه بازنشانی شود؟',
    confirmText: 'به‌روزرسانی کن',
    cancelText: 'بعداً',
  }).then((ok) => {
    if (ok) window.location.reload();
    else updatePrompted = false;
  });
}

/* ---------- Self test (phase 2) ---------- */

function reportSelfTest() {
  try {
    const { ok, results } = runSelfTest();
    const failed = results.filter((r) => !r.pass);
    if (!ok) {
      console.error('[jalali self-test] failed', failed);
      console.table(failed.map((r) => ({ name: r.name, expected: r.expected, actual: r.actual })));
    } else if (getPrefs().debug) {
      console.table(results.map((r) => ({ name: r.name, expected: r.expected, actual: r.actual, pass: r.pass })));
    }
  } catch (err) {
    console.error('[jalali self-test] error', err);
  }
}

/* ---------- Local operator access ---------- */
async function ensureLocalOperatorSession() {
  if (!hasManager()) {
    const name = window.prompt('راه‌اندازی مدیر اول\nنام مدیر:'); if (name === null) return false;
    const pin = window.prompt('یک رمز عددی ۴ تا ۱۲ رقمی برای مدیر انتخاب کنید:'); if (pin === null) return false;
    const confirmPin = window.prompt('رمز را دوباره وارد کنید:');
    if (pin !== confirmPin) { window.alert('رمزها یکسان نیستند.'); return false; }
    const ok = await initializeManager(name, pin);
    if (!ok) window.alert('راه‌اندازی انجام نشد. نام و رمز عددی معتبر وارد کنید.');
    return ok;
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const name = window.prompt('ورود مدیر/اپراتور محلی\nنام حساب:'); if (name === null) return false;
    const pin = window.prompt('رمز عددی حساب:'); if (pin === null) return false;
    if (await login(name, pin)) return true;
    const lockout = getLoginLockout(name);
    if (lockout.locked) {
      window.alert('تلاش‌های ورود بیش از حد بود. لطفاً پس از پایان زمان قفل دوباره تلاش کنید.');
      return false;
    }
    window.alert('نام حساب یا رمز نادرست است.');
  }
  return false;
}
function renderAccessRequired() {
  const main = document.getElementById('main-content'); if (!main) return; clear(main);
  main.append(el('section', { class: 'card' }, [el('h2', { class: 'card__title' }, 'دسترسی محلی قفل است'), el('p', { class: 'muted' }, 'برای حفاظت از اطلاعات، برنامه بدون نشست معتبر مدیر یا اپراتور باز نمی‌شود.'), el('button', { type: 'button', class: 'btn btn--primary', onclick: () => window.location.reload() }, 'ورود دوباره')]));
}

/* ---------- Bootstrap ---------- */

async function init() {
  applyTheme(getTheme());
  applyAccentColor();
  applyFontSize(getFontSize());
  hydrateStaticIcons();
  updateThemeButton();

  loadStore();
  if (!await ensureLocalOperatorSession()) { renderAccessRequired(); return; }
  // Re-render the current page whenever stored data changes — but never while a
  // full-screen mode (door / timer) owns the screen, since it manages itself.
  subscribeStore(() => {
    if (!document.getElementById('main-content')) return;
    if (document.querySelector('.door-screen, .timer-screen')) return;
    renderRoute(currentRouteFromHash());
  });

  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  // Settings changes the theme through the shared prefs module; keep the
  // header button's pressed state in sync with it.
  document.addEventListener('mct:theme-change', updateThemeButton);

  const helpBtn = document.getElementById('quick-help');
  if (helpBtn) helpBtn.addEventListener('click', showQuickHelp);

  buildNav();

  // Route options are only meaningful for the navigation that set them, so they
  // are consumed once. A hashchange triggered BY navigate() must keep them.
  window.addEventListener('hashchange', () => {
    const hashChangedByNavigate = location.hash.startsWith(`#/${lastNavigateTarget}`);
    renderRoute(currentRouteFromHash(), { keepOptions: hashChangedByNavigate, focusMain: true });
  });
  renderRoute(currentRouteFromHash());

  // Follow OS theme changes only while the user has not chosen explicitly.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getTheme() === 'system') { applyTheme('system'); updateThemeButton(); }
  });

  reportSelfTest();
  initOfflineIndicator();
  registerServiceWorker();
  startReminderScheduler();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { init(); }, { once: true });
} else {
  init();
}