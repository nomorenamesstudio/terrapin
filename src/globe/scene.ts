// The three.js scene, in the Atlas look: a starry sky sphere, a warm rim glow, a
// bathymetry-textured ocean sphere and one merged land mesh per shape set (one draw
// call for the whole world), with planted countries tinted by a small overlay mesh.
// The camera always looks at the globe centre, so the screen centre is exactly
// [view.lon, view.lat] and the hit test needs no raycast.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { FOV_DEG, MAX_ZOOM, MIN_ZOOM, START_VIEW } from './controls';
import { oceanGeometry, buildCountryMesh, lonLatToVec } from './mesh';
import { chunkBorders, detailedBorders, overviewBorders } from './borders';
import { landGroups } from './land';
import { MICROSTATES } from '../types';
import type { Country, LonLat, View, WorldData } from '../types';

const SPACE = '#02040a';
const OCEAN_TEX = './textures/ocean.jpg';
const LAND_TEX = './textures/land.jpg';
const BORDER = '#5c4529';
const BORDER_WIDTH_PX = 1.5;
// Drawn-border detail by zoom: the tolerance is picked to keep the polyline's
// drawn segments a couple of pixels long, so the fat line never turns into beads.
// Below the last band the exact judged rings are drawn from 10 degree detail cells,
// which the frustum culls.
const BORDER_BANDS = [
  { minZoom: 0.8, tolerance: 0.15 },
  { minZoom: 0.3, tolerance: 0.06 },
] as const;
const FILL = '#cc523a'; // brick red
const FILL_OPACITY = 0.65;
const GLOW = '235,215,160';
// Depth order at the surface: planted tint, then borders. Microstates are drawn a
// hair above their hosts so they sit on top without z-fighting; at the zoom levels
// they matter, the parallax is sub-pixel.
const FILL_LIFT = 1.00008;
const BORDER_LIFT = 1.00012;
const MICRO_LIFT = 1.0002;
const MICRO_FILL_LIFT = 1.00025;
const MICRO_BORDER_LIFT = 1.0003;

