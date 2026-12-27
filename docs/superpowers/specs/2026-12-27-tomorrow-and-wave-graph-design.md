# Tomorrow Forecast & Slim Wave Graph — Short Design

**Date:** 2026-12-27  
**Size:** Small change (focused enhancement on existing app)  
**Target Directory:** `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`

---

## 1. Intent & Why

Extend the minimalist tide app so a beachgoer planning ahead can check **tomorrow's full tide and wave pattern** with a quick swipe or tap, and visually scan **how wave height rises or calms across the day** right beneath the tide curve—while keeping pure tide as the unmistakable primary focal point.

---

## 2. Approaches Considered

1. **Extend existing Open-Meteo call (`forecast_days=3`) + slim aligned wave band beneath the tide curve *(Selected)***
   - **How:** Bump `forecast_days` from `2` to `3` in `fetchMarineData` (still one single API call) so tomorrow's `00:00–24:00` spline has real neighbor hours on both ends; build `buildDayForecast(response, dayOffset: 0 | 1, nowMs)` in `tideMath.ts`; add a quiet `Today | Tomorrow` tap bar + horizontal swipe gesture (left → Tomorrow, right → Today) on non-curve regions; render a compact (~68px) aligned `WaveCurve` SVG directly under `TideCurve` sharing the same `00:00–24:00` x-axis and synchronized scrub hairline.
   - **Trade-offs:** Zero extra network calls, zero dual-axis chart confusion, both curves stay readable at a glance with tide clearly dominant. Slightly taller vertical rhythm than a single chart.

2. **`Tide | Waves` chart-slot toggle *(Rejected)***
   - **Trade-offs:** Slightly emptier canvas, but hides wave trends behind an extra tap every time you check the beach.

3. **Overlay waves on the tide curve *(Rejected)***
   - **Trade-offs:** Dual scales (signed MSL tide vs. positive wave height) create visual ambiguity and violate minimalist chart clarity.

---

## 3. Behavior & Visual Spec

### Day Switching (`Today` ↔ `Tomorrow`)
- **Tap control:** Quiet two-option segmented text switcher (`Today` / `Tomorrow`) tucked cleanly above the hero (or beside the date eyebrow) with `aria-pressed` / tab semantics and active underline/ink weight.
- **Swipe gesture:** Touch horizontal swipe (`>= 48px` horizontal delta, clearly horizontal `|dx| > |dy| * 1.3`) across the main forecast surface (hero, timeline, whitespace) switches:
  - **Swipe left** → `Tomorrow` (when on Today)
  - **Swipe right** → `Today` (when on Tomorrow)
  - Swiping on the interactive SVG curves stays dedicated to **scrubbing hours** (tracked via `data-scrub-surface="true"` so a curve drag never accidentally flips the day).
- **Reset on city change:** Switching to a new city or tapping GPS resets `selectedDay` cleanly to `Today` (0) and clears `previewPoint`.
- **Tomorrow view details:**
  - **Hero:** Eyebrow `TOMORROW · {Weekday, Mon DD} {TZ}` (e.g., `TOMORROW · Mon, Dec 28 GMT-3`). Primary line shows tomorrow's tide range or first turn summary cleanly (e.g., `High +0.44 m` / `Low −0.21 m` range + `First high at 05:10` — no "Now" state since it's tomorrow). Scrubbing either curve previews `TOMORROW AT HH:MM TZ` with exact tide height and wave height.
  - **Tide Curve:** Full `00:00–24:00` curve for tomorrow with direct High/Low labels and interactive scrubbing—no "Now" vertical dot/line on tomorrow.
  - **Timeline:** Heading updates to `TOMORROW` and lists all of tomorrow's High/Low turns chronologically (none muted as past, none tagged `Next`), with tiny wave height beneath each entry when available.

### Slim Aligned Wave Graph (`WaveCurve`)
- Positioned directly below `TideCurve`, aligned pixel-for-pixel to the same `PLOT_LEFT..PLOT_RIGHT` (`00:00–24:00`) horizontal coordinates.
- Compact height (`viewBox="0 0 560 84"`):
  - Quiet eyebrow micro-label (`WAVES`, 10px tracked uppercase muted ink) at top-left, paired with direct min–max or peak label on the curve (e.g. `0.3–0.9 m` or peak height right at the max point—no y-axis gridlines, no legend box).
  - Subtle slate/secondary-ink smooth stroke (`1.5px`) + ultra-faint fill underneath (never using the saturated teal accent except for the synchronized "Now" dot on Today and the synchronized scrub hairline/ring, so tide stays visually dominant!).
  - Shares the exact same `previewPoint` / `onPreviewChange` scrub state with `TideCurve`—dragging on *either* the tide curve or the wave curve moves the synchronized vertical hairline across both graphs and updates the hero readout (`height` + `~ X.X m waves`).
  - **Omitted cleanly** (renders nothing) whenever all wave points for the selected day are `null`.

```
┌────────────────────────────────────────────────────────┐
│  [ Rio de Janeiro, BR                 ]   ⌖   m | ft   │
│────────────────────────────────────────────────────────│
│  Today   Tomorrow                                      │
│                                                        │
│  TIDE NOW · 16:15 GMT-3                                │
│  Rising    +0.24 m                                     │
│  Next high at 17:40 · in 1h 25m                        │
│                                                        │
│  [ 24h Tide Curve SVG (00:00 ──── ● Now ──── 24:00) ]  │
│                                                        │
│  WAVES                                    0.4–1.1 m    │
│  [ Slim 24h Wave Curve (aligned 00:00 ── ● ── 24:00) ] │
│                                                        │
│────────────────────────────────────────────────────────│
│  TODAY  (or TOMORROW)                                  │
│  05:10   High   +0.44 m                                │
│          ~ 0.6 m waves                                 │
│  ...                                                   │
└────────────────────────────────────────────────────────┘
```

---

## 4. Constraints & Left to the Builder
- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), zero `any`, zero new dependencies.
- All existing 49 tests stay green, plus new TDD unit & integration tests covering:
  - `buildTideForecast(..., dayOffset: 1)` for tomorrow's date, curve, extremes (`isPast: false`), and cross-timezone rollover.
  - Tap `Tomorrow` / `Today` switching + swipe left/right switching (and ignoring horizontal swipes originating on `[data-scrub-surface="true"]`).
  - `WaveCurve` rendering when wave data exists, synchronized scrubbing, and complete omission when wave data is `null`.
- Publish updated build to `main` on `gregoriomelo/tide` and verify live GitHub Pages deployment.
