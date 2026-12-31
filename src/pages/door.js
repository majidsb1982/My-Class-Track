/* ============================================================
   src/pages/door.js — At-the-door mode (round 2, phase 4)
   Full-screen, high contrast, one-tap recording.
   Designed to be used standing up, in a hurry, one-handed.
   ============================================================ */

import { el, icon, toast, confirmDialog } from '../ui.js';
import { avatarNode } from '../media.js';
import {
  ATTENDANCE_STATUS, STATUS_KEYS,
  getMembers, getSession, setAttendance, attendanceProgress,
} from '../store.js';
import { formatJalali, jalaliWeekdayName, toPersianDigits } from '../jalali.js';
import { reportPanel } from '../reports.js';

/**
 * Mount the full-screen at-the-door mode on <body>.
 * @param {Object} options { date, session, onExit }
 */
export function renderDoorMode(options = {}) {
  const { date, onExit = () => {} } = options;
  const sessionId = options.session.id;

  // Mount on <body> so this full-screen mode is not torn down by page re-renders.
  document.querySelector('.door-screen')?.remove();

  const screen = el('div', { class: 'door-screen' });
  document.body.append(screen);

  // --- Top bar ---
  const doneCount = el('span', { class: 'door__count' });
  const topbar = el('div', { class: 'door__topbar' }, [
    el('button', {
      type: 'button', class: 'icon-btn door__exit', 'aria-label': 'خروج از حالت پشت در',
      onclick: () => onExit(),
    }, icon('close')),
    el('div', { class: 'door__title' }, [
      el('div', { class: 'door__title-main' }, 'حالت پشت در'),
      el('div', { class: 'door__title-sub' }, `${jalaliWeekdayName(date.jy, date.jm, date.jd)} ${formatJalali(date.jy, date.jm, date.jd)}`),
    ]),
    doneCount,
  ]);
  screen.append(topbar);

  // --- List ---
  const listWrap = el('div', { class: 'door__list' });
  screen.append(listWrap);

  // --- Footer ---
  screen.append(el('div', { class: 'door__footer' }, [
    el('button', {
      type: 'button', class: 'btn btn--secondary btn--block',
      onclick: () => markAllPresent(),
    }, [icon('check'), 'همه حاضرند']),
    el('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => returnAllRound2() }, 'بازگردانی همه به صف پیگیری'),
    el('button', {
      type: 'button', class: 'btn btn--primary btn--lg btn--block',
      onclick: () => {
        showRound2Report();
      },
    }, [icon('check'), 'گزارش این نوبت']),
  ]));

  renderList();

  /* ---------- Bulk action ---------- */

  /**
   * Record every member who has no round-2 decision yet as present, after a
   * confirmation. At the door most people show up, so this saves a tap per
   * person; anyone still missing can then be switched to late/absent.
   */
  async function markAllPresent() {
    const members = getMembers({ permission: 'attendance' });
    const session = getSession(sessionId);
    const slot2 = session?.slots?.['2'] || {};
    const pending = members.filter((m) => !slot2[m.id]);
    if (!pending.length) {
      toast('همه اعضا ثبت شده‌اند.', 'info', 1600);
      return;
    }
    const ok = await confirmDialog({
      title: 'ثبت گروهی',
      text: `${toPersianDigits(pending.length)} نفر که هنوز ثبت نشده‌اند «حاضر» ثبت شوند؟`,
      confirmText: 'بله، حاضرند',
      cancelText: 'انصراف',
    });
    if (!ok) return;
    pending.forEach((m) => setAttendance(sessionId, 2, m.id, { status: 'present' }));
    toast(`${toPersianDigits(pending.length)} نفر حاضر ثبت شدند.`, 'success');
    if (navigator.vibrate) { try { navigator.vibrate(35); } catch { /* ignore */ } }
    renderList();
  }

  async function returnAllRound2() {
    const session = getSession(sessionId);
    const completed = Object.keys(session?.slots?.['2'] || {});
    if (!completed.length) { toast('مورد تکمیل‌شده‌ای برای بازگردانی نیست.', 'info'); return; }
    const ok = await confirmDialog({ title: 'بازگردانی گروهی', text: `${toPersianDigits(completed.length)} مورد به صف پیگیری برگردد؟`, confirmText: 'بازگردانی همه' });
    if (!ok) return;
    completed.forEach((id) => setAttendance(sessionId, 2, id, null));
    toast(`${toPersianDigits(completed.length)} مورد به صف پیگیری برگشت.`, 'success');
    renderList();
  }

  /* ---------- Round 2 report ---------- */

  /**
   * Show the round-2 report as a full-screen sheet over the door mode: big,
   * selectable text plus copy / share / CSV / print.
   */
  function showRound2Report() {
    document.querySelector('.door-report')?.remove();
    const panel = reportPanel(sessionId, 'attendance', 2);
    panel.classList.add('door-report');
    const sheet = el('div', { class: 'door-report__sheet' }, [
      el('div', { class: 'door-report__bar' }, [
        el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': 'بستن گزارش',
          onclick: () => sheet.remove(),
        }, icon('close')),
      ]),
      panel,
    ]);
    document.body.append(sheet);
  }

  /* ---------- Rendering ---------- */

  function renderList() {
    const members = getMembers({ permission: 'attendance' });
    const session = getSession(sessionId);
    const slot2 = session?.slots?.['2'] || {};
    const slot1 = session?.slots?.['1'] || {};

    doneCount.textContent = `${toPersianDigits(attendanceProgress(session, 2))}/${toPersianDigits(members.length)}`;

    listWrap.replaceChildren();

    if (!members.length) {
      listWrap.append(el('p', { class: 'door__empty' }, 'عضوی برای پیگیری نیست.'));
      return;
    }

    // Members without a round-2 decision come first — those are the calls to make.
    const sorted = [...members].sort((a, b) => {
      const aDone = slot2[a.id] ? 1 : 0;
      const bDone = slot2[b.id] ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return 0;
    });

    sorted.forEach((m) => listWrap.append(renderDoorCard(m, slot2[m.id], slot1[m.id])));
  }

  function renderDoorCard(member, record, previous) {
    const card = el('div', { class: `door-card${record ? ' is-done' : ''}` });
    card.dataset.member = member.id;

    // Name + previous round badge + call button
    const head = el('div', { class: 'door-card__head' }, [
      el('div', { class: 'door-card__who' }, [
        avatarNode(member, { size: 'md' }),
        el('div', { class: 'door-card__name' }, member.name),
      ]),
      el('div', { class: 'door-card__head-right' }, [
        previous?.status
          ? el('span', {
            class: `badge badge--${ATTENDANCE_STATUS[previous.status].tone}`,
            title: 'وضعیت نوبت ۱',
          }, `${ATTENDANCE_STATUS[previous.status].icon} ${ATTENDANCE_STATUS[previous.status].label}`)
          : el('span', { class: 'badge' }, 'ثبت‌نشده'),
        member.phone
          ? el('a', {
            class: 'door-card__call', href: `tel:${member.phone}`,
            'aria-label': `تماس با ${member.name}`,
          }, icon('phone'))
          : null,
      ]),
    ]);
    card.append(head);

    // Four big one-tap status buttons
    const row = el('div', { class: 'door-card__actions' });
    STATUS_KEYS.forEach((key) => {
      const st = ATTENDANCE_STATUS[key];
      const active = record?.status === key;
      const btn = el('button', {
        type: 'button',
        class: `door-btn door-btn--${st.tone}${active ? ' is-active' : ''}`,
        'aria-pressed': active ? 'true' : 'false',
        'aria-label': `${member.name}: ${st.label}`,
        onclick: () => {
          if (active) {
            setAttendance(sessionId, 2, member.id, null);
          } else {
            const entry = { status: key };
            if (key === 'late') entry.lateTime = record?.lateTime || '19:30';
            if (record?.note) entry.note = record.note;
            setAttendance(sessionId, 2, member.id, entry);
          }
          if (navigator.vibrate) { try { navigator.vibrate(35); } catch { /* ignore */ } }
          // Rebuild only this card instead of the whole list: at the door the
          // list can be long and a full re-render on every tap is wasted work.
          refreshCard(card, member);
          updateCount();
        },
      }, [
        el('span', { class: 'door-btn__icon', 'aria-hidden': 'true' }, st.icon),
        el('span', { class: 'door-btn__label' }, st.label),
      ]);
      row.append(btn);
    });
    card.append(row);

    if (record?.status) card.append(recordedLine(record));

    return card;
  }

  /** The «ثبت شد: …» strip shown under a card that has a decision. */
  function recordedLine(record) {
    return el('div', { class: 'door-card__recorded' }, [
      'ثبت شد: ',
      `${ATTENDANCE_STATUS[record.status].icon} ${ATTENDANCE_STATUS[record.status].label}`,
      record.lateTime ? ` (حدود ${toPersianDigits(record.lateTime)})` : '',
    ]);
  }

  /** Re-render a single card in place after its status changed. */
  function refreshCard(card, member) {
    const session = getSession(sessionId);
    const record = session?.slots?.['2']?.[member.id];
    const previous = session?.slots?.['1']?.[member.id];
    const fresh = renderDoorCard(member, record, previous);
    card.replaceWith(fresh);
  }

  /** Update the «n/m» counter in the top bar. */
  function updateCount() {
    const session = getSession(sessionId);
    doneCount.textContent =
      `${toPersianDigits(attendanceProgress(session, 2))}/${toPersianDigits(getMembers({ permission: 'attendance' }).length)}`;
  }
}

export default { renderDoorMode };