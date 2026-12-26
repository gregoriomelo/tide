# Minimalist Tide App — Design Document

**Date:** 2026-12-26  
**Status:** Draft (pending review)  
**Target Directory:** `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`

---

## 1. Intent & Why

A very minimalist, calm web app that shows **what the tide is doing right now** and **the forecast for today**—opening straight to the user's current location first, with a simple city input field to check anywhere else.

The user checks the tide right before heading out to decide **which beach to go to** and **what stuff to pack**. Because they already know their beaches and translate tide state into gear and spot choices in their head, the screen should stay pure tide—never cluttered with advice, widgets, or weather noise. If wave height is available for the location, it appears **tiny directly below the tide info in the timeline**, clearly subordinate to the tide.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **3-second clarity:** Immediately show current tide state (rising, falling, high, or low), current tide height, and when the next high or low turn happens.
- **Today's tide at a glance:** A clean, unboxed 24-hour tide curve for today (in the selected city's local time) with a crisp "now" marker and direct peak/trough labels, plus a timeline of today's tide turns with tiny wave height tucked underneath each tide entry when available.
- **Current location first:** Automatically resolve the user's browser geolocation on initial load and show that location's tide without requiring a click.
- **Instant city switching:** Provide an understated, always-accessible city field so the user can type and pick any coastal city worldwide, plus a one-tap return to current location.
- **Zero-friction setup:** Global coverage with no API keys, no user accounts, and no backend server.

### Non-Goals
- Multi-day / 7-day tide calendars or date pickers (strictly **today**; extra hours from yesterday/tomorrow are fetched silently only for smooth midnight boundary interpolation and accurate "next high/low" late at night).
- Beach recommendations, packing checklists, favorites lists, user accounts, maps, or multi-city comparison views.
- Wind, water temperature, UV, swell period, sun/moon phases, weather conditions, or surf ratings.
- Nautical navigation precision (explicitly a beach-planning tool, not for marine navigation).

### Anti-Goals
- Dashboard clutter: boxed cards, drop shadows, icons/emojis everywhere, legend boxes, gridlines, or rainbow gradients.
- Wave height visually competing with tide height or status.
- Harsh error screens or broken blank pages when location permission is denied or an inland city is entered.

---

## 3. Approaches Considered

### Approach 1 — Client-only web app on Open-Meteo *(Selected by user)*
- **How:** React + TypeScript + Vite static web app calling Open-Meteo's free Marine API (`sea_level_height_msl`, `wave_height`, `cell_selection=sea`, `timezone=auto`, `past_days=1`, `forecast_days=2`) and Open-Meteo's Geocoding API, plus lightweight client-side cubic interpolation to derive exact current height, rising/falling state, smooth 24h curve, and today's high/low turn times.
- **Trade-offs:** Zero API keys, zero backend, global coverage with tide + waves in a single call. Uses an ~8 km global coastal model relative to Mean Sea Level (MSL) rather than local harbor chart datums, so turn times may differ by ~15–20 minutes from official port tables—ideal for beach choice and packing, not maritime navigation.

### Approach 2 — Hybrid offline harmonic engine (`@neaps/tide-predictor`) + Open-Meteo waves *(Not chosen)*
- **How:** Bundle harmonic station constants for official harbor-style tide calculations locally, using Open-Meteo only for wave height.
- **Trade-offs:** Closer to official harbor tide tables near major ports, but heavier bundle and uneven station coverage for smaller coastal towns.

### Approach 3 — Backend proxy with commercial tide API (WorldTides / Stormglass) *(Not chosen)*
- **How:** Run a backend proxy storing a secret API key to fetch station-calibrated commercial tide extremes and wave data.
- **Trade-offs:** Highest coastal precision, but requires account setup, secret management, hosting a server, and strict free-tier rate limits.

---

## 4. What the User Decided vs. Builder Calls

### Decided by the user
- Shows **current tide** and **today's forecast**.
- **Very minimalist** look and feel.
- **Current location first** on load, plus a **field to enter a city**.
- **Pure tide** focus; **wave info shown tiny below the tide info in the timeline** when available.
- **Approach 1** (client-only web app on Open-Meteo).

