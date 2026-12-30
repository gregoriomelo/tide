import { useId, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { formatHeight } from '../lib/tideMath';
import type {
  CelestialTimes,
  ExtremeType,
  TideExtreme,
  TideForecast,
  TidePoint,
  Unit,
} from '../types/tide';
import { CelestialGlyph, type CelestialSymbolKind } from './CelestialIcons';

export interface TideCurveProps {
  forecast: TideForecast;
  unit: Unit;
  previewPoint: TidePoint | null;
  onPreviewChange: (point: TidePoint | null) => void;
  celestial?: CelestialTimes | null;
}

export const SVG_WIDTH = 560;
const SVG_HEIGHT = 308;
export const PLOT_LEFT = 16;
export const PLOT_RIGHT = 544;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;
const PLOT_TOP = 76;
const PLOT_BOTTOM = 178;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const BASELINE_Y = 236;
const CELESTIAL_ICON_Y = 259;
const CELESTIAL_ICON_SCALE = 1.65;
const CELESTIAL_MIN_GAP = 34;
const CELESTIAL_MIN_X = PLOT_LEFT + 14;
const CELESTIAL_MAX_X = PLOT_RIGHT - 14;
const AXIS_Y = 294;
const HAIRLINE_TOP_Y = 26;
export const MINUTES_PER_DAY = 1440;
export const MAX_SEGMENT_GAP_MINUTES = 20;
const MIN_HEIGHT_SPAN_METERS = 0.2;
const LABEL_HALF_WIDTH = 46;
const LABEL_MIN_X = LABEL_HALF_WIDTH;
const LABEL_MAX_X = SVG_WIDTH - LABEL_HALF_WIDTH;
const LABEL_MIN_GAP = 94;
const NOW_LABEL_MIN_X = 28;
const NOW_LABEL_MAX_X = SVG_WIDTH - 28;

const AXIS_TICKS = [
  { minute: 0, label: '00:00', anchor: 'start' as const },
  { minute: 360, label: '06:00', anchor: 'middle' as const },
  { minute: 720, label: '12:00', anchor: 'middle' as const },
  { minute: 1080, label: '18:00', anchor: 'middle' as const },
  { minute: 1440, label: '24:00', anchor: 'end' as const },
];

interface CanvasPoint {
  x: number;
  y: number;
}

interface PositionedExtremeLabel {
  key: string;
  x: number;
  y: number;
  labelX: number;
  heightText: string;
  timeLabel: string;
  type: ExtremeType;
}

interface PositionedCelestialMarker {
  kind: CelestialSymbolKind;
  label: string;
  timeLabel: string;
  tickX: number;
  iconX: number;
}

function positionCelestialMarkers(celestial: CelestialTimes | null | undefined): PositionedCelestialMarker[] {
  if (!celestial) {
    return [];
  }

  const raw: PositionedCelestialMarker[] = [];
  if (celestial.sunriseMinute !== null && celestial.sunriseLabel !== null) {
    const tickX = xForMinute(celestial.sunriseMinute);
    raw.push({
      kind: 'sunrise',
      label: 'Sunrise',
      timeLabel: celestial.sunriseLabel,
      tickX,
      iconX: clamp(tickX, CELESTIAL_MIN_X, CELESTIAL_MAX_X),
    });
  }
  if (celestial.sunsetMinute !== null && celestial.sunsetLabel !== null) {
    const tickX = xForMinute(celestial.sunsetMinute);
    raw.push({
      kind: 'sunset',
      label: 'Sunset',
      timeLabel: celestial.sunsetLabel,
      tickX,
      iconX: clamp(tickX, CELESTIAL_MIN_X, CELESTIAL_MAX_X),
    });
  }
  if (celestial.moonriseMinute !== null && celestial.moonriseLabel !== null) {
    const tickX = xForMinute(celestial.moonriseMinute);
    raw.push({
      kind: 'moonrise',
      label: 'Moonrise',
      timeLabel: celestial.moonriseLabel,
      tickX,
      iconX: clamp(tickX, CELESTIAL_MIN_X, CELESTIAL_MAX_X),
    });
  }

  raw.sort((a, b) => a.tickX - b.tickX);

  for (let i = 1; i < raw.length; i++) {
    const prev = raw[i - 1];
    const curr = raw[i];
    if (prev && curr && curr.iconX - prev.iconX < CELESTIAL_MIN_GAP) {
      curr.iconX = prev.iconX + CELESTIAL_MIN_GAP;
    }
  }
  for (let i = raw.length - 1; i >= 0; i--) {
    const curr = raw[i];
    if (!curr) continue;
    if (i === raw.length - 1) {
      curr.iconX = Math.min(curr.iconX, CELESTIAL_MAX_X);
    } else {
      const next = raw[i + 1];
      if (next && next.iconX - curr.iconX < CELESTIAL_MIN_GAP) {
        curr.iconX = next.iconX - CELESTIAL_MIN_GAP;
      }
    }
    curr.iconX = clamp(curr.iconX, CELESTIAL_MIN_X, CELESTIAL_MAX_X);
  }

  return raw;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function xForMinute(minuteOfDay: number): number {
  return PLOT_LEFT + (clamp(minuteOfDay, 0, MINUTES_PER_DAY) / MINUTES_PER_DAY) * PLOT_WIDTH;
}

export function formatCoord(value: number): string {
  return value.toFixed(2);
}

function computeVerticalScale(
  forecast: TideForecast,
): { yForHeight: (meters: number) => number } {
  let minHeight = forecast.minHeightMeters;
  let maxHeight = forecast.maxHeightMeters;

  for (const point of forecast.curvePoints) {
    if (point.heightMeters < minHeight) minHeight = point.heightMeters;
    if (point.heightMeters > maxHeight) maxHeight = point.heightMeters;
  }
  for (const extreme of forecast.extremes) {
    if (extreme.heightMeters < minHeight) minHeight = extreme.heightMeters;
    if (extreme.heightMeters > maxHeight) maxHeight = extreme.heightMeters;
  }
  if (forecast.dayOffset === 0) {
    if (forecast.currentHeightMeters < minHeight) minHeight = forecast.currentHeightMeters;
    if (forecast.currentHeightMeters > maxHeight) maxHeight = forecast.currentHeightMeters;
  }

  const rawSpan = maxHeight - minHeight;
  const effectiveSpan = Math.max(rawSpan, MIN_HEIGHT_SPAN_METERS);
  const center = (minHeight + maxHeight) / 2;
  const domainMin = center - effectiveSpan / 2;

  return {
    yForHeight: (meters: number) => {
      const ratio = (meters - domainMin) / effectiveSpan;
      return PLOT_BOTTOM - ratio * PLOT_HEIGHT;
    },
  };
}

function splitSegments(points: TidePoint[]): TidePoint[][] {
  const segments: TidePoint[][] = [];
  let current: TidePoint[] = [];

  for (const point of points) {
    const previous = current[current.length - 1];
    if (previous && point.minuteOfDay - previous.minuteOfDay > MAX_SEGMENT_GAP_MINUTES) {
      if (current.length > 0) {
        segments.push(current);
      }
      current = [point];
      continue;
    }
    current.push(point);
  }

  if (current.length > 0) {
    segments.push(current);
  }

  return segments;
}

function buildSmoothLinePath(points: CanvasPoint[]): string {
  const first = points[0];
  if (!first || points.length < 2) {
    return '';
  }

  if (points.length === 2) {
    const second = points[1];
    if (!second) return '';
    return `M ${formatCoord(first.x)} ${formatCoord(first.y)} L ${formatCoord(second.x)} ${formatCoord(second.y)}`;
  }

  const parts: string[] = [`M ${formatCoord(first.x)} ${formatCoord(first.y)}`];
  const minY = PLOT_TOP - 2;
  const maxY = PLOT_BOTTOM + 2;

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (!p1 || !p2) continue;

    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;

    const cp1x = clamp(p1.x + (p2.x - p0.x) / 6, p1.x, p2.x);
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, minY, maxY);
    const cp2x = clamp(p2.x - (p3.x - p1.x) / 6, p1.x, p2.x);
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, minY, maxY);

    parts.push(
      `C ${formatCoord(cp1x)} ${formatCoord(cp1y)}, ${formatCoord(cp2x)} ${formatCoord(cp2y)}, ${formatCoord(p2.x)} ${formatCoord(p2.y)}`,
    );
  }

  return parts.join(' ');
}

