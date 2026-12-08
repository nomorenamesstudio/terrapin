// The three.js scene: ocean sphere, one grey mesh per country, one merged line object
// for the borders of countries that never change shape, and base/variant mesh pairs for
// the level-dependent set (the six microstates and their host Italy). Flat unlit
// materials — the look is flat and sharp by spec, and skipping lights keeps mid-range
// phones inside one draw budget. The camera always looks at the globe centre, so the
// screen centre is exactly [view.lon, view.lat] and the hit test needs no raycast.
import * as THREE from 'three';
import { FOV_DEG, MAX_ZOOM, MIN_ZOOM, START_VIEW } from './controls';
import { buildCountryMesh, lonLatToVec } from './mesh';
import { MICROSTATES } from '../types';
import type { Country, LonLat, View, WorldData } from '../types';

const BACKDROP = '#040d18'; // page around the globe: darker than the ocean on purpose
const OCEAN = '#0e3156';
const LAND = '#7b8794';
const FILL = '#f2b544';
const BORDER = '#e8eef4';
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
  snapshot(): string;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  onReset(cb: () => void): void;
} {
  // Log depth: land chords and the ocean sphere nearly converge in depth at grazing
  // angles near the limb, which made the ocean bleed through the land there.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKDROP);

  // Near plane: a fifth of the closest approach, so the surface never clips.
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, MIN_ZOOM / 5, 5);

  // Ocean just under the land so the two never fight for depth.
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.999, 96, 48),
      new THREE.MeshBasicMaterial({ color: OCEAN }),
    ),
  );

  const fills = new Map<string, THREE.MeshBasicMaterial>();
  const above = new THREE.Group(); // microstates, lifted over their hosts
  above.scale.setScalar(MICRO_LIFT);
  scene.add(above);

  const landMaterial = (): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({
      color: LAND,
      // Pushes the land fill a hair behind in depth so coast lines drawn at the same
      // radius win the depth test — no z-fighting, and no parallax offset either.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
  const lineMaterial = (): THREE.LineBasicMaterial =>
    new THREE.LineBasicMaterial({ color: BORDER });

  const buildMesh = (country: Country, material: THREE.Material): THREE.Mesh => {
    const { positions, indices } = buildCountryMesh(country);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return new THREE.Mesh(geometry, material);
  };
  const lineOf = (borders: Float32Array): THREE.LineSegments => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(borders, 3));
    return new THREE.LineSegments(geometry, lineMaterial());
  };
  const attach = (code: string, mesh: THREE.Mesh, lines: THREE.LineSegments | null): void => {
    const micro = MICROSTATES.has(code);
    (micro ? above : scene).add(mesh);
    if (lines) (micro ? above : scene).add(lines);
  };

  // Countries whose geometry differs between the true-size and enlarged sets are built
  // twice — a base/variant pair sharing one fill material — and switched by visibility.
  // Every other country's border lines merge into a single object.
  type VariantPair = {
    base: THREE.Mesh;
    baseLines: THREE.LineSegments | null;
    variant: THREE.Mesh;
    variantLines: THREE.LineSegments | null;
  };
  const pairs = new Map<string, VariantPair>();
  const mergedChunks: Float32Array[] = [];
  const variantByCode = new Map(data.enlargedMicrostates.map((c) => [c.code, c]));
  for (const country of data.countries) {
    const material = landMaterial();
    fills.set(country.code, material);
    const variantCountry = variantByCode.get(country.code);
    const baseBuilt = buildCountryMesh(country);
    if (!variantCountry) {
      attach(country.code, buildMesh(country, material), null);
      if (baseBuilt.borders.length > 0) mergedChunks.push(baseBuilt.borders);
      continue;
    }
    const baseMesh = buildMesh(country, material);
    const baseLines = baseBuilt.borders.length > 0 ? lineOf(baseBuilt.borders) : null;
    const variantMesh = buildMesh(variantCountry, material);
    const variantBuilt = buildCountryMesh(variantCountry);
    const variantLines = variantBuilt.borders.length > 0 ? lineOf(variantBuilt.borders) : null;
    attach(country.code, baseMesh, baseLines);
    attach(country.code, variantMesh, variantLines);
    variantMesh.visible = false;
    if (variantLines) variantLines.visible = false;
    pairs.set(country.code, { base: baseMesh, baseLines, variant: variantMesh, variantLines });
  }

  // All other borders in one line object, at the same radius as their land (the land's
  // polygon offset keeps them visible).
  const borderLines = new THREE.LineSegments(mergeBorders(mergedChunks), lineMaterial());
  scene.add(borderLines);

  let bordersVisible = true;
  let microstatesEnlarged = false;
  const applyVisibility = (): void => {
    borderLines.visible = bordersVisible;
    for (const pair of pairs.values()) {
      pair.base.visible = !microstatesEnlarged;
      pair.variant.visible = microstatesEnlarged;
      if (pair.baseLines) pair.baseLines.visible = bordersVisible && !microstatesEnlarged;
      if (pair.variantLines) pair.variantLines.visible = bordersVisible && microstatesEnlarged;
    }
    dirty = true;
  };
  const resetCallbacks: (() => void)[] = [];

  let view: View = { ...START_VIEW };
  let dirty = true;
  let lastW = 0;
  let lastH = 0;

  const applyView = (): void => {
    const height = 1 + Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom));
    camera.position.set(...lonLatToVec([view.lon, view.lat])).multiplyScalar(height);
    camera.up.set(0, 1, 0); // north up, never rolled
    camera.lookAt(0, 0, 0);
  };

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
      applyVisibility();
    },
    fillCountry(code: string): void {
      fills.get(code)?.color.set(FILL);
      dirty = true;
    },
    reset(): void {
      for (const material of fills.values()) material.color.set(LAND);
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
        camera.updateProjectionMatrix();
        lastW = w;
        lastH = h;
        dirty = true;
      }
      if (!dirty) return;
      applyView();
      renderer.render(scene, camera);
      dirty = false;
    },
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
  };
}

function mergeBorders(chunks: Float32Array[]): THREE.BufferGeometry {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const merged = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    merged.set(c, at);
    at += c.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  return geometry;
}
