# Celestial Info, Larger Graph Text & Table Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add client-side sunrise, sunset, and moonrise with subtle night shading on the tide curve, enlarge all graph numbers and labels for phone legibility, remove the redundant timeline table below the waves, and publish live to GitHub Pages.

**Architecture:** Pure zero-dependency solar/lunar astronomy in `src/lib/celestial.ts` evaluates altitude crossings in the city's exact `[0..1440)` local day. `TideCurve` renders whisper-faint night shading rects behind the curve and expands vertical headroom for larger `15–18px` SVG text. `TideTimeline` is removed and replaced below `WaveCurve` by a quiet 3-column `CelestialStrip` (`Sunrise`, `Sunset`, `Moonrise`).

**Tech Stack:** Vite, React 19, TypeScript (`strict: true`), vanilla CSS, Vitest + React Testing Library + jsdom, GitHub Pages.

**Spec:** [2026-12-27-celestial-times-and-night-shading-design.md](file:///Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide/docs/superpowers/specs/2026-12-27-celestial-times-and-night-shading-design.md)

## Global Constraints

- Project lives at `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`.
- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), zero `any` types, zero new dependencies.
- Graph typography must be comfortably legible on 375px phones (`15–18px` in the `560px` SVG viewBox; `12–14px` HTML wave header).
- `TideTimeline` is completely removed (component, unused CSS, and skeleton rows).
- WCAG AA contrast in both light and dark `prefers-color-scheme` modes.
- Pristine test output (zero warnings).

## Review Focus

1. **Cross-timezone local day boundaries:** Sunrise, sunset, and moonrise for UTC+11 (Sydney) and UTC-8 (LA) must reflect that city's local calendar day `dateKey`, not UTC or browser local time—pinned in Task 1 (`celestial.test.ts`).
2. **Lunar no-moonrise day:** ~1 day per lunar month has no moonrise before midnight; must return `null` and render `—` cleanly—pinned in Task 1 (`celestial.test.ts`) and Task 3 (`App.test.tsx`).
3. **Polar day & polar night:** Must never return `NaN`; polar day produces `nightIntervals: []`, polar night produces `[{ startMinute: 0, endMinute: 1440 }]`—pinned in Task 1 (`celestial.test.ts`).
4. **Larger SVG peak label collision & edge clamping:** Enlarged `18px` heights and `15.5px` times must stay cleanly inside `viewBox="0 0 560 272"` without clipping at `00:00`/`24:00` or colliding with the baseline/axis—pinned in Task 2 (`TideCurve.tsx`).
5. **Swipe still works after removing `TideTimeline`:** Swiping left/right on the hero or `CelestialStrip` must switch `Today` ↔ `Tomorrow` while swiping on `[data-scrub-surface="true"]` stays dedicated to scrubbing—pinned in Task 3 (`App.test.tsx`).

---

### Task 1: Zero-Dependency Solar & Lunar Astronomy Engine (TDD)

**Files:**
- Modify: `src/types/tide.ts`
- Create: `src/lib/celestial.ts`
- Create: `src/lib/celestial.test.ts`

**Interfaces:**
- Produces in `src/types/tide.ts`:
  - `export interface NightInterval { startMinute: number; endMinute: number; }`
  - `export interface CelestialTimes { sunriseMinute: number | null; sunriseLabel: string | null; sunsetMinute: number | null; sunsetLabel: string | null; moonriseMinute: number | null; moonriseLabel: string | null; nightIntervals: NightInterval[]; }`
- Produces in `src/lib/celestial.ts`:
  - `export function computeCelestialTimes(latitude: number, longitude: number, dateKey: string, utcOffsetSeconds: number): CelestialTimes`

- [ ] **Step 1: Write failing unit tests in `src/lib/celestial.test.ts`**
  - Verify sunrise, sunset, moonrise, and `nightIntervals` against known almanac values (within ±5 min) for Rio de Janeiro (`-22.9068, -43.1729`, UTC-3, `2026-12-27`), London (`51.5074, -0.1278`, UTC+0, `2026-06-21`), and Sydney (`-33.8688, 151.2093`, UTC+11, `2026-12-27`).
  - Verify a 30-day lunar sweep finds at least one no-moonrise day returning `moonriseMinute: null`, `moonriseLabel: null`.
  - Verify polar day (`69.65, 18.96`, `2026-06-21`, UTC+2) returns `nightIntervals: []` and polar night (`2026-12-21`, UTC+1) returns `nightIntervals: [{ startMinute: 0, endMinute: 1440 }]`.
  - Verify invalid/malformed `dateKey` or non-finite coords degrade cleanly without `NaN`.