### Calls made for this design *(marked clearly so user can override)*
- **Platform & stack (our call):** Mobile-first responsive web app built with Vite + React + TypeScript and custom CSS + hand-crafted SVG (no charting library, no heavy UI kit). Works cleanly on phone and desktop browsers and includes basic PWA manifest metadata so it can be added to a phone home screen.
- **Height units & datum display (our call):** Default to **meters (`m`)** with a tiny, unobtrusive `m / ft` toggle in the top bar (persisted in `localStorage`). Display heights as signed values relative to Mean Sea Level (e.g., `+0.42 m`, `−0.18 m`) alongside plain-language tide stage (`Rising`, `Falling`, `High`, `Low`), since Open-Meteo reports `sea_level_height_msl`. Include a whisper-quiet footnote (`Height relative to mean sea level · not for navigation`) at the very bottom.
- **Location label for GPS (our call):** Use BigDataCloud's free, no-key, CORS-friendly `reverse-geocode-client` endpoint to turn browser GPS coordinates into a clean `City, Region` label, falling back to formatted coordinates (`22.91°S, 43.17°W`) if reverse geocoding is unreachable.
- **Timezone behavior (our call):** Always display "now", the 24h curve (`00:00–24:00`), and all high/low times in the **selected city's local timezone** (using Open-Meteo's `utc_offset_seconds` and `timezone_abbreviation`), so checking another coastal city before traveling shows that beach's real local clock.
- **Timeline structure (our call):** Show **today's High and Low turns** in chronological order (typically 3–4 entries: time, `High`/`Low`, signed height, and tiny muted wave height right below each entry when wave data exists), paired with **interactive scrubbing** on the 24h SVG curve so hovering/dragging reveals exact tide height and tiny wave height for any specific time of day.
- **Light & dark appearance (our call):** Respect system color scheme (`prefers-color-scheme`) with coastal off-white paper light mode (`#F7F7F5`) and layered deep slate dark mode (`#0D1114`), using one restrained ocean-teal accent (`#0A6C74` light / `#2DD4BF` dark) reserved strictly for the "Now" indicator, active state, and focus outlines.

---

## 5. Screen Layout & Interaction Details

Single centered column (`max-width: 560px`), generous padding and whitespace, no card boxes or heavy borders—sections separated only by air and a single 1px hairline rule.

```
┌────────────────────────────────────────────────────────┐
│  [ Rio de Janeiro, BR                 ]   ⌖   m | ft   │
│────────────────────────────────────────────────────────│
│                                                        │
│  TIDE NOW · 09:50 GMT-3                                │
│  Falling    −0.08 m                                    │
│  Low tide at 10:35 · in 45m                            │
│                                                        │
│                +0.45m                                  │
│               ·  04:40                                 │
│            ·     ·                ·  +0.42m            │
│          ·         ·   ● Now    ·    23:10             │
│        ·             · │      ·                        │
│      ·                 ·    ·                          │
│                         0.18m                          │
│                         10:35                          │
│      00:00        06:00        12:00        18:00  24  │
│                                                        │
│────────────────────────────────────────────────────────│
│  TODAY                                                 │
│                                                        │
│  04:40   High   +0.45 m       (past · muted)           │
│          ~ 0.3 m waves                                 │
│                                                        │
│  10:35   Low    −0.18 m       (next · highlighted)     │
│          ~ 0.3 m waves                                 │
│                                                        │
│  17:05   High   +0.39 m                                │
│          ~ 0.4 m waves                                 │
│                                                        │
│  23:10   Low    −0.22 m                                │
│          ~ 0.4 m waves                                 │
│                                                        │
│  Mean sea level · Open-Meteo Marine · Not for nav      │
└────────────────────────────────────────────────────────┘
```

### Component Behaviors

1. **Location Bar (Top)**
   - Borderless / bottom-hairline input displaying the active city name. Clicking or focusing selects text so typing a new city takes zero extra clicks.
   - Debounced (250ms) lookup against Open-Meteo Geocoding API (`count=5`). Shows a minimal hairline dropdown list (`Name · Admin, Country`). Supports keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`) and clicking outside to dismiss.
   - Subtle GPS/crosshair button beside the input to re-query browser current location at any time.
   - Tiny `m / ft` segmented text toggle at far right.

2. **Now Hero**
   - Tracked uppercase micro-eyebrow (`TIDE NOW · HH:MM TZ`).
   - Display-scale state word (`Rising`, `Falling`, `High`, or `Low`) paired with tabular-numeral height (`+0.12 m`).
   - One calm summary line beneath: `Next high at 17:05 · in 7h 15m` (or `Low tide now` when within ±15 min of an extreme, followed by the subsequent turn).
   - When the user hovers or drags along the SVG curve, a subtle preview state updates the hero readout (e.g. `AT 14:30 · +0.28 m · ~ 0.3 m waves`) and snaps cleanly back to `TIDE NOW` on pointer release/leave.

3. **24-Hour Tide Curve (Custom SVG)**
   - Renders `00:00` through `24:00` of today in the selected city's local timezone.
   - Smooth cubic spline evaluated at 10-minute increments from the 72-hour hourly data (`past_days=1` + `forecast_days=2`) so endpoints at `00:00` and `24:00` curve naturally with zero flat edges.
   - Faint ocean-tinted area fill underneath the curve; crisp 2px curve stroke; zero horizontal gridlines; minimal axis time ticks (`00:00`, `06:00`, `12:00`, `18:00`, `24:00`).
   - Direct inline labels at each local high/low peak on the curve (time + height), positioned with collision/edge padding so labels never clip near `00:00` or `24:00`.
   - Vertical 1px hairline + saturated accent dot at the current local time ("Now").
   - Touch and pointer scrubbing (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerLeave`) for inspecting any hour of today.

