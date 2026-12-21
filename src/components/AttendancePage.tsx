// src/components/AttendancePage.tsx
// A mobile‑friendly React component for the attendance page.
// Imports small utility modules from esm.sh (Tailwind CDN, classnames).
// ------------------------------------------------------

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { v4 as uuidv4 } from "https://esm.sh/uuid@9.0.0";
// Tailwind classes are applied directly; no separate CSS file needed.
// We use the Tailwind CDN via the <link> in the html page, so just className strings.

// Mock data – in a real app these would come from your store / API.
const MEMBERS = [
  { id: uuidv4(), name: "علی", phone: "0912345678" },
  { id: uuidv4(), name: "سعید", phone: "0912345679" },
  { id: uuidv4(), name: "مریم", phone: "0912345680" },
  { id: uuidv4(), name: "ژاله", phone: "0912345681" },
];

// Attendance status constants (mirroring the original project)
const ATTENDANCE_STATUS = {
  present: { label: "حاضر", icon: "✅", tone: "success" },
  late: { label: "تأخیر", icon: "⏰", tone: "warning" },
  absent: { label: "غایب", icon: "❌", tone: "danger" },
  problem: { label: "مشکل", icon: "⚠️", tone: "problem" },
};

const STATUS_KEYS = ["present", "late", "absent", "problem"];

// Helper to format Persian digits (simple version)
function toPersianDigits(num: number): string {
  const map: Record<string, string> = {
    "0": "۰",
    "1": "۱",
    "2": "۲",
    "3": "۳",
    "4": "۴",
    "5": "۵",
    "6": "۶",
    "7": "۷",
    "8": "۸",
    "9": "۹",
  };
  return String(num).replace(/[0-9]/g, (d) => map[d]);
}

// ---------------------------------------------------------------------------
// Sub‑components
// ---------------------------------------------------------------------------

/** Header showing session date and member count */
function AttendanceHeader({ date, members }: { date: { jy: number; jm: number; jd: number }; members: typeof MEMBERS }) {
  const weekday = [
    "یک‌شنبه", "دوشنبه", "سه‌شنبه", "چهار‌شنبه", "پنج‌شنبه", "جمعه", "شنبه"
  ][(new Date(date.jy, date.jm - 1, date.jd).getDay() + 6) % 7]; // simplified weekday

  return (
    <div className="card p-4 mb-4 md:p-6 lg:p-8">
      <div className="flex justify-between items-center">
        <div>
          <span className="text-lg font-medium text-gray-900">
            {weekday} {date.jy}/{date.jm}/{date.jd}
          </span>
          <span className="text-sm text-gray-500">
            {toPersianDigits(members.length)} Member Effective
          </span>
        </div>
        <div className="flex space-x-2">
          <button className="btn btn--ghost btn--sm">تغییر جلسه</button>
          <button className="btn btn--ghost btn--sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 5v14M5 12h14" />
            </svg>
            تاریخ جلسه
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shortcut buttons: start round‑1, door mode, timer */
function AttendanceShortcuts({
  onStartRound1,
  onOpenDoor,
  onOpenTimer,
}: {
  onStartRound1: () => void;
  onOpenDoor: () => void;
  onOpenTimer: () => void;
}) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
      <button
        className="btn btn--primary btn--lg col-span-2"
        onClick={onStartRound1}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 5v14M5 12h14" />
        </svg>
        شروع نوبت ۱
      </button>
      <button
        className="btn btn--danger btn--lg col-span-2"
        onClick={onOpenDoor}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
          <path d="M21 7H3v2h18v2H21V7zm0 4H3v2h18v2H21V11zm0 4H3v2h18v2H21V15z" />
        </svg>
        حالت پشت در
      </button>
      <button
        className="btn btn--secondary btn--lg w-full md:w-auto"
        onClick={onOpenTimer}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        تایمر پشت در
      </button>
    </div>
  );
}