function buildAreaPath(linePath: string, points: CanvasPoint[]): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!linePath || !first || !last) {
    return '';
  }
  return `${linePath} L ${formatCoord(last.x)} ${formatCoord(BASELINE_Y)} L ${formatCoord(first.x)} ${formatCoord(BASELINE_Y)} Z`;
}

function separateSameTypeLabels(labels: PositionedExtremeLabel[]): PositionedExtremeLabel[] {
  if (labels.length <= 1) {
    return labels;
  }

  const sorted = [...labels].sort((a, b) => a.labelX - b.labelX);

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    const gap = curr.labelX - prev.labelX;
    if (gap < LABEL_MIN_GAP) {
      const shift = (LABEL_MIN_GAP - gap) / 2;
      prev.labelX = clamp(prev.labelX - shift, LABEL_MIN_X, LABEL_MAX_X);
      curr.labelX = clamp(curr.labelX + shift, LABEL_MIN_X, LABEL_MAX_X);
    }
  }

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    if (curr.labelX - prev.labelX < LABEL_MIN_GAP) {
      curr.labelX = Math.min(LABEL_MAX_X, prev.labelX + LABEL_MIN_GAP);
    }
  }

  for (let i = sorted.length - 2; i >= 0; i--) {
    const curr = sorted[i];
    const next = sorted[i + 1];
    if (!curr || !next) continue;
    if (next.labelX - curr.labelX < LABEL_MIN_GAP) {
      curr.labelX = Math.max(LABEL_MIN_X, next.labelX - LABEL_MIN_GAP);
    }
  }

  return sorted;
}

