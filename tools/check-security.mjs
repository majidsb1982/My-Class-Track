#!/usr/bin/env node
/* Local identity, permission and audit regression tests. */
import { strict as assert } from 'node:assert';

const mem = new Map();
globalThis.localStorage = {
  getItem: (key) => mem.has(key) ? mem.get(key) : null,
  setItem: (key, value) => mem.set(key, String(value)),
  removeItem: (key) => mem.delete(key),
};

localStorage.setItem('mct:data', JSON.stringify({ version: 2, members: [{ id: 'legacy-1', name: 'عضو قدیمی', roles: [] }] }));
const security = await import('../src/security.js');
const store = await import('../src/store.js');

assert.equal(security.hasManager(), false, 'first run has no Manager');
assert.equal(security.hasPermission('members'), true, 'single-user mode grants local full access');
assert.equal(store.saveMember({ name: 'no-manager', roles: [] }).ok, true, 'single-user mode can use the app without setup');
assert.equal(await security.initializeManager('مدیر اول', '4826'), true, 'first Manager can be initialized');
assert.equal(security.getSession()?.operatorName, 'مدیر اول', 'setup starts a real local session');
assert.equal(store.getMember('legacy-1')?.name, 'عضو قدیمی', 'first-run setup preserves legacy member data');
assert.equal(await security.initializeManager('مدیر دوم', '4826'), false, 'second first-run setup is rejected');

const created = store.saveMember({ name: 'عضو آزمایشی', roles: [], note: 'یادداشت خصوصی' });
assert.equal(created.ok, true, 'Manager can create members');
assert.equal(store.archiveMember(created.id), true, 'Manager can deactivate a member');
assert.equal(store.getMember(created.id).active, false, 'deactivation preserves member identity');
assert.equal(store.restoreMember(created.id), true, 'Manager can restore a member');
assert.equal(store.getMember(created.id).id, created.id, 'restoration keeps identity');

const bulkA = store.saveMember({ name: 'عضو گروهی یک', roles: ['attendance'], note: 'یادداشت گروهی خصوصی' });
const bulkB = store.saveMember({ name: 'عضو گروهی دو', roles: ['payment'] });
assert.equal(bulkA.ok && bulkB.ok, true, 'bulk fixtures are created');
const bulkResult = store.bulkUpdateMemberRoles([bulkA.id, bulkB.id], ['homework', 'supporter']);
assert.deepEqual(bulkResult, { ok: true, updated: 2 }, 'Manager can update selected member roles atomically');
assert.deepEqual(store.getMember(bulkA.id).roles, ['homework', 'supporter'], 'first selected member receives exact roles');
assert.deepEqual(store.getMember(bulkB.id).roles, ['homework', 'supporter'], 'second selected member receives exact roles');
assert.equal(store.bulkUpdateMemberRoles([bulkA.id], ['unknown-role']).ok, false, 'unknown roles are rejected');
assert.equal(store.bulkUpdateMemberRoles([bulkA.id, bulkA.id], ['attendance']).error, 'invalid-selection', 'duplicate IDs are rejected');
assert.equal(store.bulkUpdateMemberRoles(['missing-member'], ['attendance']).error, 'member-not-found', 'unknown member IDs are rejected');

const audit = security.getAuditLog();
assert.ok(audit.some((entry) => entry.action === 'member:create'), 'audit captures action');
assert.ok(audit.some((entry) => entry.action === 'member:bulk-roles-updated'), 'audit captures sanitized bulk role action');
assert.ok(!JSON.stringify(audit).includes('یادداشت گروهی خصوصی'), 'bulk audit excludes member notes');
assert.ok(audit.every((entry) => entry.operatorId && entry.operatorName), 'audit binds each action to session');
assert.ok(!JSON.stringify(audit).includes('یادداشت خصوصی'), 'audit never includes private notes');
assert.ok(!JSON.stringify(audit).includes('4826'), 'audit never includes plaintext PIN');

const reports = await import('../src/reports.js');
assert.ok(!reports.membersCsv().includes('یادداشت خصوصی'), 'member CSV excludes private notes');
const reportSession = store.ensureSession(1404, 1, 2);
store.setAttendance(reportSession.id, 1, created.id, { status: 'present', note: 'یادداشت حضور محرمانه' });
assert.ok(!reports.attendanceReport(reportSession.id, 1).includes('یادداشت حضور محرمانه'), 'attendance share report excludes private notes');
assert.ok(!reports.attendanceCsv(reportSession.id, 1).includes('یادداشت حضور محرمانه'), 'attendance CSV excludes private notes');
store.savePayment({ sessionId: reportSession.id, memberId: created.id, paid: true, note: 'یادداشت فیش محرمانه' });
assert.ok(!reports.paymentsCsv(reportSession.id).includes('یادداشت فیش محرمانه'), 'payment CSV excludes private notes');
const backup = store.exportData();
assert.ok(!JSON.stringify(backup).includes('یادداشت خصوصی'), 'export excludes private notes');
assert.ok(!JSON.stringify(backup).includes('4826'), 'export excludes plaintext PIN');
assert.ok(Array.isArray(backup.audit), 'backup includes sanitized audit history');
assert.equal(store.validateBackup({ ...backup, members: [null] }).ok, false, 'malformed restore is rejected');
assert.equal(store.validateBackup({ ...backup, version: 999 }).ok, false, 'future-schema backup is rejected');
assert.equal(store.importData({ ...backup, operators: [{ pin: '4826' }] }).ok, true, 'backup import ignores embedded identity accounts');

