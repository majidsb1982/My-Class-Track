/* Project health check: verifies required files, precache integrity and
   that every module parses. Run: node tools/check-project.mjs */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const ok = (m) => console.log(`  OK    ${m}`);
const bad = (m) => { console.log(`  FAIL  ${m}`); failures += 1; };

console.log('\n1. Required files');
for (const f of [
  'index.html', 'offline.html', 'manifest.webmanifest', 'sw.js',
  'README.md', 'CHANGELOG.md', 'AGENTS.md', 'ROADMAP.md', 'PROJECT_REPORT.md',
  'src/styles.css', 'src/jalali.js', 'src/security.js', 'src/store.js', 'src/ui.js',
  'src/reports.js', 'src/timer.js', 'src/app.js', 'src/prefs.js',
  'src/media.js', 'src/reminders.js',
  'src/pages/home.js', 'src/pages/attendance.js', 'src/pages/door.js',
  'src/pages/payment.js', 'src/pages/homework.js', 'src/pages/members.js',
  'src/pages/settings.js',
  'src/pages/events.js',
  'LICENSE', 'CONTRIBUTING.md', 'SECURITY.md',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  '.github/workflows/pages.yml',
  '.github/workflows/ci.yml',
  'tools/check-security.mjs', 'tools/playwright-smoke.mjs',
]) {
  const p = join(ROOT, f);
  if (!existsSync(p)) bad(`missing ${f}`);
  else if (statSync(p).size === 0) bad(`empty ${f}`);
  else ok(f);
}

console.log('\n2. Module syntax');
for (const f of [
  'src/jalali.js', 'src/security.js', 'src/store.js', 'src/ui.js', 'src/reports.js', 'src/timer.js',
  'src/app.js', 'src/prefs.js', 'src/media.js', 'src/reminders.js',
  'src/pages/home.js', 'src/pages/attendance.js', 'src/pages/door.js',
  'src/pages/payment.js', 'src/pages/homework.js', 'src/pages/members.js',
  'src/pages/settings.js', 'src/pages/events.js',
]) {
  try {
    execFileSync(process.execPath, ['--check', join(ROOT, f)], { stdio: 'pipe' });
    ok(`parses ${f}`);
  } catch (e) {
    bad(`syntax ${f}: ${String(e.stderr || e).split('\n').slice(0, 3).join(' ')}`);
  }
}

console.log('\n2b. Build and service-worker cache version parity');
const portableBuild = readFileSync(join(ROOT, 'build-portable.py'), 'utf8');
const singleBuild = readFileSync(join(ROOT, 'tools/build-single-file.mjs'), 'utf8');
const swVersion = (readFileSync(join(ROOT, 'sw.js'), 'utf8').match(/const VERSION = 'v([^']+)'/) || [])[1];
const singleVersion = (singleBuild.match(/const VERSION = '([^']+)'/) || [])[1];
const portableVersion = (portableBuild.match(/VERSION = ["']([^"']+)["']/) || [])[1];
if (swVersion && singleVersion && portableVersion && swVersion === singleVersion && swVersion === portableVersion) ok(`cache/build version ${swVersion}`);
else bad(`version mismatch: sw=${swVersion || 'missing'}, single=${singleVersion || 'missing'}, portable=${portableVersion || 'missing'}`);

