#!/usr/bin/env node
/* Desktop + Android-sized Playwright smoke tests. Playwright is CI-only and is
 * never imported by the shipped app. Run after installing Playwright:
 *   node tools/playwright-smoke.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const ROOT = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..'));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
    const relative = pathname === '/' ? 'index.html' : normalize(pathname.replace(/^\/+/, ''));
    const file = resolve(ROOT, relative);
    if (file !== ROOT && !file.startsWith(ROOT + sep)) throw new Error('invalid path');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true });
let failures = 0;
const resultsDir = join(ROOT, 'test-results');
await mkdir(resultsDir, { recursive: true });

async function runViewport(name, contextOptions) {
  const context = await browser.newContext({ ...contextOptions, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(() => {
    window.__mctPrompts = JSON.parse(localStorage.getItem('__mctPrompts') || '["مدیر تست","1234","1234"]');
    localStorage.removeItem('__mctPrompts');
    window.__mctPromptCalls = 0;
    window.prompt = () => { window.__mctPromptCalls += 1; return window.__mctPrompts.shift() ?? '1234'; };
    window.alert = () => {};
  });

  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.nav-link[data-route="home"]', { timeout: 15000 });
    await page.waitForSelector('.page-title', { timeout: 5000 });
    const initial = await page.evaluate(() => ({
      home: document.querySelector('.page-title')?.textContent.trim() === 'خانه',
      editableFocus: !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]'),
      autofocus: !!document.querySelector('[autofocus]'),
    }));
    assert.equal(initial.home, true, 'Home welcome screen rendered');
    assert.equal(initial.editableFocus, false, 'initial Home has no focused editable control');
    assert.equal(initial.autofocus, false, 'no autofocus attribute is present');
    assert.equal(await page.evaluate(() => window.__mctPromptCalls), 0, 'first launch requires no Manager setup or login');
    await page.screenshot({ path: join(resultsDir, `${name}-home.png`) });

    await page.getByRole('button', { name: 'اعضا', exact: true }).click();
    await page.screenshot({ path: join(resultsDir, `${name}-members.png`) });
    await page.getByRole('button', { name: 'افزودن عضو', exact: true }).click();
    await page.getByLabel('نام', { exact: true }).fill('آزمایش');
    await page.getByLabel('نام خانوادگی', { exact: true }).fill('فارسی');
    assert.equal(await page.getByLabel('نام', { exact: true }).inputValue(), 'آزمایش', 'Persian first name can be typed');
    assert.equal(await page.getByLabel('نام خانوادگی', { exact: true }).inputValue(), 'فارسی', 'Persian last name can be typed');
    await page.locator('.date-trigger').click();
    const birthYear = page.locator('.datepicker__year-input');
    await birthYear.fill('۱۳۶۰');
    await birthYear.press('Enter');
    assert.equal(await page.locator('.datepicker__year-input').inputValue(), '۱۳۶۰',
      'birth date picker accepts older Jalali year 1360');
    await page.locator('.dialog--form').getByRole('button', { name: 'انصراف' }).click();

    const ids = await page.evaluate(async () => {
      const store = await import('/src/store.js');
      const first = store.saveMember({ name: 'عضو آزمایش یک', roles: [] });
      const second = store.saveMember({ name: 'عضو آزمایش دو', roles: [] });
      if (!first.ok || !second.ok) throw new Error('could not create member fixtures');
      return [first.id, second.id];
    });
    await page.waitForSelector('.bulk-member-tools', { timeout: 5000 });

    const firstSelect = page.locator('.list-item--member .member-select input').first();
    await firstSelect.check();
    assert.match(await page.locator('.bulk-member-count').innerText(), /۱/, 'individual selection updates count');
    await page.getByRole('button', { name: 'پاک‌کردن انتخاب' }).click();
    assert.match(await page.locator('.bulk-member-count').innerText(), /۰/, 'clear selection resets count');

    await page.getByRole('button', { name: 'انتخاب همه' }).click();
    assert.match(await page.locator('.bulk-member-count').innerText(), /۲/, 'select-all selects visible members');
    const attendanceChip = page.locator('.bulk-member-tools .check-chip').filter({ hasText: 'پیگیری حضور' }).locator('input');
    await attendanceChip.check();
    await page.getByRole('button', { name: 'اعمال نقش‌ها' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'اعمال نقش‌ها' }).click();
    await page.waitForFunction(async (memberIds) => {
      const store = await import('/src/store.js');
      return memberIds.every((id) => store.getMember(id)?.roles.includes('attendance'));
    }, ids);
    assert.match(await page.locator('.bulk-member-count').innerText(), /۰/, 'successful bulk update clears selection');

    // Visit Payment as an ordinary single-user and capture key screens.
    await page.getByRole('button', { name: 'شهریه', exact: true }).click();
    await page.waitForFunction(() => document.title.startsWith('شهریه'));
    await page.screenshot({ path: join(resultsDir, `${name}-payment.png`) });

    // Appearance settings cover Light, Dark and System modes.
    await page.getByRole('button', { name: 'تنظیمات', exact: true }).click();
    await page.screenshot({ path: join(resultsDir, `${name}-settings.png`) });
    const themeGroup = page.locator('.field').filter({ hasText: 'تم' }).first();
    await themeGroup.getByRole('radio', { name: 'روشن' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await themeGroup.getByRole('radio', { name: 'تیره' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await themeGroup.getByRole('radio', { name: 'سیستم' }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    const accentGroup = page.locator('.field').filter({ hasText: 'رنگ تأکیدی' }).first();
    await accentGroup.getByRole('radio', { name: 'سبزآبی' }).click();
    const fontGroup = page.locator('.field').filter({ hasText: 'اندازه فونت' }).first();
    await fontGroup.getByRole('radio', { name: 'بزرگ' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'teal', 'accent applies immediately');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.fontsize), 'large', 'font scale applies immediately');
    const savedPrefs = await page.evaluate(() => JSON.parse(localStorage.getItem('mct:prefs')));
    assert.equal(savedPrefs.theme, 'system', 'System preference is persisted');
    assert.equal(savedPrefs.accent, 'teal', 'accent preference is persisted');
    assert.equal(savedPrefs.fontSize, 'large', 'font size preference is persisted');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.nav-link[data-route="home"]', { timeout: 15000 });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark'
      && document.documentElement.dataset.accent === 'teal'
      && document.documentElement.dataset.fontsize === 'large');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mct:prefs'))), savedPrefs,
      'appearance settings survive reload');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light',
      { timeout: 5000 });

    await page.getByRole('button', { name: 'اعضا', exact: true }).click();
    const search = page.getByRole('searchbox', { name: 'جستجوی اعضا' });
    await search.focus();
    assert.equal(await search.evaluate((node) => document.activeElement === node), true,
      'explicit user focus on search input remains supported');
    await page.getByRole('button', { name: 'خانه', exact: true }).click();
    await page.waitForFunction(() => document.title.startsWith('خانه'), { timeout: 5000 });
    const afterHome = await page.evaluate(() => ({
      home: document.title.startsWith('خانه'),
      editableFocus: !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]'),
    }));
    assert.equal(afterHome.home, true, 'Home welcome screen returns');
    assert.equal(afterHome.editableFocus, false, 'Home navigation does not retain soft-keyboard focus');

    await page.evaluate(async () => {
      const security = await import('/src/security.js');
      if (!await security.initializeManager('SmokeManager', '4826')) throw new Error('Manager security opt-in failed');
      if (!await security.createOperator('PaymentOnly', '6382', ['payment'])) throw new Error('payment operator setup failed');
      security.logout();
      localStorage.setItem('__mctPrompts', JSON.stringify(['PaymentOnly', '6382']));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.nav-link[data-route="payment"]', { timeout: 10000 });
    await page.evaluate(() => { location.hash = '#/members'; });
    await page.waitForFunction(() => location.hash === '#/home' && document.title.startsWith('خانه'));
    await page.evaluate(() => { location.hash = '#/payment'; });
    await page.waitForFunction(() => document.title.startsWith('شهریه'));
    assert.deepEqual(errors, [], 'payment-only route and denied members hash have no browser errors');
    console.log(`PASS ${name}: no-login first launch, Persian typing, navigation, birth-year selection, themes, screenshots, bulk roles, and appearance persistence`);

  } catch (error) {
    failures += 1;
    try { await page.screenshot({ path: join(resultsDir, `${name}-failure.png`), fullPage: true }); } catch {}
    console.error(`FAIL ${name}: ${error.stack || error}`);
  } finally {
    await context.close();
  }
}

try {
  await runViewport('desktop', { viewport: { width: 1365, height: 900 } });
  await runViewport('android-pixel-7', devices['Pixel 7']);
} finally {
  await browser.close();
  await new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));
}
if (failures) process.exit(1);
console.log('Playwright smoke checks: all passed');
