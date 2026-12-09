// Zen look constants shared by the bake script and the runtime.
export const EARTH_RADIUS_M = 6_371_000;
// A cork globe needs a readable exaggeration; the brief asks for 20-50x.
export const RELIEF = 30;
// Shading uses a slightly softer exaggeration than the silhouette: the baked normal
// map is smoothed, so mountains read as ranges rather than crumpled foil.
export const RELIEF_NORMAL = 22;
export const HEIGHT_MIN_M = -12_000;
export const HEIGHT_MAX_M = 9_000;
// Displacement only needs the broad shape; shading comes from the 4k normal map.
export const HEIGHT_W = 2048;
export const HEIGHT_H = 1024;
export const NORMAL_W = 4096;
export const NORMAL_H = 2048;
export const PAINT_W = 4096;
export const PAINT_H = 2048;
// Zen opens closer than the region view but not into a single cork pore: at phone
// portrait this is about 3 degrees of arc across, so relief still reads.
export const ZEN_MIN_ZOOM = 0.1;
export const PAINT_DURATION_MS = 1800;
export const DRY_MS = 4500;
export const ZEN_MIN_MARGIN = 0.0025; // camera clearance above the highest sampled terrain
export const ZEN_HEIGHT_URL = './zen/height.webp';
export const ZEN_NORMAL_URL = './zen/normal.webp';
export const ZEN_PAINT_URL = './zen/paint.webp';
export const ZEN_CORK_ALBEDO_URL = './zen/cork-albedo.webp';
export const ZEN_CORK_NORMAL_URL = './zen/cork-normal.webp';
