# Details Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the contest and problem pages' facts from their headers into a "Details" card in a sidebar.

**Architecture:** Text of each fact comes from pure, tested helpers in `app/lib/details.ts`; a UI-kit `Details` list renders them; the pages arrange header, `Split` and card.

**Tech Stack:** React Router 8, the app's UI kit (Bootstrap classes in `ui/classes.ts`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-details-card-design.md`

## Global Constraints

- Pages write no class names or inline styles (`app/styles/consistency.test.ts`).
- Values exactly as the spec: "IOI", "ICPC, 20 min penalty", "ICPC, no penalty", "Any", "None", "Last 1h", "Anywhere", "Computer lab only", "Per testcase", "Subtasks", "Special judge", "Standard", "Hidden".

## Review Focus

- A contest with no participants and no languages → "0", "Any" (Task 1 test).
- An ICPC contest with a penalty that is not whole minutes (90 s) → rounded minutes, never "1.5 min" (Task 1 test).
- A phone-width viewport → the card drops below the problems, no sideways scroll (Task 3 browser check).

---

### Task 1: Fact helpers and minute times

**Files:** Create `apps/web/app/lib/details.ts`, `details.test.ts`; modify `lib/time.ts`, `lib/time.test.ts`.

**Interfaces — produces:**
- `contestDetails(c: { style; penaltySec; languages; submitCooldownSec; freezeSec; lab; participants }): [label: string, value: string][]` (Rules, Languages, Cooldown, Freeze, Where, Participants; Organizer is added by the page).
- `problemDetails(p: { timeLimitMs; memoryLimitKb; scoreMode; hasChecker; contentAccess }): [string, string][]` (Time limit, Memory limit, Scoring, Checker, Visibility when hidden; Author added by the page).
- `formatDateTimeMinutes(iso: string, timeZone: string): string` → `2026-11-23 12:00`.

- [ ] Write failing tests with the spec's exact values (including 90 s penalty → "ICPC, 2 min penalty", 0 → "ICPC, no penalty"; freezeSec 3600 → "Last 1h"); run, see them fail; implement; pass; commit.

### Task 2: UI kit `Details`

**Files:** `ui/index.tsx` (+ `Details({ items }: { items: [label: string, value: ReactNode][] })`), `ui/classes.ts` (`details`, `detailsLabel`, `detailsValue`), `styles/app.css` (`oj-details*`); `Time` gains `precision?: 'second' | 'minute'`.

- [ ] Implement; `pnpm --filter @yato/web test` (consistency rules) and typecheck pass; commit.

### Task 3: Pages and verification

**Files:** `routes/contest.tsx`, `routes/problem.tsx`.

- [ ] Contest: header meta = badge + minute window + length; body `Split` with the Details card aside. Problem: header without meta; Details card first in the sidebar.
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` pass.
- [ ] Browser: both pages at 1280 px and 390 px (no page scroll), screenshots; commit; push `claude/details-card`.
