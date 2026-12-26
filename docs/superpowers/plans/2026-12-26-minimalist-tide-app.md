# Minimalist Tide App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and publish a very minimalist, mobile-first web app showing the current tide and today's forecast for the user's current location first, with a city search field and tiny wave height tucked below the tide info in the timeline.

**Architecture:** Client-only Vite + React + TypeScript SPA consuming Open-Meteo Marine (`sea_level_height_msl`, `wave_height`, `cell_selection=sea`, `timezone=auto`, `past_days=1`, `forecast_days=2`), Open-Meteo Geocoding, and BigDataCloud reverse geocoding—zero API keys, zero backend. Pure tide math (`src/lib/tideMath.ts`) interpolates hourly data into a smooth 24h spline, detects High/Low turns in the selected city's local timezone, and renders via a custom unboxed SVG curve and minimalist hairline UI.

**Tech Stack:** Vite, React 19, TypeScript (`strict: true`), vanilla CSS with design tokens, Vitest + React Testing Library + jsdom, GitHub Pages for static hosting (`base: './'`).

**Spec:** [2026-12-26-minimalist-tide-app-design.md](file:///Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide/docs/superpowers/specs/2026-12-26-minimalist-tide-app-design.md)

## Global Constraints

- Project lives at `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`.
- Strict TypeScript (`strict: true`), zero `any` types.
- Minimal dependencies only: React, React DOM, Vite, TypeScript, Vitest + Testing Library (no charting or UI component libraries).
- Pure tide focus: no wind, water temperature, UV, weather icons, moon phases, favorites, or multi-day calendars.
- Wave height appears only when available, styled tiny (`11px`, muted secondary ink) directly below each timeline entry's tide info (and in subtle curve scrub preview); omitted cleanly when `null`.
- All heights relative to Mean Sea Level with signed formatting (`+0.42 m`, `−0.18 m`, using Unicode minus `−`), default `m` with tiny `m | ft` toggle persisted in `localStorage`, plus quiet bottom footnote (`Mean sea level · Open-Meteo Marine · Not for navigation`).
- Relative Vite `base: './'` so the built `dist/` bundle works on GitHub Pages subpaths and locally without configuration changes.
- Accessible semantics (`aria-label`, keyboard-navigable city dropdown, WCAG AA contrast in both light and dark `prefers-color-scheme` modes).

## Review Focus

1. **Cross-timezone date rollover:** When the selected coastal city's local calendar date differs from the user's browser date (e.g., UTC-3 user checking UTC+11 Sydney), `today` (`00:00–24:00`) and `now` must match the city's `utc_offset_seconds`—pinned in Task 2 (`tideMath.test.ts`).
2. **Late-night next turn:** When `now` is after today's final High/Low turn (e.g., 23:45), `nextTurn` must resolve to tomorrow's first extreme with `isTomorrow: true` rather than `null` or crashing—pinned in Task 2 (`tideMath.test.ts`).
3. **Inland coordinates & partial null samples:** All-null `sea_level_height_msl` must return `null` cleanly (triggering the inland notice), and isolated `null` edge points must never produce `NaN` in interpolation—pinned in Task 2 (`tideMath.test.ts`) and Task 6 (`App.test.tsx`).
4. **Rapid city switching race condition:** Switching cities while a previous marine fetch is in flight must abort the earlier request so stale results cannot overwrite the newer city—pinned in Task 3 (`api.test.ts`) and Task 6 (`App.test.tsx`).
5. **Valid tide with `null` wave height:** When `wave_height` is `null` or missing, the hero, curve, and timeline must render without showing `null`, `NaN`, or `0.0 m waves`—pinned in Task 2 (`tideMath.test.ts`) and Task 6 (`App.test.tsx`).

---

## File Structure

- `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `public/manifest.webmanifest`, `public/icon.svg` — Project & test harness setup.
- `src/types/tide.ts` — Shared TypeScript types for API payloads, tide points, extremes, forecast, and locations.
- `src/lib/tideMath.ts` / `src/lib/tideMath.test.ts` — City-local clock, Catmull-Rom spline interpolation, extrema detection, current stage classification, wave interpolation, and unit/duration formatters.
- `src/lib/api.ts` / `src/lib/api.test.ts` — Open-Meteo Marine, Open-Meteo Geocoding, BigDataCloud reverse geocoding, and browser geolocation wrappers with `AbortSignal` support.
- `src/styles/tokens.css`, `src/styles/global.css` — Light/dark design tokens, minimalist typography scale, 4px rhythm, hairline borders, and skeleton animation.
- `src/components/LocationBar.tsx` — City search input with debounced geocoding dropdown, keyboard navigation, GPS trigger, and `m | ft` toggle.
- `src/components/TideHero.tsx` — Oversized tide stage + tabular height + next-turn summary, with curve-scrub preview mode.
- `src/components/TideCurve.tsx` — Custom responsive 24h SVG tide curve with peak/trough labels, "Now" marker, and pointer/touch scrubbing.
- `src/components/TideTimeline.tsx` — Chronological list of today's High/Low turns with tiny wave height beneath each entry.
- `src/components/FallbackStates.tsx` — Structural skeleton, location-unavailable prompt with quick-pick coastal cities, inland-city notice, and network-error retry.
- `src/App.tsx`, `src/App.test.tsx`, `src/main.tsx` — App orchestration, geolocation-first lifecycle, state management, and integration tests.

---

### Task 1: Project Scaffold, Strict TypeScript & Shared Domain Types

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `public/manifest.webmanifest`
- Create: `public/icon.svg`
- Create: `src/types/tide.ts`
- Create: `src/test/setup.ts`

**Interfaces:**
- Produces in `src/types/tide.ts`:
  - `export type Unit = 'm' | 'ft';`
  - `export type TideStage = 'Rising' | 'Falling' | 'High' | 'Low';`
  - `export type ExtremeType = 'High' | 'Low';`
  - `export interface LocationTarget { name: string; subtitle?: string; latitude: number; longitude: number; source: 'gps' | 'search'; }`
  - `export interface GeocodingResult { id: number; name: string; admin1?: string; country?: string; countryCode?: string; latitude: number; longitude: number; }`
  - `export interface MarineApiResponse { latitude: number; longitude: number; utc_offset_seconds: number; timezone: string; timezone_abbreviation: string; hourly: { time: string[]; sea_level_height_msl: (number | null)[]; wave_height: (number | null)[]; }; }`
  - `export interface TidePoint { minuteOfDay: number; timeLabel: string; heightMeters: number; waveMeters: number | null; }`
  - `export interface TideExtreme { type: ExtremeType; minuteOfDay: number; timeLabel: string; heightMeters: number; waveMeters: number | null; isPast: boolean; isTomorrow: boolean; minutesFromNow: number; }`
  - `export interface TideForecast { dateKey: string; timezoneAbbreviation: string; nowMinuteOfDay: number; nowTimeLabel: string; currentHeightMeters: number; currentWaveMeters: number | null; stage: TideStage; nextTurn: TideExtreme | null; todayExtremes: TideExtreme[]; curvePoints: TidePoint[]; minHeightMeters: number; maxHeightMeters: number; }`

- [ ] **Step 1: Initialize git repo and scaffold project files**

Initialize `git init` in `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`, create `package.json` (with `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `@types/react`, `@types/react-dom`), `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `vite.config.ts` (`base: './'`, Vitest jsdom environment + `src/test/setup.ts`), `index.html` (minimalist title `Tide`, viewport meta, manifest link, clean Inter font import with system fallback), `public/manifest.webmanifest`, `public/icon.svg`, `src/test/setup.ts`, and `src/types/tide.ts`.

- [ ] **Step 2: Install dependencies and verify toolchain**

Run: `npm install && npx tsc --noEmit`
Expected: Exit code 0 with zero TypeScript errors.

- [ ] **Step 3: Commit scaffold and domain types**

```bash
git add .
git commit -m "chore: scaffold vite react typescript project and tide types"
```

---

### Task 2: Pure Tide Math, Interpolation, Extrema & Formatters (TDD)

**Files:**
- Create: `src/lib/tideMath.ts`
- Test: `src/lib/tideMath.test.ts`

**Interfaces:**
- Consumes: `MarineApiResponse`, `TideForecast`, `TideExtreme`, `TidePoint`, `TideStage`, `Unit` from `src/types/tide.ts`.
- Produces in `src/lib/tideMath.ts`:
  - `export function getCityLocalNow(utcOffsetSeconds: number, nowMs?: number): { dateKey: string; minuteOfDay: number; timeLabel: string }`
  - `export function interpolateSpline(values: (number | null)[], index: number): number | null`
  - `export function interpolateWave(values: (number | null)[], index: number): number | null`
  - `export function formatHeight(meters: number, unit: Unit): string`
  - `export function formatWave(meters: number, unit: Unit): string`
  - `export function formatDuration(minutes: number): string`
  - `export function buildTideForecast(response: MarineApiResponse, nowMs?: number): TideForecast | null`

- [ ] **Step 1: Write the failing unit tests in `src/lib/tideMath.test.ts`**

Write tests covering:
1. `getCityLocalNow` handles cross-timezone date rollover (e.g., `2026-12-26T22:00:00Z` with `utcOffsetSeconds = 39600` (UTC+11) returns `dateKey: '2026-12-27'`, `minuteOfDay: 540`, `timeLabel: '09:00'`).
2. `buildTideForecast` on a synthetic 72h sinusoidal tide (`past_days=1`, `forecast_days=2`, 12h period) accurately finds today's High and Low turns within ±2 minutes, computes `Rising`/`Falling`, marks past vs upcoming turns, and populates 145 curve points (`00:00` to `24:00` every 10 min).
3. `buildTideForecast` classifies `stage` as `'High'` or `'Low'` when `now` is within ±15 minutes of a local extreme.
4. Late-night `now` (`23:45` after today's last extreme) sets `nextTurn` to tomorrow's first extreme with `isTomorrow: true` and positive `minutesFromNow`.
5. Inland data (all `sea_level_height_msl` are `null`) returns `null`; isolated boundary `null` values in `sea_level_height_msl` do not produce `NaN`.
6. Missing `wave_height` (all `null`) still builds a complete forecast with `currentWaveMeters: null` and `waveMeters: null` on all extremes and curve points.
7. `formatHeight` uses `+` / Unicode minus `−` (`+0.42 m`, `−0.18 m`, `0.00 m`, `+1.4 ft`), `formatWave` formats `~ 0.3 m waves` / `~ 1.0 ft waves`, and `formatDuration` formats `45m`, `1h`, `2h 15m`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/tideMath.test.ts`
Expected: FAIL because `src/lib/tideMath.ts` does not exist yet.