export function createGlobe(
  canvas: HTMLCanvasElement,
  data: WorldData,
): {
  setView(v: View): void;
  getView(): View;
  setBordersVisible(b: boolean): void;
  setMicrostatesEnlarged(b: boolean): void;
  fillCountry(code: string): void;
  reset(): void;
  render(): void;
  ready: Promise<void>;
  snapshot(): string;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  renderCard(
    width: number,
    height: number,
    view: View,
  ): {
    canvas: HTMLCanvasElement;
    project(p: LonLat): { x: number; y: number; visible: boolean };
  };
  onReset(cb: () => void): void;
  stats(): { calls: number; triangles: number };
} {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  // One shared fat-line material: screen-space width, so borders stay readable at
  // every zoom on phone pixel densities. Resolution is updated on resize.
  const borderMaterial = new LineMaterial({
    color: BORDER,
    linewidth: BORDER_WIDTH_PX,
    transparent: true,
    alphaToCoverage: true,
  });
  // The addon extends every segment by half a line width at both ends. With the
  // dense judged rings that reads as beads on a phone; butt joins let the same
  // geometry draw as one smooth stroke.
  borderMaterial.vertexShader = borderMaterial.vertexShader
    .replace('offset += - dir;', '')
    .replace('offset += dir;', '');
  borderMaterial.resolution.set(1, 1);

  const scene = new THREE.Scene();
  // The starry sky is the scene background (equirectangular canvas), not a sphere:
  // a background never fights the depth range, so the tight near/far planes below
  // cannot clip it away.
  scene.background = starTexture();

  // Depth span is set per frame from the zoom (near/far hug the visible surface),
  // which keeps land-over-ocean precise at the limb without a log depth buffer.
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, MIN_ZOOM / 5, MAX_ZOOM + 2.05);

  // A second renderer draws the share card offscreen at full size: the live canvas is
  // never resized, so making the image cannot change what is on screen.
  const cardCanvas = document.createElement('canvas');
  let cardRenderer: THREE.WebGLRenderer | null = null;
  const cardCamera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 10);

  const placeCamera = (cam: THREE.PerspectiveCamera, v: View): void => {
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom));
    const distance = 1 + zoom;
    // Near/far from the current zoom: the depth range hugs the visible surface, so
    // land-over-ocean stays crisp at the limb at every zoom.
    cam.near = Math.max(5e-5, zoom * 0.2);
    cam.far = distance + 1.05;
    cam.updateProjectionMatrix();
    cam.position.set(...lonLatToVec([v.lon, v.lat])).multiplyScalar(distance);
    cam.up.set(0, 1, 0); // north up, never rolled
    cam.lookAt(0, 0, 0);
  };

  const projectWith = (
    cam: THREE.PerspectiveCamera,
    width: number,
    height: number,
    p: LonLat,
  ): { x: number; y: number; visible: boolean } => {
    // Horizon test first: a unit-sphere point is visible when its dot with the
    // camera position exceeds 1 (the tangent-plane threshold for |cam| > 1).
    const v = new THREE.Vector3(...lonLatToVec(p));
    const visible = v.dot(cam.position) > 1;
    v.project(cam);
    return {
      x: ((v.x + 1) / 2) * width,
      y: ((1 - v.y) / 2) * height,
      visible: visible && v.z < 1,
    };
  };

  const loader = new THREE.TextureLoader();
  // Textures arrive after the first frame: each one marks the scene dirty, and `ready`
  // lets the caller draw then. A failed load resolves too, so the game never hangs.
  const loads: Promise<void>[] = [];
  const load = (url: string): THREE.Texture => {
    let done = (): void => {};
    loads.push(new Promise<void>((resolve) => (done = resolve)));
    const finish = (): void => {
      dirty = true;
      done();
    };
    return loader.load(url, finish, undefined, finish);
  };
  const landTexture = load(LAND_TEX);
  const oceanTexture = load(OCEAN_TEX);
  for (const t of [landTexture, oceanTexture]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  // Warm glow at the rim: a billboard behind the globe, occluded by it.
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
    }),
  );
  glow.scale.setScalar(2.6);
  glow.renderOrder = -1;
  scene.add(glow);

  // Ocean just under the land so the two never fight for depth.
  scene.add(
    new THREE.Mesh(
      oceanGeometry(0.999),
      new THREE.MeshBasicMaterial({ map: oceanTexture }),
    ),
  );

  // One merged land mesh (and one merged microstate mesh) per shape set: the whole
  // world draws in one call. Borders are fat lines: one merged geometry per zoom band
  // for far views, and detailed sets split into 10 degree cells so the frustum culls
  // the far side and off-screen coasts. The variant set replaces the base by visibility.
  type BorderObjects = { bands: LineSegments2[]; detail: LineSegments2[] };
  type LandSet = {
    land: THREE.Mesh;
    micro: THREE.Mesh;
    borders: BorderObjects;
    microBorders: BorderObjects;
  };
  const fatLine = (segments: Float32Array, lift: number, renderOrder: number): LineSegments2 => {
    const line = new LineSegments2(
      new LineSegmentsGeometry().setPositions(segments),
      borderMaterial,
    );
    line.scale.setScalar(lift);
    line.renderOrder = renderOrder;
    scene.add(line);
    return line;
  };
  const buildBorders = (countries: Country[], lift: number, renderOrder: number): BorderObjects => {
    const bands = BORDER_BANDS.map(({ tolerance }) =>
      fatLine(overviewBorders(countries, tolerance), lift, renderOrder),
    );
    const detail = [...chunkBorders(detailedBorders(countries)).values()].map((segments) =>
      fatLine(segments, lift, renderOrder),
    );
    return { bands, detail };
  };
  const buildSet = (countries: Country[]): LandSet => {
    const plain: Country[] = [];
    const micro: Country[] = [];
    for (const c of countries) (MICROSTATES.has(c.code) ? micro : plain).push(c);
    const land = mergedMesh(plain, landTexture);
    const landMicro = mergedMesh(micro, landTexture);
    landMicro.scale.setScalar(MICRO_LIFT);
    scene.add(land, landMicro);
    return {
      land,
      micro: landMicro,
      borders: buildBorders(plain, BORDER_LIFT, 3),
      microBorders: buildBorders(micro, MICRO_BORDER_LIFT, 4),
    };
  };
  const baseSet = buildSet(data.countries);
  const variantByCode = new Map(data.enlargedMicrostates.map((c) => [c.code, c]));
  // The variant set: identical world except the countries listed in
  // enlargedMicrostates (the six microstates, plus Italy's holes removed).
  const variantSet =
    data.enlargedMicrostates.length > 0
      ? buildSet(data.countries.map((c) => variantByCode.get(c.code) ?? c))
      : null;
  // The variant land set: same countries except the six microstates (enlarged) and
  // Italy (holes removed). Everything else shares geometry with the base set, but
  // merging only needs the differing countries drawn from the same data.
  let microstatesEnlarged = false;

  const fills = new Map<string, THREE.Mesh>();
  const activeCountry = (code: string): Country | undefined => {
    if (!microstatesEnlarged) return data.countries.find((c) => c.code === code);
    return variantByCode.get(code) ?? data.countries.find((c) => c.code === code);
  };

  const objectsOf = (set: LandSet): THREE.Object3D[] => [
    set.land,
    set.micro,
    ...set.borders.bands,
    ...set.borders.detail,
    ...set.microBorders.bands,
    ...set.microBorders.detail,
  ];
  const bandFor = (zoom: number): number => BORDER_BANDS.findIndex((b) => zoom >= b.minZoom);
  let bordersVisible = true;
  let borderBand = bandFor(START_VIEW.zoom);
  const applyVisibility = (): void => {
    const active = variantSet && microstatesEnlarged ? variantSet : baseSet;
    const inactive = variantSet && microstatesEnlarged ? baseSet : variantSet;
    if (inactive) for (const obj of objectsOf(inactive)) obj.visible = false;
    active.land.visible = true;
    active.micro.visible = true;
    for (const group of [active.borders, active.microBorders]) {
      group.bands.forEach((line, i) => (line.visible = bordersVisible && i === borderBand));
      for (const line of group.detail) line.visible = bordersVisible && borderBand === -1;
    }
    dirty = true;
  };
  const applySet = (): void => {
    applyVisibility();
  };
  const resetCallbacks: (() => void)[] = [];

  let view: View = { ...START_VIEW };
  let dirty = true;
  let lastW = 0;
  let lastH = 0;

  const applyView = (): void => {
    placeCamera(camera, view);
  };

  applySet();

  return {
    setView(v: View): void {
      view = v;
      const band = bandFor(v.zoom);
      if (band !== borderBand) {
        borderBand = band;
        applyVisibility();
      } else dirty = true;
    },
    getView(): View {
      return { ...view };
    },
    setBordersVisible(b: boolean): void {
      bordersVisible = b;
      applyVisibility();
    },
    setMicrostatesEnlarged(b: boolean): void {
      microstatesEnlarged = b;
      for (const mesh of fills.values()) mesh.visible = false; // fills belong to one set
      applySet();
    },
    fillCountry(code: string): void {
      const country = activeCountry(code);
      if (!country) return;
      let overlay = fills.get(code);
      if (!overlay) {
        const mesh = mergedMesh([country], landTexture);
        // a see-through wash, so the terrain stays readable under it
        mesh.material = new THREE.MeshBasicMaterial({
          color: FILL,
          transparent: true,
          opacity: FILL_OPACITY,
          depthWrite: false,
        });
        mesh.scale.setScalar(MICROSTATES.has(code) ? MICRO_FILL_LIFT : FILL_LIFT);
        mesh.renderOrder = 2;
        scene.add(mesh);
        fills.set(code, mesh);
        overlay = mesh;
      }
      overlay.visible = true;
      dirty = true;
    },
    reset(): void {
      for (const mesh of fills.values()) mesh.visible = false;
      borderBand = bandFor(START_VIEW.zoom);
      applyVisibility();
      view = { ...START_VIEW };
      dirty = true;
      for (const cb of resetCallbacks) cb();
    },
    render(): void {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return;
      if (w !== lastW || h !== lastH) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        borderMaterial.resolution.set(w, h);
        lastW = w;
        lastH = h;
        dirty = true;
      }
      if (!dirty) return;
      applyView();
      renderer.render(scene, camera);
      dirty = false;
    },
    ready: Promise.all(loads).then(() => undefined),
    snapshot(): string {
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    },
    project(p: LonLat): { x: number; y: number; visible: boolean } {
      return projectWith(camera, canvas.clientWidth, canvas.clientHeight, p);
    },
    renderCard(width: number, height: number, v: View) {
      if (!cardRenderer) {
        cardRenderer = new THREE.WebGLRenderer({
          canvas: cardCanvas,
          antialias: true,
          preserveDrawingBuffer: true, // read back in the same turn as the render
        });
        cardRenderer.setPixelRatio(1);
      }
      cardRenderer.setSize(width, height, false);
      cardCamera.aspect = width / height;
      placeCamera(cardCamera, v);
      // The border band is a whole-scene choice; switch it for this one offscreen
      // frame and put it back before yielding, so the live view never changes.
      const band = bandFor(v.zoom);
      const previousBand = borderBand;
      if (band !== previousBand) {
        borderBand = band;
        applyVisibility();
      }
      const resolution = borderMaterial.resolution.clone();
      borderMaterial.resolution.set(width, height);
      cardRenderer.render(scene, cardCamera);
      borderMaterial.resolution.copy(resolution);
      if (band !== previousBand) {
        borderBand = previousBand;
        applyVisibility();
      }
      return {
        canvas: cardCanvas,
        project: (p: LonLat) => projectWith(cardCamera, width, height, p),
      };
    },
    onReset(cb: () => void): void {
      resetCallbacks.push(cb);
    },
    stats(): { calls: number; triangles: number } {
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    },
  };
}

