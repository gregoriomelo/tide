import { useId, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { formatWaveRange } from '../lib/tideMath';
import type { TideForecast, TidePoint, Unit } from '../types/tide';
import {
  MAX_SEGMENT_GAP_MINUTES,
  PLOT_LEFT,
  PLOT_RIGHT,
  SVG_WIDTH,
  clamp,
  findNearestPoint,
  formatCoord,
  xForMinute,
} from './TideCurve';

export interface WaveCurveProps {
  forecast: TideForecast;
  unit: Unit;
  previewPoint: TidePoint | null;
  onPreviewChange: (point: TidePoint | null) => void;
}

const SVG_HEIGHT = 84;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 72;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const BASELINE_Y = 78;
const HAIRLINE_TOP_Y = 8;
const MIN_WAVE_SPAN_METERS = 0.4;

interface WaveSample {
  minuteOfDay: number;
  waveMeters: number;
}

interface CanvasPoint {
  x: number;
  y: number;
}

function splitWaveSegments(samples: WaveSample[]): WaveSample[][] {
  const segments: WaveSample[][] = [];
  let current: WaveSample[] = [];

  for (const sample of samples) {
    const previous = current[current.length - 1];
    if (previous && sample.minuteOfDay - previous.minuteOfDay > MAX_SEGMENT_GAP_MINUTES) {
      if (current.length > 0) {
        segments.push(current);
      }
      current = [sample];
      continue;
    }
    current.push(sample);
  }

  if (current.length > 0) {
    segments.push(current);
  }

  return segments;
}

function computeWaveScale(
  minWaveMeters: number,
  maxWaveMeters: number,
  currentWaveMeters: number | null,
  includeCurrent: boolean,
): (meters: number) => number {
  let minWave = minWaveMeters;
  let maxWave = maxWaveMeters;

  if (includeCurrent && currentWaveMeters !== null) {
    if (currentWaveMeters < minWave) minWave = currentWaveMeters;
    if (currentWaveMeters > maxWave) maxWave = currentWaveMeters;
  }

  const rawSpan = maxWave - minWave;
  const effectiveSpan = Math.max(rawSpan, MIN_WAVE_SPAN_METERS);
  const center = (minWave + maxWave) / 2;
  const domainMin = Math.max(0, center - effectiveSpan / 2);

  return (meters: number) => {
    const ratio = clamp((meters - domainMin) / effectiveSpan, 0, 1);
    return PLOT_BOTTOM - ratio * PLOT_HEIGHT;
  };
}

function buildSmoothWavePath(points: CanvasPoint[]): string {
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
  const maxY = Math.min(BASELINE_Y, PLOT_BOTTOM + 2);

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

function buildWaveAreaPath(linePath: string, points: CanvasPoint[]): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!linePath || !first || !last) {
    return '';
  }
  return `${linePath} L ${formatCoord(last.x)} ${formatCoord(BASELINE_Y)} L ${formatCoord(first.x)} ${formatCoord(BASELINE_Y)} Z`;
}

function findNearestWaveMeters(samples: WaveSample[], targetMinute: number): number | null {
  let nearest: WaveSample | null = null;
  let bestDistance = Infinity;
  for (const sample of samples) {
    const distance = Math.abs(sample.minuteOfDay - targetMinute);
    if (distance < bestDistance) {
      nearest = sample;
      bestDistance = distance;
    }
  }
  return nearest ? nearest.waveMeters : null;
}

