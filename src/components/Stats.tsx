import classNames from 'classnames';
import {type FC, memo, useMemo} from 'react';

import {type RunStats, MINUTE_MS, MOMENTUM_TAU_MS} from '@/game/stats';

import {Overlay} from './hud';

/** m:ss, or h:mm:ss from an hour on. */
const formatDuration = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
};

const Tile: FC<{label: string; value: string; dense?: boolean}> = memo(({label, value, dense}) => (
  <div className="flex flex-col items-center rounded-2xl bg-white/60 px-1 py-1.5">
    <span className={classNames('mk-digits', dense ? 'text-lg' : 'text-2xl')}>{value}</span>
    <span className="mk-best mt-1 text-[10px] uppercase leading-none tracking-wider">{label}</span>
  </div>
));
Tile.displayName = 'Tile';

/** The run's totals: merges, merges per minute, play time and drops. `dense` fits them in one row. */
export const StatsTiles: FC<{stats: RunStats; dense?: boolean}> = memo(({stats, dense}) => (
  <div className={classNames('grid w-full gap-2', dense ? 'grid-cols-4' : 'grid-cols-2')}>
    <Tile dense={dense} label="Merges" value={String(stats.merges)} />
    <Tile dense={dense} label="Per min" value={stats.mergesPerMinute.toFixed(1)} />
    <Tile dense={dense} label="Time" value={formatDuration(stats.duration)} />
    <Tile dense={dense} label="Dropped" value={String(stats.drops)} />
  </div>
));
StatsTiles.displayName = 'StatsTiles';

const TrendLabel: FC<{trend: number | null}> = memo(({trend}) => {
  if (trend === null) return <span className="mk-best text-xs">builds up as you merge</span>;
  const percent = Math.round(trend * 100);
  if (Math.abs(percent) < 5) return <span className="mk-best text-xs">right at your average</span>;
  return (
    <span className={classNames('text-xs font-bold', percent > 0 ? 'text-[#4f9a2f]' : 'text-[#d0542c]')}>
      {percent > 0 ? '▲' : '▼'} {Math.abs(percent)}% {percent > 0 ? 'above' : 'below'} your average
    </span>
  );
});
TrendLabel.displayName = 'TrendLabel';

// Chart geometry in viewBox units; the SVG scales to the card's width.
const CHART_W = 320;
const CHART_H = 156;
const PAD_LEFT = 24;
const PAD_RIGHT = 6;
const PAD_TOP = 8;
const PAD_BOTTOM = 18;
const PLOT_W = CHART_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_H - PAD_TOP - PAD_BOTTOM;
const BAR_COLOR = '#f5a623';
const LINE_COLOR = '#8b4a15';
const GRID_COLOR = '#f1d5a4';
const TEXT_COLOR = '#b98450';

const BAR_SWATCH = {background: BAR_COLOR};
const LINE_SWATCH = {background: LINE_COLOR};

/** Rounds up to 1, 2, 2.5 or 5 times a power of ten, so the gridlines land on readable numbers. */
const niceCeiling = (value: number): number => {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 2, 2.5, 5]) if (factor * magnitude >= value) return factor * magnitude;
  return 10 * magnitude;
};

