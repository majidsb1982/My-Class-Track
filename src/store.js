/* ============================================================
   src/store.js — Data layer (the ONLY module touching localStorage)
   Schema versioning + safe migration + CRUD + change events.
   ============================================================ */

import {
  todayJalali, toJalali, addJalaliDays, jalaliDiffDays, jalaliMonthLength,
} from './jalali.js';
import { requirePermission, recordAudit, getAuditLog, updateOperatorPermissions as updateOperatorPermissionsLocal, deactivateOperator as deactivateOperatorLocal } from './security.js';

/* ---------- Config ---------- */

const ROOT_KEY = 'mct:data';
const SCHEMA_VERSION = 4;

/** Application roles a member can hold. */
export const ROLES = {
  attendance: { label: 'پیگیری حضور', badge: 'primary' },
  payment: { label: 'شهریه', badge: 'success' },
  homework: { label: 'تکالیف', badge: 'warning' },
  supporter: { label: 'حامی', badge: 'problem' },
};

export const ROLE_KEYS = Object.keys(ROLES);

/**
 * Kinds of gathering the class organises. Each carries its own icon and badge
 * tone so an event is recognisable at a glance in a list.
 */
export const EVENT_TYPES = {
  seminar: { label: 'سمینار', icon: '🎓', tone: 'primary' },
  gathering: { label: 'گردهمایی', icon: '🤝', tone: 'success' },
  celebration: { label: 'جشن', icon: '🎉', tone: 'warning' },
  workshop: { label: 'کارگاه', icon: '🛠️', tone: 'problem' },
  trip: { label: 'اردو', icon: '🚌', tone: 'primary' },
  meeting: { label: 'جلسه فوق‌برنامه', icon: '📌', tone: 'success' },
};

export const EVENT_TYPE_KEYS = Object.keys(EVENT_TYPES);

/* ---------- Default schema ---------- */

function createDefaultData() {
  return {
    version: SCHEMA_VERSION,
    members: [],
    sessions: [],       // attendance per session: { id, jy,jm,jd, slots: {1:{},2:{}} }
    payments: [],       // { sessionId, memberId, paid, dateJy, note }
    homeworks: [],      // { id, jy,jm,jd, text }
    classSchedule: [],  // { id, weekday:0..6 (0=Sat), start:"19:00", end:"21:00" }
    periods: [],        // archived role assignments: { id, startedAt, endedAt, members:[{id,name,roles}] }
    reminders: [],      // { id, title, at, place, note, done, firedAt }
    events: [],         // { id, type, title, jy,jm,jd, start, end, place, note }
    meta: { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  };
}

/* ---------- Persistence ---------- */

let data = createDefaultData();
let loaded = false;
const listeners = new Set();

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** True for a JSON record, excluding arrays and null. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Migrate an older/incomplete payload to the current schema without losing data.
 * Each step is defensive: unknown fields are preserved, missing ones defaulted.
 */
function migrate(input) {
  const base = createDefaultData();
  if (!isRecord(input)) return base;

  const out = { ...base, ...input };
  out.version = SCHEMA_VERSION;

  // Ensure array fields are arrays.
  for (const key of ['members', 'sessions', 'payments', 'homeworks', 'classSchedule', 'periods', 'reminders', 'events']) {
    if (!Array.isArray(out[key])) out[key] = [];
    // A partially-written or manually edited localStorage payload can contain
    // nulls/primitives in record lists. Drop those rows before any normalizer
    // or UI code dereferences their fields.
    else out[key] = out[key].filter(isRecord);
  }

  // Normalise members (v0 -> v1: roles string -> array, Persian labels -> keys)
  // (v1 -> v2: avatar, second phone, address; recordings on attendance records)
  out.members = out.members.map((m) => ({
    id: m.id || makeId('m'),
    name: typeof m.name === 'string' ? m.name : '',
    firstName: typeof m.firstName === 'string' ? m.firstName : splitLegacyName(m.name).firstName,
    lastName: typeof m.lastName === 'string' ? m.lastName : splitLegacyName(m.name).lastName,
    phone: typeof m.phone === 'string' ? m.phone : '',
    whatsapp: typeof m.whatsapp === 'string' ? m.whatsapp : '',
    phone2: typeof m.phone2 === 'string' ? m.phone2 : '',
    address: typeof m.address === 'string' ? m.address : '',
    // Avatars are small data-URLs; drop anything that is not one so a corrupt
    // backup cannot smuggle a huge or non-image string into storage.
    avatar: isDataImage(m.avatar) ? m.avatar : '',
    birth: sanitizeBirth(m.birth),
    roles: normalizeRoles(m.roles),
    note: typeof m.note === 'string' ? m.note : '',
    active: m.active !== false,
    createdAt: m.createdAt || new Date().toISOString(),
  }));

  out.reminders = out.reminders.map((r) => ({
    id: r.id || makeId('r'),
    title: typeof r.title === 'string' ? r.title : '',
    at: typeof r.at === 'string' ? r.at : '',
    place: typeof r.place === 'string' ? r.place : '',
    note: typeof r.note === 'string' ? r.note : '',
    done: r.done === true,
    firedAt: typeof r.firedAt === 'string' ? r.firedAt : '',
  })).filter((r) => r.title && r.at);

  // Events (v2 -> v3). An event without a valid Jalali date is dropped rather
  // than kept as a half-rendered card.
  out.events = out.events.map((e) => ({
    id: e.id || makeId('e'),
    type: EVENT_TYPE_KEYS.includes(e.type) ? e.type : 'gathering',
    title: typeof e.title === 'string' ? e.title : '',
    jy: Number(e.jy), jm: Number(e.jm), jd: Number(e.jd),
    start: typeof e.start === 'string' ? e.start : '',
    end: typeof e.end === 'string' ? e.end : '',
    place: typeof e.place === 'string' ? e.place : '',
    note: typeof e.note === 'string' ? e.note : '',
    createdAt: e.createdAt || new Date().toISOString(),
  })).filter((e) => e.title && Number.isInteger(e.jy) && Number.isInteger(e.jm)
    && Number.isInteger(e.jd) && e.jm >= 1 && e.jm <= 12 && e.jd >= 1
    && e.jd <= jalaliMonthLength(e.jy, e.jm));

  out.meta = { ...base.meta, ...(input.meta || {}) };
  return out;
}

/** Normalise a birth record from trusted old data, dropping impossible dates. */
function splitLegacyName(value) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  return { firstName: parts.shift() || '', lastName: parts.join(' ') };
}

