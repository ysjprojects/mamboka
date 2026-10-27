// The run in progress, saved so it outlives the page: iOS throws a backgrounded home-screen app
// away and starts it afresh on the next launch, which would otherwise begin a new game. One run per
// device, tagged with the character group it is played with; small JSON in localStorage, written
// synchronously because a hidden page may never run another task.
import type {RunState, SavedPiece} from './engine';
import {DROPPABLE_TIERS, TIERS} from './roster';

const KEY = 'mamboka.run';

export interface SavedRun {
  /** Id of the character group the run is played with. */
  group: string;
  state: RunState;
}

/** The saved run, or null when there is none or it does not parse as one. */
export function readRun(): SavedRun | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return isSavedRun(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Saves the run played with `group`; null (a finished run, or one where nothing was dropped yet) removes it. */
export function saveRun(group: string, state: RunState | null): void {
  if (!state) {
    localStorage.removeItem(KEY);
    return;
  }
  const saved: SavedRun = {group, state};
  localStorage.setItem(KEY, JSON.stringify(saved));
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isTier = (value: unknown, count: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < count;

function isPiece(value: unknown): value is SavedPiece {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Record<keyof SavedPiece, unknown>;
  return (
    isTier(p.tier, TIERS.length) &&
    [p.x, p.y, p.angle, p.vx, p.vy, p.spin, p.aboveSince].every(isNumber) &&
    typeof p.touched === 'boolean'
  );
}

/** Everything the engine reads is checked: a run that cannot be rebuilt must not break every launch after it. */
function isSavedRun(value: unknown): value is SavedRun {
  if (typeof value !== 'object' || value === null) return false;
  const {group, state} = value as Record<keyof SavedRun, unknown>;
  if (typeof group !== 'string' || typeof state !== 'object' || state === null) return false;
  const s = state as Record<keyof RunState, unknown>;
  const pending = s.pending as Record<'piece' | 'at', unknown> | null;
  return (
    [s.score, s.heldX, s.simTime].every(isNumber) &&
    (s.held === null || isTier(s.held, DROPPABLE_TIERS)) &&
    isTier(s.next, DROPPABLE_TIERS) &&
    (pending === null || (typeof pending === 'object' && Number.isInteger(pending.piece) && isNumber(pending.at))) &&
    Number.isInteger(s.drops) &&
    (s.drops as number) >= 0 &&
    Array.isArray(s.merges) &&
    s.merges.every(isNumber) &&
    Array.isArray(s.pieces) &&
    s.pieces.every(isPiece)
  );
}
