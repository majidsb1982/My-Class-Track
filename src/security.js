/* Local/offline operator identity, sessions, permissions and safe audit. */
const ACCOUNT_KEY = 'mct:operators';
const AUDIT_KEY = 'mct:audit';
const LOCKOUT_KEY = 'mct:pin-lockout';
const MAX_PIN_ATTEMPTS = 3;
const BASE_COOLDOWN_MS = 30_000;
function lockoutState() {
  const state = readJson(LOCKOUT_KEY, {});
  return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
}
export function getLoginLockout(name) {
  const key = safeName(name).toLocaleLowerCase();
  const state = lockoutState()[key] || {};
  const remainingMs = Math.max(0, Number(state.until) - Date.now());
  return { locked: remainingMs > 0, remainingMs, attempts: Math.max(0, Number(state.attempts) || 0) };
}
function recordFailedLogin(name) {
  const key = safeName(name).toLocaleLowerCase();
  if (!key) return;
  const state = lockoutState();
  const previous = state[key] || {};
  const attempts = Math.max(0, Number(previous.attempts) || 0) + 1;
  const cooldown = attempts >= MAX_PIN_ATTEMPTS ? BASE_COOLDOWN_MS * (2 ** Math.min(5, Math.floor((attempts - MAX_PIN_ATTEMPTS) / MAX_PIN_ATTEMPTS))) : 0;
  state[key] = { attempts, until: cooldown ? Date.now() + cooldown : 0 };
  writeJson(LOCKOUT_KEY, state);
}
function clearFailedLogins(name) {
  const key = safeName(name).toLocaleLowerCase();
  const state = lockoutState(); delete state[key]; writeJson(LOCKOUT_KEY, state);
}
const ITERATIONS = 150000;
const encoder = new TextEncoder();
let activeSession = null;

