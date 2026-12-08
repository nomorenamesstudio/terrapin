import type { Level, Rules } from '../types';

export const RULES: Record<Level, Rules> = {
  easy: { level: 'easy', penaltyMs: 2000, showPieceName: true, showBorders: true, enlargeMicrostates: true },
  normal: { level: 'normal', penaltyMs: 2000, showPieceName: false, showBorders: true, enlargeMicrostates: true },
  hard: { level: 'hard', penaltyMs: 2000, showPieceName: false, showBorders: false, enlargeMicrostates: false },
};

/** `?seed=<string>&level=<easy|normal|hard>`; defaults: today's UTC date, easy. */
export function parseParams(search: string, today: Date): { seed: string; level: Level } {
  const params = new URLSearchParams(search);
  const levelParam = params.get('level');
  const level: Level = levelParam === 'normal' || levelParam === 'hard' ? levelParam : 'easy';
  let seed = params.get('seed') ?? '';
  if (seed.length === 0) {
    const month = String(today.getUTCMonth() + 1).padStart(2, '0');
    const day = String(today.getUTCDate()).padStart(2, '0');
    seed = `${today.getUTCFullYear()}-${month}-${day}`;
  }
  return { seed: seed.slice(0, 64), level };
}
