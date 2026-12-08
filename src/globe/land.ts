// Land is split into two groups for drawing: the playable countries keep the painted
// terrain colour, everything else is drawn grey. The groups come from the same active
// world set as the hit test, so a playable country is coloured as one whole, overseas
// parts included, in both the enlarged and the true-size microstate sets.
import type { Country } from '../types';

export function landGroups(countries: Country[]): {
  playable: Country[];
  grey: Country[];
} {
  const playable: Country[] = [];
  const grey: Country[] = [];
  for (const c of countries) (c.playable ? playable : grey).push(c);
  return { playable, grey };
}
