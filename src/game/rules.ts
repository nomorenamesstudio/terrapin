import type { Level, Rules } from '../types';

export const RULES: Record<Level, Rules> = {
  easy: { level: 'easy', penaltyMs: 2000, showPieceName: true, showBorders: true, enlargeMicrostates: true },
  medium: { level: 'medium', penaltyMs: 2000, showPieceName: false, showBorders: true, enlargeMicrostates: true },
  hard: { level: 'hard', penaltyMs: 2000, showPieceName: false, showBorders: false, enlargeMicrostates: false },
};

/** `?seed=<string>&level=<easy|medium|hard>`; unknown levels fall back to easy. */
export function parseParams(search: string): { seed: string | null; level: Level } {
  const params = new URLSearchParams(search);
  const levelParam = params.get('level');
  const level: Level = levelParam === 'medium' || levelParam === 'hard' ? levelParam : 'easy';
  const seed = params.get('seed') ?? '';
  return { seed: seed.length > 0 ? seed.slice(0, 64) : null, level };
}
