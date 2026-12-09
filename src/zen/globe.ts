// The three.js Zen globe: a displaced cork sphere, inked country borders pressed
// into the relief, and one painterly overlay per painted country. Hit testing is not
// done here; the page uses the same src/data polygons for both.
import * as THREE from 'three';
import { MAX_ZOOM, MIN_ZOOM } from '../globe/controls';
import { buildCountryMesh, lonLatToVec, vecToLonLat } from '../globe/mesh';
import type { PreparedGeometry } from '../globe/prepare';
import { safeCameraDistance } from './camera';
import { DRY_MS, PAINT_DURATION_MS, ZEN_HEIGHT_URL, ZEN_NORMAL_URL, ZEN_PAINT_URL } from './config';
import { createZenMaterials } from './cork';
import { decodeHeightPixels, heightAt, surfaceRadius } from './height';
import type { HeightField } from './height';
import { edgeNoise, maxRevealAngle, revealRadius } from './paint';
import type { Country, LonLat, View, WorldData } from '../types';

const RAD = 180 / Math.PI;
const SEGMENTS = 768;
const RINGS = 384;
const PAINT_LIFT = 0.00018;
const BORDER_LIFT = 0.00012;

type PaintState = {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  maxAngle: number;
  start: number;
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

function displacedSphere(field: HeightField): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, SEGMENTS, RINGS).rotateY(-Math.PI / 2);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    const [lon, lat] = vecToLonLat([v.x, v.y, v.z]);
    const r = surfaceRadius(heightAt(field, lon, lat));
    position.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

const slerpPoint = (
  a: [number, number, number],
  b: [number, number, number],
  angle: number,
  t: number,
): [number, number, number] => {
  if (angle < 1e-6) {
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    const n = Math.hypot(x, y, z) || 1;
    return [x / n, y / n, z / n];
  }
  const s = Math.sin(angle);
  const wa = Math.sin((1 - t) * angle) / s;
  const wb = Math.sin(t * angle) / s;
  const x = a[0] * wa + b[0] * wb;
  const y = a[1] * wa + b[1] * wb;
  const z = a[2] * wa + b[2] * wb;
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
};

