import { createTidePredictor, type TimelinePoint } from '@neaps/tide-predictor';
import type {
  DayOffset,
  StationTidePayload,
  TableEvent,
  TideExtreme,
  TideForecast,
  TidePoint,
  TideStage,
  WaveApiResponse,
} from '../types/tide';
import { interpolateWave } from './tideMath';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MINUTES_PER_DAY = 1440;
const CURVE_STEP_MINUTES = 10;
const STAGE_EXTREME_WINDOW_MS = 15 * MS_PER_MINUTE;
const SLOPE_PROBE_MS = 5 * MS_PER_MINUTE;
const TABLE_LOOKAHEAD_MS = 14 * MS_PER_HOUR;
const EVENT_LOOKBACK_MS = 24 * MS_PER_HOUR;
const EVENT_LOOKAHEAD_MS = 48 * MS_PER_HOUR;

interface LocalClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateKey: string;
  minuteOfDay: number;
  timeLabel: string;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
const displayDateFormatterCache = new Map<string, Intl.DateTimeFormat>();
const tzNameFormatterCache = new Map<string, Intl.DateTimeFormat>();

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    partsFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function getDisplayDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = displayDateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone,
    });
    displayDateFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function getTzNameFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = tzNameFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    });
    tzNameFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function getLocalClock(ms: number, timeZone: string): LocalClock {
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;

  for (const part of getPartsFormatter(timeZone).formatToParts(new Date(ms))) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
  }

  const minuteOfDay = hour * 60 + minute;
  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
    minuteOfDay,
    timeLabel: `${pad2(hour)}:${pad2(minute)}`,
  };
}

function formatGmtFallback(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0 ? `GMT${sign}${hours}` : `GMT${sign}${hours}:${pad2(mins)}`;
}

function getTimezoneAbbreviation(ms: number, timeZone: string, offsetMinutes: number): string {
  const tzPart = getTzNameFormatter(timeZone)
    .formatToParts(new Date(ms))
    .find((part) => part.type === 'timeZoneName');
  return tzPart?.value || formatGmtFallback(offsetMinutes);
}

/**
 * Returns the IANA timezone offset in minutes relative to UTC at the given epoch timestamp.
 */
export function zoneOffsetMinutes(ms: number, timeZone: string): number {
  const clock = getLocalClock(ms, timeZone);
  const localAsUtc = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);
  const msTruncatedToMinute = Math.floor(ms / MS_PER_MINUTE) * MS_PER_MINUTE;
  return Math.round((localAsUtc - msTruncatedToMinute) / MS_PER_MINUTE);
}

function localMidnightToUtcMs(year: number, month: number, day: number, timeZone: string): number {
  const naive = Date.UTC(year, month - 1, day);
  const target = new Date(naive);
  const targetDateKey = `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(target.getUTCDate())}`;
  const firstGuess = naive - zoneOffsetMinutes(naive, timeZone) * MS_PER_MINUTE;
  const candidate = naive - zoneOffsetMinutes(firstGuess, timeZone) * MS_PER_MINUTE;
  return getLocalClock(candidate, timeZone).dateKey < targetDateKey ? firstGuess : candidate;
}

/**
 * Returns the UTC `[startMs, endMs]` bounds of the local calendar day containing `ms` in `timeZone`.
 */
export function getDayBounds(ms: number, timeZone: string): [number, number] {
  const clock = getLocalClock(ms, timeZone);
  const startMs = localMidnightToUtcMs(clock.year, clock.month, clock.day, timeZone);
  const endMs = localMidnightToUtcMs(clock.year, clock.month, clock.day + 1, timeZone);
  return [startMs, endMs];
}

