import { formatHeight, formatWave } from '../lib/tideMath';
import type { TideForecast, Unit } from '../types/tide';

export interface TideTimelineProps {
  forecast: TideForecast;
  unit: Unit;
}

export function TideTimeline({ forecast, unit }: TideTimelineProps) {
  const isTomorrow = forecast.dayOffset === 1;
  const nextTodayTurn =
    !isTomorrow && forecast.nextTurn && !forecast.nextTurn.isTomorrow
      ? forecast.nextTurn
      : null;

  return (
    <section
      className="tide-timeline-section"
      aria-label={isTomorrow ? "Tomorrow's tide turns" : "Today's tide turns"}
    >
      <h2 className="eyebrow tide-timeline-header">{isTomorrow ? 'TOMORROW' : 'TODAY'}</h2>

      {forecast.extremes.length === 0 ? (
        <p className="tide-timeline-empty">
          No high or low turns detected {isTomorrow ? 'tomorrow' : 'today'}.
        </p>
      ) : (
        <ol className="tide-timeline-list">
          {forecast.extremes.map((extreme) => {
            const isPast = !isTomorrow && extreme.isPast;
            const isNext =
              !isTomorrow &&
              !isPast &&
              nextTodayTurn !== null &&
              extreme.minuteOfDay === nextTodayTurn.minuteOfDay &&
              extreme.type === nextTodayTurn.type;

            const rowClasses = ['tide-timeline-row'];
            if (isPast) rowClasses.push('is-past');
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
