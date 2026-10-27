// Run statistics, derived from what the engine records: how many characters were dropped, when each
// merge happened and the simulation clock. That clock only runs while the game does, so pauses and
// time in the background never dilute the pace.

export const MINUTE_MS = 60_000;
/**
 * Momentum is the merge rate weighted towards recent play: every merge adds to it, and its weight
 * falls by a factor e every MOMENTUM_TAU_MS of play. A steady n merges a minute builds up to n.
 */
export const MOMENTUM_TAU_MS = 30_000;
/** Spacing of the momentum curve drawn on the chart, in ms of play. */
const CURVE_STEP_MS = 5_000;

export interface MomentumPoint {
  /** Play time, ms. */
  t: number;
  /** Momentum at `t`, merges per minute. */
  value: number;
}

export interface RunStats {
  /** Play time in ms: the simulation clock, which stops while the game is paused or hidden. */
  duration: number;
  drops: number;
  merges: number;
  /** Merges per minute over the whole run; 0 before any time has passed. */
  mergesPerMinute: number;
  /** Merges in each minute of play; the last entry is the minute in progress. */
  perMinute: number[];
  /** Merges per minute, weighted towards the last half-minute or so of play (see MOMENTUM_TAU_MS). */
  momentum: number;
  /**
   * Momentum against what a steady pace at `mergesPerMinute` would have built up by now: 0.3 is
   * 30 % hotter than the run's average, -0.2 is 20 % cooler. Null until there is a pace to compare.
   */
  trend: number | null;
  /** Momentum every CURVE_STEP_MS of play and at the end. */
  momentumCurve: MomentumPoint[];
}

/** `mergeTimes` are simulation times in order, none later than `duration` (as the engine records them). */
export function runStats(mergeTimes: readonly number[], drops: number, duration: number): RunStats {
  const perMinute = new Array<number>(Math.max(1, Math.ceil(duration / MINUTE_MS))).fill(0);
  for (const t of mergeTimes) perMinute[Math.min(Math.floor(t / MINUTE_MS), perMinute.length - 1)]++;

  // `sum` is Σ e^((tᵢ - at) / τ) over the merges up to `at`, carried forward sample by sample;
  // sum / τ is then the weighted rate per ms.
  const momentumCurve: MomentumPoint[] = [];
  let sum = 0;
  let at = 0;
  let next = 0;
  const sample = (t: number) => {
    sum *= Math.exp((at - t) / MOMENTUM_TAU_MS);
    for (; next < mergeTimes.length && mergeTimes[next] <= t; next++) {
      sum += Math.exp((mergeTimes[next] - t) / MOMENTUM_TAU_MS);
    }
    at = t;
    momentumCurve.push({t, value: (sum * MINUTE_MS) / MOMENTUM_TAU_MS});
  };
  for (let t = 0; t < duration; t += CURVE_STEP_MS) sample(t);
  sample(duration);

  const mergesPerMinute = duration > 0 ? (mergeTimes.length * MINUTE_MS) / duration : 0;
  const momentum = momentumCurve[momentumCurve.length - 1].value;
  // A steady pace λ builds the weighted rate up to λ(1 - e^(-t/τ)), so early momentum is compared fairly.
  const expected = mergesPerMinute * (1 - Math.exp(-duration / MOMENTUM_TAU_MS));
  return {
    duration,
    drops,
    merges: mergeTimes.length,
    mergesPerMinute,
    perMinute,
    momentum,
    trend: expected > 0 ? momentum / expected - 1 : null,
    momentumCurve,
  };
}