export function WaveCurve({ forecast, unit, previewPoint, onPreviewChange }: WaveCurveProps) {
  const gradientId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  if (forecast.minWaveMeters === null || forecast.maxWaveMeters === null) {
    return null;
  }

  const waveSamples: WaveSample[] = [];
  for (const point of forecast.curvePoints) {
    if (point.waveMeters !== null) {
      waveSamples.push({ minuteOfDay: point.minuteOfDay, waveMeters: point.waveMeters });
    }
  }
  if (waveSamples.length === 0) {
    return null;
  }

  const isToday = forecast.dayOffset === 0;
  const waveRangeText = formatWaveRange(forecast.minWaveMeters, forecast.maxWaveMeters, unit);
  const yForWave = computeWaveScale(
    forecast.minWaveMeters,
    forecast.maxWaveMeters,
    forecast.currentWaveMeters,
    isToday,
  );

  const segments = splitWaveSegments(waveSamples).map((segment) => {
    const canvasPoints = segment.map((sample) => ({
      x: xForMinute(sample.minuteOfDay),
      y: yForWave(sample.waveMeters),
    }));
    const linePath = buildSmoothWavePath(canvasPoints);
    return {
      key: `${segment[0]?.minuteOfDay ?? 0}-${segment[segment.length - 1]?.minuteOfDay ?? 0}`,
      singlePoint: canvasPoints.length === 1 ? canvasPoints[0] ?? null : null,
      linePath,
      areaPath: buildWaveAreaPath(linePath, canvasPoints),
    };
  });

  const nowX = xForMinute(forecast.nowMinuteOfDay);
  const nowWaveMeters =
    forecast.currentWaveMeters ?? findNearestWaveMeters(waveSamples, forecast.nowMinuteOfDay);
  const nowY = nowWaveMeters !== null ? yForWave(nowWaveMeters) : null;

  const previewX = previewPoint ? xForMinute(previewPoint.minuteOfDay) : null;
  const previewY =
    previewPoint && previewPoint.waveMeters !== null ? yForWave(previewPoint.waveMeters) : null;

  const dayLabel = isToday ? "Today's" : "Tomorrow's";
  const ariaLabel = `${dayLabel} wave height curve, ${waveRangeText}`;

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
    if (previewPoint !== null) {
      onPreviewChange(null);
    }
  }

  function handleLostPointerCapture(event: ReactPointerEvent<SVGSVGElement>) {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    if (previewPoint !== null) {
      onPreviewChange(null);
    }
  }

  function handlePointerLeave() {
    if (activePointerIdRef.current === null && previewPoint !== null) {
      onPreviewChange(null);
    }
  }

  return (
    <section
      className="wave-curve-section"
      aria-label={`${dayLabel} wave height`}
    >
      <div className="wave-curve-header">
        <span className="wave-curve-label">WAVES</span>
        <span className="wave-curve-range tabular-nums">{waveRangeText}</span>
      </div>
      <svg
        ref={svgRef}
        className="wave-curve-svg"
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        data-scrub-surface="true"
        role="img"
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handleLostPointerCapture}
        onPointerLeave={handlePointerLeave}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ink-muted)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--ink-muted)" stopOpacity="0" />
          </linearGradient>
        </defs>

        <line
          className="wave-curve-baseline"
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
              className="wave-curve-stroke"
              d={segment.linePath}
              pointerEvents="none"
            />
          ) : segment.singlePoint ? (
            <circle
              key={`dot-${segment.key}`}
              className="wave-curve-point-dot"
              cx={segment.singlePoint.x}
              cy={segment.singlePoint.y}
              r={2}
              pointerEvents="none"
            />
          ) : null,
        )}

        {isToday ? (
          <g pointerEvents="none">
            <line
              className="wave-curve-now-line"
              x1={nowX}
              y1={HAIRLINE_TOP_Y}
              x2={nowX}
              y2={BASELINE_Y}
            />
            {nowY !== null ? (
              <circle className="wave-curve-now-dot" cx={nowX} cy={nowY} r={2.5} />
            ) : null}
          </g>
        ) : null}

        {previewX !== null ? (
          <g pointerEvents="none">
            <line
              className="wave-curve-scrub-line"
              x1={previewX}
              y1={HAIRLINE_TOP_Y}
              x2={previewX}
              y2={BASELINE_Y}
            />
            {previewY !== null ? (
              <circle className="wave-curve-scrub-dot" cx={previewX} cy={previewY} r={3.5} />
            ) : null}
          </g>
        ) : null}
      </svg>
    </section>
  );
}