function sanitizeBirth(value) {
  if (!value || typeof value !== 'object') return null;
  const jy = Number(value.jy);
  const jm = Number(value.jm);
  const jd = Number(value.jd);
  if (!isValidJalaliDate(jy, jm, jd)) return null;
  return { jy, jm, jd };
}

/** True when jy/jm/jd describe a real Jalali date. */
function isValidJalaliDate(jy, jm, jd) {
  return Number.isInteger(jy) && Number.isInteger(jm) && Number.isInteger(jd)
    && jy > 0 && jm >= 1 && jm <= 12 && jd >= 1
    && jd <= jalaliMonthLength(jy, jm);
}

/** Is this value a small inline image data-URL we are willing to store? */
function isDataImage(value) {
  return typeof value === 'string'
    && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    && value.length <= 120000; // ~90 KB of binary, enough for a 160px avatar
}

/** Load data from localStorage (idempotent). */
export function load() {
  if (loaded) return data;
  let raw = null;
  try {
    raw = localStorage.getItem(ROOT_KEY);
  } catch {
    raw = null;
  }
  const parsed = raw ? safeParse(raw) : null;
  if (!parsed) {
    data = createDefaultData();
    loaded = true;
    persist(); // write defaults once so the key exists
    return data;
  }
  const needsMigration = parsed.version !== SCHEMA_VERSION;
  data = migrate(parsed);
  loaded = true;
  // Persist the migrated shape immediately so an interrupted session cannot
  // leave a stale schema on disk.
  if (needsMigration) persist();
  return data;
}

function persist() {
  data.meta.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(ROOT_KEY, JSON.stringify(data));
  } catch (err) {
    // Quota or private mode — surface to the caller via event so UI can warn.
    emit({ type: 'error', reason: 'persist-failed', error: err });
    return false;
  }
  return true;
}

/** Emit a change event to all subscribers. */
function emit(detail) {
  listeners.forEach((fn) => {
    try { fn(detail); } catch { /* listener errors must not break the store */ }
  });
}

/** Subscribe to data changes. Returns an unsubscribe function. */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Commit a mutation: persist + notify. */
function commit(type, extra = {}) {
  const saved = persist();
  if (saved) recordAudit(type, extra.id || '');
  emit({ type, ...extra });
  return saved;
}

/* ---------- Helpers ---------- */

function makeId(prefix = 'x') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/* ---------- Reads ---------- */

export function getData({ permission = 'settings' } = {}) {
  if (!requirePermission(permission)) return null;
  load();
  return clone(data);
}

export function getMembers({ includeInactive = false, permission = 'members' } = {}) {
  if (!requirePermission(permission)) return [];
  load();
  const members = includeInactive ? data.members : data.members.filter((m) => m.active !== false);
  if (requirePermission('members')) return clone(members);
  return clone(members.map(({ id, name, roles, active, avatar }) => ({ id, name, roles, active, avatar })));
}

export function getMember(id) {
  if (!requirePermission('members')) return null;
  load();
  const m = data.members.find((x) => x.id === id);
  return m ? clone(m) : null;
}

export function getSchedule() {
  load();
  return clone(data.classSchedule);
}

export function getPeriods() {
  load();
  return clone(data.periods);
}

/**
 * Archive the current role snapshot as a closed period and apply new roles.
 * One atomic write: the snapshot, the closing of the previous period and every
 * member's new roles are committed together, so an interrupted run cannot leave
 * a half-applied period behind.
 *
 * @param {Map<string,string[]>|Object} roleAssignments memberId -> role keys
 * @returns {{ok:boolean, id:string}}
 */
export function startNewPeriod(roleAssignments) {
  if (!requirePermission('members')) return { ok: false, error: 'permission-denied' };
  load();
  const today = todayJalali();
  const entries = roleAssignments instanceof Map
    ? [...roleAssignments.entries()]
    : Object.entries(roleAssignments || {});

  // Close the currently open period (if any) on the same day the new one starts.
  for (let i = data.periods.length - 1; i >= 0; i -= 1) {
    if (!data.periods[i].endedAt) { data.periods[i].endedAt = today; break; }
  }

  const snapshot = data.members
    .filter((m) => m.active !== false)
    .map((m) => ({ id: m.id, name: m.name, roles: [...m.roles] }));

  const period = { id: makeId('p'), startedAt: { ...today }, endedAt: null, members: snapshot };
  data.periods.push(period);

  for (const [memberId, roles] of entries) {
    const m = data.members.find((x) => x.id === memberId);
    if (m) m.roles = normalizeRoles(roles);
  }

  commit('period:start', { id: period.id });
  return { ok: true, id: period.id };
}

