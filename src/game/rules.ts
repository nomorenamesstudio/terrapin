import type { Level, Rules } from '../types';
import type { Region } from '../regions';
import { parseRegion } from '../regions';
import { parseExtrasParam, type ExtraCode } from '../worldview';

export const RULES: Record<Level, Rules> = {
  easy: { level: 'easy', penaltyMs: 2000, showPieceName: true, showBorders: true, enlargeMicrostates: true },
  medium: { level: 'medium', penaltyMs: 2000, showPieceName: false, showBorders: true, enlargeMicrostates: true },
  hard: { level: 'hard', penaltyMs: 2000, showPieceName: false, showBorders: false, enlargeMicrostates: false },
};

/** Practice: Easy's names and borders, and a miss costs nothing. */
export const PRACTICE_RULES: Rules = { ...RULES.easy, penaltyMs: 0 };

/**
 * `?seed=<string>&level=<easy|medium|hard>&region=<europe|africa|americas|asia|world>`
 * and optionally `extras=<va,ps,xk,tw>`; unknown levels fall back to easy, an unknown
 * region to Europe, and an absent region is null so the caller can use the remembered
 * choice. Extras are null when absent (saved setting) and validated otherwise.
 */
export function parseParams(search: string): {
  seed: string | null;
  level: Level;
  region: Region | null;
  extras: ExtraCode[] | null;
} {
  const params = new URLSearchParams(search);
  const levelParam = params.get('level');
  const level: Level = levelParam === 'medium' || levelParam === 'hard' ? levelParam : 'easy';
  const seed = params.get('seed') ?? '';
  return {
    seed: seed.length > 0 ? seed.slice(0, 64) : null,
    level,
    region: parseRegion(params.get('region')),
    extras: parseExtrasParam(params.get('extras')),
  };
}