- [ ] **Step 3: Implement `src/lib/tideMath.ts`**

Implement Catmull-Rom cubic interpolation over consecutive valid hourly points (falling back to linear interpolation when outer neighbors are null/out-of-bounds), 5-minute scan with 3-point parabolic peak refinement and ≥ 0.02 m prominence filter for extrema, city-local clock math via `utc_offset_seconds`, linear wave interpolation within ±1h, and unit/duration formatters.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/tideMath.test.ts`
Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tideMath.ts src/lib/tideMath.test.ts
git commit -m "feat: add tide interpolation, extrema detection, and formatters"
```

---

### Task 3: Open-Meteo, Reverse Geocoding & Geolocation API Layer (TDD)

**Files:**
- Create: `src/lib/api.ts`
- Test: `src/lib/api.test.ts`

**Interfaces:**
- Consumes: `GeocodingResult`, `MarineApiResponse` from `src/types/tide.ts`.
- Produces in `src/lib/api.ts`:
  - `export function fetchMarineData(latitude: number, longitude: number, signal?: AbortSignal): Promise<MarineApiResponse>`
  - `export function searchCities(query: string, signal?: AbortSignal): Promise<GeocodingResult[]>`
  - `export function reverseGeocode(latitude: number, longitude: number, signal?: AbortSignal): Promise<string>`
  - `export function formatCoordinates(latitude: number, longitude: number): string`
  - `export function getCurrentPosition(timeoutMs?: number): Promise<{ latitude: number; longitude: number }>`

