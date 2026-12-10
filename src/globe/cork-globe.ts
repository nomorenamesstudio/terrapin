// The shared cork globe: a displaced cork sphere with the painterly paint composited
// on the terrain itself. Zen and Speedrun's Cork style both use this renderer, so the
// two looks and the judged polygons can never drift apart.
//
// A screen-space country id (rasterised from the judged meshes with no antialiasing)
// gates the paint, the unplayable tint and the inked borders, so coverage is exact on
// any relief and the cost does not grow with painted countries.
import * as THREE from 'three';
import { MAX_ZOOM } from './controls';
import { lonLatToVec, vecToLonLat } from './mesh';
import type { CountryGroup, MeshData, PreparedGeometry } from './prepare';
import { setupStep } from './progress';
import { safeCameraDistance } from '../zen/camera';
import {
  ZEN_CORK_ALBEDO_URL,
  ZEN_CORK_NORMAL_URL,
  ZEN_HEIGHT_URL,
  ZEN_MIN_ZOOM,
  ZEN_NORMAL_URL,
  ZEN_PAINT_URL,
} from '../zen/config';
import { createZenMaterials } from '../zen/cork';
import { refineInWorker } from './refine';
import { zenFacetLevelForZoom } from '../zen/relief';
import { decodeHeightPixels, heightAt, surfaceRadius } from '../zen/height';
import type { HeightField } from '../zen/height';
import { paintReveal, advanceReveal } from '../zen/paint';
import type { PaintReveal } from '../zen/paint';
import type { Country, LonLat, View } from '../types';
import type { CrimeaChoice } from '../worldview';
import type { ResolvedTheme } from '../settings';

const STATE_WIDTH = 512;
// Two RGBA32 texels per country: the pin and reveal radius, then its shape and wetness.
const STATE_TEXELS = 2;
// One byte per country id in the playable mask.
const PLAYABLE_WIDTH = 256;

