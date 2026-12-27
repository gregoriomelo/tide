# Tomorrow Forecast & Slim Wave Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `Today | Tomorrow` switching (tap + horizontal swipe left/right) and a slim, aligned 24-hour wave-height graph directly below the tide curve with synchronized scrubbing, then publish the update live to GitHub Pages.

**Architecture:** Bump Open-Meteo Marine `forecast_days` from `2` to `3` in the existing single request so tomorrow's `00:00–24:00` spline has neighbor hours at both boundaries. Parameterize `buildTideForecast(response, nowMs, dayOffset)` for `dayOffset: 0 | 1` and compute daily wave bounds. Render a compact aligned `WaveCurve` SVG (`viewBox="0 0 560 84"`) directly under `TideCurve` sharing `previewPoint`, and handle horizontal swipes on `<main>` while excluding `[data-scrub-surface="true"]` so curve scrubbing and day swiping never fight.

**Tech Stack:** Vite, React 19, TypeScript (`strict: true`), vanilla CSS, Vitest + React Testing Library + jsdom, GitHub Pages.

**Spec:** [2026-12-27-tomorrow-and-wave-graph-design.md](file:///Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide/docs/superpowers/specs/2026-12-27-tomorrow-and-wave-graph-design.md)

## Global Constraints

- Project lives at `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`.
- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), zero `any` types, zero new dependencies.
- Pure tide stays visually dominant: `WaveCurve` is compact (`~84px` tall), rendered in quiet muted slate ink (using accent only for the synchronized "Now" dot on Today and scrub ring), and omitted completely when wave data is `null`.
- Horizontal swipe left → Tomorrow, swipe right → Today on non-curve areas; horizontal drag on `[data-scrub-surface="true"]` stays dedicated to curve scrubbing.
- All 49 existing tests remain green alongside new TDD unit and integration tests; zero warnings in test output.

## Review Focus

1. **Tomorrow midnight boundary interpolation:** With `forecast_days=3`, tomorrow's `00:00` and `24:00` must interpolate cleanly without flat edges or `NaN`—pinned in Task 1 (`tideMath.test.ts`).
2. **Cross-timezone tomorrow date:** Checking a UTC+11 city from UTC-3 must compute tomorrow's `dateKey` and `displayDateLabel` from the city's shifted local calendar date, not the browser timezone—pinned in Task 1 (`tideMath.test.ts`).
3. **Swipe vs. curve scrub conflict:** Swiping horizontally on `TideCurve` or `WaveCurve` (`[data-scrub-surface="true"]`) must NOT flip between Today and Tomorrow; swiping on the hero or timeline MUST flip cleanly—pinned in Task 3 (`App.test.tsx`).
4. **All-null wave data:** When `wave_height` is all `null`, `WaveCurve` must render nothing at all (no empty header or `WAVES` box)—pinned in Task 3 (`App.test.tsx`).
5. **City switch resets selected day:** Switching cities or tapping GPS while viewing Tomorrow must reset cleanly back to Today (`dayOffset = 0`) and clear `previewPoint`—pinned in Task 3 (`App.test.tsx`).

---

### Task 1: Multi-Day Tide Math, Wave Bounds & `forecast_days=3` (TDD)

**Files:**
- Modify: `src/types/tide.ts`
- Modify: `src/lib/api.ts`
- Modify: `src/lib/api.test.ts`
- Modify: `src/lib/tideMath.ts`
- Modify: `src/lib/tideMath.test.ts`
- Modify: `src/components/TideCurve.tsx` (update `todayExtremes` -> `extremes` references)
- Modify: `src/components/TideTimeline.tsx` (update `todayExtremes` -> `extremes` references)

**Interfaces:**
- Produces in `src/types/tide.ts`:
  - `export type DayOffset = 0 | 1;`
  - Updated `TideForecast`: adds `dayOffset: DayOffset`, `displayDateLabel: string`, `minWaveMeters: number | null`, `maxWaveMeters: number | null`, and renames `todayExtremes` -> `extremes: TideExtreme[]`.
- Produces in `src/lib/tideMath.ts`:
  - `export function buildTideForecast(response: MarineApiResponse, nowMs?: number, dayOffset?: DayOffset): TideForecast | null`
  - `export function formatWaveRange(minMeters: number, maxMeters: number, unit: Unit): string` (e.g. `0.4–1.1 m`, or `0.6 m` when both round identically; uses en-dash `\u2013`).

- [ ] **Step 1: Write failing tests in `src/lib/api.test.ts` and `src/lib/tideMath.test.ts`**
  - Update `api.test.ts` assertion to expect `forecast_days=3`.
  - Add tests in `tideMath.test.ts` for:
    1. `buildTideForecast(response, nowMs, 1)` returns `dayOffset: 1`, tomorrow's `dateKey` & `displayDateLabel` (e.g. `'Sun, Dec 27'`), 145 curve points covering tomorrow's `00:00–24:00`, tomorrow's `extremes` with `isPast: false` and `isTomorrow: false`, and non-null `minWaveMeters` / `maxWaveMeters`.
    2. Cross-timezone rollover with `dayOffset: 1` computes tomorrow relative to `utc_offset_seconds`.
    3. All-null `wave_height` yields `minWaveMeters: null` and `maxWaveMeters: null`.
    4. `formatWaveRange` formats distinct bounds (`0.4–1.1 m`, `1.3–3.6 ft`) and collapses equal rounded bounds (`0.6 m`).
