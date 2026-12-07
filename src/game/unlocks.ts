// Which characters the player has ever made, per character group, so the first merge into a
// character can be celebrated once. Merges only climb the ladder one tier at a time, so the unlocked
// set is always a prefix: one number per group, the highest tier a merge has created. Small JSON in
// localStorage, read synchronously.
import {DROPPABLE_TIERS, LAST_TIER} from './roster';

const KEY = 'mamboka.unlocked';
/** The characters that fall from the cloud are never new. */
const FLOOR = DROPPABLE_TIERS - 1;

/** The stored map, or an empty one when there is none or it does not parse as an object. */
function readMap(): Record<string, unknown> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeMap(map: Record<string, unknown>): void {
  if (Object.keys(map).length === 0) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify(map));
}

const isUnlockedTier = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= FLOOR && (value as number) <= LAST_TIER;

/** Highest tier ever made with `group`: every tier up to it has been seen. At least the droppable ones. */
export function readUnlocked(group: string): number {
  const map = readMap();
  const tier = Object.hasOwn(map, group) ? map[group] : undefined;
  return isUnlockedTier(tier) ? tier : FLOOR;
}

/** Records that a merge made `tier` with `group`; a lower tier than the stored one changes nothing. */
export function saveUnlocked(group: string, tier: number): void {
  if (!isUnlockedTier(tier) || tier <= readUnlocked(group)) return;
  writeMap({...readMap(), [group]: tier});
}

/** Drops what is known about `group`, so its characters are new again. */
export function forgetUnlocked(group: string): void {
  const map = readMap();
  if (!Object.hasOwn(map, group)) return;
  delete map[group];
  writeMap(map);
}
