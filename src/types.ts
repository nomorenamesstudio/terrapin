export type LonLat = [number, number];
export type Ring = LonLat[]; // closed, d3-geo winding, edges <= 0.5 degrees
export type Polygon = Ring[]; // outer ring, then holes
export type Country = { code: string; name: string; playable: boolean; polygons: Polygon[] };
export type WorldData = {
  countries: Country[];
  // Level variants, switched in when small states are enlarged: countries here replace
  // the same codes in `countries`. Only the measured small states and the hosts whose
  // true-size holes are stale under the enlarged shapes are listed.
  enlargedMicrostates: Country[];
  // Italy with the Vatican hole kept and the enlarged San Marino hole removed, used
  // when Vatican City is off while small states stay enlarged.
  italyKeepVatican?: Country;
  // The two countries whose shape changes when Crimea is judged as Russia.
  crimeaRussia?: Country[];
};
export type Level = 'easy' | 'medium' | 'hard';
export type Rules = {
  level: Level;
  penaltyMs: number;
  showPieceName: boolean;
  showBorders: boolean;
  enlargeMicrostates: boolean;
};
export type View = { lon: number; lat: number; zoom: number }; // zoom: camera height above surface, globe radius = 1

// The measured small states the build enlarges (each main island about its own
// centre) so a phone can hit them: every playable state whose largest island is under
// the 30 km rule, or which is only tiny scattered islets. The scene draws them slightly
// above their hosts. Singapore is capped just below 30 km by the 1 km Johor strait.
export const MICROSTATES = new Set([
  'AD', 'AG', 'BB', 'BH', 'FM', 'GD', 'KI', 'KN', 'LC', 'LI', 'MC', 'MH', 'MT', 'MV',
  'NR', 'PW', 'SC', 'SG', 'SM', 'TO', 'TV', 'VA', 'VC',
]);
