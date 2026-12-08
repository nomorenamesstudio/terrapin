export type LonLat = [number, number];
export type Ring = LonLat[]; // closed, d3-geo winding, edges <= 0.5 degrees
export type Polygon = Ring[]; // outer ring, then holes
export type Country = { code: string; name: string; playable: boolean; polygons: Polygon[] };
export type WorldData = {
  countries: Country[];
  // Level variants, switched in when microstates are enlarged: countries here replace
  // the same codes in `countries`. Only the six microstates and the hosts whose
  // true-size holes are stale under the enlarged shapes are listed.
  enlargedMicrostates: Country[];
};
export type Level = 'easy' | 'normal' | 'hard';
export type Rules = {
  level: Level;
  penaltyMs: number;
  showPieceName: boolean;
  showBorders: boolean;
  enlargeMicrostates: boolean;
};
export type View = { lon: number; lat: number; zoom: number }; // zoom: camera height above surface, globe radius = 1

// The microstates the data build enlarges (about their own centre) so a phone can hit
// them; the scene draws them slightly above their host countries.
export const MICROSTATES = new Set(['VA', 'MC', 'SM', 'LI', 'MT', 'AD']);