type PaintRecord = {
  pin: [number, number, number];
  reveal: PaintReveal;
  start: number | null;
  done: boolean;
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

async function bitmapOf(url: string): Promise<ImageBitmap> {
  const res = await fetch(new URL(url, document.baseURI).href);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
  return createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
}

function textureOf(canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace, mipmaps: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.colorSpace = colorSpace;
  // ImageBitmap uploads ignore UNPACK_FLIP_Y on some drivers, so upload a canvas:
  // with flipY true, v=0 samples the south row and v=1 the north row, as the sphere
  // UVs expect.
  texture.flipY = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = mipmaps;
  return texture;
}

function canvasFromBitmap(bitmap: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  return canvas;
}

function fieldFromCanvas(canvas: HTMLCanvasElement): HeightField {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return decodeHeightPixels(pixels, canvas.width, canvas.height, 4);
}

/**
 * The displaced sphere and the height of that exact mesh. The mesh only samples the
 * height map at its grid nodes, so on a coarse grid (Speedrun) the drawn surface is
 * smoother than the map. Everything that must sit on the surface (country ids, pins,
 * the camera) reads `radiusAt`, which interpolates the same nodes; reading the raw map
 * instead floats them off the terrain, worst on small islands when zoomed in.
 */
export function displacedSphere(
  field: HeightField,
  segments: number,
  rings: number,
  flat = false,
): { geometry: THREE.BufferGeometry; radiusAt(lon: number, lat: number): number } {
  const geometry = new THREE.SphereGeometry(1, segments, rings).rotateY(-Math.PI / 2);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const stride = segments + 1;
  const node = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    const [lon, lat] = vecToLonLat([v.x, v.y, v.z]);
    const r = flat ? 1 : surfaceRadius(heightAt(field, lon, lat));
    node[i] = r;
    position.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  // Longitude runs uniformly along a row; find where it starts and which way it goes.
  const mid = Math.floor(rings / 2) * stride;
  const lonOf = (i: number): number => {
    v.fromBufferAttribute(position, i).normalize();
    return vecToLonLat([v.x, v.y, v.z])[0];
  };
  const lon0 = lonOf(mid);
  const dir = Math.sign(((lonOf(mid + 1) - lon0 + 540) % 360) - 180) || 1;
  const radiusAt = (lon: number, lat: number): number => {
    const fy = Math.min(rings, Math.max(0, ((90 - lat) / 180) * rings));
    const fx = ((((lon - lon0) * dir) / 360) * segments) % segments;
    const gx = fx < 0 ? fx + segments : fx;
    const y0 = Math.min(rings - 1, Math.floor(fy));
    const x0 = Math.min(segments - 1, Math.floor(gx));
    const ty = fy - y0;
    const tx = gx - x0;
    const at = (x: number, y: number): number => node[y * stride + x];
    return (
      (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
      (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
    );
  };
  return { geometry, radiusAt };
}

/**
 * The id pass uses the judged country meshes, displaced with the same height field
 * as the terrain, so it projects onto exactly the same surface. The microstate lift
 * is already in the prepared positions.
 */
async function idGeometry(
  group: CountryGroup,
  radiusAt: (lon: number, lat: number) => number,
  idByCode: Map<string, number>,
  maxEdge: number,
  flat: boolean,
): Promise<THREE.BufferGeometry> {
  const mesh: MeshData = group.mesh;
  const rawIds = new Float32Array(mesh.positions.length / 3);
  for (const range of group.ranges)
    rawIds.fill(idByCode.get(range.code) ?? 0, range.start, range.start + range.count);
  // A country triangle only has its outline's vertices, so its inside would be a flat
  // chord under the terrain's relief and the fill would slide against the terrain when
  // the camera is far from it. Splitting long edges lets inner points follow the surface.
  const { positions, ids, indices } = await refineInWorker(mesh.positions, rawIds, mesh.indices, maxEdge);
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    v.set(positions[i], positions[i + 1], positions[i + 2]);
    const length = v.length();
    const [lon, lat] = vecToLonLat([v.x / length, v.y / length, v.z / length]);
    if (flat) {
      // Flat globe: sit exactly on the sphere. Any lift slides the fill against the
      // terrain by lift over camera height, a large share of the screen on an island.
      // The id shader's horizon test has its own tolerance for low coastal islands.
      positions[i] /= length;
      positions[i + 1] /= length;
      positions[i + 2] /= length;
    } else {
      // Zen: just outside the terrain, and the microstate lift stays so a hosted
      // microstate is never covered by its host's relief.
      const r = Math.max(radiusAt(lon, lat), 1.0001);
      positions[i] *= r;
      positions[i + 1] *= r;
      positions[i + 2] *= r;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aId', new THREE.BufferAttribute(ids, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

export type CorkGlobe = {
  setView(v: View): void;
  getView(): View;
  setBordersVisible(b: boolean): void;
  setMicrostatesEnlarged(b: boolean): void;
  setPlayable(codes: ReadonlySet<string>): void;
  setCountries(countries: Country[]): void;
  setCrimea(choice: CrimeaChoice): void;
  setStartView(v: View): void;
  setTheme(theme: ResolvedTheme): void;
  fillCountry(code: string): void;
  clearFill(code: string): void;
  paint(code: string, pin: LonLat): void;
  finishPaint(): void;
  /** Testing hook: pin the active reveal at an age so screenshots can show mid-spread. */
  holdPaint(ageMs: number): void;
  reset(): void;
  surfaceHeight(lon: number, lat: number): number;
  elevationAt(lon: number, lat: number): number;
  cameraDistance(): number;
  painted(): number;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  /** One offscreen frame at card size and view for the share card; the live view is restored. */
  renderCard(
    width: number,
    height: number,
    view: View,
    theme: ResolvedTheme,
  ): { canvas: HTMLCanvasElement; project(p: LonLat): { x: number; y: number; visible: boolean } };
  /** Testing hook: ids sampled from the screen-space id pass. */
  idGrid(cols: number, rows: number, box?: { x: number; y: number; w: number; h: number }): number[];
  render(): void;
  snapshot(): string;
  onReset(cb: () => void): void;
  stats(): { renderer: string; triangles: number; calls: number; textures: number };
  dispose(): void;
};

export type CorkGlobeOptions = {
  // Zen opens at 0.1; Speedrun keeps its own closest approach so true-size
  // microstates stay reachable on Hard.
  minZoom?: number;
  // A flat sphere: the relief is shaded from the maps but not raised. Speedrun uses
  // this, because raised land slides against the flat country fills and borders when
  // zoomed onto small islands far from the screen centre.
  flat?: boolean;
  // The displaced sphere is the whole triangle budget. Speedrun uses a lower grid
  // than Zen and keeps the baked normal map for the small relief that grid loses.
  segments?: number;
  rings?: number;
  // Zen's paint reveal advances on its own animation frame; Speedrun fills instantly.
  animate?: boolean;
  theme?: ResolvedTheme;
  crimea?: CrimeaChoice;
  vatican?: boolean;
  // Speedrun greys countries outside the active region. Zen keeps every country natural.
  grayUnplayable?: boolean;
  bordersVisible?: boolean;
  microstatesEnlarged?: boolean;
  startView?: View;
  // Speedrun's Hard keeps coasts but drops country lines, so its coast ink can be a
  // little lighter than Zen's.
  coastStrength?: number;
};

export async function createCorkGlobe(
  canvas: HTMLCanvasElement,
  countries: Country[],
  prepared: PreparedGeometry,
  opts: CorkGlobeOptions = {},
): Promise<CorkGlobe> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.001, 10);
  camera.up.set(0, 1, 0);

  let field: HeightField;
  let heightTexture: THREE.Texture;
  let normalTexture: THREE.Texture;
  let paintTexture: THREE.Texture;
  let corkAlbedoTexture: THREE.Texture;
  let corkNormalTexture: THREE.Texture;
  try {
    const [heightBitmap, normalBitmap, paintBitmap, corkAlbedoBitmap, corkNormalBitmap] =
      await Promise.all([
        bitmapOf(ZEN_HEIGHT_URL),
        bitmapOf(ZEN_NORMAL_URL),
        bitmapOf(ZEN_PAINT_URL),
        bitmapOf(ZEN_CORK_ALBEDO_URL),
        bitmapOf(ZEN_CORK_NORMAL_URL),
      ]);
    await setupStep('download');
    const heightCanvas = canvasFromBitmap(heightBitmap);
    field = fieldFromCanvas(heightCanvas);
    heightTexture = textureOf(heightCanvas, THREE.NoColorSpace, true);
    await setupStep('height map');
    normalTexture = textureOf(canvasFromBitmap(normalBitmap), THREE.NoColorSpace, true);
    paintTexture = textureOf(canvasFromBitmap(paintBitmap), THREE.SRGBColorSpace, true);
    await setupStep('normal + paint maps');
    paintTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    corkAlbedoTexture = textureOf(canvasFromBitmap(corkAlbedoBitmap), THREE.SRGBColorSpace, true);
    corkNormalTexture = textureOf(canvasFromBitmap(corkNormalBitmap), THREE.NoColorSpace, true);
    // The cork tiles repeat in both directions: they are projected triplanar.
    for (const texture of [corkAlbedoTexture, corkNormalTexture]) {
      texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
  } catch (error) {
    // A failed texture fetch must not leave a live WebGL context behind.
    renderer.forceContextLoss();
    renderer.dispose();
    throw error;
  }

  // Screen-space country id. One pixel per drawing-buffer pixel, nearest sampled,
  // rendered without multisampling so the mask has hard edges.
  const idTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  idTarget.texture.colorSpace = THREE.NoColorSpace;

  if (countries.length > 254) throw new Error('Cork id pass supports at most 254 countries');
  let countryByCode = new Map(countries.map((c) => [c.code, c]));
  const idByCode = new Map(countries.map((c, i) => [c.code, i + 1]));

  const stateData = new Float32Array(STATE_WIDTH * 4);
  const stateTexture = new THREE.DataTexture(stateData, STATE_WIDTH, 1, THREE.RGBAFormat, THREE.FloatType);
  stateTexture.minFilter = THREE.NearestFilter;
  stateTexture.magFilter = THREE.NearestFilter;
  stateTexture.generateMipmaps = false;
  stateTexture.needsUpdate = true;

  const playableData = new Uint8Array(PLAYABLE_WIDTH * 4);
  for (let i = 0; i < PLAYABLE_WIDTH; i++) playableData[i * 4] = 255;
  const playableTexture = new THREE.DataTexture(
    playableData,
    PLAYABLE_WIDTH,
    1,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  playableTexture.minFilter = THREE.NearestFilter;
  playableTexture.magFilter = THREE.NearestFilter;
  playableTexture.generateMipmaps = false;
  playableTexture.needsUpdate = true;

  const idMaterial = new THREE.ShaderMaterial({
    uniforms: { uCamera: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `
      attribute float aId;
      varying float vId;
      varying vec3 vWorld;
      void main() {
        vId = aId;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCamera;
      varying float vId;
      varying vec3 vWorld;
      void main() {
        // Exact horizon against the unit sphere: a point is visible only on the
        // camera's side of the tangent plane (p . camera > 1). Without this the id
        // pass draws countries just past the limb, and their borders/paint leak
        // onto the near side. Depth alone ties right at the horizon.
        if (dot(vWorld, uCamera) < 0.9999) discard;
        gl_FragColor = vec4(vId / 255.0, 0.0, 0.0, 1.0);
      }
    `,
    depthTest: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });
  const { geometry: sphereGeometry, radiusAt } = displacedSphere(
    field,
    opts.segments ?? 768,
    opts.rings ?? 384,
    opts.flat ?? false,
  );
  await setupStep('relief sphere');
  const idScene = new THREE.Scene();
  const idGroup = async (group: CountryGroup): Promise<{ geometry: THREE.BufferGeometry; mesh: THREE.Mesh }> => {
    const geometry = await idGeometry(group, radiusAt, idByCode, Math.PI / (opts.rings ?? 384), opts.flat ?? false);
    return { geometry, mesh: new THREE.Mesh(geometry, idMaterial) };
  };
  // All six id meshes refine in workers at once; the main thread stays free meanwhile.
  const [idLand, idMicroBase, idMicroEnlarged, idMicroWithoutVa, idUkraine, idRussia] = await Promise.all([
    idGroup(prepared.land),
    idGroup(prepared.micro.base),
    idGroup(prepared.micro.enlarged),
    idGroup(prepared.micro.withoutVa),
    idGroup(prepared.crimea.ukraine),
    idGroup(prepared.crimea.russia),
  ]);
  // added in a fixed order, whichever worker finished first
  for (const g of [idLand, idMicroBase, idMicroEnlarged, idMicroWithoutVa, idUkraine, idRussia]) idScene.add(g.mesh);
  await setupStep('country id meshes');
  const idGeometries = [
    idLand.geometry,
    idMicroBase.geometry,
    idMicroEnlarged.geometry,
    idMicroWithoutVa.geometry,
    idUkraine.geometry,
    idRussia.geometry,
  ];

  const materials = createZenMaterials(
    heightTexture,
    normalTexture,
    paintTexture,
    idTarget.texture,
    STATE_WIDTH,
    stateTexture,
    corkAlbedoTexture,
    corkNormalTexture,
  );
  materials.cork.uniforms.uPlayableMap = { value: playableTexture };
  materials.cork.uniforms.uGreyUnplayable = { value: opts.grayUnplayable ? 1 : 0 };
  materials.cork.uniforms.uBordersVisible = { value: opts.bordersVisible === false ? 0 : 1 };
  materials.cork.uniforms.uCoastStrength = { value: opts.coastStrength ?? 0.62 };

  const sphere = new THREE.Mesh(sphereGeometry, materials.cork);
  scene.add(sphere);
  // Upload the textures and compile the shaders now, one step at a time, so the first
  // frame does not freeze the loading screen. compileAsync uses parallel compile where
  // the browser has it.
  for (const t of [heightTexture, normalTexture, paintTexture, corkAlbedoTexture, corkNormalTexture]) {
    renderer.initTexture(t);
    await setupStep('texture upload');
  }
  await renderer.compileAsync(scene, camera);
  await setupStep('shader compile');

  const paints = new Map<string, PaintRecord>();
  const active = new Set<string>();
  const minZoom = opts.minZoom ?? ZEN_MIN_ZOOM;
  let startView: View = { ...(opts.startView ?? { lon: 10, lat: 48, zoom: 1.5 }) };
  let view: View = { ...startView };
  let dirty = true;
  let idDirty = true;
  let cardSize: { w: number; h: number } | null = null; // set only while a share card renders
  let lastW = 0;
  let lastH = 0;
  let theme: ResolvedTheme = opts.theme ?? 'dark';
  let bordersVisible = opts.bordersVisible !== false;
  let microstatesEnlarged = opts.microstatesEnlarged !== false;
  let vatican = opts.vatican ?? true;
  let crimea: CrimeaChoice = opts.crimea ?? 'ukraine';

  // Two id passes. The first draws the normal countries against the horizon. The
  // second clears depth and draws the microstates against the same horizon but not
  // against their host's terrain, so a playable microstate can never hide behind
  // France or Italy while the far side stays culled.
  const idVisibility = (micro: boolean): void => {
    idLand.mesh.visible = !micro;
    idUkraine.mesh.visible = !micro && crimea === 'ukraine';
    idRussia.mesh.visible = !micro && crimea === 'russia';
    idMicroBase.mesh.visible = micro && !microstatesEnlarged;
    idMicroEnlarged.mesh.visible = micro && microstatesEnlarged && vatican;
    idMicroWithoutVa.mesh.visible = micro && microstatesEnlarged && !vatican;
  };
  idVisibility(false);

  const writeState = (code: string, radius: number, wet: number): void => {
    const id = idByCode.get(code);
    const record = paints.get(code);
    if (id === undefined || !record) return;
    const i = id * STATE_TEXELS * 4;
    stateData[i] = record.pin[0];
    stateData[i + 1] = record.pin[1];
    stateData[i + 2] = record.pin[2];
    stateData[i + 3] = radius;
    stateData[i + 4] = record.reveal.maxAngle;
    stateData[i + 5] = record.reveal.feather;
    stateData[i + 6] = record.reveal.noise;
    stateData[i + 7] = wet;
    stateTexture.needsUpdate = true;
  };

  const updatePaints = (now: number): boolean => {
    let moving = false;
    for (const code of active) {
      const record = paints.get(code)!;
      const step = advanceReveal(record, now);
      writeState(code, step.radius, step.wet);
      if (step.done) record.done = true;
      else moving = true;
    }
    for (const code of active) if (paints.get(code)!.done) active.delete(code);
    return moving;
  };

  // The sun is a warm raking light in camera space. Light theme keeps the same
  // direction but lifts the ambient and cools the sun a little, so cork reads as
  // material in daylight instead of a lit artifact on a dark shelf.
  const applyTheme = (): void => {
    const light = theme === 'light';
    const u = materials.cork.uniforms;
    (u.uSunColor.value as THREE.Color)
      .set(light ? '#fff7ea' : '#fff5e6')
      .convertSRGBToLinear();
    (u.uAmbUp.value as THREE.Color)
      .set(light ? '#f7efe2' : '#efe6d6')
      .convertSRGBToLinear();
    (u.uAmbDown.value as THREE.Color)
      .set(light ? '#c3b49d' : '#b9ab95')
      .convertSRGBToLinear();
    (u.uBorderColor.value as THREE.Color)
      .set(light ? '#3a2818' : '#2b1a0d')
      .convertSRGBToLinear();
    dirty = true;
  };
  applyTheme();

  const applyCamera = (): void => {
    const distance = safeCameraDistance(view.zoom, [view.lon, view.lat], (lon, lat) =>
      radiusAt(lon, lat),
    );
    const dir = lonLatToVec([view.lon, view.lat]);
    camera.position.set(dir[0] * distance, dir[1] * distance, dir[2] * distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    // The near plane must stay clear of the surface even when the camera has been
    // pushed up over a peak; 5% of the distance above the mean sphere is safe there.
    camera.near = Math.max(5e-5, (distance - 1) * 0.05);
    camera.far = distance + 1.05;
    camera.updateProjectionMatrix();

    // A low warm sun in camera space, upper-left: consistent raking light at every
    // aim point, with the centre of the view at a shallow angle to it.
    const forward = camera.position.clone().normalize().negate();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    materials.sun
      .copy(right)
      .multiplyScalar(-0.82)
      .addScaledVector(up, 0.44)
      .addScaledVector(camera.position.clone().normalize(), 0.28)
      .normalize();
    (materials.cork.uniforms.uZoom as THREE.IUniform).value = view.zoom;
    (materials.cork.uniforms.uBordersVisible as THREE.IUniform).value = bordersVisible ? 1 : 0;
    (idMaterial.uniforms.uCamera.value as THREE.Vector3).copy(camera.position);
    (materials.cork.uniforms.uFacetLevel as THREE.IUniform).value = zenFacetLevelForZoom(
      view.zoom,
      cardSize?.h ?? (canvas.clientHeight || 844),
    );
  };

  const renderFrame = (): void => {
    const w = cardSize?.w ?? canvas.clientWidth;
    const h = cardSize?.h ?? canvas.clientHeight;
    if (w === 0 || h === 0) return;
    if (w !== lastW || h !== lastH) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
      idTarget.setSize(buffer.x, buffer.y);
      (materials.cork.uniforms.uIdResolution as THREE.IUniform).value = buffer;
      // About 1.8 CSS px of ink.
      (materials.cork.uniforms.uBorderPx as THREE.IUniform).value = Math.max(
        1,
        0.9 * renderer.getPixelRatio(),
      );
      lastW = w;
      lastH = h;
      idDirty = true;
      dirty = true;
    }
    applyCamera();
    renderer.info.reset();
    if (idDirty) {
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(idTarget);
      renderer.clear();
      idVisibility(false);
      renderer.render(idScene, camera);
      // Keep the colour just written, reset depth, then let microstates win over
      // their host's terrain; the id shader's horizon test still hides the far side.
      renderer.clearDepth();
      idVisibility(true);
      renderer.render(idScene, camera);
      renderer.setRenderTarget(null);
      renderer.autoClear = autoClear;
      idDirty = false;
    }
    renderer.render(scene, camera);
    dirty = false;
  };

  let raf = 0;
  const frame = (now: number): void => {
    const moving = updatePaints(now);
    if (dirty || moving) renderFrame();
    raf = requestAnimationFrame(frame);
  };
  if (opts.animate !== false) raf = requestAnimationFrame(frame);
  const projectWith = (
    cam: THREE.PerspectiveCamera,
    w: number,
    h: number,
    p: LonLat,
  ): { x: number; y: number; visible: boolean } => {
    const r = radiusAt(p[0], p[1]);
    const dir = lonLatToVec(p);
    const visible = dir[0] * cam.position.x + dir[1] * cam.position.y + dir[2] * cam.position.z > r;
    const v = new THREE.Vector3(dir[0] * r, dir[1] * r, dir[2] * r).project(cam);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible: visible && v.z < 1 };
  };
  const resetCallbacks: (() => void)[] = [];

  const centreOf = (country: Country): LonLat => {
    let minX = 180;
    let minY = 90;
    let maxX = -180;
    let maxY = -90;
    for (const poly of country.polygons)
      for (const ring of poly)
        for (const [lon, lat] of ring) {
          minX = Math.min(minX, lon);
          minY = Math.min(minY, lat);
          maxX = Math.max(maxX, lon);
          maxY = Math.max(maxY, lat);
        }
    return [(minX + maxX) / 2, (minY + maxY) / 2];
  };

  return {
    setView(v: View): void {
      view = {
        lon: wrapLon(v.lon),
        lat: clamp(v.lat, -89, 89),
        zoom: clamp(v.zoom, minZoom, MAX_ZOOM),
      };
      idDirty = true;
      dirty = true;
    },
    getView(): View {
      return { ...view };
    },
    setBordersVisible(b: boolean): void {
      bordersVisible = b;
      (materials.cork.uniforms.uBordersVisible as THREE.IUniform).value = b ? 1 : 0;
      dirty = true;
    },
    setMicrostatesEnlarged(b: boolean): void {
      microstatesEnlarged = b;
      idVisibility(false);
      idDirty = true;
      dirty = true;
    },
    setPlayable(codes: ReadonlySet<string>): void {
      vatican = codes.has('VA');
      playableData.fill(0);
      for (const [code, id] of idByCode) playableData[id * 4] = codes.has(code) ? 255 : 0;
      playableTexture.needsUpdate = true;
      idVisibility(false);
      idDirty = true;
      dirty = true;
    },
    setCountries(next: Country[]): void {
      countryByCode = new Map(next.map((c) => [c.code, c]));
    },
    setCrimea(choice: CrimeaChoice): void {
      crimea = choice;
      idVisibility(false);
      idDirty = true;
      dirty = true;
    },
    setStartView(v: View): void {
      startView = { ...v };
      view = { ...v };
      idDirty = true;
      dirty = true;
    },
    setTheme(next: ResolvedTheme): void {
      theme = next;
      applyTheme();
    },
    fillCountry(code: string): void {
      const country = countryByCode.get(code);
      if (!country) return;
      const pin = centreOf(country);
      const reveal = paintReveal(country, pin);
      paints.set(code, { pin: lonLatToVec(pin), reveal, start: Number.NEGATIVE_INFINITY, done: true });
      active.delete(code);
      writeState(code, reveal.maxAngle, 0);
      dirty = true;
    },
    clearFill(code: string): void {
      paints.delete(code);
      active.delete(code);
      const id = idByCode.get(code);
      if (id === undefined) return;
      stateData.fill(0, id * STATE_TEXELS * 4, (id + 1) * STATE_TEXELS * 4);
      stateTexture.needsUpdate = true;
      dirty = true;
    },
    paint(code: string, pin: LonLat): void {
      const country = countryByCode.get(code);
      if (!country) return;
      const reveal = paintReveal(country, pin);
      const record = paints.get(code);
      const state =
        record ?? { pin: lonLatToVec(pin), reveal, start: null as number | null, done: false };
      state.pin = lonLatToVec(pin);
      state.reveal = reveal;
      if (!record) paints.set(code, state);
      const reduced =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        state.start = Number.NEGATIVE_INFINITY;
        state.done = true;
        active.delete(code);
        writeState(code, reveal.maxAngle, 0);
      } else {
        // Start the clock at the next frame that actually draws it, never at the tap.
        state.start = null;
        state.done = false;
        writeState(code, 0, 1);
        active.add(code);
      }
      dirty = true;
    },
    finishPaint(): void {
      for (const code of active) {
        const record = paints.get(code)!;
        record.start = Number.NEGATIVE_INFINITY;
        writeState(code, record.reveal.maxAngle, 0);
        record.done = true;
      }
      active.clear();
      dirty = true;
    },
    holdPaint(ageMs: number): void {
      for (const code of active) {
        const record = paints.get(code)!;
        const step = advanceReveal({ start: -ageMs, reveal: record.reveal, done: false }, 0);
        writeState(code, step.radius, step.wet);
        record.done = true;
      }
      active.clear();
      dirty = true;
    },
    reset(): void {
      paints.clear();
      active.clear();
      stateData.fill(0);
      stateTexture.needsUpdate = true;
      view = { ...startView };
      dirty = true;
      idDirty = true;
      for (const cb of resetCallbacks) cb();
    },
    surfaceHeight(lon: number, lat: number): number {
      return radiusAt(lon, lat);
    },
    elevationAt(lon: number, lat: number): number {
      return heightAt(field, lon, lat);
    },
    cameraDistance(): number {
      return camera.position.length();
    },
    painted(): number {
      return paints.size;
    },
    project(p: LonLat): { x: number; y: number; visible: boolean } {
      return projectWith(camera, canvas.clientWidth, canvas.clientHeight, p);
    },
    renderCard(width, height, v, cardTheme) {
      const live = { view, theme };
      cardSize = { w: width, h: height };
      view = { ...v };
      theme = cardTheme;
      applyTheme();
      try {
        renderFrame();
        // copy in the same task, before the drawing buffer is cleared
        const out = document.createElement('canvas');
        out.width = width;
        out.height = height;
        out.getContext('2d')!.drawImage(renderer.domElement, 0, 0, width, height);
        const cam = camera.clone();
        return { canvas: out, project: (p: LonLat) => projectWith(cam, width, height, p) };
      } finally {
        cardSize = null;
        view = live.view;
        theme = live.theme;
        applyTheme();
        renderFrame(); // back to the live size and view before the next paint
      }
    },
    idGrid(cols: number, rows: number, box?: { x: number; y: number; w: number; h: number }): number[] {
      if (idDirty) renderFrame();
      const width = idTarget.width;
      const height = idTarget.height;
      const pixels = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(idTarget, 0, 0, width, height, pixels);
      const cw = Math.max(1, canvas.clientWidth);
      const ch = Math.max(1, canvas.clientHeight);
      const rect = box ?? { x: 0, y: 0, w: cw, h: ch };
      const out: number[] = [];
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const cssX = rect.x + ((c + 0.5) / cols) * rect.w;
          const cssY = rect.y + ((r + 0.5) / rows) * rect.h;
          const x = Math.min(width - 1, Math.max(0, Math.floor((cssX / cw) * width)));
          const y = Math.min(height - 1, Math.max(0, Math.floor((1 - cssY / ch) * height)));
          out.push(pixels[(y * width + x) * 4]);
        }
      return out;
    },
    render(): void {
      dirty = true;
      renderFrame();
    },
    snapshot(): string {
      dirty = true;
      renderFrame();
      return canvas.toDataURL('image/png');
    },
    onReset(cb: () => void): void {
      resetCallbacks.push(cb);
    },
    stats(): { renderer: string; triangles: number; calls: number; textures: number } {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : gl.getParameter(gl.RENDERER),
        triangles: renderer.info.render.triangles,
        calls: renderer.info.render.calls,
        textures: renderer.info.memory.textures,
      };
    },
    dispose(): void {
      cancelAnimationFrame(raf);
      for (const geometry of idGeometries) geometry.dispose();
      idMaterial.dispose();
      idTarget.dispose();
      stateTexture.dispose();
      playableTexture.dispose();
      sphere.geometry.dispose();
      materials.cork.dispose();
      heightTexture.dispose();
      normalTexture.dispose();
      paintTexture.dispose();
      corkAlbedoTexture.dispose();
      corkNormalTexture.dispose();
      // Release the context now rather than waiting for GC: repeated style switches
      // must never approach the browser's small WebGL context limit.
      renderer.forceContextLoss();
      renderer.dispose();
    },
  };
}