/* ---------- Member CRUD ---------- */

/**
 * Create or update a member.
 * @param {Object} input { id?, name, phone, birth, roles, note }
 * @returns {{ok:boolean, id?:string, errors?:Object}}
 */
export function saveMember(input) {
  if (!requirePermission('members')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = validateMember(input);
  if (Object.keys(errors).length) return { ok: false, errors };

  const member = {
    id: input.id || makeId('m'),
    name: [String(input.firstName || '').trim(), String(input.lastName || '').trim()].filter(Boolean).join(' ') || String(input.name || '').trim(),
    firstName: String(input.firstName || splitLegacyName(input.name).firstName).trim(),
    lastName: String(input.lastName || splitLegacyName(input.name).lastName).trim(),
    phone: normalizePhone(input.phone),
    whatsapp: normalizePhone(input.whatsapp),
    phone2: normalizePhone(input.phone2),
    address: String(input.address || '').trim(),
    avatar: isDataImage(input.avatar) ? input.avatar : '',
    birth: input.birth ? { jy: input.birth.jy, jm: input.birth.jm, jd: input.birth.jd } : null,
    roles: normalizeRoles(input.roles),
    note: String(input.note || '').trim(),
    active: true,
    createdAt: input.createdAt || new Date().toISOString(),
  };

  const idx = data.members.findIndex((m) => m.id === member.id);
  if (idx === -1) {
    data.members.push(member);
    commit('member:create', { id: member.id });
  } else {
    member.createdAt = data.members[idx].createdAt;
    member.active = data.members[idx].active !== false;
    data.members[idx] = member;
    commit('member:update', { id: member.id });
  }
  return { ok: true, id: member.id };
}

/**
 * Atomically replace roles for a selected set of active members.
 * Authorization is re-checked here, not trusted from the member-screen UI.
 * Audit data contains only the action name (never member notes or role payloads).
 */
export function bulkUpdateMemberRoles(memberIds, roles) {
  if (!requirePermission('members')) return { ok: false, error: 'permission-denied' };
  load();
  if (!Array.isArray(memberIds) || memberIds.length === 0
    || memberIds.some((id) => typeof id !== 'string' || !id)
    || !Array.isArray(roles) || roles.some((role) => !ROLE_KEYS.includes(role))) {
    return { ok: false, error: 'invalid-input' };
  }

  const ids = [...new Set(memberIds)];
  if (ids.length !== memberIds.length) return { ok: false, error: 'invalid-selection' };
  const selected = data.members.filter((member) => ids.includes(member.id) && member.active !== false);
  if (selected.length !== ids.length) return { ok: false, error: 'member-not-found' };

  const nextRoles = [...new Set(roles)];
  const previous = selected.map((member) => [...member.roles]);
  selected.forEach((member) => { member.roles = [...nextRoles]; });
  const saved = commit('member:bulk-roles-updated');
  if (!saved) selected.forEach((member, index) => { member.roles = previous[index]; });
  return saved
    ? { ok: true, updated: selected.length }
    : { ok: false, error: 'persist-failed' };
}

/** Deactivate (soft-delete) a member so history stays intact. */
export function archiveMember(id) {
  if (!requirePermission('members')) return false;
  load();
  const m = data.members.find((x) => x.id === id);
  if (!m) return false;
  m.active = false;
  commit('member:archive', { id });
  return true;
}

/** Restore a deactivated member without changing its stable identity or history. */
export function restoreMember(id) {
  if (!requirePermission('members')) return false;
  load();
  const member = data.members.find((item) => item.id === id);
  if (!member || member.active !== false) return false;
  member.active = true;
  commit('member:restore', { id });
  return true;
}

/** Permanently remove a member. */
export function deleteMember(id) {
  if (!requirePermission('members')) return false;
  load();
  const before = data.members.length;
  data.members = data.members.filter((m) => m.id !== id);
  if (data.members.length === before) return false;
  commit('member:delete', { id });
  return true;
}

/* ---------- Sessions & attendance ---------- */

/** Attendance statuses for a slot. */
export const ATTENDANCE_STATUS = {
  present: { label: 'حاضر', icon: '✅', tone: 'success' },
  late: { label: 'تأخیر', icon: '⏰', tone: 'warning' },
  absent: { label: 'غایب', icon: '❌', tone: 'danger' },
  problem: { label: 'مشکل', icon: '⚠️', tone: 'problem' },
};

export const STATUS_KEYS = Object.keys(ATTENDANCE_STATUS);

/** Find a session by its Jalali date, or null. */
export function findSessionByDate(jy, jm, jd) {
  load();
  return data.sessions.find((s) => s.jy === jy && s.jm === jm && s.jd === jd) || null;
}

/**
 * Get or create the session for a given Jalali date.
 * @returns {{id:string, jy:number, jm:number, jd:number, slots:Object}}
 */
export function ensureSession(jy, jm, jd, permission = 'attendance') {
  if (!requirePermission(permission)) return null;
  load();
  let session = data.sessions.find((s) => s.jy === jy && s.jm === jm && s.jd === jd);
  if (!session) {
    session = { id: makeId('s'), jy, jm, jd, slots: { 1: {}, 2: {} } };
    data.sessions.push(session);
    commit('session:create', { id: session.id });
  }
  // Defensive: older sessions may lack a slot map.
  if (!session.slots) session.slots = { 1: {}, 2: {} };
  if (!session.slots[1]) session.slots[1] = {};
  if (!session.slots[2]) session.slots[2] = {};
  return clone(permission === 'payment' && !requirePermission('attendance')
    ? { id: session.id, jy: session.jy, jm: session.jm, jd: session.jd } : session);
}

/** List sessions, newest first. */
export function getSessions(permission = 'attendance') {
  if (!requirePermission(permission)) return [];
  load();
  const sessions = [...data.sessions].sort((a, b) => (b.jy - a.jy) || (b.jm - a.jm) || (b.jd - a.jd));
  return clone(permission === 'payment' && !requirePermission('attendance')
    ? sessions.map(({ id, jy, jm, jd }) => ({ id, jy, jm, jd })) : sessions);
}

export function getSession(id, permission = 'attendance') {
  if (!requirePermission(permission)) return null;
  load();
  const s = data.sessions.find((x) => x.id === id);
  if (!s) return null;
  return clone(permission === 'payment' && !requirePermission('attendance')
    ? { id: s.id, jy: s.jy, jm: s.jm, jd: s.jd } : s);
}

/**
 * Record a member's attendance for one slot of one session.
 * @param {string} sessionId
 * @param {1|2} slot
 * @param {string} memberId
 * @param {Object} entry { status, lateTime, note, voice }
 */
export function setAttendance(sessionId, slot, memberId, entry) {
  if (!requirePermission('attendance')) return false;
  load();
  const session = data.sessions.find((s) => s.id === sessionId);
  if (!session) return { ok: false, errors: { session: 'جلسه پیدا نشد.' } };

  const key = String(slot);
  if (key !== '1' && key !== '2') return { ok: false, errors: { slot: 'نوبت نامعتبر است.' } };
  if (!session.slots) session.slots = { 1: {}, 2: {} };
  if (!session.slots[key]) session.slots[key] = {};

  if (!entry || !entry.status) {
    delete session.slots[key][memberId];
  } else {
    if (!STATUS_KEYS.includes(entry.status)) {
      return { ok: false, errors: { status: 'وضعیت نامعتبر است.' } };
    }
    const rec = { status: entry.status, at: new Date().toISOString() };
    const lateTime = String(entry.lateTime || '').trim();
    if (entry.status === 'late' && lateTime) rec.lateTime = lateTime;
    const note = String(entry.note || '').trim();
    if (note) rec.note = note;
    // A voice note is an audio data-URL; cap it so one long clip cannot fill
    // the whole storage quota. `duration` is in milliseconds.
    if (isAudioData(entry.voice)) {
      rec.voice = entry.voice;
      if (Number.isFinite(entry.voiceMs) && entry.voiceMs > 0) {
        rec.voiceMs = Math.round(entry.voiceMs);
      }
    }
    session.slots[key][memberId] = rec;
  }
  commit('attendance:set', { sessionId, slot: key, memberId });
  return { ok: true };
}

/** Is this value an audio data-URL small enough to store? */
function isAudioData(value) {
  return typeof value === 'string'
    && /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(value)
    && value.length <= 900000; // ~650 KB of audio, about a minute of opus
}

/** How many members have a decision in the given slot. */
export function attendanceProgress(session, slot) {
  const map = session?.slots?.[String(slot)] || {};
  return Object.keys(map).length;
}

/**
 * Attendance records for one slot. Returns the members still awaiting a
 * decision, each carrying their previous round for context.
 */
export function getPendingMembers(session, slot) {
  load();
  const members = data.members.filter((m) => m.active !== false);
  const current = session?.slots?.[String(slot)] || {};
  const previous = slot === 2 ? (session?.slots?.['1'] || {}) : {};

  return clone(members.filter((m) => !current[m.id]).map((m) => ({
    ...m,
    previous: previous[m.id] || null,
  })));
}

/** Validate member input. Returns an errors map (empty when valid). */
export function validateMember(input) {
  const errors = {};
  const name = String(input?.name || '').trim();
  if (!name) errors.name = 'نام را وارد کنید.';
  else if (name.length > 80) errors.name = 'نام بیش از حد طولانی است.';

  const phone = String(input?.phone || '').trim();
  if (phone) {
    const digits = toLatinDigitsLocal(phone).replace(/[\s()-]/g, '');
    if (!/^0?9\d{9}$/.test(digits) && !/^0\d{2,3}\d{7,8}$/.test(digits)) {
      errors.phone = 'شماره تماس معتبر نیست (مثال: ۰۹۱۲۳۴۵۶۷۸۹).';
    }
  }

  const phone2 = String(input?.phone2 || '').trim();
  if (phone2) {
    const digits = toLatinDigitsLocal(phone2).replace(/[\s()-]/g, '');
    if (!/^0?9\d{9}$/.test(digits) && !/^0\d{2,3}\d{7,8}$/.test(digits)) {
      errors.phone2 = 'شماره دوم معتبر نیست.';
    } else if (phone && toLatinDigitsLocal(phone).replace(/[\s()-]/g, '') === digits) {
      errors.phone2 = 'شماره دوم با شماره اول یکسان است.';
    }
  }
  if (input?.birth) {
    const { jy, jm, jd } = input.birth;
    if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)
      || jy < 1 || jm < 1 || jm > 12 || jd < 1) {
      errors.birth = 'تاریخ تولد معتبر نیست.';
    } else if (jd > jalaliMonthLength(jy, jm)) {
      errors.birth = 'این روز در ماه انتخابی وجود ندارد.';
    }
  }
  return errors;
}

