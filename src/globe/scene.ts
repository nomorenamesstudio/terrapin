// The three.js scene: ocean sphere, one grey mesh per country, one merged line
// object for all borders. Flat unlit materials — the look is flat and sharp by spec,
// and skipping lights keeps mid-range phones inside one draw budget.
// The camera always looks at the globe centre, so the screen centre is exactly
// [view.lon, view.lat] and the hit test needs no raycast.
import * as THREE from 'three';
import { FOV_DEG, MAX_ZOOM, MIN_ZOOM, START_VIEW } from './controls';
import { buildCountryMesh, lonLatToVec } from './mesh';
import { MICROSTATES } from '../types';
import type { View, WorldData } from '../types';

const BACKDROP = '#040d18'; // page around the globe: darker than the ocean on purpose
const OCEAN = '#0e3156';
const LAND = '#7b8794';
const FILL = '#f2b544';
const BORDER = '#e8eef4';
// Microstates are drawn a hair above their hosts so the enlarged shapes sit on top
// without z-fighting; at the zoom levels they matter, the parallax is sub-pixel.
const MICRO_LIFT = 1.0002;

export function createGlobe(
  canvas: HTMLCanvasElement,
  data: WorldData,
): {
  setView(v: View): void;
  getView(): View;
  setBordersVisible(b: boolean): void;
  fillCountry(code: string): void;
  reset(): void;
  render(): void;
  snapshot(): string;
} {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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
  const borderChunks: Float32Array[] = [];
  const microBorderChunks: Float32Array[] = [];
  const above = new THREE.Group(); // microstates, lifted over their hosts
  above.scale.setScalar(MICRO_LIFT);
  scene.add(above);
  for (const country of data.countries) {
    const { positions, indices, borders } = buildCountryMesh(country);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = new THREE.MeshBasicMaterial({
      color: LAND,
      // Pushes the land fill a hair behind in depth so coast lines drawn at the same
      // radius win the depth test — no z-fighting, and no parallax offset either.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    const isMicro = MICROSTATES.has(country.code);
    (isMicro ? above : scene).add(mesh);
    fills.set(country.code, material);
    if (borders.length > 0) (isMicro ? microBorderChunks : borderChunks).push(borders);
  }

  // All borders in one line object each, at the same radius as their land (the land's
  // polygon offset keeps them visible).
  const borderLines = new THREE.LineSegments(
    mergeBorders(borderChunks),
    new THREE.LineBasicMaterial({ color: BORDER }),
  );
  scene.add(borderLines);
  const microBorderLines = new THREE.LineSegments(
    mergeBorders(microBorderChunks),
    new THREE.LineBasicMaterial({ color: BORDER }),
  );
  above.add(microBorderLines);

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
      borderLines.visible = b;
      microBorderLines.visible = b;
      dirty = true;
    },
    fillCountry(code: string): void {
      fills.get(code)?.color.set(FILL);
      dirty = true;
    },
    reset(): void {
      for (const material of fills.values()) material.color.set(LAND);
      borderLines.visible = true;
      view = { ...START_VIEW };
      dirty = true;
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