/** Individual member card with status chips and note input */
const MemberCard = React.memo(
  ({
    member,
    status,
    onStatusChange,
    onNoteChange,
  }: {
    member: typeof MEMBERS[0];
    status?: keyof typeof ATTENDANCE_STATUS;
    onStatusChange: (key: keyof typeof ATTENDANCE_STATUS) => void;
    onNoteChange: (note: string) => void;
  }) => {
    const [note, setNote] = useState<string>("");
    // فقط برای absent/problem input نمایش می‌دهیم
    const showNoteInput =
      status === "absent" || status === "problem";

    return (
      <div
        className="p-4 border rounded-lg mb-3 shadow-sm"
        style={{ willChange: "transform" }} // GPU layer
      >
        <div className="flex items-start">
          <div
            className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0"
          >
            {member.name.charAt(0)}
          </div>
          <div className="ml-3 flex-1">
            <h3 className="font-medium text-gray-900">{member.name}</h3>
            {member.phone && (
              <a
                href={`tel:${member.phone}`}
                className="text-sm text-blue-600 underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                تماس
              </a>
            )}
          </div>
        </div>

        {/* status chips */}
        <div className="mt-2 flex gap-1">
          {STATUS_KEYS.map((key) => {
            const st = ATTENDANCE_STATUS[key];
            const active = status === key;
            return (
              <button
                key={key}
                type="button"
                className={`${active
                  ? "bg-primary-100 text-primary-800"
                  : "bg-gray-200 text-gray-700"} inline-block px-2 py-1 rounded text-sm ${active ? "font-medium" : ""}`}
                onClick={() => onStatusChange(key)}
                aria-pressed={active ? "true" : "false"}
              >
                {st.icon} {st.label}
              </button>
            );
          })}
        </div>

        {/* note input */}
        {showNoteInput && (
          <div className="mt-2">
            <label className="block text-sm text-gray-700 mb-1">
              {status === "absent" ? "علت غیبت" : "توضیح مشکل"}
            </label>
            <input
              type="text"
              className="w-full border rounded px-2 py-1"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => onNoteChange(e.target.value)}
              placeholder="..."
            />
          </div>
        )}
      </div>
    );
  }
);