function positionExtremeLabels(
  extremes: TideExtreme[],
  yForHeight: (meters: number) => number,
  unit: Unit,
): PositionedExtremeLabel[] {
  const highs: PositionedExtremeLabel[] = [];
  const lows: PositionedExtremeLabel[] = [];

  for (const extreme of extremes) {
    const x = xForMinute(extreme.minuteOfDay);
    const y = yForHeight(extreme.heightMeters);
    const item: PositionedExtremeLabel = {
      key: `${extreme.type}-${extreme.minuteOfDay}`,
      x,
      y,
      labelX: clamp(x, LABEL_MIN_X, LABEL_MAX_X),
      heightText: formatHeight(extreme.heightMeters, unit),
      timeLabel: extreme.timeLabel,
      type: extreme.type,
    };
    if (extreme.type === 'High') {
      highs.push(item);
    } else {
      lows.push(item);
    }
  }

  return [...separateSameTypeLabels(highs), ...separateSameTypeLabels(lows)];
}

export function findNearestPoint(
  points: TidePoint[],
  clientX: number,
  rect: DOMRect,
): TidePoint | null {
  if (points.length === 0 || rect.width <= 0) {
    return null;
  }

  const svgX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
  const targetMinute = clamp(((svgX - PLOT_LEFT) / PLOT_WIDTH) * MINUTES_PER_DAY, 0, MINUTES_PER_DAY);

  let nearest: TidePoint | null = null;
  let bestDistance = Infinity;
  for (const point of points) {
    const distance = Math.abs(point.minuteOfDay - targetMinute);
    if (distance < bestDistance) {
      nearest = point;
      bestDistance = distance;
    }
  }

  return nearest;
}

function buildAriaLabel(forecast: TideForecast, unit: Unit): string {
  const dayLabel = forecast.dayOffset === 1 ? "Tomorrow's" : "Today's";
  const rangeText = `${dayLabel} 24-hour tide curve from ${formatHeight(forecast.minHeightMeters, unit)} to ${formatHeight(forecast.maxHeightMeters, unit)}`;
  if (forecast.extremes.length === 0) {
    return `${rangeText}.`;
  }
  const turns = forecast.extremes
    .map((extreme) => `${extreme.type} at ${extreme.timeLabel} (${formatHeight(extreme.heightMeters, unit)})`)
    .join(', ');
  return `${rangeText}. ${turns}.`;
}

