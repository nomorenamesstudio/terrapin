// Pure pin art: one cloth bitmap and the wood profile shared by the DOM pins, the
// share card and the tests. Everything here is baked once per flag; the texture is a
// pure function of the source raster so a test can check colour fidelity without a
// browser.
export type Raster = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

export const PIN_H = 120;
export const CLOTH_H = 54;
export const CLOTH_PAD = 12; // room above the cloth for the wave
export const TIP_X = 3;

const FACE_COLS = 8;
const NODE: number[] = [];
for (let i = 0; i <= FACE_COLS; i++) {
  const t = i / FACE_COLS;
  NODE.push(6 + Math.sin(t * 7.5) * 4.5 * t); // the owner's low-poly wave
}
const MEAN_SLOPE = (NODE[FACE_COLS] - NODE[0]) / FACE_COLS;
const MAX_SLOPE = 2.7;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** CSS pixels of wave lift at the cloth's horizontal position (0 at the stick). */
function waveAt(u: number): number {
  const pos = clamp(u, 0, 1) * FACE_COLS;
  const i = Math.min(FACE_COLS - 1, Math.floor(pos));
  return NODE[i] + (NODE[i + 1] - NODE[i]) * (pos - i);
}

// Deterministic fine grain. Cheap, stable, and centred on zero.
function grain(a: number, b: number): number {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

/**
 * Signed brightness offset from folds, weave and fibre, in the range real cloth takes
 * from light. It is deliberately near zero-mean so the flag keeps its own colours
 * (Chad's blue still reads as Chad's blue).
 */
export function clothShade(u: number, v: number): number {
  const t = clamp(u, 0, 1);
  const pos = t * FACE_COLS;
  const i = Math.min(FACE_COLS - 1, Math.floor(pos));
  const f = pos - i;
  // Low-poly wave facets: each flat facet catches the light differently.
  const facet = 0.04 * clamp((NODE[i + 1] - NODE[i] - MEAN_SLOPE) / MAX_SLOPE, -1, 1);
  // Two triangles per facet, as in the loader art, but only a whisper.
  const tri = 0.012 * (i % 2 ? -1 : 1) * (1 - 2 * Math.abs(f - 0.5));
  // Fine weave and paper fibre; these fade away first when the flag is tiny.
  const weave = 0.024 * Math.sin(t * Math.PI * 2 * 46) * Math.sin(v * Math.PI * 2 * 38);
  const fiber = 0.012 * grain(t * 180, v * 130);
  const soft = 0.014 * Math.sin((t * 2.1 + v * 1.2) * Math.PI * 2 + 0.6);
  return facet + tri + weave + fiber + soft;
}

/**
 * The wrapped, glued fold where the cloth meets the stick, plus the cut hems. This is a
 * structural edge, not lighting, so it can be a little stronger: glue shadow, a rolled
 * highlight, a crease, then a soft shadow on the printed face. It covers only the first
 * few millimetres of the hoist.
 */
export function hemShade(u: number, v: number, clothW = 72, clothH = CLOTH_H): number {
  const t = clamp(u, 0, 1);
  const left = t * clothW;
  let hem = 0;
  if (left < 0.75) hem = -0.16;
  else if (left < 1.7) hem = 0.13 * Math.sin(((left - 0.75) / 0.95) * Math.PI);
  else if (left < 2.55) hem = -0.12 * Math.sin(((left - 1.7) / 0.85) * Math.PI);
  else if (left < 3.8) hem = -0.05 * (1 - (left - 2.55) / 1.25);

  // A cut hem at the free edge and along top/bottom; a hairline, not a stripe.
  const right = (1 - t) * clothW;
  if (right < 1.05) hem += -0.07 * (1 - right / 1.05);
  const edgeV = Math.min(v * clothH, (1 - v) * clothH);
  if (edgeV < 0.95) hem += -0.06 * (1 - edgeV / 0.95);
  return hem;
}

/** Half-width of a round toothpick shaft at CSS y, tapering to a needle point. */
export function woodHalfWidth(y: number): number {
  if (y <= 102) {
    const t = clamp(y, 0, 102) / 102;
    return 2.45 - 0.75 * t; // gentle taper down the shaft
  }
  if (y <= 108) return 1.7 - ((y - 102) / 6) * 0.9; // shoulder into the cone
  return Math.max(0, 0.8 * (1 - (y - 108) / 12)); // a long, really sharp needle
}

// Alpha-weighted mean colour. Used to calibrate the bake after the highlights on white
// cloth clip at 255.
function meanColour(src: Raster): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let i = 0; i < src.data.length; i += 4) {
    const w = src.data[i + 3] / 255;
    r += src.data[i] * w;
    g += src.data[i + 1] * w;
    b += src.data[i + 2] * w;
    a += w;
  }
  return [r / a, g / a, b / a];
}