// lazy‑loaded VoiceNote (only loaded when door mode is active)
const VoiceNoteL = lazy(() =>
  import("../ui").then((mod) => ({ default: mod.VoiceNet })
);
const VoiceNote = () => (
  <Suspense fallback={null}>
    <VoiceNoteL />
  </Suspense>
);

// ---------------------------------------------------------------------------
// Main Attendance Page component
// ---------------------------------------------------------------------------

type AttendancePageProps = {
  initialDate?: { jy: number; jm: number; jd: number };
};

export const AttendancePage = React.memo(
  ({
    initialDate,
  }: AttendancePageProps) => {
    const [date, setDate] = useState<
      { jy: number; jm: number; jd: number }
    >(initialDate || { jy: 1403, jm: 9, jd: 1 });
    const [members, setMembers] = useState<typeof MEMBERS>(MEMBERS);
    const [round, setRound] = useState<1 | 2>(1); // 1 = pre‑call, 2 = door
    const [record, setRecord] = useState<
      Record<string, keyof typeof ATTENDANCE_STATUS | string | null>
    >({});

    // ✅ persisted record (localStorage) – optional, keeps data across refreshes
    const STORAGE_KEY = "attendance-record-state";
    const stored = localStorage.getItem(STORAGE_KEY);
    const persistedRecord = stored ? JSON.parse(stored) : {};
    const [internalRecord, setInternalRecord] = useState<
      Record<string, keyof typeof ATTENDANCE_STATUS | string | null>
    >(persistedRecord);

    useEffect(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(internalRecord));
    }, [internalRecord]);

    // мемouri trend data
    const trendData = useMemo(
      () => [
        { jd: 1, present: 10, late: 2, absent: 1, problem: 0 },
        { jd: 2, present: 12, late: 1, absent: 0, problem: 1 },
        { jd: 3, present: 9, late: 3, absent: 2, problem: 0 },
      ],
      []
    );

    // handlers ------------------------------------------------------
    const handleStartRound1 = useCallback(() => {
      setRound(1);
      setInternalRecord({}); // reset records
    }, []);

    const handleOpenDoor = useCallback(() => {
      setRound(2);
    }, []);

    const handleOpenTimer = useCallback(() => {
      alert("Timer UI would open here");
    }, []);

    const handleStatusChange = useCallback(
      (memberId: string, key: keyof typeof ATTENDANCE_STATUS) => {
        setInternalRecord((prev) => {
          const newRec = { ...prev };
          newRec[memberId] = key;
          return newRec;
        });
      },
      []
    );

    const handleNoteChange = useCallback(
      (memberId: string, note: string) => {
        setInternalRecord((prev) => {
          const newRec = { ...prev };
          // ساده: فقط note ذخیره کن، status را حفظ کن
          if (newRec[memberId]) {
            // اگر status قبلی داشت، status را تغییر ندهیم
            newRec[memberId] = `${newRec[memberId]} | ${note}`;
          } else {
            newRec[memberId] = note;
          }
          return newRec;
        });
      },
      []
    );

    // member list (light virtualisation – show first 10 for demo)
    const visibleMembers = useRef(members.slice(0, 10));
    const memberNodes = visibleMembers.current.map((m) => (
      <MemberCard
        key={m.id}
        member={m}
        status={internalRecord[m.id] as keyof typeof ATTENDANCE_STATUS | undefined}
        onStatusChange={(k) => handleStatusChange(m.id, k)}
        onNoteChange={(n) => handleNoteChange(m.id, n)}
      />
    ));

    // ── return JSX ────────────────────────────────────────────────
    return (
      <div className="min-h-screen bg-gray-50 p-4">
        <AttendanceHeader date={date} members={members} />
        <AttendanceShortcuts
          onStartRound1={handleStartRound1}
          onOpenDoor={handleOpenDoor}
          onOpenTimer={handleOpenTimer}
        />

        <section className="mt-6">
          <h2 className="text-xl font-semibold mb-3">
            نوبت {round === 1 ? "۱ (پیش‑تماس)" : "۲ (پشت در)"}
          </h2>

          {/* progress bar */}
          <div className="mb-4">
            <span className="text-sm">
              {toPersianDigits(
                Object.values(internalRecord).filter(
                  (v) =>
                    v && typeof v !== "string"
                      ? Object.values(ATTENDANCE_STATUS).includes(v as any)
                      : false
                ).length)} از {members.length} نفر ثبت شده
            </span>
            <div
              className="w-full bg-gray-200 rounded h-2"
              style={{ willChange: "width" }}
            >
              <div
                className="h-full bg-green-500 rounded transition-all duration-300"
                style={{
                  width:
                    Object.values(internalRecord).filter(
                      (v) =>
                        v && typeof v !== "string"
                      ? Object.values(ATTENDANCE_STATUS).includes(v as any)
                      : false
                    ).length > 0
                      ? "width-50"
                      : "width-0",
                }}
              ></div>
            </div>
          </div>

          <ul className="space-y-2">
            {memberNodes}
          </ul>
        </section>

        {/* trend chart */}
        <section className="mt-8">
          <h2 className="text-xl font-semibold mb-4">
            روند حضور جلسات
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {trendData.map((t, i) => (
              <div
                key={i}
                className="bg-white p-3 rounded shadow"
                style={{ willChange: "height" }}
              >
                <div className="flex justify-between text-sm mb-1">
                  <span>جلسه {i + 1}</span>
                  <span>{toPersianDigits(t.present + t.late)} حضور</span>
                </div>
                <div className="h-4 bg-gray-200 rounded">
                  <div
                    className="h-full bg-green-500 rounded"
                    style={{ width: `${((t.present + t.late) / 20) * 100}%` }}
                  ></div>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {toPersianDigits(t.present)}present{" "}
                  {toPersianDigits(t.late)}late{" "}
                  {toPersianDigits(t.absent)}absent
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* voice note – only in door mode */}
        {round === 2 && <VoiceNote />}
      </div>
    );
  },
  // only re‑render when initialDate truly changes
  (prev, next) => {
    return prev.initialDate === next.initialDate;
  }
);

// expose memoised component default export
export default AttendancePage;