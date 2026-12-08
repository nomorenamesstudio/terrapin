// The three.js scene, in the Atlas look: a starry sky sphere, a warm rim glow, a
// bathymetry-textured ocean sphere and one merged land mesh per shape set (one draw
// call for the whole world), with planted countries tinted by a small overlay mesh.
// The camera always looks at the globe centre, so the screen centre is exactly
// [view.lon, view.lat] and the hit test needs no raycast.
import * as THREE from 'three';
import { FOV_DEG, MAX_ZOOM, MIN_ZOOM, START_VIEW } from './controls';
import { buildCountryMesh, lonLatToVec } from './mesh';
import { MICROSTATES } from '../types';
import type { Country, LonLat, View, WorldData } from '../types';

const SPACE = '#02040a';
const OCEAN_TEX = './textures/ocean.jpg';
const LAND_TEX = './textures/land.jpg';
const BORDER = '#4a3418';
const BORDER_OPACITY = 0.72;
const FILL = '#cc523a'; // brick red
const FILL_OPACITY = 0.65;
const GLOW = '235,215,160';
// Microstates are drawn a hair above their hosts so they sit on top without
// z-fighting; at the zoom levels they matter, the parallax is sub-pixel.
const MICRO_LIFT = 1.0002;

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
  onReset(cb: () => void): void;
  stats(): { calls: number; triangles: number };
} {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  // The starry sky is the scene background (equirectangular canvas), not a sphere:
  // a background never fights the depth range, so the tight near/far planes below
  // cannot clip it away.
  scene.background = starTexture();

  // Depth span is set per frame from the zoom (near/far hug the visible surface),
  // which keeps land-over-ocean precise at the limb without a log depth buffer.
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, MIN_ZOOM / 5, MAX_ZOOM + 2.05);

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
      new THREE.SphereGeometry(0.999, 96, 48),
      new THREE.MeshBasicMaterial({ map: oceanTexture }),
    ),
  );

  // One merged land mesh (and one merged microstate mesh) per shape set: the whole
  // world draws in one call. The variant set replaces the base by visibility.
  type LandSet = { land: THREE.Mesh; micro: THREE.Mesh; borders: THREE.LineSegments; microBorders: THREE.LineSegments };
  const buildSet = (countries: Country[]): LandSet => {
    const plain: Country[] = [];
    const micro: Country[] = [];
    for (const c of countries) (MICROSTATES.has(c.code) ? micro : plain).push(c);
    const land = mergedMesh(plain, landTexture);
    const landMicro = mergedMesh(micro, landTexture);
    landMicro.scale.setScalar(MICRO_LIFT);
    scene.add(land, landMicro);
    const borders = mergedLines(plain);
    const microBorders = mergedLines(micro);
    microBorders.scale.setScalar(MICRO_LIFT);
    scene.add(borders, microBorders);
    return { land, micro: landMicro, borders, microBorders };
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
  const applySet = (): void => {
    const active = variantSet && microstatesEnlarged ? variantSet : baseSet;
    const inactive = variantSet && microstatesEnlarged ? baseSet : variantSet;
    if (inactive)
      for (const obj of [inactive.land, inactive.micro, inactive.borders, inactive.microBorders])
        obj.visible = false;
    for (const obj of [active.land, active.micro]) obj.visible = true;
    applyVisibility();
  };

  const fills = new Map<string, THREE.Mesh>();
  const activeCountry = (code: string): Country | undefined => {
    if (!microstatesEnlarged) return data.countries.find((c) => c.code === code);
    return variantByCode.get(code) ?? data.countries.find((c) => c.code === code);
  };

  let bordersVisible = true;
  const applyVisibility = (): void => {
    const active = variantSet && microstatesEnlarged ? variantSet : baseSet;
    active.borders.visible = bordersVisible;
    active.microBorders.visible = bordersVisible;
    dirty = true;
  };
  const resetCallbacks: (() => void)[] = [];

  let view: View = { ...START_VIEW };
  let dirty = true;
  let lastW = 0;
  let lastH = 0;

  const applyView = (): void => {
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom));
    const distance = 1 + zoom;
    // Near/far from the current zoom: the depth range hugs the visible surface, so
    // land-over-ocean stays crisp at the limb at every zoom.
    camera.near = Math.max(5e-5, zoom * 0.2);
    camera.far = distance + 1.05;
    camera.updateProjectionMatrix();
    camera.position.set(...lonLatToVec([view.lon, view.lat])).multiplyScalar(distance);
    camera.up.set(0, 1, 0); // north up, never rolled
    camera.lookAt(0, 0, 0);
  };

  applySet();

  return {
    setView(v: View): void {
      view = v;
      dirty = true;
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
        mesh.scale.setScalar(MICROSTATES.has(code) ? MICRO_LIFT + 0.0001 : 1.0001);
        scene.add(mesh);
        fills.set(code, mesh);
        overlay = mesh;
      }
      overlay.visible = true;
      dirty = true;
    },
    reset(): void {
      for (const mesh of fills.values()) mesh.visible = false;
      bordersVisible = true;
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
      // Horizon test first: a unit-sphere point is visible when its dot with the
      // camera position exceeds 1 (the tangent-plane threshold for |cam| > 1).
      const v = new THREE.Vector3(...lonLatToVec(p));
      const visible = v.dot(camera.position) > 1;
      v.project(camera);
      return {
        x: ((v.x + 1) / 2) * canvas.clientWidth,
        y: ((1 - v.y) / 2) * canvas.clientHeight,
        visible: visible && v.z < 1,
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
function mergedMesh(countries: Country[], texture: THREE.Texture): THREE.Mesh {
  const meshes = countries.map((c) => buildCountryMesh(c));
  const totalVerts = meshes.reduce((n, m) => n + m.positions.length / 3, 0);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(meshes.reduce((n, m) => n + m.indices.length, 0));
  let vAt = 0;
  let iAt = 0;
  for (const m of meshes) {
    positions.set(m.positions, vAt * 3);
    uvs.set(m.uvs, vAt * 2);
    for (let i = 0; i < m.indices.length; i++) indices[iAt + i] = m.indices[i] + vAt;
    vAt += m.positions.length / 3;
    iAt += m.indices.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture }));
}

function mergedLines(countries: Country[]): THREE.LineSegments {
  const chunks: Float32Array[] = [];
  for (const country of countries) {
    const { borders } = buildCountryMesh(country);
    if (borders.length > 0) chunks.push(borders);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const merged = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    merged.set(c, at);
    at += c.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  return new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: BORDER, transparent: true, opacity: BORDER_OPACITY }),
  );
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