function sample(src: Raster, u: number, v: number): [number, number, number, number] {
  const fx = u * src.width - 0.5;
  const fy = v * src.height - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (x: number, y: number): [number, number, number, number] => {
    const px = clamp(x, 0, src.width - 1);
    const py = clamp(y, 0, src.height - 1);
    const i = (py * src.width + px) * 4;
    const a = src.data[i + 3] / 255;
    // Premultiplied, so transparent edge pixels never darken the cloth.
    return [src.data[i] * a, src.data[i + 1] * a, src.data[i + 2] * a, a];
  };
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  const mix = (i: number): number =>
    (a[i] * (1 - tx) + b[i] * tx) * (1 - ty) + (c[i] * (1 - tx) + d[i] * tx) * ty;
  return [mix(0), mix(1), mix(2), mix(3)];
}

/**
 * Warp the source flag into the wavy cloth bitmap. `scale` is device pixels per CSS
 * pixel. The hoist edge wraps the stick; the other three edges get a sub-pixel
 * softness so the cloth never looks like a sticker.
 */
export function renderCloth(
  src: Raster,
  outW: number,
  outH: number,
  clothH: number,
  scale = 3,
): Raster {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const clothW = outW / scale;
  const clothHCss = clothH / scale;
  const soft = 0.55 * scale;
  const srcMean = meanColour(src);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumA = 0;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const u = (x + 0.5) / outW;
      const dy = waveAt(u) * scale;
      const v = (y + 0.5 - dy) / clothH;
      if (v < 0 || v >= 1) continue;
      const cover =
        clamp((outW - 1 - x) / soft, 0, 1) *
        clamp((y + 0.5 - dy) / soft, 0, 1) *
        clamp((dy + clothH - 1 - y) / soft, 0, 1);
      if (cover <= 0) continue;
      const [pr, pg, pb, pa] = sample(src, u, v);
      if (pa <= 0) continue;
      const shade = 1 + clothShade(u, v) + hemShade(u, v, clothW, clothHCss);
      const i = (y * outW + x) * 4;
      const alpha = pa * cover;
      out[i] = (pr / pa) * shade;
      out[i + 1] = (pg / pa) * shade;
      out[i + 2] = (pb / pa) * shade;
      out[i + 3] = alpha * 255;
      sumR += out[i] * alpha;
      sumG += out[i + 1] * alpha;
      sumB += out[i + 2] * alpha;
      sumA += alpha;
    }
  }
  // Cloth lighting is deliberately uneven, and highlights on white clip at 255. That
  // can bias one colour band more than another, so calibrate the bake back to the
  // source mean. The gains stay within a few percent and only correct lighting; the
  // printed flag itself is never tinted.
  if (sumA > 0) {
    const gain = (source: number, baked: number): number =>
      clamp(source / Math.max(1, baked), 0.94, 1.06);
    const gr = gain(srcMean[0], sumR / sumA);
    const gg = gain(srcMean[1], sumG / sumA);
    const gb = gain(srcMean[2], sumB / sumA);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = out[i] * gr;
      out[i + 1] = out[i + 1] * gg;
      out[i + 2] = out[i + 2] * gb;
    }
  }
  return { data: out, width: outW, height: outH };
}