console.log('\n3. Service worker precache');
const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const list = (sw.match(/const PRECACHE = \[([\s\S]*?)\];/) || [])[1] || '';
const entries = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
if (!entries.length) bad('PRECACHE list not found');
else {
  for (const e of entries) {
    const p = join(ROOT, e.replace(/^\.\//, ''));
    // './' is the root, served by index.html.
    if (e === './') { ok('./ (index.html)'); continue; }
    if (!existsSync(p)) bad(`precache target missing: ${e}`);
    else ok(e);
  }
}

console.log('\n4. Every app module is precached');
const appModules = ['src/app.js', 'src/ui.js', 'src/jalali.js', 'src/security.js', 'src/store.js',
  'src/timer.js', 'src/reports.js', 'src/prefs.js', 'src/media.js', 'src/reminders.js',
  'src/pages/home.js', 'src/pages/attendance.js',
  'src/pages/door.js', 'src/pages/payment.js', 'src/pages/homework.js',
  'src/pages/members.js', 'src/pages/settings.js', 'src/pages/events.js'];
for (const m of appModules) {
  if (entries.some((e) => e.replace(/^\.\//, '') === m)) ok(m);
  else bad(`${m} not precached`);
}

console.log('\n4b. Single-file build includes every module');
const singleText = readFileSync(join(ROOT, 'tools/build-single-file.mjs'), 'utf8');
const singleBlock = (singleText.match(/const MODULES = \[([\s\S]*?)\];/) || [])[1] || '';
const singleMods = [...singleBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
for (const m of appModules) {
  if (singleMods.includes(m)) ok(`single-file ${m}`);
  else bad(`single-file bundle missing ${m}`);
}

console.log('\n5. Jalali self-test');
try {
  const out = execFileSync(process.execPath, [
    '--input-type=module',
    '-e', "import('./src/jalali.js').then(m=>{const r=m.runSelfTest();console.log(r.results.filter(x=>x.pass).length+'/'+r.results.length);process.exit(r.ok?0:1)})",
  ], { cwd: ROOT, stdio: 'pipe' }).toString().trim();
  ok(`jalali ${out}`);
} catch (e) {
  bad(`jalali self-test failed: ${String(e.stdout || e).slice(0, 200)}`);
}

console.log('\n5b. Store round-trip (memory storage shim)');
try {
  const script = `
    const mem = new Map();
    globalThis.localStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
    const s = await import('./src/store.js');
    const security = await import('./src/security.js');
    await security.initializeManager('test-admin', String.fromCharCode(49, 50, 51, 52));
    s.load();
    const a = s.saveMember({ name: 'علی', phone: '۰۹۱۲۳۴۵۶۷۸۹', roles: ['attendance'], birth: { jy: 1400, jm: 1, jd: 31 } });
    const b = s.saveMember({ name: 'مریم', roles: ['payment'], birth: { jy: 1399, jm: 12, jd: 30 } });
    if (!a.ok || !b.ok) throw new Error('saveMember failed');

    // Phone must be normalised to latin digits.
    const al = s.getMember(a.id);
    if (al.phone !== '09123456789') throw new Error('phone not normalised: ' + al.phone);

    // A 31-day birthday must survive untouched (was clamped to 29 before).
    if (al.birth.jd !== 31) throw new Error('birthday clamped: ' + al.birth.jd);

    // An impossible date (30 Esfand in a common year) must be rejected, not stored.
    const badBirth = s.saveMember({ name: 'بد', roles: [], birth: { jy: 1402, jm: 12, jd: 30 } });
    if (badBirth.ok) throw new Error('impossible birthday accepted');
    if (!badBirth.errors.birth) throw new Error('missing birth error message');

    // New period: archive the snapshot AND apply the new roles atomically.
    s.startNewPeriod(new Map([[a.id, ['supporter']]]));
    const after = s.getMember(a.id);
    if (after.roles.join() !== 'supporter') throw new Error('roles not applied: ' + after.roles);
    if (after.name !== 'علی' || after.birth.jd !== 31) throw new Error('member data lost during period change');
    const periods = s.getPeriods();
    if (periods.length !== 1 || periods[0].members.length !== 2) throw new Error('period not archived');

    // Backup -> wipe -> restore must round-trip everything.
    const backup = s.exportData();
    s.clearAll();
    if (s.getMembers().length !== 0) throw new Error('clearAll did not wipe');
    const restored = s.importData(backup);
    if (!restored.ok) throw new Error('import failed');
    const back = s.getMember(a.id);
    if (!back || back.roles.join() !== 'supporter') throw new Error('restore lost roles');
    if (s.getPeriods().length !== 1) throw new Error('restore lost periods');

    // Analytics: build two sessions and check the derived stats.
    const m3 = s.saveMember({ name: 'سارا', roles: [], birth: null });
    const d1 = s.ensureSession(1404, 1, 5);
    const d2 = s.ensureSession(1404, 1, 12);
    s.setAttendance(d1.id, 2, a.id, { status: 'present' });
    s.setAttendance(d1.id, 2, m3.id, { status: 'absent' });
    s.setAttendance(d2.id, 2, a.id, { status: 'late', lateTime: '19:30' });
    s.setAttendance(d2.id, 2, m3.id, { status: 'present' });

    const statsA = s.getMemberStats(a.id);
    if (statsA.total !== 2) throw new Error('history total wrong: ' + statsA.total);
    if (statsA.present !== 1 || statsA.late !== 1) throw new Error('status counts wrong');
    if (statsA.rate !== 100) throw new Error('present+late must count as attended: ' + statsA.rate);

    const statsM3 = s.getMemberStats(m3.id);
    if (statsM3.rate !== 50) throw new Error('absent must lower the rate: ' + statsM3.rate);

    const hist = s.getMemberHistory(a.id);
    if (hist.length !== 2) throw new Error('history length wrong: ' + hist.length);
    // Newest first.
    if (!(hist[0].session.jd === 12 && hist[1].session.jd === 5)) throw new Error('history not newest-first');
    if (hist[0].slot2.lateTime !== '19:30') throw new Error('late time lost in history');

    const trend = s.getAttendanceTrend();
    if (trend.length !== 2) throw new Error('trend length wrong: ' + trend.length);
    // Oldest first, and the totals must add up across both sessions.
    if (trend[0].jd !== 5) throw new Error('trend not oldest-first');
    if (trend[0].present !== 1 || trend[0].absent !== 1) throw new Error('trend d1 counts wrong');
    if (trend[1].late !== 1 || trend[1].present !== 1) throw new Error('trend d2 counts wrong');
    if (trend[0].total !== 3) throw new Error('trend total should count active members: ' + trend[0].total);
    // «ب» has no decision in either session, so it is unrecorded in both.
    if (trend[0].unrecorded !== 1) throw new Error('unrecorded count wrong: ' + trend[0].unrecorded);

    // v1 -> v2 migration: an old member record must gain the new fields
    // without losing anything, and a bad avatar must be dropped.
    localStorage.setItem('mct:data', JSON.stringify({
      version: 1,
      members: [
        { id: 'old1', name: 'قدیمی', phone: '09120000009', roles: ['حامی'], birth: { jy: 1370, jm: 5, jd: 10 } },
        { id: 'old2', name: 'عکس‌دار', phone: '', roles: [], avatar: 'javascript:alert(1)' },
      ],
    }));
    const fresh = await import('./src/store.js?migrate=2');
    fresh.load();
    const migrated = fresh.getMembers({ includeInactive: true });
    if (migrated.length !== 2) throw new Error('migration lost members');
    const old1 = migrated.find((m) => m.id === 'old1');
    if (old1.name !== 'قدیمی' || old1.birth.jd !== 10) throw new Error('migration lost fields');
    if (old1.roles.join() !== 'supporter') throw new Error('migration lost role mapping: ' + old1.roles);
    if (old1.avatar !== '' || old1.phone2 !== '' || old1.address !== '') {
      throw new Error('v2 fields not defaulted');
    }
    if (fresh.getData().version !== 4) throw new Error('schema version not bumped');
    if (old1.firstName !== 'قدیمی' || old1.lastName !== '') throw new Error('legacy combined name was not safely split');
    if (old1.whatsapp !== '') throw new Error('WhatsApp field was not defaulted');
    // A non-image avatar string must never be stored.
    const badAvatar = migrated.find((m) => m.id === 'old2');
    if (badAvatar.avatar !== '') throw new Error('non-image avatar was kept');

    // Second phone: validated, normalised, and rejected when it repeats phone 1.
    const dup = fresh.saveMember({ name: 'دوتایی', phone: '۰۹۱۲۱۱۱۲۲۳۳', phone2: '09121112233' });
    if (dup.ok) throw new Error('identical second phone accepted');
    if (!dup.errors.phone2) throw new Error('missing phone2 error');
    const ok2 = fresh.saveMember({ name: 'دو شماره', firstName: 'دو', lastName: 'شماره', phone: '۰۹۱۲۱۱۱۲۲۳۳', whatsapp: '۰۹۱۲۲۲۲۳۳۴۴', phone2: '۰۲۱۸۸۸۸۹۹۹۹' });
    if (!ok2.ok) throw new Error('valid second phone rejected: ' + JSON.stringify(ok2.errors));
    const two = fresh.getMember(ok2.id);
    if (two.phone2 !== '02188889999') throw new Error('phone2 not normalised: ' + two.phone2);
    if (two.firstName !== 'دو' || two.lastName !== 'شماره' || two.whatsapp !== '09122223344') throw new Error('separate name/WhatsApp fields were not saved');

    // Reminders: CRUD, due detection and fire-once behaviour.
    const soon = new Date(Date.now() + 60000).toISOString();
    const past = new Date(Date.now() - 60000).toISOString();
    const rem = fresh.saveReminder({ title: 'واریز شهریه', at: past, place: 'کلینیک' });
    if (!rem.ok) throw new Error('reminder save failed: ' + JSON.stringify(rem.errors));
    const badRem = fresh.saveReminder({ title: '', at: 'not-a-date' });
    if (badRem.ok) throw new Error('invalid reminder accepted');
    fresh.saveReminder({ title: 'بعداً', at: soon });

    if (fresh.getReminders().length !== 2) throw new Error('reminder list wrong');
    const due = fresh.getDueReminders();
    if (due.length !== 1 || due[0].title !== 'واریز شهریه') throw new Error('due detection wrong: ' + due.length);
    if (due[0].place !== 'کلینیک') throw new Error('reminder place lost');

    // Firing must be recorded so it never announces twice.
    fresh.markReminderFired(due[0].id);
    if (fresh.getDueReminders().length !== 0) throw new Error('reminder fired twice');

    fresh.setReminderDone(rem.id, true);
    if (fresh.getReminders().some((r) => r.id === rem.id)) throw new Error('done reminder still active');
    if (fresh.getReminders({ includeDone: true }).length !== 2) throw new Error('done reminder missing');

    // Voice notes: a data-URL is kept with its duration, junk is ignored.
    const vs = fresh.ensureSession(1404, 2, 3);
    fresh.setAttendance(vs.id, 1, ok2.id, {
      status: 'absent',
      voice: 'data:audio/webm;base64,AAAA',
      voiceMs: 4200,
    });
    const withVoice = fresh.getSession(vs.id).slots['1'][ok2.id];
    if (!withVoice.voice) throw new Error('voice note not stored');
    if (withVoice.voiceMs !== 4200) throw new Error('voice duration lost');

    fresh.setAttendance(vs.id, 1, two.id, { status: 'absent', voice: 'not-audio' });
    const noVoice = fresh.getSession(vs.id).slots['1'][two.id];
    if (noVoice.voice) throw new Error('non-audio voice value was stored');

    // Events (v3): types, ordering, upcoming window and validation.
    if (!fresh.EVENT_TYPE_KEYS.includes('seminar')) throw new Error('seminar type missing');
    if (!fresh.EVENT_TYPE_KEYS.includes('celebration')) throw new Error('celebration type missing');

    const today = fresh.todayJalali();
    const jal = await import('./src/jalali.js');
    const soonDate = jal.addJalaliDays(today, 3);
    const farDate = jal.addJalaliDays(today, 90);

    const seminar = fresh.saveEvent({
      type: 'seminar', title: 'سمینار مهارت‌های ارتباطی',
      jy: soonDate.jy, jm: soonDate.jm, jd: soonDate.jd,
      start: '17:00', end: '19:00', place: 'سالن اصلی',
    });
    if (!seminar.ok) throw new Error('event save failed: ' + JSON.stringify(seminar.errors));

    fresh.saveEvent({
      type: 'celebration', title: 'جشن پایان دوره',
      jy: farDate.jy, jm: farDate.jm, jd: farDate.jd,
    });

    // Validation must reject the obvious mistakes.
    if (fresh.saveEvent({ type: 'seminar', title: '', jy: today.jy, jm: today.jm, jd: today.jd }).ok) {
      throw new Error('event without a title accepted');
    }
    if (fresh.saveEvent({ type: 'nope', title: 'x', jy: today.jy, jm: today.jm, jd: today.jd }).ok) {
      throw new Error('unknown event type accepted');
    }
    if (fresh.saveEvent({ type: 'seminar', title: 'x', jy: 1402, jm: 12, jd: 30 }).ok) {
      throw new Error('impossible event date accepted');
    }
    const badTimes = fresh.saveEvent({
      type: 'seminar', title: 'x', jy: today.jy, jm: today.jm, jd: today.jd,
      start: '19:00', end: '18:00',
    });
    if (badTimes.ok || !badTimes.errors.end) throw new Error('reversed event times accepted');

    if (fresh.getEvents().length !== 2) throw new Error('event list wrong');
    if (fresh.getEvents({ type: 'celebration' }).length !== 1) throw new Error('event type filter wrong');

    // The upcoming window must include the near event and exclude the far one.
    const upcoming = fresh.getUpcomingEvents(30);
    if (upcoming.length !== 1 || upcoming[0].title !== 'سمینار مهارت‌های ارتباطی') {
      throw new Error('upcoming window wrong: ' + JSON.stringify(upcoming.map((e) => e.title)));
    }
    if (upcoming[0].daysLeft !== 3) throw new Error('daysLeft wrong: ' + upcoming[0].daysLeft);
    if (upcoming[0].place !== 'سالن اصلی') throw new Error('event place lost');

    // Editing an event keeps its id and does not create a duplicate.
    const edited = fresh.saveEvent({ ...upcoming[0], title: 'سمینار ویرایش‌شده' });
    if (!edited.ok) throw new Error('event edit failed');
    const afterEdit = fresh.getEvent(edited.id);
    if (afterEdit.title !== 'سمینار ویرایش‌شده') throw new Error('event title not updated');
    if (fresh.getEvents().length !== 2) throw new Error('event edit created a duplicate');

    // A malformed event in a backup is dropped, not rendered half-broken.
    const withJunk = fresh.exportData();
    withJunk.events.push({ id: 'junk', type: 'seminar', title: 'بی‌تاریخ' });
    withJunk.events.push({ id: 'junk2', type: 'seminar', title: 'تاریخ غلط', jy: 1402, jm: 12, jd: 30 });
    const reimported = fresh.importData(withJunk);
    if (!reimported.ok) throw new Error('import with junk events failed');
    if (fresh.getEvents().length !== 2) throw new Error('junk events survived import');

    if (!fresh.deleteEvent(edited.id)) throw new Error('event delete failed');
    if (fresh.getEvents().length !== 1) throw new Error('event not removed');

    // Homework dates must exist in the Jalali month, not just be integers.
    const hwBad = fresh.saveHomework({ text: 'x', jy: 1402, jm: 12, jd: 30 });
    if (hwBad.ok) throw new Error('impossible homework date accepted');
    if (!hwBad.errors.date) throw new Error('missing homework date error');
    if (fresh.saveHomework({ text: '', jy: 1403, jm: 1, jd: 1 }).ok) {
      throw new Error('empty homework accepted');
    }
    const hwOk = fresh.saveHomework({ text: 'تمرین هفته', jy: 1403, jm: 1, jd: 31 });
    if (!hwOk.ok) throw new Error('valid homework rejected: ' + JSON.stringify(hwOk.errors));
    const hws = fresh.getHomeworks();
    if (hws.length !== 1 || hws[0].text !== 'تمرین هفته') throw new Error('homework not saved');

    // Payment dates are validated too (impossible day/month).
    const paySess = fresh.ensureSession(1404, 1, 8);
    const payBad = fresh.savePayment({
      sessionId: paySess.id, memberId: ok2.id, paid: true, dateJy: { jy: 1402, jm: 12, jd: 30 },
    });
    if (payBad.ok) throw new Error('impossible payment date accepted');
    if (!payBad.errors.date) throw new Error('missing payment date error');
    const payBadMonth = fresh.savePayment({
      sessionId: paySess.id, memberId: ok2.id, paid: true, dateJy: { jy: 1404, jm: 13, jd: 1 },
    });
    if (payBadMonth.ok) throw new Error('invalid payment month accepted');
    const payOk = fresh.savePayment({
      sessionId: paySess.id, memberId: ok2.id, paid: true,
      dateJy: { jy: 1404, jm: 1, jd: 31 }, note: 'فیش',
    });
    if (!payOk.ok) throw new Error('valid payment rejected: ' + JSON.stringify(payOk.errors));
    if (fresh.getPayments(paySess.id).length !== 1) throw new Error('payment not saved');

    // Missing input objects must fail validation, never throw.
    if (fresh.savePayment(undefined).ok) throw new Error('empty payment accepted');
    if (fresh.saveHomework(undefined).ok) throw new Error('empty homework accepted');
    if (fresh.saveScheduleEntry(undefined).ok) throw new Error('empty schedule accepted');
    if (fresh.saveEvent(undefined).ok) throw new Error('empty event accepted');

    // Migration: a 31-day birth survives, impossible/junk birth dates are dropped.
    localStorage.setItem('mct:data', JSON.stringify({
      version: 2,
      members: [
        { id: 'b1', name: 'تولد ۳۱', phone: '', roles: [], birth: { jy: 1400, jm: 1, jd: 31 } },
        { id: 'b2', name: 'تولد غلط', phone: '', roles: [], birth: { jy: 1402, jm: 12, jd: 30 } },
        { id: 'b3', name: 'تولد نامعتبر', phone: '', roles: [], birth: { jy: 'x', jm: 1, jd: 1 } },
      ],
    }));
    const fresh2 = await import('./src/store.js?migrate=birth');
    fresh2.load();
    const bm = fresh2.getMembers({ includeInactive: true });
    if (bm.length !== 3) throw new Error('birth migration lost members');
    if (bm.find((m) => m.id === 'b1')?.birth?.jd !== 31) throw new Error('valid birth lost in migration');
    if (bm.find((m) => m.id === 'b2')?.birth !== null) throw new Error('impossible birth kept in migration');
    if (bm.find((m) => m.id === 'b3')?.birth !== null) throw new Error('junk birth kept in migration');

    // Restore must reject malformed collection rows without replacing good
    // data, while damaged localStorage rows are ignored during migration.
    const badBackup = { version: 3, members: [null] };
    const badBackupCheck = fresh2.validateBackup(badBackup);
    if (badBackupCheck.ok) throw new Error('backup with a malformed member row accepted');
    const beforeRejectedImport = fresh2.getMembers({ includeInactive: true }).length;
    const rejectedImport = fresh2.importData(badBackup);
    if (rejectedImport.ok) throw new Error('malformed backup import succeeded');
    if (fresh2.getMembers({ includeInactive: true }).length !== beforeRejectedImport) {
      throw new Error('rejected backup replaced existing data');
    }
    if (fresh2.validateBackup({ members: [], sessions: {} }).ok) {
      throw new Error('backup with a malformed collection accepted');
    }

    localStorage.setItem('mct:data', JSON.stringify({
      version: 2,
      members: [null, { id: 'safe', name: 'سالم', roles: [] }],
      sessions: [null], payments: [1], homeworks: [null], classSchedule: [null],
      periods: [null], reminders: [null], events: [null],
    }));
    const damaged = await import('./src/store.js?migrate=damaged-rows');
    damaged.load();
    if (damaged.getMembers({ includeInactive: true }).length !== 1) {
      throw new Error('migration did not skip malformed member rows');
    }
    const migratedData = damaged.getData();
    for (const key of ['sessions', 'payments', 'homeworks', 'classSchedule', 'periods', 'reminders', 'events']) {
      if (migratedData[key].length !== 0) throw new Error('migration kept malformed ' + key + ' rows');
    }

    console.log('ok');
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT, stdio: 'pipe',
  }).toString().trim();
  ok(`store round-trip ${out}`);
} catch (e) {
  bad(`store round-trip failed: ${String(e.stderr || e.stdout || e).slice(0, 300)}`);
}

console.log('\n5c. Local identity and permission regressions');
try {
  const out = execFileSync(process.execPath, ['tools/check-security.mjs'], { cwd: ROOT, stdio: 'pipe' }).toString().trim();
  ok(out);
} catch (e) {
  bad(`security regressions failed: ${String(e.stderr || e.stdout || e).slice(0, 300)}`);
}

console.log('\n6. Manifest sanity');
try {
  const m = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const checks = [
    ['name', m.name], ['short_name', m.short_name], ['lang', m.lang], ['dir', m.dir],
    ['start_url', m.start_url], ['display', m.display],
    ['192 icon', m.icons.some((i) => i.sizes === '192x192')],
    ['512 icon', m.icons.some((i) => i.sizes === '512x512')],
    ['maskable', m.icons.some((i) => i.purpose === 'maskable')],
  ];
  for (const [name, val] of checks) {
    if (val) ok(`${name}: ${val === true ? 'present' : val}`);
    else bad(`manifest ${name}`);
  }
} catch (e) {
  bad(`manifest not valid JSON: ${e.message}`);
}

console.log('\n7. Workflow YAML sanity');
// A malformed header (indented text that is not commented) makes GitHub reject
// the whole workflow with "Invalid workflow file". Catch it here instead.
for (const wf of ['.github/workflows/pages.yml', '.github/workflows/ci.yml']) {
  const p = join(ROOT, wf);
  if (!existsSync(p)) { bad(`missing ${wf}`); continue; }
  const wfText = readFileSync(p, 'utf8');
  const wfLines = wfText.split(/\r?\n/);
  const offenders = [];
  let seenKey = false;
  wfLines.forEach((l, i) => {
    if (l.trim() === '' || /^#/.test(l)) return;
    if (/^\S/.test(l)) { seenKey = true; return; }
    // Indented content is only valid after a top-level key has been seen.
    if (!seenKey) offenders.push(i + 1);
  });
  if (offenders.length) bad(`${wf}: indented text before any key at line(s) ${offenders.join(', ')}`);
  else ok(`${wf} root indentation`);
  if (!/^name:/m.test(wfText)) bad(`${wf}: no top-level name`);
  else ok(`${wf} has a name`);
}

console.log('\n8. Security spot-checks');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
if (html.includes('rel="manifest"')) ok('manifest linked'); else bad('manifest not linked');
const swText = sw;
if (/https?:\/\/(?!cdn\.jsdelivr\.net)/.test(
  [...readFileSync(join(ROOT, 'src/styles.css'), 'utf8').matchAll(/url\((https?:[^)]+)\)/g)].map((m) => m[1]).join(),
)) bad('unexpected remote asset in styles.css'); else ok('only the font is remote');
if (!/skipWaiting/.test(swText) || !/clients\.claim/.test(swText)) bad('sw missing skipWaiting/claim');
else ok('sw lifecycle hooks present');

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);