4. **Today's Timeline**
   - Chronological list of today's High and Low tide events (typically 3–4 rows).
   - Each row displays: `HH:MM` (tabular numerals), `High` or `Low`, and signed tide height (`+0.45 m`).
   - Directly below each row's tide info, in tiny muted type (`11px`, subtle secondary ink): wave height at that event's time (e.g., `~ 0.3 m waves` or `~ 1.0 ft waves`). If `wave_height` is `null` or unavailable, that sub-line is cleanly omitted (never shows `null`, `N/A`, or `0.0`).
   - Past turns are softly dimmed; the next upcoming turn has a subtle accent marker so the eye lands on it immediately.

5. **Edge Cases & States**
   - **Initial loading:** Quiet structural skeleton matching hero + curve + 4 timeline rows (no spinners).
   - **Geolocation denied / unavailable / timeout (8s):** Focuses the city input gently with a one-line prompt (`Location unavailable — enter a coastal city`) and 3 understated quick-pick coastal cities (e.g., `Rio de Janeiro`, `Florianópolis`, `Santa Monica`) as single-tap links so the screen is immediately usable.
   - **Inland city (all `sea_level_height_msl` values `null`):** Keeps the city bar editable and displays a calm notice: `No coastal tide data for [City]. Try a nearby coastal city.`
   - **Network error / offline:** Calm retry button with plain message (`Couldn't reach tide forecast. Try again.`).
   - **No internet wave data (tides present, waves `null`):** Renders the full pure-tide experience seamlessly with no wave sub-lines.

---

## 6. Data & Math Specification

### External Endpoints (All HTTPS, CORS-enabled, Zero API Keys)
1. **Marine Forecast:**
   `GET https://marine-api.open-meteo.com/v1/marine?latitude={lat}&longitude={lon}&hourly=sea_level_height_msl,wave_height&cell_selection=sea&timezone=auto&past_days=1&forecast_days=2`
2. **City Geocoding Search:**
   `GET https://geocoding-api.open-meteo.com/v1/search?name={query}&count=5&language=en&format=json`
3. **Reverse Geocoding (GPS -> City Name):**
   `GET https://api.bigdatacloud.net/data/reverse-geocode-client?latitude={lat}&longitude={lon}&localityLanguage=en`

### Core Tide Calculations (`src/lib/tideMath.ts`)
- **City Local Clock:** Derive current minute-of-day in the selected city using `Date.now() + utc_offset_seconds * 1000` (parsed as UTC fields) so "today" (`YYYY-MM-DD`) and "now" always match the coastal city's local calendar day, independent of the user's device timezone.
- **Spline Interpolation:** Catmull-Rom cubic interpolation across consecutive valid hourly `sea_level_height_msl` samples (index `0..71`). Evaluate at exact `nowHourIndex` and on a 5-minute grid for curve rendering and extrema detection.
- **Extrema Detection:** Scan the 5-minute interpolated series across today (`00:00`–`24:00`) and tomorrow (`24:00`–`48:00`) to find strict local maxima (`High`) and local minima (`Low`), refining each peak/trough to nearest minute via parabolic 3-point fit. Filter noise by ignoring trivial ripples (< 2 cm prominence).
- **Current Tide State:**
  - If within ±15 minutes of a detected High -> `High`
  - If within ±15 minutes of a detected Low -> `Low`
  - Otherwise compare `height(now + 5min) - height(now - 5min)` -> `Rising` (`> 0`) or `Falling` (`< 0`).
- **Next Turn:** First detected extreme with timestamp strictly greater than `now` (may fall early tomorrow if late at night, labeled `Tomorrow HH:MM`).
- **Wave Interpolation:** Linearly interpolate `wave_height` at any target hour index when both surrounding hourly points are non-null (or take the nearest valid point within ±1 hour); return `null` otherwise.

---

## 7. Constraints & What's Left to the Builder

### Constraints
- Strict TypeScript (`strict: true`), zero `any` types.
- Unit tests (Vitest) covering tide math (interpolation, extrema detection, midnight/timezone boundaries, inland `null` handling, unit conversion) and key UI states (geolocation first, denied geolocation, city search, inland notice, wave omission when null).
- Accessible semantics: proper `aria-label` on inputs/buttons, keyboard-navigable city suggestions, readable contrast ratios (WCAG AA) in both light and dark modes.
- Fast load, minimal dependencies (React, React DOM, Vite, TypeScript, Vitest + Testing Library).

### Left to the Builder
- Exact file organization inside `src/`, CSS token naming, and font pairing (e.g., `Inter` via clean webfont or system geometric stack).
- Exact SVG viewBox dimensions, label collision offset math, and skeleton shimmer styling.
- Debounce helper implementation and AbortController request cancellation when switching cities rapidly.