- [ ] **Step 1: Write failing tests in `src/lib/api.test.ts`**

Write tests using mocked `fetch` covering:
1. `fetchMarineData` calls `https://marine-api.open-meteo.com/v1/marine` with `hourly=sea_level_height_msl,wave_height`, `cell_selection=sea`, `timezone=auto`, `past_days=1`, `forecast_days=2`, passes `AbortSignal`, and throws on non-OK responses.
2. `searchCities` trims query, returns `[]` for queries shorter than 2 chars without calling `fetch`, maps `results` into `GeocodingResult[]`, and returns `[]` when `results` is absent.
3. `reverseGeocode` formats `city, countryCode` (falling back to `locality` / `principalSubdivision`) from BigDataCloud and falls back cleanly to `formatCoordinates` (`22.91°S, 43.17°W`) if the request fails or returns empty fields.
4. Aborting a `fetchMarineData` call rejects with an abort error rather than swallowing it.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/api.test.ts`
Expected: FAIL because `src/lib/api.ts` does not exist yet.

- [ ] **Step 3: Implement `src/lib/api.ts`**

Implement the four functions cleanly using native `fetch` and `navigator.geolocation.getCurrentPosition` (default timeout `8000` ms, `maximumAge: 300000`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/api.test.ts`
Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/api.ts src/lib/api.test.ts
git commit -m "feat: add Open-Meteo marine, geocoding, and geolocation clients"
```

---

### Task 4: Minimalist Design System, Location Bar & Hero Components

**Files:**
- Create: `src/styles/tokens.css`
- Create: `src/styles/global.css`
- Create: `src/components/LocationBar.tsx`
- Create: `src/components/TideHero.tsx`

**Interfaces:**
- Consumes: `GeocodingResult`, `TideForecast`, `TidePoint`, `Unit` from `src/types/tide.ts`; `searchCities` from `src/lib/api.ts`; `formatHeight`, `formatWave`, `formatDuration` from `src/lib/tideMath.ts`.
- Produces:
  - `LocationBar({ locationName, locationSubtitle, isGpsActive, unit, onSelectCity, onUseCurrentLocation, onToggleUnit, inputRef })`
  - `TideHero({ forecast, unit, previewPoint })`

- [ ] **Step 1: Create `src/styles/tokens.css` and `src/styles/global.css`**

Define coastal paper light palette (`#F7F7F5` bg, `#EFEFED` surface, `#11161B` primary ink, `#64707C` secondary ink, `rgba(17,22,27,0.08)` hairline, `#0A6C74` single ocean-teal accent) and layered `prefers-color-scheme: dark` palette (`#0D1114` bg, `#141A1F` surface, `#1C242B` elevated, `#EDF2F4` ink, `#8E9BA8` secondary, `#2DD4BF` accent), tabular numerals utility, tracked uppercase labels (`0.1em`), 4px spacing scale, single-column `max-width: 560px` canvas, and calm skeleton shimmer.