function interpolateTimeline(timeline: TimelinePoint[], targetMs: number): number | null {
  if (timeline.length === 0) {
    return null;
  }

  let low = 0;
  let high = timeline.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    const midPoint = timeline[mid];
    if (midPoint && midPoint.time.getTime() < targetMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  const upper = timeline[low];
  if (!upper) {
    return null;
  }
  const upperMs = upper.time.getTime();
  if (low === 0 || upperMs === targetMs) {
    return upper.level;
  }

  const lower = timeline[low - 1];
  if (!lower) {
    return upper.level;
  }
  const lowerMs = lower.time.getTime();
  if (targetMs >= upperMs || upperMs === lowerMs) {
    return upper.level;
  }

  const ratio = (targetMs - lowerMs) / (upperMs - lowerMs);
  return lower.level + (upper.level - lower.level) * ratio;
}

function interpolateNavyTable(
  table: TableEvent[],
  targetMs: number,
  beforeFirstFallback: ((ms: number) => number) | null,
): number {
  let low = 0;
  let high = table.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const midEvent = table[mid];
    if (midEvent && midEvent.t < targetMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  if (low === 0) {
    const first = table[0];
    if (!first) {
      return 0;
    }
    if (targetMs < first.t && beforeFirstFallback) {
      return beforeFirstFallback(targetMs);
    }
    return first.h;
  }

  if (low >= table.length) {
    return table[table.length - 1]?.h ?? 0;
  }

  const prev = table[low - 1];
  const next = table[low];
  if (!prev || !next || next.t === prev.t) {
    return prev?.h ?? next?.h ?? 0;
  }

  const phase = (Math.PI * (targetMs - prev.t)) / (next.t - prev.t);
  return prev.h + ((next.h - prev.h) * (1 - Math.cos(phase))) / 2;
}

function createWaveLookup(waveData: WaveApiResponse | null): (ms: number) => number | null {
  if (!waveData) {
    return () => null;
  }

  const { time, wave_height } = waveData.hourly;
  const length = Math.min(time.length, wave_height.length);
  const firstTime = time[0];
  if (length === 0 || !firstTime) {
    return () => null;
  }

  const iso = firstTime.length === 16 ? `${firstTime}:00Z` : firstTime.endsWith('Z') ? firstTime : `${firstTime}Z`;
  const firstLocalAsUtc = Date.parse(iso);
  if (!Number.isFinite(firstLocalAsUtc)) {
    return () => null;
  }

  const firstUtcMs = firstLocalAsUtc - waveData.utc_offset_seconds * 1000;
  const heights = wave_height.slice(0, length);

  return (ms: number) => {
    const index = (ms - firstUtcMs) / MS_PER_HOUR;
    if (index < -1 || index > length) {
      return null;
    }
    return interpolateWave(heights, index);
  };
}

function findClosestExtremeInWindow(events: TableEvent[], nowMs: number): TableEvent | null {
  let closest: TableEvent | null = null;
  let closestDistance = Infinity;
  for (const event of events) {
    const distance = Math.abs(event.t - nowMs);
    if (distance <= STAGE_EXTREME_WINDOW_MS && distance < closestDistance) {
      closest = event;
      closestDistance = distance;
    }
  }
  return closest;
}

function classifyStage(
  levelAt: (ms: number) => number,
  nowMs: number,
  closestExtreme: TableEvent | null,
): TideStage {
  if (closestExtreme) {
    return closestExtreme.high ? 'High' : 'Low';
  }
  return levelAt(nowMs + SLOPE_PROBE_MS) >= levelAt(nowMs - SLOPE_PROBE_MS) ? 'Rising' : 'Falling';
}

function formatCurveClockLabel(minuteOfDay: number): string {
  if (minuteOfDay === MINUTES_PER_DAY) {
    return '24:00';
  }
  return `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}`;
}

/**
 * Builds a chart-datum TideForecast using an official Marinha do Brasil table when covered,
 * otherwise falling back to `@neaps/tide-predictor` harmonic constituents with optional wave overlay.
 */
export function buildStationTideForecast(
  payload: StationTidePayload,
  waveData: WaveApiResponse | null,
  nowMs: number = Date.now(),
  dayOffset: DayOffset = 0,
): TideForecast | null {
  const { station, table } = payload;
  const [todayStartMs, todayEndMs] = getDayBounds(nowMs, station.tz);
  const [dayStartMs, dayEndMs] =
    dayOffset === 0 ? [todayStartMs, todayEndMs] : getDayBounds(todayEndMs + 12 * MS_PER_HOUR, station.tz);
  const dayDurationMs = dayEndMs - dayStartMs;
  if (dayDurationMs <= 0) {
    return null;
  }

  const fromMs = dayStartMs - EVENT_LOOKBACK_MS;
  const toMs = dayEndMs + EVENT_LOOKAHEAD_MS;
  const firstTableEvent = table?.[0];
  const lastTableEvent = table && table.length > 0 ? table[table.length - 1] : undefined;

  const hasFullTable =
    table !== null &&
    table.length >= 2 &&
    firstTableEvent !== undefined &&
    lastTableEvent !== undefined &&
    firstTableEvent.t <= dayStartMs &&
    lastTableEvent.t >= dayEndMs + TABLE_LOOKAHEAD_MS;

  // Marinha do Brasil annual tables begin at the first extreme on Jan 1 (after 00:00).
  // Use the official table for that partial opening day and evaluate harmonics only before table[0].
  const hasOpeningDayTable =
    !hasFullTable &&
    station.c.length > 0 &&
    table !== null &&
    table.length >= 2 &&
    firstTableEvent !== undefined &&
    lastTableEvent !== undefined &&
    firstTableEvent.t < dayEndMs &&
    lastTableEvent.t >= dayEndMs + TABLE_LOOKAHEAD_MS;

  const useTable = hasFullTable || hasOpeningDayTable;
  if (!useTable && station.c.length === 0) {
    return null;
  }

  let events: TableEvent[];
  let levelAt: (ms: number) => number;

  if (useTable && table) {
    const beforeFirstFallback = hasOpeningDayTable
      ? (() => {
          const fallbackPredictor = createTidePredictor(
            station.c.map(([name, amplitude, phase]) => ({ name, amplitude, phase })),
            { offset: station.z0 },
          );
          return (ms: number) =>
            fallbackPredictor.getWaterLevelAtTime({ time: new Date(ms), offsets: station.off }).level;
        })()
      : null;

    events = table.filter((event) => event.t >= fromMs && event.t <= toMs);
    levelAt = (ms: number) => interpolateNavyTable(table, ms, beforeFirstFallback);
  } else {
    const predictor = createTidePredictor(
      station.c.map(([name, amplitude, phase]) => ({ name, amplitude, phase })),
      { offset: station.z0 },
    );

    const rawExtremes = predictor.getExtremesPrediction({
      start: new Date(fromMs),
      end: new Date(toMs),
      offsets: station.off,
    });
    events = rawExtremes
      .map((extreme) => ({
        t: Math.round(extreme.time.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE,
        h: extreme.level,
        high: extreme.high,
      }))
      .sort((a, b) => a.t - b.t);

    const timelineStartMs = dayStartMs - 10 * MS_PER_MINUTE;
    const timelineEndMs = dayEndMs + 10 * MS_PER_MINUTE;
    const timeline = predictor.getTimelinePrediction({
      start: new Date(timelineStartMs),
      end: new Date(timelineEndMs),
      timeFidelity: 300,
      offsets: station.off,
    });

    levelAt = (ms: number) => {
      if (ms >= timelineStartMs && ms <= timelineEndMs) {
        const interpolated = interpolateTimeline(timeline, ms);
        if (interpolated !== null) {
          return interpolated;
        }
      }
      return predictor.getWaterLevelAtTime({ time: new Date(ms), offsets: station.off }).level;
    };
  }

  const waveAt = createWaveLookup(waveData);

  const curvePoints: TidePoint[] = [];
  let minHeightMeters = Infinity;
  let maxHeightMeters = -Infinity;
  let minWave = Infinity;
  let maxWave = -Infinity;

  for (let minuteOfDay = 0; minuteOfDay <= MINUTES_PER_DAY; minuteOfDay += CURVE_STEP_MINUTES) {
    const t = dayStartMs + (minuteOfDay / MINUTES_PER_DAY) * dayDurationMs;
    const heightMeters = levelAt(t);
    const waveMeters = waveAt(t);
    curvePoints.push({
      minuteOfDay,
      timeLabel: formatCurveClockLabel(minuteOfDay),
      heightMeters,
      waveMeters,
    });

    if (heightMeters < minHeightMeters) minHeightMeters = heightMeters;
    if (heightMeters > maxHeightMeters) maxHeightMeters = heightMeters;
    if (waveMeters !== null) {
      if (waveMeters < minWave) minWave = waveMeters;
      if (waveMeters > maxWave) maxWave = waveMeters;
    }
  }

  if (curvePoints.length === 0) {
    return null;
  }

  const minWaveMeters = Number.isFinite(minWave) ? minWave : null;
  const maxWaveMeters = Number.isFinite(maxWave) ? maxWave : null;

  const toTideExtreme = (event: TableEvent): TideExtreme => {
    const isTomorrow = dayOffset === 0 && event.t >= todayEndMs;
    const eventClock = getLocalClock(event.t, station.tz);
    const minuteOfDay = isTomorrow
      ? eventClock.minuteOfDay
      : Math.round(((event.t - dayStartMs) / dayDurationMs) * MINUTES_PER_DAY);
    return {
      type: event.high ? 'High' : 'Low',
      minuteOfDay,
      timeLabel: eventClock.timeLabel,
      heightMeters: event.h,
      waveMeters: waveAt(event.t),
      isPast: dayOffset === 0 && !isTomorrow && event.t < nowMs,
      isTomorrow,
      minutesFromNow: Math.round((event.t - nowMs) / MS_PER_MINUTE),
    };
  };

  const extremes = events
    .filter((event) => event.t >= dayStartMs && event.t < dayEndMs)
    .map(toTideExtreme);

  const closestExtreme = findClosestExtremeInWindow(events, nowMs);
  let nextTurn: TideExtreme | null;
  if (dayOffset === 0) {
    const nextAfterMs = closestExtreme ? Math.max(nowMs, closestExtreme.t) : nowMs;
    const nextEvent = events.find((event) => event.t > nextAfterMs) ?? null;
    nextTurn = nextEvent ? toTideExtreme(nextEvent) : null;
  } else {
    nextTurn = extremes[0] ?? null;
  }

  const stage = classifyStage(levelAt, nowMs, closestExtreme);
  const currentHeightMeters = levelAt(nowMs);
  const rawWaveAtNow = waveAt(nowMs);
  const currentWaveMeters =
    dayOffset === 0 ? rawWaveAtNow : (rawWaveAtNow ?? curvePoints[0]?.waveMeters ?? null);

  const refMs = dayOffset === 0 ? nowMs : dayStartMs + 12 * MS_PER_HOUR;
  const offsetMinutes = zoneOffsetMinutes(refMs, station.tz);
  const utcOffsetSeconds = offsetMinutes * 60;
  const timezoneAbbreviation = getTimezoneAbbreviation(refMs, station.tz, offsetMinutes);
  const targetClock = getLocalClock(dayStartMs + 12 * MS_PER_HOUR, station.tz);
  const displayDateLabel = getDisplayDateFormatter(station.tz).format(new Date(dayStartMs + 12 * MS_PER_HOUR));
  const nowClock = getLocalClock(nowMs, station.tz);
  const nowMinuteOfDay =
    dayOffset === 0
      ? Math.max(
          0,
          Math.min(
            MINUTES_PER_DAY,
            Math.round(((nowMs - dayStartMs) / dayDurationMs) * MINUTES_PER_DAY),
          ),
        )
      : nowClock.minuteOfDay;

  return {
    dayOffset,
    dateKey: targetClock.dateKey,
    displayDateLabel,
    timezoneAbbreviation,
    nowMinuteOfDay,
    nowTimeLabel: nowClock.timeLabel,
    currentHeightMeters,
    currentWaveMeters,
    stage,
    nextTurn,
    extremes,
    curvePoints,
    minHeightMeters,
    maxHeightMeters,
    minWaveMeters,
    maxWaveMeters,
    utcOffsetSeconds,
    stationName: payload.stationName,
    stationDistanceKm: payload.distanceKm,
    stationSource: station.src,
  };
}