/** Borders as displaced line segments; each data edge is split so it hugs the relief. */
function borderGeometry(prepared: PreparedGeometry, field: HeightField): THREE.BufferGeometry {
  // The exact judged rings, as native 1px ink lines. Native lines avoid the fat-line
  // shader's triangle cost, so the full detail is affordable even at closest zoom.
  const chunks = prepared.base.borders.detail ?? [];
  let segments = 0;
  const dots: number[] = [];
  for (const chunk of chunks) {
    for (let i = 0; i + 5 < chunk.length; i += 6) {
      const dot = clamp(
        chunk[i] * chunk[i + 3] + chunk[i + 1] * chunk[i + 4] + chunk[i + 2] * chunk[i + 5],
        -1,
        1,
      );
      const angle = Math.acos(dot);
      const n = Math.max(1, Math.ceil((angle * RAD) / 0.25));
      segments += n;
      dots.push(angle);
    }
  }
  const positions = new Float32Array(segments * 6);
  let at = 0;
  let d = 0;
  for (const chunk of chunks) {
    for (let i = 0; i + 5 < chunk.length; i += 6) {
      const a: [number, number, number] = [chunk[i], chunk[i + 1], chunk[i + 2]];
      const b: [number, number, number] = [chunk[i + 3], chunk[i + 4], chunk[i + 5]];
      const angle = dots[d++];
      const n = Math.max(1, Math.ceil((angle * RAD) / 0.25));
      let previous: [number, number, number] | null = null;
      for (let k = 0; k <= n; k++) {
        const p = slerpPoint(a, b, angle, k / n);
        const [lon, lat] = vecToLonLat(p);
        const r = surfaceRadius(heightAt(field, lon, lat)) + BORDER_LIFT;
        const q: [number, number, number] = [p[0] * r, p[1] * r, p[2] * r];
        if (previous) {
          positions[at++] = previous[0];
          positions[at++] = previous[1];
          positions[at++] = previous[2];
          positions[at++] = q[0];
          positions[at++] = q[1];
          positions[at++] = q[2];
        }
        previous = q;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geometry;
}

function paintGeometry(country: Country, field: HeightField): THREE.BufferGeometry {
  const mesh = buildCountryMesh(country);
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i];
    const y = mesh.positions[i + 1];
    const z = mesh.positions[i + 2];
    const [lon, lat] = vecToLonLat([x, y, z]);
    const r = surfaceRadius(heightAt(field, lon, lat)) + PAINT_LIFT;
    positions[i] = x * r;
    positions[i + 1] = y * r;
    positions[i + 2] = z * r;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

export type ZenGlobe = {
  setView(v: View): void;
  getView(): View;
  paint(code: string, pin: LonLat): void;
  finishPaint(): void;
  surfaceHeight(lon: number, lat: number): number;
  elevationAt(lon: number, lat: number): number;
  cameraDistance(): number;
  render(): void;
  stats(): { renderer: string; triangles: number; calls: number; textures: number };
  dispose(): void;
};

export async function createZenGlobe(
  canvas: HTMLCanvasElement,
  data: WorldData,
  prepared: PreparedGeometry,
): Promise<ZenGlobe> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.001, 10);
  camera.up.set(0, 1, 0);

  const [heightBitmap, normalBitmap, paintBitmap] = await Promise.all([
    bitmapOf(ZEN_HEIGHT_URL),
    bitmapOf(ZEN_NORMAL_URL),
    bitmapOf(ZEN_PAINT_URL),
  ]);
  const heightCanvas = canvasFromBitmap(heightBitmap);
  const field = fieldFromCanvas(heightCanvas);
  const heightTexture = textureOf(heightCanvas, THREE.NoColorSpace, true);
  const normalTexture = textureOf(canvasFromBitmap(normalBitmap), THREE.NoColorSpace, true);
  const paintTexture = textureOf(canvasFromBitmap(paintBitmap), THREE.SRGBColorSpace, true);
  paintTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const materials = createZenMaterials(heightTexture, normalTexture, paintTexture);
  const sphere = new THREE.Mesh(displacedSphere(field), materials.cork);
  scene.add(sphere);

  const borderMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color('#432a15'),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const borders = new THREE.LineSegments(borderGeometry(prepared, field), borderMaterial);
  borders.renderOrder = 4;
  scene.add(borders);

  const paints = new Map<string, PaintState>();
  const active = new Set<PaintState>();
  let view: View = { lon: 10, lat: 48, zoom: 1.5 };
  let dirty = true;
  let lastW = 0;
  let lastH = 0;

  const applyCamera = (): void => {
    const distance = safeCameraDistance(view.zoom, [view.lon, view.lat], (lon, lat) =>
      surfaceRadius(heightAt(field, lon, lat)),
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
  };

  const updatePaints = (now: number): boolean => {
    let moving = false;
    for (const state of active) {
      const elapsed = now - state.start;
      const u = state.material.uniforms;
      u.uRadius.value = revealRadius(elapsed, state.maxAngle);
      u.uWet.value = Math.max(0, 1 - elapsed / DRY_MS);
      if (elapsed < Math.max(PAINT_DURATION_MS, DRY_MS) + 50) moving = true;
      else {
        state.done = true;
      }
    }
    for (const state of active) if (state.done) active.delete(state);
    return moving;
  };

  const renderFrame = (): void => {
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
    applyCamera();
    renderer.render(scene, camera);
    dirty = false;
  };

  let raf = 0;
  const frame = (now: number): void => {
    const moving = updatePaints(now);
    if (dirty || moving) renderFrame();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setView(v: View): void {
      view = {
        lon: wrapLon(v.lon),
        lat: clamp(v.lat, -89, 89),
        zoom: clamp(v.zoom, MIN_ZOOM, MAX_ZOOM),
      };
      dirty = true;
    },
    getView(): View {
      return { ...view };
    },
    paint(code: string, pin: LonLat): void {
      const country = data.countries.find((c) => c.code === code);
      if (!country) return;
      const baseMax = maxRevealAngle(country, pin);
      const feather = Math.max(1e-5, Math.min(0.0025, baseMax * 0.14));
      const noise = edgeNoise(baseMax);
      // Reach past the farthest vertex by the noise + feather, so the ragged edge
      // still finishes over the whole country at 1.8 s.
      const maxAngle = Math.min(Math.PI, baseMax + noise + feather);
      let state = paints.get(code);
      if (!state) {
        const material = materials.paint(
          new THREE.Vector3(...lonLatToVec(pin)),
          maxAngle,
          feather,
          noise,
        );
        const mesh = new THREE.Mesh(paintGeometry(country, field), material);
        mesh.renderOrder = 2;
        scene.add(mesh);
        state = { mesh, material, maxAngle, start: 0, done: false };
        paints.set(code, state);
      } else {
        const u = state.material.uniforms;
        (u.uPin.value as THREE.Vector3).set(...lonLatToVec(pin));
        u.uMaxAngle.value = maxAngle;
        u.uFeather.value = feather;
        u.uNoise.value = noise;
        state.maxAngle = maxAngle;
      }
      const reduced =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      state.start = performance.now() - (reduced ? Math.max(PAINT_DURATION_MS, DRY_MS) + 100 : 0);
      state.material.uniforms.uWet.value = reduced ? 0 : 1;
      state.done = false;
      active.add(state);
      dirty = true;
    },
    finishPaint(): void {
      const now = performance.now();
      for (const state of active) {
        state.start = now - Math.max(PAINT_DURATION_MS, DRY_MS) - 100;
        state.material.uniforms.uWet.value = 0;
      }
      dirty = true;
    },
    surfaceHeight(lon: number, lat: number): number {
      return surfaceRadius(heightAt(field, lon, lat));
    },
    elevationAt(lon: number, lat: number): number {
      return heightAt(field, lon, lat);
    },
    cameraDistance(): number {
      return camera.position.length();
    },
    render(): void {
      dirty = true;
      renderFrame();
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
      for (const state of paints.values()) {
        state.mesh.geometry.dispose();
        state.material.dispose();
      }
      borders.geometry.dispose();
      borderMaterial.dispose();
      sphere.geometry.dispose();
      renderer.dispose();
    },
  };
}