- [ ] **Step 2: Create `src/components/LocationBar.tsx`**

Implement borderless hairline city input (select-all on focus so typing a new city is instant), 250ms debounced `searchCities` with `AbortController`, keyboard-navigable dropdown (`ArrowDown`/`ArrowUp`/`Enter`/`Escape`, ARIA `combobox`/`listbox` roles), subtle GPS crosshair button (`aria-label="Use current location"`), and tiny `m | ft` toggle.

- [ ] **Step 3: Create `src/components/TideHero.tsx`**

Render the tracked eyebrow (`TIDE NOW · HH:MM TZ`), display-scale stage word (`Rising`, `Falling`, `High`, or `Low`) + tabular height (`+0.12 m`), and one calm summary line (`Next high at 17:05 · in 7h 15m` or `Tomorrow 01:15`). When `previewPoint` is active from curve scrubbing, switch cleanly to `AT HH:MM TZ`, display the scrubbed height, and show tiny muted wave info if available without layout shift.

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/styles/tokens.css src/styles/global.css src/components/LocationBar.tsx src/components/TideHero.tsx
git commit -m "feat: add minimalist design system, location bar, and tide hero"
```

---

### Task 5: Custom 24h SVG Tide Curve, Today's Timeline & Fallback States

**Files:**
- Create: `src/components/TideCurve.tsx`
- Create: `src/components/TideTimeline.tsx`
- Create: `src/components/FallbackStates.tsx`

**Interfaces:**
- Consumes: `TideForecast`, `TidePoint`, `Unit` from `src/types/tide.ts`; `formatHeight`, `formatWave` from `src/lib/tideMath.ts`.
- Produces:
  - `TideCurve({ forecast, unit, previewPoint, onPreviewChange })`
  - `TideTimeline({ forecast, unit })`
  - `LoadingSkeleton()`, `LocationPrompt({ reason, onPickCity })`, `InlandNotice({ cityName })`, `ErrorNotice({ message, onRetry })`

- [ ] **Step 1: Create `src/components/TideCurve.tsx`**

Build a crisp, unboxed responsive SVG (`viewBox="0 0 560 220"`) spanning `00:00`–`24:00`:
- Smooth cubic SVG path from `forecast.curvePoints` with subtle single-tint translucent area fill underneath (no gridlines, no legend).
- Minimal bottom axis labels (`00:00`, `06:00`, `12:00`, `18:00`, `24:00`).
- Direct peak/trough labels right above Highs and below Lows (time + signed height), clamped horizontally so labels near `00:00` or `24:00` never clip.
- Vertical 1px hairline + saturated accent dot at `forecast.nowMinuteOfDay` ("Now").
- Pointer/touch scrubbing (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerLeave`) mapping horizontal pointer position to the nearest `TidePoint` and drawing a subtle preview vertical hairline + hollow ring while scrubbing.

