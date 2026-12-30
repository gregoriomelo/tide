# Match Marés Tide Engine (Chart Datum + Marinha do Brasil + Neaps) — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the Open-Meteo `sea_level_height_msl` tide calculation with the exact Chart Datum + Marinha do Brasil official tide tables + Neaps harmonic station engine used by `https://gregoriomelo.github.io/mares/`, while keeping our minimalist UI, aligned Open-Meteo `WaveCurve`, sunrise/sunset/moonrise timeline symbols, and `m | ft` toggle.

**Architecture:** Install `@neaps/tide-predictor` and serve the compact static station dataset (`public/data/index.json`, `public/data/stations/*.json`, `public/data/tables/*.txt`, synced from `gregoriomelo/mares`) lazily from `./data/`. `src/lib/stationApi.ts` resolves the nearest coastal station within 300 km (with in-memory caching and `AbortSignal` support). `src/lib/stationTide.ts` produces our existing `TideForecast` shape using official table cosine interpolation when covered or `@neaps/tide-predictor` with Chart Datum `z0` and secondary station `offsets`, overlaying Open-Meteo `wave_height` non-blockingly when available.

**Tech Stack:** Vite, React 19, TypeScript (`strict: true`), `@neaps/tide-predictor`, Vitest + React Testing Library + jsdom, GitHub Pages.

## Global Constraints

- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), zero `any` types.
- Tide predictions (extremes, times, heights, chart datum) must match `gregoriomelo/mares` to within `0.01 m` and `±1 min` for both Brazilian Navy table dates and Neaps harmonic stations.
- Chart-datum height formatting uses no leading `+` sign (`1.30 m`, `0.20 m`, `0.00 m`, `−0.05 m`, `4.3 ft`, `−0.2 ft` using Unicode minus `\u2212`).
- Open-Meteo wave fetch is strictly non-blocking: if waves fail or are `null`, tides and celestial info render cleanly with `WaveCurve` omitted.
- Static data URLs use relative `./data/...` paths so GitHub Pages subpath deployment (`https://gregoriomelo.github.io/tide/`) works cleanly.
- Pristine test output (zero warnings).

## Review Focus

1. **Exact parity with `mares` for Brazil (table & harmonic):** Verify real Rio de Janeiro (`public/data/stations/6-13.json` + `public/data/tables/rio-de-janeiro.txt`) on both a 2027 table date (`2027-01-01`) and a 2026 harmonic date (`2026-12-30`)—pinned in Task 2 (`stationTide.test.ts`).
2. **Secondary station offsets (`station.off`):** Stations with `off.height` and `off.time` must pass `offsets` into both `getExtremesPrediction` and `getTimelinePrediction` with `{ offset: station.z0 }`—pinned in Task 2 (`stationTide.test.ts`).
3. **DST & IANA timezone transitions:** `zoneOffsetMinutes` and `getDayBounds` must resolve local midnight using `station.tz` (`Intl.DateTimeFormat`) across timezones and DST days—pinned in Task 2 (`stationTide.test.ts`).
4. **Non-blocking Open-Meteo wave failure:** If Open-Meteo `fetchWaveData` rejects or returns all-null waves, `App` still renders full station tides + `CelestialStrip` without error—pinned in Task 3 (`App.test.tsx`).
5. **Inland (> 300 km from station) & rapid city switching:** Locations > 300 km from any station render `InlandNotice`, and switching cities aborts in-flight station/wave requests cleanly—pinned in Task 3 (`App.test.tsx`).

---

### Task 1: Add `@neaps/tide-predictor`, Sync Static Station Data & Update Domain Types

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `public/data/index.json`, `public/data/stations/*.json`, `public/data/tables/*.txt` (synced from `gregoriomelo/mares`)
- Modify: `src/types/tide.ts`

**Interfaces:**
- Produces in `src/types/tide.ts`:
  - `export type StationIndexEntry = [lat: number, lon: number, name: string, cell: string, pos: number];`
  - `export interface StationMatch { name: string; cell: string; pos: number; km: number; }`
  - `export type HarmonicConstituentTuple = [name: string, amplitude: number, phase: number];`
  - `export interface StationOffsets { height?: { high: number; low: number }; time?: { high: number; low: number }; }`
  - `export interface StationRecord { tz: string; src: string; z0: number; lo: number; hi: number; table?: string; c: HarmonicConstituentTuple[]; off?: StationOffsets; }`
  - `export interface TableEvent { t: number; h: number; high: boolean; }`
  - `export interface StationTidePayload { station: StationRecord; stationName: string; distanceKm: number; table: TableEvent[] | null; }`
  - `export interface WaveApiResponse { utc_offset_seconds: number; hourly: { time: string[]; wave_height: (number | null)[]; }; }`
  - Updated `TideForecast`: adds `utcOffsetSeconds: number`, `stationName: string`, `stationDistanceKm: number`, `stationSource: string`.

