# Sunrise, Sunset & Moonrise + Larger Graph Text + Remove Timeline Table — Short Design

**Date:** 2026-12-28  
**Size:** Small change (focused enhancement on existing app)  
**Target Directory:** `/Users/gregoriomelo/.gemini/antigravity-cli/scratch/tide`

---

## 1. Intent & Why

Three focused refinements from real-world mobile use:
1. **Add sunrise, sunset, and moonrise** for the active city and selected day (`Today` or `Tomorrow`), paired with subtle **night shading** on the 24-hour tide curve so daylight vs. after-dark tide turns are readable at a glance.
2. **Make numbers and text in the graphs significantly larger** so peak heights, times, and axis labels are effortlessly legible on phone screens (previously `10–11px` inside a `560px` viewBox scaled down to `~6.5px` on 375px phones).
3. **Remove the redundant High/Low table below the waves (`TideTimeline`)** so the minimalist layout stays ultra-tight and fits cleanly above the fold.

---

## 2. Visual & Technical Spec

- **Astronomy (`src/lib/celestial.ts`):** Zero-dependency client-side Meeus solar/lunar altitude calculation with 15-min bracket scan + bisection refinement across `[0..1440)` local minutes (`dateKey` + `utc_offset_seconds`). Computes `sunriseMinute/Label`, `sunsetMinute/Label`, `moonriseMinute/Label`, and `nightIntervals` (handles polar day/night and lunar no-moonrise days returning `null` → `—`).
- **Larger Graph Typography (`TideCurve`, `WaveCurve`, `global.css`):**
  - `TideCurve` viewBox expanded vertically (`560 × 272`) for generous headroom; peak heights `18px` (weight 600), peak times `15.5px` (weight 500), axis ticks `15px`, `Now` label `14px`, curve stroke `2.5px`.
  - `WaveCurve` header `WAVES` `12px`, range `14px` (weight 500, `--ink`), stroke `2px`.
- **Night Shading (`TideCurve`):** Whisper-faint `--night-tint` (`rgba(17,22,27,0.048)` light / `rgba(0,0,0,0.28)` dark) rects rendered behind the tide curve outside sunrise–sunset.
- **Celestial Strip (`CelestialStrip`):** Hairline-separated 3-column row (`SUNRISE`, `SUNSET`, `MOONRISE` — `11px` tracked uppercase labels + `15px` tabular times or `—`) placed directly below `WaveCurve` (replacing `TideTimeline`).
- **Remove `TideTimeline`:** Delete `src/components/TideTimeline.tsx`, remove `.tide-timeline-*` CSS rules, update `LoadingSkeleton` to mirror the new compact layout (hero + curves + celestial strip).