/** Bars: merges in each minute of play (the minute in progress fainter). Line: momentum over the run. */
export const MergeChart: FC<{stats: RunStats}> = memo(({stats}) => {
  const {perMinute, momentumCurve, momentum} = stats;
  const chart = useMemo(() => {
    const top = niceCeiling(Math.max(1, ...perMinute, ...momentumCurve.map(p => p.value)));
    const slot = PLOT_W / perMinute.length;
    const y = (value: number) => PAD_TOP + PLOT_H * (1 - value / top);
    const labelEvery = Math.ceil(perMinute.length / 8);
    return {
      grid: [0, top / 2, top].map(value => ({value, y: y(value)})),
      bars: perMinute.map((count, minute) => ({
        minute,
        x: PAD_LEFT + slot * (minute + 0.15),
        y: y(count),
        height: PLOT_H * (count / top),
        labelled: minute % labelEvery === 0 || minute === perMinute.length - 1,
      })),
      width: slot * 0.7,
      line: momentumCurve
        .map(p => `${(PAD_LEFT + (p.t / MINUTE_MS) * slot).toFixed(1)},${y(p.value).toFixed(1)}`)
        .join(' '),
    };
  }, [perMinute, momentumCurve]);
  const last = perMinute.length - 1;
  return (
    <svg
      aria-label={`Merges in each minute: ${perMinute.join(', ')}. Momentum now ${momentum.toFixed(1)} a minute.`}
      className="h-auto w-full"
      role="img"
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}>
      {chart.grid.map(({value, y}) => (
        <g key={value}>
          <line stroke={GRID_COLOR} strokeWidth={1} x1={PAD_LEFT} x2={CHART_W - PAD_RIGHT} y1={y} y2={y} />
          <text fill={TEXT_COLOR} fontSize={9} textAnchor="end" x={PAD_LEFT - 4} y={y + 3}>
            {Number.isInteger(value) ? value : value.toFixed(1)}
          </text>
        </g>
      ))}
      {chart.bars.map(bar => (
        <g key={bar.minute}>
          <rect
            fill={BAR_COLOR}
            height={bar.height}
            opacity={bar.minute === last ? 0.45 : 1}
            rx={Math.min(2, chart.width / 3)}
            width={chart.width}
            x={bar.x}
            y={bar.y}
          />
          {bar.labelled && (
            <text
              fill={TEXT_COLOR}
              fontSize={9}
              textAnchor="middle"
              x={bar.x + chart.width / 2}
              y={CHART_H - PAD_BOTTOM + 12}>
              {bar.minute + 1}
            </text>
          )}
        </g>
      ))}
      <polyline fill="none" points={chart.line} stroke={LINE_COLOR} strokeLinejoin="round" strokeWidth={2} />
    </svg>
  );
});
MergeChart.displayName = 'MergeChart';

export const StatsModal: FC<{stats: RunStats; onClose: () => void}> = memo(({stats, onClose}) => (
  <Overlay label="Run stats" onClose={onClose}>
    <div className="mk-card mk-pop flex max-h-full w-full max-w-lg flex-col overflow-hidden">
      <div className="mk-banner py-2 text-center text-2xl">Run stats</div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <StatsTiles stats={stats} />
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/60 px-4 py-2">
          <div className="flex flex-col gap-0.5">
            <span className="mk-best text-[10px] uppercase tracking-wider">Momentum</span>
            <TrendLabel trend={stats.trend} />
          </div>
          <span className="mk-digits shrink-0 text-3xl">
            {stats.momentum.toFixed(1)}
            <span className="text-sm"> /min</span>
          </span>
        </div>
        <div className="rounded-2xl bg-white/60 px-2 pb-1 pt-2">
          <div className="mb-1 flex items-center justify-center gap-4 text-[11px]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={BAR_SWATCH} />
              merges in each minute
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded-full" style={LINE_SWATCH} />
              momentum
            </span>
          </div>
          <MergeChart stats={stats} />
        </div>
        <p className="mk-best text-xs leading-relaxed">
          Momentum is your merge rate weighted towards recent play: every merge adds to it, and it fades with a{' '}
          {MOMENTUM_TAU_MS / 1000}-second time constant while nothing merges, so a steady pace of n merges a minute
          settles at n. The clock only runs while you play: pauses and time away do not count.
        </p>
      </div>
      <div className="flex justify-end border-t border-[#f1d5a4] p-3">
        <button
          className="mk-pill mk-pill-primary px-8 py-1.5 text-base"
          data-autofocus
          onClick={onClose}
          type="button">
          Back
        </button>
      </div>
    </div>
  </Overlay>
));
StatsModal.displayName = 'StatsModal';