// One merged mesh from many countries: positions/uvs concatenated, indices offset.
// Each vertex carries `play` = 1 for a playable country, 0 for grey land; the land
// material desaturates the grey vertices, so the whole world stays one draw call.
function mergedMesh(countries: Country[], texture: THREE.Texture): THREE.Mesh {
  const meshes = countries.map((c) => buildCountryMesh(c));
  const totalVerts = meshes.reduce((n, m) => n + m.positions.length / 3, 0);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const play = new Float32Array(totalVerts);
  const indices = new Uint32Array(meshes.reduce((n, m) => n + m.indices.length, 0));
  const playable = new Set(landGroups(countries).playable.map((c) => c.code));
  let vAt = 0;
  let iAt = 0;
  for (let n = 0; n < meshes.length; n++) {
    const m = meshes[n];
    const verts = m.positions.length / 3;
    positions.set(m.positions, vAt * 3);
    uvs.set(m.uvs, vAt * 2);
    play.fill(playable.has(countries[n].code) ? 1 : 0, vAt, vAt + verts);
    for (let i = 0; i < m.indices.length; i++) indices[iAt + i] = m.indices[i] + vAt;
    vAt += verts;
    iAt += m.indices.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('play', new THREE.BufferAttribute(play, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return new THREE.Mesh(geometry, landMaterial(texture));
}

// The painted terrain, desaturated to a flat grey for land outside the playable 46.
// Grey keeps the terrain's luminance, so relief shading still reads, but hue is gone.
function landMaterial(texture: THREE.Texture): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ map: texture });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float play;\nvarying float vPlay;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlay = play;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPlay;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (vPlay < 0.5) {
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = mix(vec3(lum), vec3(0.20, 0.21, 0.22), 0.6) * 0.85;
        }`,
      );
  };
  return material;
}

// Seeded stars as an equirectangular scene background, as in the mockup.
function starTexture(): THREE.Texture {
  const w = 2048;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  x.fillStyle = SPACE;
  x.fillRect(0, 0, w, h);
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 420; i++) {
    x.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.7})`;
    x.fillRect(rnd() * w, rnd() * h, rnd() < 0.04 ? 2 : 1, 1);
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

// The warm rim: a radial halo painted once onto a sprite texture.
function glowTexture(): THREE.Texture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const x = c.getContext('2d')!;
  const halo = x.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size / 2);
  halo.addColorStop(0, `rgba(${GLOW},0.55)`);
  halo.addColorStop(1, `rgba(${GLOW},0)`);
  x.fillStyle = halo;
  x.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