security.logout();
assert.equal(security.getSession(), null, 'logout clears active session');
assert.equal(store.saveMember({ name: 'بدون نشست', roles: [] }).ok, false, 'mutations require an active session after setup');
assert.equal(await security.login('مدیر اول', '0000'), false, 'wrong PIN is rejected');
assert.equal(await security.login('مدیر اول', '4826'), true, 'correct PIN restores session');

assert.equal(await security.createOperator('اپراتور حضور', '9371', ['attendance']), true, 'Manager can create a scoped operator');
const operator = security.listOperators().find((entry) => entry.name === 'اپراتور حضور');
assert.ok(operator, 'operator account is persisted locally');
security.logout();
assert.equal(await security.login('اپراتور حضور', '9371'), true, 'operator can start a local session');
assert.equal(store.saveMember({ name: 'غیرمجاز', roles: [] }).ok, false, 'operator cannot mutate members without permission');
assert.deepEqual(store.getMembers(), [], 'member reads require the members capability');
assert.ok(store.getMembers({ permission: 'attendance' }).length > 0, 'attendance reads use the attendance capability');
assert.throws(() => reports.membersCsv(), /دسترسی خروجی اعضا مجاز نیست/, 'member CSV export requires members permission');
assert.equal(store.bulkUpdateMemberRoles([created.id], ['attendance']).error, 'permission-denied', 'operator cannot bulk-update members without permission');
assert.equal(store.saveHomework({ text: 'غیرمجاز', jy: 1404, jm: 1, jd: 1 }).ok, false, 'operator cannot mutate homework without permission');
assert.equal(store.ensureSession(1404, 1, 2) !== null, true, 'operator can use the permitted attendance action');
assert.equal(store.exportData().error, 'permission-denied', 'operator cannot export backups without backup permission');
assert.equal(store.updateOperatorPermissions(operator.id, ['members']), false, 'operator cannot manage permissions');
assert.equal(security.getAuditLog().length, 0, 'operator cannot read administrative audit');
assert.equal(security.listOperators().length, 0, 'operator cannot enumerate operator accounts');
security.logout();
assert.equal(await security.login('مدیر اول', '4826'), true, 'Manager can log back in');
assert.equal(store.deactivateOperator(security.getSession().operatorId), false, 'last Manager cannot be deactivated');
assert.equal(store.updateOperatorPermissions(security.getSession().operatorId, ['attendance']), false, 'Manager cannot remove own Manager permission');
assert.equal(store.updateOperatorPermissions('missing', ['attendance']), false, 'unknown operator cannot be updated');
assert.equal(await security.createOperator('PaymentOnly', String(6382), ['payment']), true, 'Manager creates payment-only operator');
security.logout();
assert.equal(await security.login('PaymentOnly', String(6382)), true, 'payment-only operator logs in');
assert.ok(store.ensureSession(1404, 1, 3, 'payment')?.id, 'payment-only operator can obtain payment session');
assert.equal(store.getSession(reportSession.id, 'payment')?.slots, undefined, 'payment session reads do not expose attendance details');
assert.equal(store.ensureSession(1404, 1, 4), null, 'payment-only operator cannot obtain attendance session');
assert.ok(store.getMembers({ permission: 'payment' }).length > 0, 'payment capability can read its roster');
assert.equal(store.getMembers({ permission: 'payment' })[0].phone, undefined, 'payment roster omits contact details without members permission');
security.logout();
assert.equal(await security.login('مدیر اول', '4826'), true, 'Manager resumes after payment test');
assert.equal(security.deactivateOperator(operator.id), true, 'Manager can deactivate an operator');
assert.equal(await security.createOperator('LockTest', String(7712), ['attendance']), true, 'Manager creates lockout test account');
security.logout();
for (let attempt = 0; attempt < 3; attempt += 1) assert.equal(await security.login('LockTest', String(0).repeat(4)), false, 'failed PIN attempt rejected');
assert.equal(security.getLoginLockout('LockTest').locked, true, 'three failed attempts persist cooldown');
const reloadedSecurity = await import('../src/security.js?lockout-reload');
assert.equal(reloadedSecurity.getLoginLockout('LockTest').locked, true, 'cooldown survives a fresh security-module load');
assert.equal(await security.login('LockTest', String(7712)), false, 'valid PIN blocked during cooldown');
assert.ok(JSON.parse(localStorage.getItem('mct:pin-lockout'))['locktest'], 'lockout is persisted in local storage');
localStorage.removeItem('mct:pin-lockout');
assert.equal(await security.login('اپراتور حضور', '9371'), false, 'deactivated operator cannot log in');

console.log('security regressions: all passed');