export const PERMISSIONS = Object.freeze([
  'attendance', 'payment', 'homework', 'members', 'events', 'reminders', 'settings', 'backup',
]);

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value ?? fallback;
  } catch { return fallback; }
}
function writeJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
function accounts() {
  const value = readJson(ACCOUNT_KEY, []);
  return Array.isArray(value) ? value.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && typeof x.name === 'string' && ['manager', 'operator'].includes(x.role) && typeof x.salt === 'string' && typeof x.pinHash === 'string' && Array.isArray(x.permissions)) : [];
}
function auditRows() {
  const value = readJson(AUDIT_KEY, []);
  if (!Array.isArray(value)) return [];
  return value.filter((row) => row && typeof row === 'object'
    && typeof row.id === 'string' && typeof row.at === 'string' && Number.isFinite(Date.parse(row.at))
    && typeof row.operatorId === 'string' && typeof row.operatorName === 'string'
    && typeof row.action === 'string' && /^[a-z][a-z0-9:_-]{1,80}$/i.test(row.action))
    .slice(-2000).map((row) => ({ id: row.id.slice(0, 100), at: row.at, operatorId: row.operatorId.slice(0, 100), operatorName: safeName(row.operatorName), action: row.action, entityId: /^[a-z0-9_-]{1,100}$/i.test(String(row.entityId || '')) ? String(row.entityId || '') : '' }));
}
function id() { return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`; }
function toBase64(bytes) {
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromBase64(salt), iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return toBase64(new Uint8Array(bits));
}
function safeName(value) { return String(value || '').trim().slice(0, 80); }
function validPin(pin) { return typeof pin === 'string' && /^\d{4,12}$/.test(pin); }

export function hasManager() { return accounts().some((account) => account.active !== false && account.role === 'manager'); }
export function isSetupRequired() { return !hasManager(); }

export async function initializeManager(name, pin) {
  if (hasManager() || !safeName(name) || !validPin(pin) || !globalThis.crypto?.subtle) return false;
  const salt = new Uint8Array(16); crypto.getRandomValues(salt);
  const saltText = toBase64(salt);
  const account = { id: id(), name: safeName(name), role: 'manager', permissions: [...PERMISSIONS], salt: saltText, pinHash: await hashPin(pin, saltText), active: true, createdAt: new Date().toISOString() };
  if (!writeJson(ACCOUNT_KEY, [account])) return false;
  activeSession = { operatorId: account.id, operatorName: account.name, role: account.role, permissions: [...account.permissions], startedAt: new Date().toISOString() };
  recordAudit('identity:manager-initialized');
  return true;
}

export async function login(name, pin) {
  const loginName = safeName(name);
  if (!validPin(pin) || !globalThis.crypto?.subtle) { recordFailedLogin(loginName); return false; }
  if (getLoginLockout(loginName).locked) return false;
  const account = accounts().find((x) => x.active !== false && x.name.toLocaleLowerCase() === loginName.toLocaleLowerCase());
  if (!account) { recordFailedLogin(loginName); return false; }
  let candidate;
  try { candidate = await hashPin(pin, account.salt); } catch { recordFailedLogin(loginName); return false; }
  if (candidate.length !== account.pinHash.length) { recordFailedLogin(loginName); return false; }
  let diff = 0; for (let i = 0; i < candidate.length; i += 1) diff |= candidate.charCodeAt(i) ^ account.pinHash.charCodeAt(i);
  if (diff !== 0) { recordFailedLogin(loginName); return false; }
  clearFailedLogins(loginName);
  activeSession = { operatorId: account.id, operatorName: account.name, role: account.role, permissions: [...(account.permissions || [])], startedAt: new Date().toISOString() };
  recordAudit('identity:login');
  return true;
}

export function logout() { if (activeSession) recordAudit('identity:logout'); activeSession = null; }
export function getSession() {
  if (!activeSession || !accounts().some((account) => account.id === activeSession.operatorId && account.active !== false)) return null;
  return { ...activeSession, permissions: [...activeSession.permissions] };
}
export function hasSecurityMode() { return hasManager(); }
export function hasPermission(permission) {
  if (!hasManager()) return true;
  const session = getSession();
  return !!session && (session.role === 'manager' || session.permissions.includes('*') || session.permissions.includes(permission));
}
export function requirePermission(permission) { return hasPermission(permission); }

export function recordAudit(action, entityId = '') {
  if (!activeSession) return false;
  const allowedAction = /^[a-z][a-z0-9:_-]{1,80}$/i.test(String(action)) ? String(action) : 'data:changed';
  const rows = auditRows();
  rows.push({ id: id(), at: new Date().toISOString(), operatorId: activeSession.operatorId, operatorName: activeSession.operatorName, action: allowedAction, entityId: /^[a-z0-9_-]{1,100}$/i.test(String(entityId || '')) ? String(entityId) : '' });
  return writeJson(AUDIT_KEY, rows.slice(-2000));
}
export function getAuditLog() {
  if (getSession()?.role !== 'manager') return [];
  return auditRows().map(({ id: rowId, at, operatorId, operatorName, action, entityId }) => ({ id: rowId, at, operatorId, operatorName, action, entityId }));
}
export function listOperators() { if (getSession()?.role !== 'manager') return []; return accounts().map(({ id: operatorId, name, role, permissions, active, createdAt }) => ({ id: operatorId, name, role, permissions: [...(permissions || [])], active: active !== false, createdAt })); }

export async function createOperator(name, pin, permissions = []) {
  if (activeSession?.role !== 'manager' || !safeName(name) || !validPin(pin) || !Array.isArray(permissions) || permissions.some((p) => !PERMISSIONS.includes(p)) || accounts().some((x) => x.name.toLocaleLowerCase() === safeName(name).toLocaleLowerCase()) || !globalThis.crypto?.subtle) return false;
  const salt = new Uint8Array(16); crypto.getRandomValues(salt); const saltText = toBase64(salt);
  const account = { id: id(), name: safeName(name), role: 'operator', permissions: [...new Set(permissions)], salt: saltText, pinHash: await hashPin(pin, saltText), active: true, createdAt: new Date().toISOString() };
  if (!writeJson(ACCOUNT_KEY, [...accounts(), account])) return false;
  recordAudit('operator:created', account.id); return true;
}

export function updateOperatorPermissions(operatorId, permissions) {
  if (activeSession?.role !== 'manager' || !Array.isArray(permissions) || permissions.some((p) => !PERMISSIONS.includes(p))) return false;
  const rows = accounts(); const account = rows.find((x) => x.id === operatorId && x.active !== false);
  if (!account || account.role === 'manager') return false;
  account.permissions = [...new Set(permissions)];
  if (!writeJson(ACCOUNT_KEY, rows)) return false;
  recordAudit('operator:permissions-updated', operatorId); return true;
}
export function deactivateOperator(operatorId) {
  if (activeSession?.role !== 'manager') return false;
  const rows = accounts(); const account = rows.find((x) => x.id === operatorId && x.active !== false);
  if (!account || account.role === 'manager') return false;
  account.active = false;
  if (!writeJson(ACCOUNT_KEY, rows)) return false;
  recordAudit('operator:deactivated', operatorId); return true;
}
