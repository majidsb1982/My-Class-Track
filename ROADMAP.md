# My-Class-Track — Prioritized Roadmap

This roadmap consolidates valuable future ideas and unfinished work found in the reference repositories `MCT` and `Mctgem`. Phase 1–3 delivery is recorded below; remaining P2/P3 work is explicitly separated.

## P1 — Identity, authorization and data safety

1. **Local operator identity and session.** First-Manager setup that preserves existing data, PBKDF2 PIN derivation, active local session and re-login. **Phase 1 foundation implemented.** Sources: [MCT continuation §2 and §5](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md), [MCT PR #96](https://github.com/majidsb1982/MCT/pull/96), [MCT human-centered plan, Task 1](https://github.com/majidsb1982/MCT/blob/main/docs/plans/2026-12-08-human-centered-workflows.md).
2. **Capability permissions enforced in action handlers.** Least-privilege access for attendance, payments, homework, members, events, reminders and settings; Manager-controlled operator grants. **Local foundation implemented.** Source: [MCT PR #96](https://github.com/majidsb1982/MCT/pull/96).
3. **Safe member lifecycle.** Soft deactivation, restoration with stable identity/history, and protection against losing the last Manager. **Member restoration and operator Manager protection implemented.** Sources: [MCT PR #84](https://github.com/majidsb1982/MCT/pull/84), [MCT human-centered plan, Task 2](https://github.com/majidsb1982/MCT/blob/main/docs/plans/2026-12-08-human-centered-workflows.md).
4. **Sanitized administrative audit.** Record actor/action/time without PINs, credentials or private notes; restrict audit visibility to Manager. **Implemented locally.** Sources: [MCT PR #119](https://github.com/majidsb1982/MCT/pull/119), [MCT PR #135](https://github.com/majidsb1982/MCT/pull/135), [MCT human-centered plan, Task 4](https://github.com/majidsb1982/MCT/blob/main/docs/plans/2026-12-08-human-centered-workflows.md).
5. **Controlled bulk member selection and permission updates.** **Completed in Phase 2:** multi-select, select-all, selected count, clear selection, role replacement confirmation, action-handler authorization and sanitized audit event. Source: [MCT PR #79](https://github.com/majidsb1982/MCT/pull/79).
6. **Hardened backup/import and migration.** Reject malformed/future schema payloads, never import operator identity from backup, and redact private notes/secrets from exports. **Phase 1 foundation implemented.** Sources: [MCT PR #135](https://github.com/majidsb1982/MCT/pull/135), [MCT README](https://github.com/majidsb1982/MCT/blob/main/README.md), [MCT ADR 0001](https://github.com/majidsb1982/MCT/blob/main/specs/adr/0001-localstorage-persistence-and-migration.md).

## Phase 3 — Appearance and mobile usability

- **Visual/UX polish:** refined cards, spacing, buttons, Light/Dark contrast and Persian system-font stack. No remote font dependency; PWA and single-file builds remain offline-capable.
- **Appearance preferences:** Light / Dark / System, four validated accent presets and three font scales. Preferences remain local, backward-compatible and safely default when stored data is malformed.
- **Android usability:** safe-area spacing, RTL-aware layout, touch targets, narrow-screen overflow and scrollable dialogs. No automatic focus was added to page loads.
- **Regression coverage:** Playwright checks preference persistence and System theme behavior on desktop and Android Pixel 7.
- **Status:** Phase 3 completed in this PR.

## P2 — Human workflows and usability

1. **Multi-member selection in the member screen.** Completed under P1 item 5 in Phase 2; no longer outstanding.
2. **Connected class-session workflow.** Link period/session setup, both attendance rounds, payments, homework, follow-up and reporting to reduce duplicate entry. Sources: [MCT continuation, Phase 2](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md), [MCT human-centered workflows plan](https://github.com/majidsb1982/MCT/blob/main/docs/plans/2026-12-08-human-centered-workflows.md), [Mctgem Guide](https://github.com/majidsb1982/Mctgem/blob/main/docs/GUIDE.md).
3. **Role-aware dashboard and mobile usability.** Shortcuts by responsibility, touch-target and form/error/empty-state review, accessibility and real mobile/desktop usability checks. Sources: [MCT continuation, Phase 2](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md), [Mctgem PR #1](https://github.com/majidsb1982/Mctgem/pull/1), [Mctgem README](https://github.com/majidsb1982/Mctgem/blob/main/README.md).
4. **Privacy-safe care reports.** Keep supporter/therapist summaries useful while excluding confidential notes and restricting fields by capability. Sources: [Mctgem README](https://github.com/majidsb1982/Mctgem/blob/main/README.md), [Mctgem Guide, Privacy](https://github.com/majidsb1982/Mctgem/blob/main/docs/GUIDE.md).
5. **Service-worker and release-version parity checks.** Add a regression that compares cache version, portable bundle version and release metadata so offline clients cannot retain stale module references. Source: [MCT PR #139](https://github.com/majidsb1982/MCT/pull/139).
6. **User guide and session checklist refresh.** Document pre-class calls, door coordination, fees, homework and report sharing, only after verifying each flow against the canonical app. Source: [Mctgem Guide](https://github.com/majidsb1982/Mctgem/blob/main/docs/GUIDE.md).

## P3 — Features requiring separate architecture decisions

1. **Online member portal.** Members see only their own permitted profile, attendance, payments and assignments; never other members' records or staff notes. Sources: [MCT continuation §2.2 and Phase 4](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md), [Mctgem Architecture](https://github.com/majidsb1982/Mctgem/blob/main/docs/ARCHITECTURE.md).
2. **Controlled private messaging and groups.** Explicit grants for membership/sending, notifications, files, polls, moderation/reporting and auditable administrative access. Source: [MCT continuation §2.3 and Phase 3](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md).
3. **Backend and multi-device synchronization.** Server-side auth and authorization on every read/write, transport encryption, concurrent-edit conflict handling, retention/deletion policy and privacy review. Sources: [MCT continuation, Phase 4](https://github.com/majidsb1982/MCT/blob/main/docs/CONTINUATION.md), [Mctgem Architecture, Synchronization roadmap](https://github.com/majidsb1982/Mctgem/blob/main/docs/ARCHITECTURE.md).
4. **Technology migration.** React/TypeScript/Vite/Tailwind remains out of scope under the canonical Vanilla JS/no-runtime-dependency constraint. Phase 3 visual refresh is complete; any future migration requires a separate architecture decision. Sources: [Mctgem PR #1](https://github.com/majidsb1982/Mctgem/pull/1), [Mctgem README, Architecture](https://github.com/majidsb1982/Mctgem/blob/main/README.md).

## Execution boundaries

- Phase 1 established local identity, permissions, lifecycle, audit and backup safety; Phase 2 completed controlled bulk member role changes and desktop/Android browser coverage; Phase 3 completed appearance preferences, offline-first typography and mobile UX polish.
- `MCT` and `Mctgem` remain read-only reference sources.
- Local operator identity protects only this browser/device; it is not a substitute for server-side authentication/authorization in a future online product.


## Future architecture notes — multi-class coordination

- **Flexible multi-class setup:** support multiple classes with optional per-class sponsors and task tracks. A senior cross-class sponsor (`حامی`) may attend one class while sponsoring another; attendance and sponsorship membership remain independent.
- **Contact-list split:** support a two-person contact-list split for shared responsibility without duplicating member identity.
- **Doctor countdown alerts:** configurable alerts at 15, 8, 5, 3 and 1 minutes before a scheduled session milestone.
- **Payment receipts and exports:** track receipt status independently from payment status and provide an Excel report.
- **Future online multi-role portal:** separate permissions and views for doctor, sponsors, assigned classmates and an external operator; optionally isolate each class in its own app/tenant. This requires separate backend, privacy and authorization design and is not part of the current offline implementation.
- **Independent coordination tracks:** attendance, payment and homework coordinators each own independent pending/completed queues. A read-only Session Pulse summary is visible to doctor/sponsors; each track can send a one-tap WhatsApp handoff report. Subtle cross-track badges (for example, `غایب` shown to payment/homework coordinators) prevent duplicate calls without granting cross-track edit access.
