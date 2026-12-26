import type {
  ExtremeType,
  MarineApiResponse,
  TideExtreme,
  TideForecast,
  TidePoint,
  TideStage,
  Unit,
} from '../types/tide';

const METERS_TO_FEET = 3.28084;
const UNICODE_MINUS = '\u2212';
const MINUTES_PER_DAY = 1440;
const CURVE_STEP_MINUTES = 10;
const SCAN_STEP_MINUTES = 5;
const STAGE_EXTREME_WINDOW_MINUTES = 15;
const SLOPE_PROBE_MINUTES = 5;
const MIN_PROMINENCE_METERS = 0.02;

interface RawSample {
  minute: number;
  height: number;
}

interface RawExtreme {
  type: ExtremeType;
  rawMinute: number;
  heightMeters: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatClockMinute(minute: number): string {
  const rounded = Math.round(minute);
  if (rounded === MINUTES_PER_DAY) {
    return '24:00';
  }
  const normalized = ((rounded % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${pad2(Math.floor(normalized / 60))}:${pad2(normalized % 60)}`;
}

function getValidValue(values: (number | null)[], index: number): number | null {
  if (index < 0 || index >= values.length) {
    return null;
  }
  const value = values[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function getCityLocalNow(
  utcOffsetSeconds: number,
  nowMs: number = Date.now(),
): { dateKey: string; minuteOfDay: number; timeLabel: string } {
  const shifted = new Date(nowMs + utcOffsetSeconds * 1000);
  const year = shifted.getUTCFullYear();
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  const minuteOfDay = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();

  return {
    dateKey: `${year}-${month}-${day}`,
    minuteOfDay,
    timeLabel: formatClockMinute(minuteOfDay),
  };
}

export function interpolateSpline(values: (number | null)[], index: number): number | null {
  if (!Number.isFinite(index) || values.length === 0 || index < 0 || index > values.length - 1) {
    return null;
  }

  const i1 = Math.floor(index);
  const t = index - i1;

  if (t === 0) {
    return getValidValue(values, i1);
  }

  const p1 = getValidValue(values, i1);
  const p2 = getValidValue(values, i1 + 1);
  if (p1 === null || p2 === null) {
    return null;
  }

  const p0 = getValidValue(values, i1 - 1);
  const p3 = getValidValue(values, i1 + 2);
  if (p0 === null || p3 === null) {
    return p1 + (p2 - p1) * t;
  }

  const t2 = t * t;
  const t3 = t2 * t;
  const result =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

  return Number.isFinite(result) ? result : null;
}

export function interpolateWave(values: (number | null)[], index: number): number | null {
  if (!Number.isFinite(index) || values.length === 0) {
    return null;
  }

  const i1 = Math.floor(index);
  const t = index - i1;

  if (t === 0) {
    const exact = getValidValue(values, i1);
    if (exact !== null) {
      return exact;
    }
  }

  const v1 = getValidValue(values, i1);
  const v2 = getValidValue(values, i1 + 1);
  if (v1 !== null && v2 !== null) {
    return v1 + (v2 - v1) * t;
  }

  let bestValue: number | null = null;
  let bestDistance = Infinity;
  for (const candidate of [i1 - 1, i1, i1 + 1, i1 + 2]) {
    const value = getValidValue(values, candidate);
    const distance = Math.abs(candidate - index);
    if (value !== null && distance <= 1 && distance < bestDistance) {
      bestValue = value;
      bestDistance = distance;
    }
  }

  return bestValue;
}

export function formatHeight(meters: number, unit: Unit): string {
  const value = unit === 'ft' ? meters * METERS_TO_FEET : meters;
  const decimals = unit === 'ft' ? 1 : 2;
  const rounded = Number(value.toFixed(decimals));
  const absFormatted = Math.abs(rounded).toFixed(decimals);
  if (rounded === 0) {
    return `${absFormatted} ${unit}`;
  }
  const sign = rounded > 0 ? '+' : UNICODE_MINUS;
  return `${sign}${absFormatted} ${unit}`;
}

export function formatWave(meters: number, unit: Unit): string {
  const value = unit === 'ft' ? meters * METERS_TO_FEET : meters;
  const absFormatted = Math.abs(Number(value.toFixed(1))).toFixed(1);
  return `~ ${absFormatted} ${unit} waves`;
}

export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours === 0) {
    return `${mins}m`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${mins}m`;
}

function findTodayStartIndex(times: string[], dateKey: string): number | null {
  const midnightIndex = times.indexOf(`${dateKey}T00:00`);
  if (midnightIndex !== -1) {
    return midnightIndex;
  }

  const prefix = `${dateKey}T`;
  const firstTodayIndex = times.findIndex((entry) => entry.startsWith(prefix));
  if (firstTodayIndex === -1) {
    return null;
  }

  const entry = times[firstTodayIndex];
  const hourPart = entry?.slice(prefix.length, prefix.length + 2) ?? '0';
  const hour = Number.parseInt(hourPart, 10);
  return Number.isFinite(hour) ? firstTodayIndex - hour : firstTodayIndex;
}

function computeProminence(
  run: RawSample[],
  startIdx: number,
  endIdx: number,
  type: ExtremeType,
): number {
  const peak = run[startIdx];
  if (!peak) {
    return 0;
  }
  const peakHeight = peak.height;

  let leftExtreme = peakHeight;
  for (let i = startIdx - 1; i >= 0; i--) {
    const sample = run[i];
    if (!sample) continue;
    if (type === 'High') {
      if (sample.height > peakHeight) break;
      if (sample.height < leftExtreme) leftExtreme = sample.height;
    } else {
      if (sample.height < peakHeight) break;
      if (sample.height > leftExtreme) leftExtreme = sample.height;
    }
  }

  let rightExtreme = peakHeight;
  for (let i = endIdx + 1; i < run.length; i++) {
    const sample = run[i];
    if (!sample) continue;
    if (type === 'High') {
      if (sample.height > peakHeight) break;
      if (sample.height < rightExtreme) rightExtreme = sample.height;
    } else {
      if (sample.height < peakHeight) break;
      if (sample.height > rightExtreme) rightExtreme = sample.height;
    }
  }

  if (type === 'High') {
    return peakHeight - Math.max(leftExtreme, rightExtreme);
  }
  return Math.min(leftExtreme, rightExtreme) - peakHeight;
}

function detectExtrema(heights: (number | null)[], todayStartIndex: number): RawExtreme[] {
  const minMinute = -todayStartIndex * 60;
  const maxMinute = (heights.length - 1 - todayStartIndex) * 60;

  const runs: RawSample[][] = [];
  let currentRun: RawSample[] = [];

  for (let minute = minMinute; minute <= maxMinute; minute += SCAN_STEP_MINUTES) {
    const height = interpolateSpline(heights, todayStartIndex + minute / 60);
    if (height === null) {
      if (currentRun.length > 0) {
        runs.push(currentRun);
        currentRun = [];
      }
      continue;
    }
    currentRun.push({ minute, height });
  }
  if (currentRun.length > 0) {
    runs.push(currentRun);
  }

  const candidates: RawExtreme[] = [];

  for (const run of runs) {
    let i = 1;
    while (i < run.length - 1) {
      const curr = run[i];
      if (!curr) {
        i += 1;
        continue;
      }

      let end = i;
      while (end + 1 < run.length && run[end + 1]?.height === curr.height) {
        end += 1;
      }

      const prev = run[i - 1];
      const next = run[end + 1];
      if (!prev || !next) {
        i = end + 1;
        continue;
      }

      let type: ExtremeType | null = null;
      if (prev.height < curr.height && next.height < curr.height) {
        type = 'High';
      } else if (prev.height > curr.height && next.height > curr.height) {
        type = 'Low';
      }

      if (type !== null && computeProminence(run, i, end, type) >= MIN_PROMINENCE_METERS) {
        let refinedMinute: number;
        if (i === end) {
          const y0 = prev.height;
          const y1 = curr.height;
          const y2 = next.height;
          const denom = y0 - 2 * y1 + y2;
          if (denom !== 0) {
            const rawOffset = (0.5 * (y0 - y2)) / denom;
            const clampedOffset = Math.max(-1, Math.min(1, rawOffset));
            refinedMinute = Math.round(curr.minute + clampedOffset * SCAN_STEP_MINUTES);
          } else {
            refinedMinute = curr.minute;
          }
        } else {
          const endSample = run[end] ?? curr;
          refinedMinute = Math.round((curr.minute + endSample.minute) / 2);
        }

        const refinedHeight =
          interpolateSpline(heights, todayStartIndex + refinedMinute / 60) ?? curr.height;
        candidates.push({
          type,
          rawMinute: refinedMinute,
          heightMeters: refinedHeight,
        });
      }

      i = end + 1;
    }
  }

  const alternating: RawExtreme[] = [];
  for (const candidate of candidates) {
    const previous = alternating[alternating.length - 1];
    if (!previous || previous.type !== candidate.type) {
      alternating.push(candidate);
      continue;
    }

    const isMoreExtreme =
      candidate.type === 'High'
        ? candidate.heightMeters > previous.heightMeters
        : candidate.heightMeters < previous.heightMeters;
    if (isMoreExtreme) {
      alternating[alternating.length - 1] = candidate;
    }
  }

  return alternating;
}

function toTideExtreme(
  raw: RawExtreme,
  waves: (number | null)[],
  todayStartIndex: number,
  nowMinuteOfDay: number,
): TideExtreme {
  const isTomorrow = raw.rawMinute >= MINUTES_PER_DAY;
  const minuteOfDay = isTomorrow ? raw.rawMinute - MINUTES_PER_DAY : raw.rawMinute;
  const minutesFromNow = raw.rawMinute - nowMinuteOfDay;
  return {
    type: raw.type,
    minuteOfDay,
    timeLabel: formatClockMinute(minuteOfDay),
    heightMeters: raw.heightMeters,
    waveMeters: interpolateWave(waves, todayStartIndex + raw.rawMinute / 60),
    isPast: !isTomorrow && raw.rawMinute < nowMinuteOfDay,
    isTomorrow,
    minutesFromNow,
  };
}

function findClosestExtremeInWindow(
  extrema: RawExtreme[],
  nowMinuteOfDay: number,
): RawExtreme | null {
  let closestExtreme: RawExtreme | null = null;
  let closestDistance = Infinity;
  for (const extreme of extrema) {
    const distance = Math.abs(extreme.rawMinute - nowMinuteOfDay);
    if (distance <= STAGE_EXTREME_WINDOW_MINUTES && distance < closestDistance) {
      closestExtreme = extreme;
      closestDistance = distance;
    }
  }
  return closestExtreme;
}

function classifyStage(
  heights: (number | null)[],
  nowIndex: number,
  currentHeightMeters: number,
  closestExtreme: RawExtreme | null,
): TideStage {
  if (closestExtreme) {
    return closestExtreme.type;
  }

  const deltaHours = SLOPE_PROBE_MINUTES / 60;
  const nextHeight = interpolateSpline(heights, nowIndex + deltaHours);
  const prevHeight = interpolateSpline(heights, nowIndex - deltaHours);

  if (nextHeight !== null && prevHeight !== null) {
    return nextHeight >= prevHeight ? 'Rising' : 'Falling';
  }
  if (nextHeight !== null) {
    return nextHeight >= currentHeightMeters ? 'Rising' : 'Falling';
  }
  if (prevHeight !== null) {
    return currentHeightMeters >= prevHeight ? 'Rising' : 'Falling';
  }
  return 'Rising';
}

export function buildTideForecast(
  response: MarineApiResponse,
  nowMs: number = Date.now(),
): TideForecast | null {
  const { time, sea_level_height_msl, wave_height } = response.hourly;
  const length = Math.min(time.length, sea_level_height_msl.length);
  if (length === 0) {
    return null;
  }

  const heights = sea_level_height_msl.slice(0, length);
  if (!heights.some((value) => typeof value === 'number' && Number.isFinite(value))) {
    return null;
  }

  const localNow = getCityLocalNow(response.utc_offset_seconds, nowMs);
  const todayStartIndex = findTodayStartIndex(time.slice(0, length), localNow.dateKey);
  if (todayStartIndex === null) {
    return null;
  }

  const curvePoints: TidePoint[] = [];
  for (let minuteOfDay = 0; minuteOfDay <= MINUTES_PER_DAY; minuteOfDay += CURVE_STEP_MINUTES) {
    const index = todayStartIndex + minuteOfDay / 60;
    const heightMeters = interpolateSpline(heights, index);
    if (heightMeters === null) {
      continue;
    }
    curvePoints.push({
      minuteOfDay,
      timeLabel: formatClockMinute(minuteOfDay),
      heightMeters,
      waveMeters: interpolateWave(wave_height, index),
    });
  }

  if (curvePoints.length === 0) {
    return null;
  }

  let minHeightMeters = Infinity;
  let maxHeightMeters = -Infinity;
  for (const point of curvePoints) {
    if (point.heightMeters < minHeightMeters) minHeightMeters = point.heightMeters;
    if (point.heightMeters > maxHeightMeters) maxHeightMeters = point.heightMeters;
  }

  const nowIndex = todayStartIndex + localNow.minuteOfDay / 60;
  let currentHeightMeters = interpolateSpline(heights, nowIndex);
  if (currentHeightMeters === null) {
    let closestPoint = curvePoints[0];
    let bestDistance = Infinity;
    for (const point of curvePoints) {
      const distance = Math.abs(point.minuteOfDay - localNow.minuteOfDay);
      if (distance < bestDistance) {
        closestPoint = point;
        bestDistance = distance;
      }
    }
    if (!closestPoint) {
      return null;
    }
    currentHeightMeters = closestPoint.heightMeters;
  }

  const rawExtrema = detectExtrema(heights, todayStartIndex);
  const todayExtremes = rawExtrema
    .filter((extreme) => extreme.rawMinute >= 0 && extreme.rawMinute < MINUTES_PER_DAY)
    .map((extreme) => toTideExtreme(extreme, wave_height, todayStartIndex, localNow.minuteOfDay));

  const closestExtreme = findClosestExtremeInWindow(rawExtrema, localNow.minuteOfDay);
  const nextAfterMinute = closestExtreme
    ? Math.max(localNow.minuteOfDay, closestExtreme.rawMinute)
    : localNow.minuteOfDay;
  const nextRaw = rawExtrema.find((extreme) => extreme.rawMinute > nextAfterMinute) ?? null;
  const nextTurn = nextRaw
    ? toTideExtreme(nextRaw, wave_height, todayStartIndex, localNow.minuteOfDay)
    : null;

  const stage = classifyStage(heights, nowIndex, currentHeightMeters, closestExtreme);

  return {
    dateKey: localNow.dateKey,
    timezoneAbbreviation: response.timezone_abbreviation,
    nowMinuteOfDay: localNow.minuteOfDay,
    nowTimeLabel: localNow.timeLabel,
    currentHeightMeters,
    currentWaveMeters: interpolateWave(wave_height, nowIndex),
    stage,
    nextTurn,
    todayExtremes,
    curvePoints,
    minHeightMeters,
    maxHeightMeters,
  };
}
