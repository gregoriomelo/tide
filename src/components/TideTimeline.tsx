import { formatHeight, formatWave } from '../lib/tideMath';
import type { TideForecast, Unit } from '../types/tide';

export interface TideTimelineProps {
  forecast: TideForecast;
  unit: Unit;
}

export function TideTimeline({ forecast, unit }: TideTimelineProps) {
  const nextTodayTurn =
    forecast.nextTurn && !forecast.nextTurn.isTomorrow ? forecast.nextTurn : null;

  return (
    <section className="tide-timeline-section" aria-label="Today's tide turns">
      <h2 className="eyebrow tide-timeline-header">TODAY</h2>

      {forecast.todayExtremes.length === 0 ? (
        <p className="tide-timeline-empty">No high or low turns detected today.</p>
      ) : (
        <ol className="tide-timeline-list">
          {forecast.todayExtremes.map((extreme) => {
            const isNext =
              !extreme.isPast &&
              nextTodayTurn !== null &&
              extreme.minuteOfDay === nextTodayTurn.minuteOfDay &&
              extreme.type === nextTodayTurn.type;

            const rowClasses = ['tide-timeline-row'];
            if (extreme.isPast) rowClasses.push('is-past');
            if (isNext) rowClasses.push('is-next');

            return (
              <li
                key={`${extreme.type}-${extreme.minuteOfDay}`}
                className={rowClasses.join(' ')}
              >
                <span className="tide-timeline-time tabular-nums">{extreme.timeLabel}</span>
                <span className="tide-timeline-type-wrap">
                  <span className="tide-timeline-type">{extreme.type}</span>
                  {isNext ? (
                    <>
                      <span className="tide-timeline-next-dot" aria-hidden="true" />
                      <span className="tide-timeline-next-tag">Next</span>
                    </>
                  ) : null}
                </span>
                <span className="tide-timeline-height tabular-nums">
                  {formatHeight(extreme.heightMeters, unit)}
                </span>
                {extreme.waveMeters !== null ? (
                  <span className="tide-timeline-wave">
                    {formatWave(extreme.waveMeters, unit)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