/**
 * Coerce legacy role values (string or array, key or Persian label) into the
 * current array-of-keys form. Unknown values are dropped rather than kept.
 */
function normalizeRoles(value) {
  const list = Array.isArray(value) ? value : (value == null ? [] : [value]);
  const labelToKey = Object.fromEntries(ROLE_KEYS.map((k) => [ROLES[k].label, k]));
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const key = ROLE_KEYS.includes(raw) ? raw : labelToKey[raw.trim()];
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

function toLatinDigitsLocal(v) {
  return String(v)
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function normalizePhone(phone) {
  const digits = toLatinDigitsLocal(String(phone || '')).replace(/[\s()-]/g, '');
  return digits;
}

/**
 * Is this phone number already used by a different member?
 * Duplicate numbers are almost always a typo, and they make the call list
 * ambiguous, so the member form warns about them.
 * @returns {string|null} the clashing member's name, or null.
 */
export function findPhoneOwner(phone, exceptId = null) {
  if (!requirePermission('members')) return null;
  load();
  const digits = normalizePhone(phone);
  if (!digits) return null;
  const clash = data.members.find((m) => m.id !== exceptId && normalizePhone(m.phone) === digits);
  return clash ? clash.name : null;
}

/* ---------- Class schedule ---------- */

export function saveScheduleEntry(entry) {
  if (!requirePermission('settings')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = {};
  const input = entry || {};
  if (!Number.isInteger(input.weekday) || input.weekday < 0 || input.weekday > 6) {
    errors.weekday = 'روز هفته را انتخاب کنید.';
  }
  if (!isTime(input.start)) errors.start = 'ساعت شروع معتبر نیست.';
  if (!isTime(input.end)) errors.end = 'ساعت پایان معتبر نیست.';
  if (!errors.start && !errors.end && timeToMinutes(input.end) <= timeToMinutes(input.start)) {
    errors.end = 'ساعت پایان باید بعد از شروع باشد.';
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const item = {
    id: input.id || makeId('c'),
    weekday: input.weekday,
    start: input.start,
    end: input.end,
  };
  const idx = data.classSchedule.findIndex((c) => c.id === item.id);
  if (idx === -1) data.classSchedule.push(item);
  else data.classSchedule[idx] = item;
  commit('schedule:save', { id: item.id });
  return { ok: true, id: item.id };
}

export function deleteScheduleEntry(id) {
  if (!requirePermission('settings')) return false;
  load();
  const before = data.classSchedule.length;
  data.classSchedule = data.classSchedule.filter((c) => c.id !== id);
  if (data.classSchedule.length === before) return false;
  commit('schedule:delete', { id });
  return true;
}

function isTime(v) {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function timeToMinutes(v) {
  if (!isTime(v)) return NaN;
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

/* ---------- Next class & birthdays ---------- */

/** Next upcoming class occurrence as { jy,jm,jd, start, end, weekday } or null. */
export function getNextClass(from = new Date()) {
  load();
  if (!data.classSchedule.length) return null;

  const todayJ = toJalali(from);
  // JS getDay: 0=Sun..6=Sat  ->  our weekday index: 0=Sat..6=Fri
  const todayIndex = (from.getDay() + 1) % 7;
  const nowMinutes = from.getHours() * 60 + from.getMinutes();

  let best = null;
  for (let offset = 0; offset <= 7; offset += 1) {
    for (const c of data.classSchedule) {
      const target = (todayIndex + offset) % 7;
      if (target !== c.weekday) continue;
      if (offset === 0 && timeToMinutes(c.start) <= nowMinutes) continue; // already started today
      const j = addJalaliDays(todayJ, offset);
      best = { ...j, start: c.start, end: c.end, weekday: c.weekday, offset };
      break;
    }
    if (best) break;
  }
  return best;
}

/** Upcoming birthdays within `days` days. Returns [{member, jy,jm,jd, daysLeft}] sorted. */
export function getUpcomingBirthdays(days = 7, from = new Date()) {
  load();
  const todayJ = toJalali(from);
  const out = [];
  for (const m of data.members) {
    if (m.active === false || !m.birth) continue;
    // Candidate birthday in the current or next Jalali year.
    for (const yearOffset of [0, 1]) {
      const jy = todayJ.jy + yearOffset;
      const candidate = safeBirthday(jy, m.birth.jm, m.birth.jd);
      if (!candidate) continue;
      const diff = jalaliDiffDays(candidate, todayJ);
      if (diff >= 0 && diff <= days) {
        out.push({ member: clone(m), ...candidate, daysLeft: diff });
        break;
      }
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ---------- Events (seminars, gatherings, celebrations) ---------- */

/**
 * List events, soonest first. Past events are included so the archive works.
 * @param {{type?: string}} [options]
 */
export function getEvents({ type = '' } = {}) {
  load();
  const list = type ? data.events.filter((e) => e.type === type) : data.events;
  return clone([...list].sort((a, b) => (a.jy - b.jy) || (a.jm - b.jm) || (a.jd - b.jd)));
}

export function getEvent(id) {
  load();
  const e = data.events.find((x) => x.id === id);
  return e ? clone(e) : null;
}

/**
 * Upcoming events within `days` days (today included), soonest first.
 * Used by the home dashboard.
 */
export function getUpcomingEvents(days = 30, from = new Date()) {
  load();
  const todayJ = toJalali(from);
  return clone(data.events
    .map((e) => ({ ...e, daysLeft: jalaliDiffDays({ jy: e.jy, jm: e.jm, jd: e.jd }, todayJ) }))
    .filter((e) => e.daysLeft >= 0 && e.daysLeft <= days)
    .sort((a, b) => a.daysLeft - b.daysLeft));
}

/**
 * Create or update an event.
 * @param {Object} input { id?, type, title, jy, jm, jd, start, end, place, note }
 * @returns {{ok:boolean, id?:string, errors?:Object}}
 */
export function saveEvent(input) {
  if (!requirePermission('events')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = {};
  const entry = input || {};

  const title = String(entry.title || '').trim();
  if (!title) errors.title = 'عنوان برنامه را وارد کنید.';
  else if (title.length > 120) errors.title = 'عنوان بیش از حد طولانی است.';

  if (!EVENT_TYPE_KEYS.includes(entry.type)) errors.type = 'نوع برنامه را انتخاب کنید.';

  const { jy, jm, jd } = entry;
  if (!isValidJalaliDate(jy, jm, jd)) {
    errors.date = 'تاریخ برنامه معتبر نیست.';
  }

  const start = String(entry.start || '').trim();
  const end = String(entry.end || '').trim();
  if (start && !isTime(start)) errors.start = 'ساعت شروع معتبر نیست.';
  if (end && !isTime(end)) errors.end = 'ساعت پایان معتبر نیست.';
  if (!errors.start && !errors.end && start && end && timeToMinutes(end) <= timeToMinutes(start)) {
    errors.end = 'ساعت پایان باید بعد از شروع باشد.';
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  const item = {
    id: entry.id || makeId('e'),
    type: entry.type,
    title,
    jy, jm, jd,
    start: start || '',
    end: end || '',
    place: String(entry.place || '').trim(),
    note: String(entry.note || '').trim(),
    createdAt: entry.createdAt || new Date().toISOString(),
  };
  const idx = data.events.findIndex((e) => e.id === item.id);
  if (idx === -1) data.events.push(item);
  else data.events[idx] = item;
  commit('event:save', { id: item.id });
  return { ok: true, id: item.id };
}

export function deleteEvent(id) {
  if (!requirePermission('events')) return false;
  load();
  const before = data.events.length;
  data.events = data.events.filter((e) => e.id !== id);
  if (data.events.length === before) return false;
  commit('event:delete', { id });
  return true;
}

/* ---------- Reminders ---------- */

/**
 * List reminders, soonest first. Finished ones are excluded unless asked for.
 * @param {{includeDone?: boolean}} [options]
 */
export function getReminders({ includeDone = false } = {}) {
  load();
  return clone(data.reminders
    .filter((r) => includeDone || !r.done)
    .sort((a, b) => String(a.at).localeCompare(String(b.at))));
}

export function getReminder(id) {
  load();
  const r = data.reminders.find((x) => x.id === id);
  return r ? clone(r) : null;
}

/**
 * Create or update a reminder.
 * @param {Object} input { id?, title, at (ISO), place, note }
 * @returns {{ok:boolean, id?:string, errors?:Object}}
 */
export function saveReminder(input) {
  if (!requirePermission('reminders')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = {};
  const title = String(input?.title || '').trim();
  if (!title) errors.title = 'عنوان یادآور را وارد کنید.';
  else if (title.length > 120) errors.title = 'عنوان بیش از حد طولانی است.';

  const at = String(input?.at || '');
  const when = at ? new Date(at) : null;
  if (!when || Number.isNaN(when.getTime())) errors.at = 'زمان یادآور معتبر نیست.';

  if (Object.keys(errors).length) return { ok: false, errors };

  const item = {
    id: input.id || makeId('r'),
    title,
    at: when.toISOString(),
    place: String(input.place || '').trim(),
    note: String(input.note || '').trim(),
    done: input.done === true,
    firedAt: input.firedAt || '',
  };
  const idx = data.reminders.findIndex((r) => r.id === item.id);
  if (idx === -1) data.reminders.push(item);
  else data.reminders[idx] = { ...data.reminders[idx], ...item };
  commit('reminder:save', { id: item.id });
  return { ok: true, id: item.id };
}

/** Mark a reminder as done (or bring it back). */
export function setReminderDone(id, done = true) {
  if (!requirePermission('reminders')) return false;
  load();
  const r = data.reminders.find((x) => x.id === id);
  if (!r) return false;
  r.done = !!done;
  commit('reminder:done', { id });
  return true;
}

export function deleteReminder(id) {
  if (!requirePermission('reminders')) return false;
  load();
  const before = data.reminders.length;
  data.reminders = data.reminders.filter((r) => r.id !== id);
  if (data.reminders.length === before) return false;
  commit('reminder:delete', { id });
  return true;
}

/**
 * Reminders whose moment has arrived and that have not been announced yet.
 * The caller decides how to present them; the store only records the fact.
 */
export function getDueReminders(now = new Date()) {
  load();
  return clone(data.reminders.filter((r) => !r.done && !r.firedAt
    && r.at && new Date(r.at).getTime() <= now.getTime()));
}

/** Record that a reminder was announced, so it never fires twice. */
export function markReminderFired(id, at = new Date()) {
  if (!requirePermission('reminders')) return false;
  load();
  const r = data.reminders.find((x) => x.id === id);
  if (!r) return false;
  r.firedAt = at.toISOString();
  commit('reminder:fired', { id });
  return true;
}

/* ---------- History & analytics ---------- */

/**
 * Attendance history for one member, newest first.
 * @returns {Array<{session:Object, slot1:Object|null, slot2:Object|null, status:string|null}>}
 */
export function getMemberHistory(memberId) {
  if (!requirePermission('members')) return [];
  load();
  const out = [];
  for (const s of data.sessions) {
    const slot1 = s.slots?.['1']?.[memberId] || null;
    const slot2 = s.slots?.['2']?.[memberId] || null;
    // Prefer the round-2 decision (closest to reality), fall back to round 1.
    const record = slot2 || slot1;
    if (!record && !slot1 && !slot2) continue;
    out.push({
      session: { id: s.id, jy: s.jy, jm: s.jm, jd: s.jd },
      slot1,
      slot2,
      status: record?.status || null,
    });
  }
  return clone(out.sort((a, b) => (b.session.jy - a.session.jy)
    || (b.session.jm - a.session.jm) || (b.session.jd - a.session.jd)));
}

/**
 * Aggregate attendance stats for one member across all recorded sessions.
 * @returns {{total:number, present:number, late:number, absent:number, problem:number, rate:number}}
 */
export function getMemberStats(memberId) {
  if (!requirePermission('members')) return { total: 0, present: 0, late: 0, absent: 0, problem: 0, rate: 0 };
  const history = getMemberHistory(memberId);
  const counts = { present: 0, late: 0, absent: 0, problem: 0 };
  history.forEach((h) => { if (h.status in counts) counts[h.status] += 1; });
  const total = history.length;
  // «حاضر» and «تأخیر» both mean the person attended, so both count towards the rate.
  const attended = counts.present + counts.late;
  return {
    total,
    ...counts,
    rate: total ? Math.round((attended / total) * 100) : 0,
  };
}

/**
 * Per-session attendance totals for the trend view.
 * @returns {Array<{jy,jm,jd,label,total,present,late,absent,problem,unrecorded}>}
 */
export function getAttendanceTrend() {
  if (!requirePermission('attendance')) return [];
  load();
  const active = data.members.filter((m) => m.active !== false);
  return clone(data.sessions.map((s) => {
    const entries = s.slots?.['2'] && Object.keys(s.slots['2']).length
      ? s.slots['2']
      : (s.slots?.['1'] || {});
    const counts = { present: 0, late: 0, absent: 0, problem: 0 };
    Object.values(entries).forEach((r) => { if (r?.status in counts) counts[r.status] += 1; });
    const recorded = Object.keys(entries).length;
    return {
      jy: s.jy, jm: s.jm, jd: s.jd,
      total: active.length,
      ...counts,
      unrecorded: Math.max(0, active.length - recorded),
    };
  }).sort((a, b) => (a.jy - b.jy) || (a.jm - b.jm) || (a.jd - b.jd)));
}

/* ---------- Payments (per session) ---------- */

/** Payment records for one session. */
export function getPayments(sessionId) {
  if (!requirePermission('payment')) return [];
  load();
  return clone(data.payments.filter((p) => p.sessionId === sessionId));
}

/**
 * Record (or clear) a member's payment for a session.
 * @param {Object} input { sessionId, memberId, paid, dateJy, note }
 */
export function savePayment(input) {
  if (!requirePermission('payment')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = {};
  const entry = input || {};
  if (!entry.sessionId) errors.session = 'جلسه انتخاب نشده است.';
  if (!entry.memberId) errors.member = 'عضو انتخاب نشده است.';
  if (Object.keys(errors).length) return { ok: false, errors };

  const idx = data.payments.findIndex(
    (p) => p.sessionId === entry.sessionId && p.memberId === entry.memberId,
  );

  if (!entry.paid) {
    // A cleared payment is removed so the row returns to "unpaid".
    if (idx !== -1) {
      data.payments.splice(idx, 1);
      commit('payment:clear', { sessionId: entry.sessionId, memberId: entry.memberId });
    }
    return { ok: true };
  }

  let dateJy = null;
  if (entry.dateJy) {
    const d = entry.dateJy;
    if (!isValidJalaliDate(d.jy, d.jm, d.jd)) {
      return { ok: false, errors: { date: 'تاریخ پرداخت معتبر نیست.' } };
    }
    dateJy = { jy: d.jy, jm: d.jm, jd: d.jd };
  }

  const record = {
    sessionId: entry.sessionId,
    memberId: entry.memberId,
    paid: true,
    dateJy,
    note: String(entry.note || '').trim(),
  };

  if (idx === -1) data.payments.push(record);
  else data.payments[idx] = record;
  commit('payment:save', { sessionId: record.sessionId, memberId: record.memberId });
  return { ok: true };
}

/* ---------- Homeworks ---------- */

export function getHomeworks() {
  load();
  return clone([...data.homeworks].sort(
    (a, b) => (b.jy - a.jy) || (b.jm - a.jm) || (b.jd - a.jd),
  ));
}

export function saveHomework(input) {
  if (!requirePermission('homework')) return { ok: false, error: 'permission-denied' };
  load();
  const errors = {};
  const entry = input || {};
  const text = String(entry.text || '').trim();
  if (!text) errors.text = 'متن تکلیف را وارد کنید.';
  else if (text.length > 2000) errors.text = 'متن تکلیف بیش از حد طولانی است.';
  if (!isValidJalaliDate(entry.jy, entry.jm, entry.jd)) {
    errors.date = 'تاریخ تکلیف معتبر نیست.';
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const item = {
    id: entry.id || makeId('h'),
    jy: entry.jy, jm: entry.jm, jd: entry.jd,
    text,
  };
  const idx = data.homeworks.findIndex((h) => h.id === item.id);
  if (idx === -1) data.homeworks.push(item);
  else data.homeworks[idx] = item;
  commit('homework:save', { id: item.id });
  return { ok: true, id: item.id };
}

export function deleteHomework(id) {
  if (!requirePermission('homework')) return false;
  load();
  const before = data.homeworks.length;
  data.homeworks = data.homeworks.filter((h) => h.id !== id);
  if (data.homeworks.length === before) return false;
  commit('homework:delete', { id });
  return true;
}

/** Clamp a birthday to a valid date (handles Feb 30 style edge cases). */
function safeBirthday(jy, jm, jd) {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return null;
  if (jm < 1 || jm > 12 || jd < 1) return null;
  // Only clamp a day that genuinely does not exist in that month (e.g. 30
  // Esfand in a common year). Clamping everything to 29 would silently move a
  // 31 Farvardin birthday two days earlier.
  const day = Math.min(jd, jalaliMonthLength(jy, jm));
  return { jy, jm, jd: day };
}

/** Today's Jalali date, re-exported for convenience in UI modules. */
export { todayJalali };

/* ---------- Backup / restore ---------- */

/** Export a redacted backup; private notes and identity secrets never leave local storage. */
function redactExport(value) {
  if (Array.isArray(value)) return value.map(redactExport);
  if (!isRecord(value)) return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (/(note|pin|password|secret|salt|credential|token|apikey|voice)/i.test(key)) continue;
    out[key] = redactExport(child);
  }
  return out;
}
export function exportData() {
  if (!requirePermission('backup')) return { error: 'permission-denied' };
  load();
  return { ...redactExport(clone(data)), audit: getAuditLog() };
}
export function updateOperatorPermissions(operatorId, permissions) {
  if (!requirePermission('settings')) return false;
  return updateOperatorPermissionsLocal(operatorId, permissions);
}
export function deactivateOperator(operatorId) {
  if (!requirePermission('settings')) return false;
  return deactivateOperatorLocal(operatorId);
}


/**
 * Validate a backup payload structure.
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
export function validateBackup(payload) {
  const errors = [];
  const warnings = [];
  if (!isRecord(payload)) {
    errors.push('ساختار فایل پشتیبان نامعتبر است.');
    return { ok: false, errors, warnings };
  }
  const collections = {
    members: 'اعضا',
    sessions: 'جلسات',
    payments: 'پرداخت‌ها',
    homeworks: 'تکالیف',
    classSchedule: 'برنامه هفتگی',
    periods: 'دوره‌ها',
    reminders: 'یادآورها',
    events: 'برنامه‌ها',
  };
  if (payload.members === undefined) errors.push('بخش اعضا در فایل پشتیبان یافت نشد.');
  for (const [key, label] of Object.entries(collections)) {
    if (payload[key] === undefined) continue;
    if (!Array.isArray(payload[key])) {
      errors.push(`بخش ${label} در فایل پشتیبان باید فهرست باشد.`);
      continue;
    }
    if (payload[key].some((row) => !isRecord(row))) {
      errors.push(`یکی از موارد بخش ${label} در فایل پشتیبان نامعتبر است.`);
    }
  }
  if (payload.version == null) warnings.push('نسخه فایل مشخص نیست؛ تلاش برای مهاجرت انجام می‌شود.');
  else if (!Number.isInteger(payload.version) || payload.version < 1) errors.push('نسخه فایل پشتیبان نامعتبر است.');
  else if (payload.version > SCHEMA_VERSION) errors.push('این فایل پشتیبان متعلق به نسخه جدیدتری از برنامه است.');
  if (Array.isArray(payload.audit) || payload.operators || payload.security) warnings.push('اطلاعات هویت و ممیزیِ داخل فایل وارد نمی‌شوند؛ نشست و حساب‌های محلی حفظ خواهند شد.');
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Replace all data with a validated backup payload.
 * @returns {{ok:boolean, errors?:string[]}}
 */
export function importData(payload) {
  if (!requirePermission('backup')) return { ok: false, errors: ['permission-denied'] };
  const check = validateBackup(payload);
  if (!check.ok) return { ok: false, errors: check.errors };
  const safePayload = { ...payload };
  delete safePayload.audit;
  delete safePayload.operators;
  delete safePayload.security;
  data = migrate(safePayload);
  loaded = true;
  if (!persist()) return { ok: false, errors: ['ذخیره‌سازی بازیابی ناموفق بود.'] };
  recordAudit('data:import');
  emit({ type: 'data:import' });
  return { ok: true };
}

/** Wipe all data back to defaults. */
export function clearAll() {
  if (!requirePermission('backup')) return false;
  data = createDefaultData();
  loaded = true;
  if (!persist()) return false;
  recordAudit('data:clear');
  emit({ type: 'data:clear' });
  return true;
}

export default {
  ROLES,
  ROLE_KEYS,
  ATTENDANCE_STATUS,
  STATUS_KEYS,
  load,
  findSessionByDate,
  ensureSession,
  getSessions,
  getSession,
  setAttendance,
  attendanceProgress,
  getPendingMembers,
  subscribe,
  getData,
  getMembers,
  getMember,
  saveMember,
  archiveMember,
  deleteMember,
  validateMember,
  findPhoneOwner,
  getSchedule,
  saveScheduleEntry,
  deleteScheduleEntry,
  getPeriods,
  startNewPeriod,
  getPayments,
  savePayment,
  getHomeworks,
  saveHomework,
  deleteHomework,
  getReminders,
  getReminder,
  saveReminder,
  setReminderDone,
  deleteReminder,
  getDueReminders,
  markReminderFired,
  EVENT_TYPES,
  EVENT_TYPE_KEYS,
  getEvents,
  getEvent,
  getUpcomingEvents,
  saveEvent,
  deleteEvent,
  getNextClass,
  getUpcomingBirthdays,
  getMemberHistory,
  getMemberStats,
  getAttendanceTrend,
  exportData,
  validateBackup,
  importData,
  clearAll,
  restoreMember,
  updateOperatorPermissions,
  deactivateOperator,
};