- [ ] **Step 2: Run tests to verify RED**
- [ ] **Step 3: Add types in `src/types/tide.ts` and implement `src/lib/celestial.ts`**
- [ ] **Step 4: Run `npm test && npm run typecheck` to verify GREEN**
- [ ] **Step 5: Commit** (`feat: add zero-dependency solar and lunar celestial calculations`)

---

### Task 2: Larger Graph Typography, Night Shading on `TideCurve` & `CelestialStrip`

**Files:**
- Modify: `src/styles/tokens.css`
- Modify: `src/styles/global.css`
- Modify: `src/components/TideCurve.tsx`
- Modify: `src/components/WaveCurve.tsx`
- Create: `src/components/CelestialStrip.tsx`

**Interfaces:**
- Consumes: `NightInterval`, `CelestialTimes`, `DayOffset` from `src/types/tide.ts`.
- Produces:
  - `TideCurve` accepts optional `nightIntervals?: NightInterval[]` and renders `.tide-curve-night` `<rect>` elements behind the curve; `viewBox="0 0 560 272"` with larger typography (`18px` peak heights, `15.5px` peak times, `15px` axis ticks, `14px` Now label) and updated `LABEL_HALF_WIDTH` (`46`) / `LABEL_MIN_GAP` (`94`) / vertical offsets.
  - `WaveCurve` uses larger crisp header text (`12px` `WAVES`, `14px` range in `--ink`), `2px` stroke, `viewBox="0 0 560 92"`, and slightly larger Now/scrub markers (`r=4`).
  - `CelestialStrip({ celestial, dayOffset }: CelestialStripProps)` renders hairline-top 3-column `SUNRISE` / `SUNSET` / `MOONRISE` row with tabular `HH:MM` or `—` (`\u2014`) when `null`.

- [ ] **Step 1: Add `--night-tint` tokens, enlarge graph typography, style `.celestial-strip`, and remove unused `.tide-timeline-*` CSS**
- [ ] **Step 2: Update `TideCurve.tsx` and `WaveCurve.tsx` geometry & night shading**
- [ ] **Step 3: Create `src/components/CelestialStrip.tsx`**
- [ ] **Step 4: Verify `npm run typecheck`**
- [ ] **Step 5: Commit** (`feat: enlarge graph typography, add night shading and celestial strip`)

---

### Task 3: Wire `CelestialStrip`, Remove `TideTimeline`, Update Tests & Verify Build

**Files:**
- Delete: `src/components/TideTimeline.tsx`
- Modify: `src/components/FallbackStates.tsx`
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`

**Interfaces:**
- Consumes: `computeCelestialTimes`, `CelestialStrip`, updated `TideCurve` (`nightIntervals`), `WaveCurve`.

- [ ] **Step 1: Update `src/App.test.tsx` for removed `TideTimeline` and new `CelestialStrip` + night shading assertions (RED)**
  - Assert no `TODAY` / `TOMORROW` high/low timeline list is rendered.
  - Assert `CelestialStrip` displays `Sunrise`, `Sunset`, and `Moonrise` for Today and updates for Tomorrow (plus `—` when moonrise is `null`).
  - Assert `.tide-curve-night` shading rects render inside `TideCurve`.
  - Assert swiping left/right on `CelestialStrip` or hero switches Today ↔ Tomorrow while swiping on `[data-scrub-surface="true"]` does not.
  - Preserve all geolocation, city search/abort, inland, null-wave, unit toggle, and synchronized-scrubbing tests.
- [ ] **Step 2: Delete `src/components/TideTimeline.tsx`, update `FallbackStates.tsx` skeleton, and wire `CelestialStrip` + `nightIntervals` in `src/App.tsx`**
- [ ] **Step 3: Run `npm test && npm run typecheck && npm run build` to verify GREEN**
- [ ] **Step 4: Commit** (`feat: replace timeline table with celestial strip and curve night shading`)
