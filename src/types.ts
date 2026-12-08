export type LonLat = [number, number];
export type Ring = LonLat[]; // closed, d3-geo winding, edges <= 0.5 degrees
export type Polygon = Ring[]; // outer ring, then holes
export type Country = { code: string; name: string; playable: boolean; polygons: Polygon[] };
export type WorldData = { countries: Country[] };
export type Level = 'easy' | 'normal' | 'hard';
export type Rules = { level: Level; penaltyMs: number; showPieceName: boolean; showBorders: boolean };
export type View = { lon: number; lat: number; zoom: number }; // zoom: camera height above surface, globe radius = 1

// The microstates the data build enlarges (about their own centre) so a phone can hit
// them; the scene draws them slightly above their host countries.
export const MICROSTATES = new Set(['VA', 'MC', 'SM', 'LI', 'MT', 'AD']);