- [ ] **Step 2: Create `src/components/TideTimeline.tsx`**

Render `TODAY` tracked uppercase header above a clean hairline-separated chronological list of `forecast.todayExtremes`. Each row shows `timeLabel`, `type` (`High`/`Low`), and tabular `formatHeight(extreme.heightMeters, unit)`, with past events softly muted and the next upcoming event subtly accented. Directly below each row's tide info, render a tiny (`11px`, muted secondary ink) wave height line (`formatWave(extreme.waveMeters, unit)`) **only when `extreme.waveMeters !== null`**.

- [ ] **Step 3: Create `src/components/FallbackStates.tsx`**

Implement:
- `LoadingSkeleton`: quiet layout-matched bars for hero, curve, and 4 timeline rows (no spinners).
- `LocationPrompt`: calm one-line prompt (`Allow location or enter a coastal city`) + 3 understated quick-pick buttons (`Rio de Janeiro`, `Florianópolis`, `Santa Monica`) with exact coordinates.
- `InlandNotice`: calm notice (`No coastal tide data for {cityName} — try a coastal city nearby.`).
- `ErrorNotice`: calm retry prompt (`Couldn't reach tide forecast.`) + subtle `Try again` button.

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/TideCurve.tsx src/components/TideTimeline.tsx src/components/FallbackStates.tsx
git commit -m "feat: add 24h SVG tide curve, timeline with tiny waves, and fallback states"
```

---

### Task 6: App Orchestration, Integration Tests & Visual Polish Pass

**Files:**
- Create: `src/App.tsx`
- Create: `src/main.tsx`
- Test: `src/App.test.tsx`

**Interfaces:**
- Consumes: `api.ts`, `tideMath.ts`, `LocationBar`, `TideHero`, `TideCurve`, `TideTimeline`, `FallbackStates`.

- [ ] **Step 1: Write failing integration tests in `src/App.test.tsx`**

Write tests mocking `src/lib/api.ts` covering:
1. **Current location first:** On mount, calls `getCurrentPosition`, `reverseGeocode`, and `fetchMarineData`, then renders city name, tide stage, curve, and timeline with tiny wave height below tide rows.
2. **Denied geolocation fallback:** When `getCurrentPosition` rejects, shows `LocationPrompt`, focuses the city input, and lets the user pick a quick-pick coastal city to load its tide.
3. **City search:** Typing a coastal city into the city field, selecting a dropdown result loads that city's forecast and aborts any in-flight previous marine request.
4. **Inland city notice:** When `fetchMarineData` returns all-null `sea_level_height_msl`, renders `InlandNotice` while keeping the city bar usable.
5. **Null wave height omission:** When `wave_height` is all `null`, renders pure tide timeline with zero `waves` / `null` / `NaN` text.
6. **Unit toggle:** Clicking `ft` switches displayed tide and wave values to feet and persists `'ft'` in `localStorage`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL because `src/App.tsx` does not exist yet.

- [ ] **Step 3: Implement `src/App.tsx` and `src/main.tsx`**

Wire up geolocation-first initialization, `AbortController` cancellation on city switches, `localStorage` unit preference (`tide.unit`), curve scrub preview state, and quiet bottom footnote (`Mean sea level · Open-Meteo Marine · Not for navigation`).

- [ ] **Step 4: Run full test suite and production build**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: All tests PASS, zero type errors, clean `dist/` bundle generated.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/main.tsx src/App.test.tsx
git commit -m "feat: wire app orchestration and integration tests"
```

---

### Task 7: Publish Live to GitHub Pages & Verify Deployment

**Files:**
- Create: `.github/workflows/deploy.yml`

- [ ] **Step 1: Add GitHub Pages workflow (`.github/workflows/deploy.yml`)**

Standard Vite static build + `actions/upload-pages-artifact` + `actions/deploy-pages` on push to `main`.

- [ ] **Step 2: Commit workflow, create GitHub repo under user's chosen account, push, and enable Pages**

Confirm chosen GitHub account (`gregoriomelo` vs `gregoriomelotw`), switch active `gh` account if needed, create repo, push `main`, enable GitHub Pages with workflow source, and wait for deployment completion.

- [ ] **Step 3: Verify live URL**

Fetch the published GitHub Pages URL via `curl -sI` to confirm HTTP 200 and verify the app assets load cleanly, then share the live URL with the user.
