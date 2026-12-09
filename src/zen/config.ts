// Zen look constants shared by the bake script and the runtime.
export const EARTH_RADIUS_M = 6_371_000;
// A cork globe needs a readable exaggeration; the brief asks for 20-50x.
export const RELIEF = 30;
// Shading uses a slightly softer exaggeration than the silhouette: the baked normal
// map is smoothed, so mountains read as ranges rather than crumpled foil.
export const RELIEF_NORMAL = 22;
export const HEIGHT_MIN_M = -12_000;
export const HEIGHT_MAX_M = 9_000;
// The source is NOAA ETOPO 2022 60 arc-second, subsampled to 4096 x 2048.
export const HEIGHT_W = 4096;
export const HEIGHT_H = 2048;
export const PAINT_DURATION_MS = 1800;
export const DRY_MS = 4500;
export const ZEN_MIN_MARGIN = 0.0025; // camera clearance above the highest sampled terrain
export const ZEN_HEIGHT_URL = './zen/height.png';
export const ZEN_NORMAL_URL = './zen/normal.png';
export const ZEN_PAINT_URL = './zen/paint.jpg';