- [ ] **Step 2: Run tests to verify RED**
  - Run: `npx vitest run src/lib/api.test.ts src/lib/tideMath.test.ts`
- [ ] **Step 3: Implement changes in `src/types/tide.ts`, `src/lib/api.ts`, `src/lib/tideMath.ts`, and update `extremes` references in `TideCurve.tsx` and `TideTimeline.tsx`**
- [ ] **Step 4: Run full test suite and typecheck to verify GREEN**
  - Run: `npm test && npm run typecheck`
- [ ] **Step 5: Commit**
  - `git commit -m "feat: support tomorrow forecast day offset, wave bounds, and 3-day fetch"`

---

### Task 2: Slim Aligned `WaveCurve` & Day-Aware `TideCurve`, `TideHero`, `TideTimeline` + Styles

**Files:**
- Create: `src/components/WaveCurve.tsx`
- Modify: `src/components/TideCurve.tsx`
- Modify: `src/components/TideHero.tsx`
- Modify: `src/components/TideTimeline.tsx`
- Modify: `src/styles/global.css`

**Interfaces:**
- Consumes: updated `TideForecast`, `DayOffset`, `TidePoint`, `Unit`, `formatWaveRange`, `formatHeight`, `formatWave`, `formatDuration`.
- Produces:
  - `export interface WaveCurveProps { forecast: TideForecast; unit: Unit; previewPoint: TidePoint | null; onPreviewChange: (point: TidePoint | null) => void; }`
  - `export function WaveCurve(props: WaveCurveProps)` — returns `null` when `minWaveMeters === null || maxWaveMeters === null`; renders compact `viewBox="0 0 560 84"` SVG aligned to `PLOT_LEFT = 16`, `PLOT_RIGHT = 544` with `data-scrub-surface="true"`, quiet `WAVES` header + `formatWaveRange` readout, muted slate curve + faint fill, synchronized "Now" hairline/dot (Today only), and synchronized pointer/touch scrubbing.
  - Updated `TideCurve`: marks interactive surface with `data-scrub-surface="true"`, omits "Now" marker when `forecast.dayOffset === 1`, updates `aria-label` for Today vs Tomorrow.
  - Updated `TideHero`: handles `dayOffset === 1` cleanly (eyebrow `TOMORROW · {displayDateLabel} {timezoneAbbreviation}`, display tide range `{min} – {max}`, summary line showing tomorrow's first turn e.g. `First high at 05:10 · +0.44 m`; preview mode shows `TOMORROW · HH:MM TZ`).
  - Updated `TideTimeline`: heading `TODAY` vs `TOMORROW`, no `is-past` muting or `Next` badge when `dayOffset === 1`.
  - Updated `src/styles/global.css`: adds minimalist `.day-switcher`, `.wave-curve`, `.wave-curve-header`, `.wave-curve-svg`, and responsive styles meeting WCAG AA in light and dark modes.

- [ ] **Step 1: Create `src/components/WaveCurve.tsx`**
- [ ] **Step 2: Update `TideCurve.tsx`, `TideHero.tsx`, `TideTimeline.tsx`, and `src/styles/global.css`**
- [ ] **Step 3: Verify typecheck and existing tests pass**
  - Run: `npm test && npm run typecheck`
- [ ] **Step 4: Commit**
  - `git commit -m "feat: add slim aligned wave graph and tomorrow-aware tide views"`

---

### Task 3: Day Switcher, Horizontal Swipe Gestures, Integration Tests & Publish

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`

**Interfaces:**
- Consumes: `WaveCurve`, updated `TideCurve`, `TideHero`, `TideTimeline`, `buildTideForecast(..., selectedDay)`, `DayOffset`.

- [ ] **Step 1: Write failing integration tests in `src/App.test.tsx`**
  - Update synthetic test marine fixtures to cover 96 hours (`past_days=1` + `forecast_days=3`) so tomorrow has full boundary interpolation.
  - Add integration tests verifying:
    1. Tapping `Tomorrow` switches hero (`TOMORROW`), hides "Now" on curves, updates timeline header to `TOMORROW`, and tapping `Today` returns to Today.
    2. Swiping left on `<main>` (e.g., hero/timeline) switches to Tomorrow; swiping right switches back to Today.
    3. Swiping left directly on `[data-scrub-surface="true"]` (tide curve or wave curve) does NOT switch days.
    4. `WaveCurve` renders with `WAVES` header & range when wave data is present, and is completely omitted when `wave_height` is all `null`.
    5. Switching to a new city resets `selectedDay` back to `Today`.
- [ ] **Step 2: Run tests to verify RED**
  - Run: `npx vitest run src/App.test.tsx`
- [ ] **Step 3: Wire `selectedDay`, `Today | Tomorrow` tap bar, `<WaveCurve />`, and touch swipe gesture in `src/App.tsx`**
- [ ] **Step 4: Run full test suite, typecheck, and production build**
  - Run: `npm test && npm run typecheck && npm run build`
- [ ] **Step 5: Commit**
  - `git commit -m "feat: add today/tomorrow tap & swipe switching and wave graph integration"`
