export type LonLat = [number, number];
export type Ring = LonLat[]; // closed, d3-geo winding, edges <= 0.5 degrees
export type Polygon = Ring[]; // outer ring, then holes
export type Country = { code: string; name: string; playable: boolean; polygons: Polygon[] };
export type WorldData = { countries: Country[] };
export type Level = 'easy' | 'normal' | 'hard';
export type Rules = { level: Level; penaltyMs: number; showPieceName: boolean; showBorders: boolean };
export type View = { lon: number; lat: number; zoom: number }; // zoom: camera height above surface, globe radius = 1