- [ ] **Step 1: Install `@neaps/tide-predictor` and sync `public/data/` (`index.json`, `stations/`, `tables/`) from `gregoriomelo/mares`**
- [ ] **Step 2: Update `src/types/tide.ts` (keeping `MarineApiResponse` compatibility or updating cleanly)**
- [ ] **Step 3: Verify `npm run typecheck`**
- [ ] **Step 4: Commit** (`chore: add neaps tide predictor and station data assets`)

---

### Task 2: Station Loader, Marés-Compatible Harmonic/Table Tide Engine & Chart-Datum Formatting (TDD)

**Files:**
- Create: `src/lib/stationApi.ts`, `src/lib/stationApi.test.ts`
- Create: `src/lib/stationTide.ts`, `src/lib/stationTide.test.ts`
- Modify: `src/lib/api.ts`, `src/lib/api.test.ts`
- Modify: `src/lib/tideMath.ts`, `src/lib/tideMath.test.ts`

**Interfaces:**
- Produces in `src/lib/stationApi.ts`:
  - `export const MAX_STATION_DISTANCE_KM = 300;`
  - `export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number`
  - `export function findNearestStation(index: readonly StationIndexEntry[], lat: number, lon: number): StationMatch | null`
  - `export function parseNavyTable(text: string): TableEvent[]`
  - `export function loadNearestStation(latitude: number, longitude: number, signal?: AbortSignal): Promise<StationTidePayload | null>`
  - `export function clearStationCache(): void` (for deterministic tests)
- Produces in `src/lib/stationTide.ts`:
  - `export function zoneOffsetMinutes(ms: number, timeZone: string): number`
  - `export function getDayBounds(ms: number, timeZone: string): [number, number]`
  - `export function buildStationTideForecast(payload: StationTidePayload, waveData: WaveApiResponse | null, nowMs?: number, dayOffset?: DayOffset): TideForecast | null`
- Updates `src/lib/api.ts`:
  - `export function fetchWaveData(latitude: number, longitude: number, signal?: AbortSignal): Promise<WaveApiResponse>` (fetches `hourly=wave_height&cell_selection=sea&timezone=auto&past_days=1&forecast_days=3`).
- Updates `src/lib/tideMath.ts`:
  - `formatHeight(meters: number, unit: Unit): string` outputs chart-datum style without leading `+` (`1.30 m`, `0.20 m`, `0.00 m`, `−0.05 m`, `4.3 ft`, `−0.2 ft`).

- [ ] **Step 1: Write failing unit tests in `stationApi.test.ts`, `stationTide.test.ts` (including real Rio de Janeiro table + harmonic parity checks against `mares`), `api.test.ts`, and `tideMath.test.ts`**
- [ ] **Step 2: Implement `stationApi.ts`, `stationTide.ts`, and update `api.ts` & `tideMath.ts`**
- [ ] **Step 3: Run `npx vitest run src/lib/ && npm run typecheck` to verify GREEN**
- [ ] **Step 4: Commit** (`feat: add mares-compatible station loader, harmonic engine, and chart-datum formatting`)

---

### Task 3: Wire Station Tide Engine & Non-Blocking Open-Meteo Waves in `App.tsx`, Update Footer & Tests

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`

- [ ] **Step 1: Update `src/App.test.tsx` for station-backed tides, non-blocking wave fetch, inland (>300 km) notice, chart-datum formatting, and station provenance footnote (RED)**
- [ ] **Step 2: Wire `loadNearestStation`, `fetchWaveData` (non-blocking), `buildStationTideForecast`, and station footer in `src/App.tsx`**
- [ ] **Step 3: Run `npm test && npm run typecheck && npm run build` to verify GREEN**
- [ ] **Step 4: Commit** (`feat: wire chart-datum station tide engine with non-blocking Open-Meteo waves`)