export function TideCurve({
  forecast,
  unit,
  previewPoint,
  onPreviewChange,
  celestial = null,
}: TideCurveProps) {
  const gradientId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const { yForHeight } = computeVerticalScale(forecast);
  const segments = splitSegments(forecast.curvePoints).map((segment) => {
    const canvasPoints = segment.map((point) => ({
      x: xForMinute(point.minuteOfDay),
      y: yForHeight(point.heightMeters),
    }));
    const linePath = buildSmoothLinePath(canvasPoints);
    return {
      key: `${segment[0]?.minuteOfDay ?? 0}-${segment[segment.length - 1]?.minuteOfDay ?? 0}`,
      linePath,
      areaPath: buildAreaPath(linePath, canvasPoints),
    };
  });

  const positionedLabels = positionExtremeLabels(forecast.extremes, yForHeight, unit);
  const nightIntervals = celestial?.nightIntervals ?? [];
  const celestialMarkers = positionCelestialMarkers(celestial);
  const nightRects = nightIntervals
    .map((interval, index) => {
      if (!Number.isFinite(interval.startMinute) || !Number.isFinite(interval.endMinute)) {
        return null;
      }
      const start = clamp(interval.startMinute, 0, MINUTES_PER_DAY);
      const end = clamp(interval.endMinute, 0, MINUTES_PER_DAY);
      if (end <= start) {
        return null;
      }
      const x = xForMinute(start);
      const width = xForMinute(end) - x;
      if (width <= 0) {
        return null;
      }
      return {
        key: `${start}-${end}-${index}`,
        x,
        width,
      };
    })
    .filter((rect): rect is { key: string; x: number; width: number } => rect !== null);
  const nowX = xForMinute(forecast.nowMinuteOfDay);
  const nowY = yForHeight(forecast.currentHeightMeters);
  const nowLabelX = clamp(nowX, NOW_LABEL_MIN_X, NOW_LABEL_MAX_X);

  const previewX = previewPoint ? xForMinute(previewPoint.minuteOfDay) : null;
  const previewY = previewPoint ? yForHeight(previewPoint.heightMeters) : null;

  function updatePreviewFromEvent(event: ReactPointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const nearest = findNearestPoint(forecast.curvePoints, event.clientX, svg.getBoundingClientRect());
    if (nearest && nearest.minuteOfDay !== previewPoint?.minuteOfDay) {
      onPreviewChange(nearest);
    }
  }

  function releaseCapture(event: ReactPointerEvent<SVGSVGElement>) {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Synthetic events or detached pointers may not hold capture.
    }
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (event.pointerType === 'touch' && event.isPrimary === false) {
      return;
    }
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== event.pointerId) {
      return;
    }
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Safe fallback when pointer capture is unavailable.
    }
    updatePreviewFromEvent(event);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (activePointerIdRef.current !== null) {
      if (event.pointerId !== activePointerIdRef.current) {
        return;
      }
    } else if (event.pointerType === 'touch' && event.isPrimary === false) {
      return;
    }
    updatePreviewFromEvent(event);
  }

  function handlePointerEnd(event: ReactPointerEvent<SVGSVGElement>) {
    if (activePointerIdRef.current !== null && event.pointerId !== activePointerIdRef.current) {
      return;
    }
    if (
      event.pointerType === 'touch' &&
      event.isPrimary === false &&
      activePointerIdRef.current !== event.pointerId
    ) {
      return;
    }
    releaseCapture(event);
    onPreviewChange(null);
  }

  function handleLostPointerCapture(event: ReactPointerEvent<SVGSVGElement>) {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    onPreviewChange(null);
  }

  function handlePointerLeave() {
    if (activePointerIdRef.current === null && previewPoint !== null) {
      onPreviewChange(null);
    }
  }

  const isToday = forecast.dayOffset === 0;

  return (
    <section
      className="tide-curve-section"
      aria-label={isToday ? "Today's 24-hour tide curve" : "Tomorrow's 24-hour tide curve"}
    >
      <div className="tide-curve-frame">
        <svg
          ref={svgRef}
          className="tide-curve-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          data-scrub-surface="true"
          role="img"
          aria-label={buildAriaLabel(forecast, unit)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handleLostPointerCapture}
          onPointerLeave={handlePointerLeave}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {nightRects.map((rect) => (
            <rect
              key={`night-${rect.key}`}
              className="tide-curve-night"
              x={rect.x}
              y={HAIRLINE_TOP_Y}
              width={rect.width}
              height={BASELINE_Y - HAIRLINE_TOP_Y}
              rx={2}
              pointerEvents="none"
            />
          ))}

          <line
            className="tide-curve-baseline"
            x1={PLOT_LEFT}
            y1={BASELINE_Y}
            x2={PLOT_RIGHT}
            y2={BASELINE_Y}
            pointerEvents="none"
          />

          {segments.map((segment) =>
            segment.areaPath ? (
              <path
                key={`area-${segment.key}`}
                d={segment.areaPath}
                fill={`url(#${gradientId})`}
                pointerEvents="none"
              />
            ) : null,
          )}

          {segments.map((segment) =>
            segment.linePath ? (
              <path
                key={`line-${segment.key}`}
                className="tide-curve-path"
                d={segment.linePath}
                pointerEvents="none"
              />
            ) : null,
          )}

          {isToday ? (
            <g pointerEvents="none">
              <line
                className="tide-curve-now-line"
                x1={nowX}
                y1={HAIRLINE_TOP_Y}
                x2={nowX}
                y2={BASELINE_Y}
              />
              <text
                className="tide-curve-now-label"
                x={nowLabelX}
                y={18}
                textAnchor="middle"
              >
                Now
              </text>
              <circle className="tide-curve-now-dot" cx={nowX} cy={nowY} r={5} />
            </g>
          ) : null}

          {positionedLabels.map((item) => {
            const isHigh = item.type === 'High';
            const heightY = isHigh
              ? Math.max(HAIRLINE_TOP_Y + 18, item.y - 28)
              : Math.min(BASELINE_Y - 24, item.y + 22);
            const timeY = isHigh
              ? Math.max(heightY + 18, item.y - 10)
              : Math.min(BASELINE_Y - 6, Math.max(heightY + 18, item.y + 40));

            return (
              <g key={item.key} pointerEvents="none">
                <circle className="tide-curve-peak-dot" cx={item.x} cy={item.y} r={3.5} />
                <text
                  className="tide-curve-peak-height"
                  x={item.labelX}
                  y={heightY}
                  textAnchor="middle"
                >
                  {item.heightText}
                </text>
                <text
                  className="tide-curve-peak-time"
                  x={item.labelX}
                  y={timeY}
                  textAnchor="middle"
                >
                  {item.timeLabel}
                </text>
              </g>
            );
          })}

          {previewX !== null && previewY !== null ? (
            <g pointerEvents="none">
              <line
                className="tide-curve-scrub-line"
                x1={previewX}
                y1={HAIRLINE_TOP_Y}
                x2={previewX}
                y2={BASELINE_Y}
              />
              <circle className="tide-curve-scrub-dot" cx={previewX} cy={previewY} r={5} />
            </g>
          ) : null}

          {celestialMarkers.length > 0 ? (
            <g pointerEvents="none">
              {celestialMarkers.map((marker) => (
                <g key={marker.kind} data-celestial-marker={marker.kind}>
                  <title>{`${marker.label} ${marker.timeLabel}`}</title>
                  <line
                    className="tide-curve-celestial-tick"
                    x1={marker.tickX}
                    y1={BASELINE_Y - 3}
                    x2={marker.tickX}
                    y2={BASELINE_Y + 3}
                  />
                  <g
                    className="tide-curve-celestial-marker"
                    transform={`translate(${formatCoord(marker.iconX)}, ${CELESTIAL_ICON_Y}) scale(${CELESTIAL_ICON_SCALE})`}
                  >
                    <CelestialGlyph kind={marker.kind} />
                  </g>
                </g>
              ))}
            </g>
          ) : null}

          <g pointerEvents="none">
            {AXIS_TICKS.map((tick) => (
              <text
                key={tick.label}
                className="tide-curve-axis-label"
                x={xForMinute(tick.minute)}
                y={AXIS_Y}
                textAnchor={tick.anchor}
              >
                {tick.label}
              </text>
            ))}
          </g>
        </svg>
      </div>
    </section>
  );
}
