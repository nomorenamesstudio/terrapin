// The three.js scene in two looks: Atlas (a warm rim glow, bathymetry-textured ocean
// and painted land) and Low-poly (the loader's faceted geodesic globe). Both use one
// merged land mesh per shape set (one draw call for the whole world), with planted
// countries tinted by a small overlay mesh.
// The camera always looks at the globe centre, so the screen centre is exactly
// [view.lon, view.lat] and the hit test needs no raycast.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { FOV_DEG, MAX_ZOOM, MIN_ZOOM, START_VIEW } from './controls';
import { facetLevelForZoom } from './facets';
import { oceanGeometry, buildCountryMesh, lonLatToVec } from './mesh';
import { landGroups } from './land';
import { MICROSTATES } from '../types';
import type { CardLook } from '../ui/share';
import { applyPlayable } from './prepare';
import { regionWorld } from '../data/hitTest';
import type { CorkGlobe } from './cork-globe';
import type {
  BorderData,
  CountryGroup,
  MeshData,
  PlayRange,
  PreparedGeometry,
} from './prepare';
import type { Country, LonLat, View, WorldData } from '../types';
import type { CrimeaChoice } from '../worldview';
import type { GlobeStyle, ResolvedTheme } from '../settings';

const DARK_SKY = '#02040a';
const LIGHT_SKY = '#dcecf3';
const LIGHT_HORIZON = '#f6ead0';
const BORDER = '#5c4529';
const BORDER_LIGHT = '#47331f';
// Low-poly palette follows the loader's faceted globe.
const LOW_SEA = '#42a0cc';
const LOW_LAND = '#70be60';
const LOW_GREY = '#6b756e';
const BORDER_WIDTH_PX = 1.5;
const OCEAN_TEX = './textures/ocean.jpg';
const LAND_TEX = './textures/land.jpg';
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
const MICRO_FILL_LIFT = 1.00025;

export function createAtlasGlobe(
  canvas: HTMLCanvasElement,
  data: WorldData,
  prepared: PreparedGeometry,
): {
  setView(v: View): void;
  getView(): View;
  setBordersVisible(b: boolean): void;
  setMicrostatesEnlarged(b: boolean): void;
  setPlayable(codes: ReadonlySet<string>): void;
  setCrimea(choice: CrimeaChoice): void;
  setStartView(v: View): void;
  setTheme(theme: ResolvedTheme): void;
  setGlobeStyle(style: GlobeStyle): void;
  fillCountry(code: string): void;
  clearFill(code: string): void;
  reset(): void;
  render(): void;
  ready: Promise<void>;
  snapshot(): string;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  renderCard(
    width: number,
    height: number,
    view: View,
    look?: CardLook,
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
  // Dark is space; Light is a pale sky with no stars. Both are scene backgrounds (an
  // equirectangular canvas), not a sphere, so the tight depth range cannot clip them.
  const skies: Record<ResolvedTheme, THREE.Texture> = {
    dark: skyTexture('dark'),
    light: skyTexture('light'),
  };
  let theme: ResolvedTheme = 'dark';
  let globeStyle: GlobeStyle = 'atlas';
  scene.background = skies.dark;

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

  // Terrain JPEGs are fetched and decoded in a worker, then each texture is uploaded
  // in its own task; `ready` resolves when that is done. A failed load resolves too,
  // so the game never hangs. createImageBitmap keeps JPEG decode out of texImage2D.
  const loads: Promise<void>[] = [];
  const loadBitmap = (url: string): Promise<ImageBitmap> =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./texture.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<{ ok: boolean; bitmap?: ImageBitmap; error?: string }>) => {
        worker.terminate();
        if (event.data.ok && event.data.bitmap) resolve(event.data.bitmap);
        else reject(new Error(event.data.error ?? 'texture decode failed'));
      };
      worker.onerror = (event) => {
        worker.terminate();
        reject(new Error(event.message || 'texture worker failed'));
      };
      worker.postMessage({ url: new URL(url, document.baseURI).href });
    });
  const load = (url: string): THREE.Texture => {
    let done = (): void => {};
    loads.push(new Promise<void>((resolve) => (done = resolve)));
    const texture = new THREE.Texture();
    const finish = (): void => {
      texture.needsUpdate = true;
      dirty = true;
      done();
    };
    void loadBitmap(url)
      .then((bitmap) => {
        texture.image = bitmap;
        finish();
      })
      .catch(finish);
    return texture;
  };
  const landTexture = load(LAND_TEX);
  const oceanTexture = load(OCEAN_TEX);
  for (const t of [landTexture, oceanTexture]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  // Warm glow at the rim: a billboard behind the globe, occluded by it.
  const glowTex = glowTexture();
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  glow.scale.setScalar(2.6);
  glow.renderOrder = -1;
  scene.add(glow);

  // Ocean just under the land so the two never fight for depth. Atlas is the painted
  // sphere; Low-poly is the loader's geodesic icosphere, shaded per facet in the
  // fragment shader (one draw call, the same geometry as the loader's sphere).
  const atlasOceanMaterial = new THREE.MeshBasicMaterial({ map: oceanTexture });
  const atlasLandMaterial = landMaterial(landTexture);
  const lowUniforms = lowPolyUniforms();
  const lowOceanMaterial = lowPolyMaterial(false, lowUniforms);
  const lowLandMaterial = lowPolyMaterial(true, lowUniforms);
  const atlasOcean = new THREE.Mesh(oceanGeometry(0.999), atlasOceanMaterial);
  const lowOcean = new THREE.Mesh(new THREE.IcosahedronGeometry(0.999, 7), lowOceanMaterial);
  scene.add(atlasOcean, lowOcean);

  // The shared land mesh holds every country whose shape never changes. The small
  // states, Italy, Ukraine and Russia are separate groups so their shapes can switch
  // without rebuilding the world. Borders are fat lines: one merged geometry per zoom
  // band for far views, and detailed sets split into 10 degree cells so the frustum
  // culls the far side and off-screen coasts.
  type BorderObjects = {
    bands: LineSegments2[];
    detail: LineSegments2[] | null; // built on first close zoom, not during load
    segments: Float32Array[];
    lift: number;
    renderOrder: number;
  };
  type GroupObjects = {
    mesh: THREE.Mesh;
    ranges: PlayRange[];
    borders: BorderObjects;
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
  const meshFrom = (m: MeshData, material: THREE.Material): THREE.Mesh => {
    const buf = new THREE.BufferGeometry();
    buf.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    buf.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
    buf.setAttribute('play', new THREE.BufferAttribute(m.play, 1));
    buf.setIndex(new THREE.BufferAttribute(m.indices, 1));
    return new THREE.Mesh(buf, material);
  };
  const borderObjects = (
    data: BorderData,
    lift: number,
    renderOrder: number,
  ): BorderObjects => ({
    bands: data.bands.map((segments) => fatLine(segments, lift, renderOrder)),
    detail: null,
    segments: data.detail,
    lift,
    renderOrder,
  });
  const groupObjects = (group: CountryGroup, renderOrder: number): GroupObjects => {
    const mesh = meshFrom(group.mesh, atlasLandMaterial);
    scene.add(mesh);
    return {
      mesh,
      ranges: group.ranges,
      // The microstate lift is baked into the vertices, so every group uses the same
      // line scale and one draw call each.
      borders: borderObjects(group.borders, 1, renderOrder),
    };
  };
  const mainGroup = groupObjects(prepared.land, 3);
  const microBase = groupObjects(prepared.micro.base, 4);
  const microEnlarged = groupObjects(prepared.micro.enlarged, 4);
  const microWithoutVa = groupObjects(prepared.micro.withoutVa, 4);
  const ukraine = groupObjects(prepared.crimea.ukraine, 3);
  const russia = groupObjects(prepared.crimea.russia, 3);
  const allGroups = [
    mainGroup,
    microBase,
    microEnlarged,
    microWithoutVa,
    ukraine,
    russia,
  ];
  const variantByCode = new Map(data.enlargedMicrostates.map((c) => [c.code, c]));
  const baseByCode = new Map(data.countries.map((c) => [c.code, c]));
  const crimeaByCode = new Map((data.crimeaRussia ?? []).map((c) => [c.code, c]));
  let microstatesEnlarged = false;
  let vatican = true;
  let crimea: CrimeaChoice = 'ukraine';

  const fills = new Map<string, THREE.Mesh>();
  const activeCountry = (code: string): Country | undefined => {
    const base = baseByCode.get(code);
    if ((code === 'UA' || code === 'RU') && crimea === 'russia')
      return crimeaByCode.get(code) ?? base;
    if (!microstatesEnlarged) return base;
    if (code === 'IT')
      return vatican
        ? (variantByCode.get('IT') ?? base)
        : (data.italyKeepVatican ?? variantByCode.get('IT') ?? base);
    if (code === 'VA') return vatican ? (variantByCode.get('VA') ?? base) : base;
    return variantByCode.get(code) ?? base;
  };

  const ensureDetail = (group: BorderObjects): LineSegments2[] =>
    (group.detail ??= group.segments.map((segments) =>
      fatLine(segments, group.lift, group.renderOrder),
    ));
  const bandFor = (zoom: number): number => BORDER_BANDS.findIndex((b) => zoom >= b.minZoom);
  let bordersVisible = true;
  let borderBand = bandFor(START_VIEW.zoom);
  const applyVisibility = (): void => {
    const active = new Set<GroupObjects>([
      mainGroup,
      crimea === 'russia' ? russia : ukraine,
      microstatesEnlarged
        ? vatican
          ? microEnlarged
          : microWithoutVa
        : microBase,
    ]);
    const showDetail = bordersVisible && borderBand === -1;
    for (const group of allGroups) {
      const on = active.has(group);
      group.mesh.visible = on;
      group.borders.bands.forEach((line, i) => {
        line.visible = on && bordersVisible && i === borderBand;
      });
      if (showDetail && on) for (const line of ensureDetail(group.borders)) line.visible = true;
      else if (group.borders.detail)
        for (const line of group.borders.detail) line.visible = false;
    }
    dirty = true;
  };
  const applySet = (): void => {
    applyVisibility();
  };
  const resetCallbacks: (() => void)[] = [];

  let startView: View = { ...START_VIEW };
  let view: View = { ...START_VIEW };
  let dirty = true;
  let lastW = 0;
  let lastH = 0;

  // One place decides the surface look, so a third style only adds materials here.
  // Shapes, borders, fills and hit testing are shared by every style.
  const applyAppearance = (): void => {
    const low = globeStyle === 'lowpoly';
    for (const group of allGroups) group.mesh.material = low ? lowLandMaterial : atlasLandMaterial;
    atlasOcean.visible = !low;
    lowOcean.visible = low;
    const bright = theme === 'light' ? 1.12 : 1;
    atlasOceanMaterial.color.setScalar(bright);
    atlasLandMaterial.color.setScalar(bright);
    lowUniforms.uBrightness.value = theme === 'light' ? 1.06 : 1;
    borderMaterial.color.set(theme === 'light' ? BORDER_LIGHT : BORDER);
    scene.background = theme === 'light' ? skies.light : skies.dark;
    glow.material.opacity = theme === 'light' ? 0.35 : 1;
    dirty = true;
  };

  const applyView = (): void => {
    placeCamera(camera, view);
  };

  applySet();
  applyAppearance();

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
      for (const mesh of fills.values()) mesh.visible = false; // fills belong to one shape set
      applySet();
    },
    setPlayable(codes: ReadonlySet<string>): void {
      vatican = codes.has('VA');
      for (const group of allGroups) {
        const attr = group.mesh.geometry.getAttribute('play') as THREE.BufferAttribute;
        applyPlayable(attr.array as Float32Array, group.ranges, codes);
        attr.needsUpdate = true;
      }
      applyVisibility(); // Vatican on/off also changes which Italy and VA shapes are shown
    },
    setCrimea(choice: CrimeaChoice): void {
      crimea = choice;
      for (const mesh of fills.values()) mesh.visible = false; // fills belong to one shape set
      applyVisibility();
    },
    setStartView(v: View): void {
      startView = { ...v };
      view = { ...v };
      const band = bandFor(view.zoom);
      if (band !== borderBand) {
        borderBand = band;
        applyVisibility();
      } else dirty = true;
    },
    setTheme(next: ResolvedTheme): void {
      theme = next;
      applyAppearance();
    },
    setGlobeStyle(next: GlobeStyle): void {
      globeStyle = next;
      applyAppearance();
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
    clearFill(code: string): void {
      const mesh = fills.get(code);
      if (mesh) mesh.visible = false;
      dirty = true;
    },
    reset(): void {
      for (const mesh of fills.values()) mesh.visible = false;
      borderBand = bandFor(startView.zoom);
      applyVisibility();
      view = { ...startView };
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
      lowUniforms.uFacetLevel.value = facetLevelForZoom(view.zoom, lastH || h);
      renderer.render(scene, camera);
      dirty = false;
    },
    // Upload each texture in its own task: a single render with both freshly decoded
    // 4k maps is a multi-hundred-ms main-thread task on a throttled phone.
    ready: (async () => {
      await Promise.all(loads);
      for (const texture of [skies.dark, skies.light, glowTex, landTexture, oceanTexture]) {
        if (texture.image) renderer.initTexture(texture);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    })(),
    snapshot(): string {
      lowUniforms.uFacetLevel.value = facetLevelForZoom(
        view.zoom,
        lastH || canvas.clientHeight || window.innerHeight,
      );
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    },
    project(p: LonLat): { x: number; y: number; visible: boolean } {
      return projectWith(camera, canvas.clientWidth, canvas.clientHeight, p);
    },
    renderCard(width: number, height: number, v: View, look: CardLook = { theme: 'dark', style: 'atlas' }) {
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
      // The share card uses the player's card look (default dark Atlas), whatever is on screen.
      const previousStyle = globeStyle;
      const previousTheme = theme;
      globeStyle = look.style;
      theme = look.theme;
      applyAppearance();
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
      globeStyle = previousStyle;
      theme = previousTheme;
      applyAppearance();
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

// The painted terrain, desaturated to a flat grey for land outside the active playable list.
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

// Seeded stars as an equirectangular scene background, as in the mockup. Light is the
// same sky without them: a pale gradient instead of space.
function skyTexture(theme: ResolvedTheme): THREE.Texture {
  const w = 2048;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  if (theme === 'dark') {
    x.fillStyle = DARK_SKY;
    x.fillRect(0, 0, w, h);
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 420; i++) {
      x.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.7})`;
      x.fillRect(rnd() * w, rnd() * h, rnd() < 0.04 ? 2 : 1, 1);
    }
  } else {
    const sky = x.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, LIGHT_SKY);
    sky.addColorStop(0.72, '#e7f0ee');
    sky.addColorStop(1, LIGHT_HORIZON);
    x.fillStyle = sky;
    x.fillRect(0, 0, w, h);
    // Light's answer to the dark stars: soft flat clouds, each a cluster of white puffs.
    let s = 11;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    // The view shows a small slice of this map magnified, so the clouds are drawn small.
    for (let i = 0; i < 240; i++) {
      const cx = rnd() * w;
      const cy = h * (0.15 + rnd() * 0.65);
      const size = 5 + rnd() * 12;
      for (let j = 0; j < 7; j++) {
        const px = cx + (rnd() - 0.5) * size * 2.6;
        const py = cy + (rnd() - 0.5) * size * 0.5;
        const r = size * (0.45 + rnd() * 0.55);
        const puff = x.createRadialGradient(px, py, 0, px, py, r);
        puff.addColorStop(0, 'rgba(255,255,255,0.7)');
        puff.addColorStop(0.55, 'rgba(255,255,255,0.45)');
        puff.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = puff;
        x.save();
        x.translate(px, py);
        x.scale(1, 0.55); // flatter than tall, like fair-weather cumulus
        x.translate(-px, -py);
        x.beginPath();
        x.arc(px, py, r, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

type LowUniform<T> = { value: T };
type LowUniforms = {
  uFacetLevel: LowUniform<number>;
  uBrightness: LowUniform<number>;
  uSea: LowUniform<THREE.Vector3>;
  uLand: LowUniform<THREE.Vector3>;
  uSand: LowUniform<THREE.Vector3>;
  uIce: LowUniform<THREE.Vector3>;
  uGrey: LowUniform<THREE.Vector3>;
};

const srgbVector = (hex: string): THREE.Vector3 => {
  const n = Number.parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

function lowPolyUniforms(): LowUniforms {
  return {
    uFacetLevel: { value: 4 },
    uBrightness: { value: 1 },
    uSea: { value: srgbVector(LOW_SEA) },
    uLand: { value: srgbVector(LOW_LAND) },
    uSand: { value: srgbVector('#e4c676') },
    uIce: { value: srgbVector('#f0f0e8') },
    uGrey: { value: srgbVector(LOW_GREY) },
  };
}

// The loader's geodesic grid, evaluated per fragment. A coarse icosahedron face is
// selected on the unit sphere, the fragment is projected into that face's planar
// triangle, and its barycentric cell picks one small triangle at the current level.
// Lighting uses a fixed upper-left direction in screen space, as on the loader art.
const LOW_FACET_GLSL = /* glsl */ `
const vec3 ICO_V[12] = vec3[12](
  vec3(-0.52573111, 0.85065081, 0.00000000),
  vec3(0.52573111, 0.85065081, 0.00000000),
  vec3(-0.52573111, -0.85065081, 0.00000000),
  vec3(0.52573111, -0.85065081, 0.00000000),
  vec3(0.00000000, -0.52573111, 0.85065081),
  vec3(0.00000000, 0.52573111, 0.85065081),
  vec3(0.00000000, -0.52573111, -0.85065081),
  vec3(0.00000000, 0.52573111, -0.85065081),
  vec3(0.85065081, 0.00000000, -0.52573111),
  vec3(0.85065081, 0.00000000, 0.52573111),
  vec3(-0.85065081, 0.00000000, -0.52573111),
  vec3(-0.85065081, 0.00000000, 0.52573111)
);
const vec3 ICO_N[20] = vec3[20](
  vec3(-0.57735027, 0.57735027, 0.57735027),
  vec3(0.00000000, 0.93417236, 0.35682209),
  vec3(0.00000000, 0.93417236, -0.35682209),
  vec3(-0.57735027, 0.57735027, -0.57735027),
  vec3(-0.93417236, 0.35682209, 0.00000000),
  vec3(0.57735027, 0.57735027, 0.57735027),
  vec3(-0.35682209, 0.00000000, 0.93417236),
  vec3(-0.93417236, -0.35682209, 0.00000000),
  vec3(-0.35682209, 0.00000000, -0.93417236),
  vec3(0.57735027, 0.57735027, -0.57735027),
  vec3(0.57735027, -0.57735027, 0.57735027),
  vec3(0.00000000, -0.93417236, 0.35682209),
  vec3(0.00000000, -0.93417236, -0.35682209),
  vec3(0.57735027, -0.57735027, -0.57735027),
  vec3(0.93417236, -0.35682209, 0.00000000),
  vec3(0.35682209, 0.00000000, 0.93417236),
  vec3(-0.57735027, -0.57735027, 0.57735027),
  vec3(-0.57735027, -0.57735027, -0.57735027),
  vec3(0.35682209, 0.00000000, -0.93417236),
  vec3(0.93417236, 0.35682209, 0.00000000)
);
const ivec3 ICO_F[20] = ivec3[20](
  ivec3(0, 11, 5), ivec3(0, 5, 1), ivec3(0, 1, 7), ivec3(0, 7, 10), ivec3(0, 10, 11),
  ivec3(1, 5, 9), ivec3(5, 11, 4), ivec3(11, 10, 2), ivec3(10, 7, 6), ivec3(7, 1, 8),
  ivec3(3, 9, 4), ivec3(3, 4, 2), ivec3(3, 2, 6), ivec3(3, 6, 8), ivec3(3, 8, 9),
  ivec3(4, 9, 5), ivec3(2, 4, 11), ivec3(6, 2, 10), ivec3(8, 6, 7), ivec3(9, 8, 1)
);
uniform float uFacetLevel;

// Returns the facet centroid direction (xyz) and its per-facet colour jitter (w).
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec4 lowFacet(vec3 p) {
  int bi = 0;
  float best = -2.0;
  for (int i = 0; i < 20; i++) {
    float d = dot(p, ICO_N[i]);
    if (d > best) { best = d; bi = i; }
  }
  ivec3 f = ICO_F[bi];
  vec3 a = ICO_V[f.x];
  vec3 b = ICO_V[f.y];
  vec3 c = ICO_V[f.z];
  vec3 n = ICO_N[bi];
  // Central projection onto the base face, then exact planar barycentrics. Normalised
  // midpoint vertices project to the planar lattice midpoints, so this is the same
  // geodesic subdivision the loader uses.
  vec3 q = p * (dot(n, a) / max(dot(n, p), 1e-6));
  vec3 v0 = b - a;
  vec3 v1 = c - a;
  vec3 v2 = q - a;
  float d00 = dot(v0, v0);
  float d01 = dot(v0, v1);
  float d11 = dot(v1, v1);
  float d20 = dot(v2, v0);
  float d21 = dot(v2, v1);
  float den = d00 * d11 - d01 * d01;
  float v = (d11 * d20 - d01 * d21) / den;
  float w = (d00 * d21 - d01 * d20) / den;
  float u = 1.0 - v - w;

  float N = exp2(uFacetLevel);
  float U = u * N;
  float V = v * N;
  float W = w * N;
  float iu = floor(U);
  float iv = floor(V);
  float iw = floor(W);
  float fu = U - iu;
  float fv = V - iv;
  float fw = W - iw;
  bool down = (fu + fv + fw) > 1.5;
  vec3 p0;
  vec3 p1;
  vec3 p2;
  if (down) {
    p0 = normalize(a * (iu + 1.0) + b * (iv + 1.0) + c * iw);
    p1 = normalize(a * (iu + 1.0) + b * iv + c * (iw + 1.0));
    p2 = normalize(a * iu + b * (iv + 1.0) + c * (iw + 1.0));
  } else {
    p0 = normalize(a * (iu + 1.0) + b * iv + c * iw);
    p1 = normalize(a * iu + b * (iv + 1.0) + c * iw);
    p2 = normalize(a * iu + b * iv + c * (iw + 1.0));
  }
  vec3 cen = normalize(p0 + p1 + p2);
  // Hash the lattice cell, not a linear function of its centroid: at high levels the
  // centroid changes only slightly between neighbouring facets, which would turn a
  // linear hash into visible bands.
  float jitter = (hash13(vec3(float(bi), iu + iv * 1.37, iw + (down ? 13.0 : 0.0))) - 0.5) * 0.28;
  return vec4(cen, jitter);
}

vec3 srgbToLinear(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045)));
}
`;

function lowPolyMaterial(land: boolean, uniforms: LowUniforms): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  material.customProgramCacheKey = () => (land ? 'lowpoly-land' : 'lowpoly-sea');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFacetLevel = uniforms.uFacetLevel;
    shader.uniforms.uBrightness = uniforms.uBrightness;
    shader.uniforms.uSea = uniforms.uSea;
    shader.uniforms.uLand = uniforms.uLand;
    shader.uniforms.uSand = uniforms.uSand;
    shader.uniforms.uIce = uniforms.uIce;
    shader.uniforms.uGrey = uniforms.uGrey;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vDir;${land ? '\nattribute float play;\nvarying float vPlay;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvDir = position;${land ? '\nvPlay = play;' : ''}`,
      );

    const landColour = land
      ? `
      if (vPlay < 0.5) {
        base = uGrey;
      } else {
        base = uLand;
        if (abs(lat) > 74.0) base = uIce;
        else if (abs(lat - 24.0) < 11.0) base = uSand;
      }`
      : ''; // the ocean sphere is never land ice, even next to Greenland
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vDir;${land ? '\nvarying float vPlay;' : ''}\nuniform float uBrightness;
        uniform vec3 uSea;
        uniform vec3 uLand;
        uniform vec3 uSand;
        uniform vec3 uIce;
        uniform vec3 uGrey;
        ${LOW_FACET_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 facet = lowFacet(normalize(vDir));
        vec3 viewNormal = normalize((viewMatrix * vec4(facet.xyz, 0.0)).xyz);
        float light = max(0.0, dot(viewNormal, normalize(vec3(-0.45, 0.5, 0.74))));
        float k = 0.5 + 0.62 * light + facet.w;
        float lat = degrees(asin(clamp(facet.y, -1.0, 1.0)));
        vec3 base = uSea;${landColour}
        vec3 srgb = clamp(base * k * uBrightness, 0.0, 1.0);
        diffuseColor.rgb = srgbToLinear(srgb);`,
      );
  };
  return material;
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

// The app-facing globe: Atlas and Low-poly are the always-loaded renderer above;
// Cork is the shared Zen renderer, imported and fetched only when it is chosen. The
// Atlas renderer stays alive behind Cork so the share card can always be the dark
// Atlas poster without a second full implementation.
export function createGlobe(
  canvas: HTMLCanvasElement,
  data: WorldData,
  prepared: PreparedGeometry,
): {
  setView(v: View): void;
  getView(): View;
  setBordersVisible(b: boolean): void;
  setMicrostatesEnlarged(b: boolean): void;
  setPlayable(codes: ReadonlySet<string>): void;
  setCrimea(choice: CrimeaChoice): void;
  setStartView(v: View): void;
  setTheme(theme: ResolvedTheme): void;
  setGlobeStyle(style: GlobeStyle): Promise<boolean>;
  fillCountry(code: string): void;
  /** Cork spreads the paint from the pin like Zen; other styles fill at once. */
  paint(code: string, pin: LonLat): void;
  clearFill(code: string): void;
  reset(): void;
  render(): void;
  ready: Promise<void>;
  snapshot(): string;
  project(p: LonLat): { x: number; y: number; visible: boolean };
  renderCard(
    width: number,
    height: number,
    view: View,
    look?: CardLook,
  ): Promise<{
    canvas: HTMLCanvasElement;
    project(p: LonLat): { x: number; y: number; visible: boolean };
  }>;
  /** Make a card in this style possible; false means the card must fall back to Atlas. */
  prepareCardStyle(style: GlobeStyle): Promise<boolean>;
  onReset(cb: () => void): void;
  stats(): { calls: number; triangles: number };
  painted(): number;
} {
  const atlas = createAtlasGlobe(canvas, data, prepared);
  let style: GlobeStyle = 'atlas';
  let view: View = atlas.getView();
  let startView: View = { ...view };
  let bordersVisible = true;
  let microstatesEnlarged = false;
  let playable = new Set<string>();
  let crimea: CrimeaChoice = 'ukraine';
  let theme: ResolvedTheme = 'dark';
  const fills = new Set<string>();
  const resetCallbacks: (() => void)[] = [];
  const active = (): Country[] =>
    regionWorld(data, playable, microstatesEnlarged, crimea).countries;

  let cork: CorkGlobe | null = null;
  let corkCanvas: HTMLCanvasElement | null = null;
  let loading: Promise<boolean> | null = null;

  const showAtlas = (): void => {
    canvas.style.visibility = '';
    if (corkCanvas) corkCanvas.remove();
    corkCanvas = null;
    cork?.dispose();
    cork = null;
  };

  const loadCork = (): Promise<boolean> => {
    if (cork) return Promise.resolve(true);
    if (loading) return loading;
    loading = (async () => {
      const el = document.createElement('canvas');
      el.id = 'globe-cork';
      el.className = 'globe-layer';
      el.setAttribute('aria-hidden', 'true');
      canvas.after(el);
      try {
        const { createCorkGlobe } = await import('./cork-globe');
        const globe = await createCorkGlobe(el, active(), prepared, {
          // Speedrun's closest approach, so true-size microstates stay reachable.
          minZoom: MIN_ZOOM,
          // A lighter grid than Zen: the baked normal map keeps the relief reading.
          segments: 192,
          rings: 96,
          flat: true,
          animate: true, // Practice plays Zen's spreading paint; idle frames draw nothing
          theme,
          crimea,
          vatican: playable.has('VA'),
          grayUnplayable: true,
          bordersVisible,
          microstatesEnlarged,
          startView,
          coastStrength: 0.48,
        });
        globe.setView(view);
        globe.setPlayable(playable);
        globe.setCountries(active());
        globe.setMicrostatesEnlarged(microstatesEnlarged);
        globe.setCrimea(crimea);
        globe.setBordersVisible(bordersVisible);
        globe.setTheme(theme);
        globe.setStartView(startView);
        globe.setView(view);
        for (const code of fills) globe.fillCountry(code);
        if (cardCork) {
          cardCork.dispose(); // the live globe now draws the card too
          cardCork = null;
        }
        cork = globe;
        corkCanvas = el;
        canvas.style.visibility = 'hidden';
        return true;
      } catch (error) {
        console.error(error);
        el.remove();
        return false;
      } finally {
        loading = null;
      }
    })();
    return loading;
  };

  // A card-only Cork globe for runs played on Atlas or Low-poly: detached, never
  // shown, and kept after the first card so its textures are not fetched again.
  let cardCork: CorkGlobe | null = null;
  let cardCorkLoading: Promise<CorkGlobe | null> | null = null;

  const syncCardCork = (globe: CorkGlobe): void => {
    globe.setPlayable(playable);
    globe.setCountries(active());
    globe.setMicrostatesEnlarged(microstatesEnlarged);
    globe.setCrimea(crimea);
    globe.setBordersVisible(bordersVisible);
    globe.setTheme(theme);
    globe.setStartView(startView);
    globe.reset(); // replay the current run's fills, never an older run's
    for (const code of fills) globe.fillCountry(code);
  };

  const loadCardCork = (): Promise<CorkGlobe | null> => {
    if (cork) return Promise.resolve(cork);
    if (cardCork) return Promise.resolve(cardCork);
    if (cardCorkLoading) return cardCorkLoading;
    cardCorkLoading = (async () => {
      const el = document.createElement('canvas'); // detached: no live canvas is touched
      try {
        const { createCorkGlobe } = await import('./cork-globe');
        const globe = await createCorkGlobe(el, active(), prepared, {
          minZoom: MIN_ZOOM,
          segments: 192,
          rings: 96,
          flat: true,
          animate: false,
          theme,
          crimea,
          vatican: playable.has('VA'),
          grayUnplayable: true,
          bordersVisible,
          microstatesEnlarged,
          startView,
          coastStrength: 0.48,
        });
        if (cork) {
          globe.dispose(); // the live globe can draw the card with its own paint state
          return cork;
        }
        cardCork = globe;
        syncCardCork(globe);
        return globe;
      } catch (error) {
        console.error(error);
        return null;
      } finally {
        cardCorkLoading = null;
      }
    })();
    return cardCorkLoading;
  };

  return {
    setView(v: View): void {
      view = v;
      (cork ?? atlas).setView(v);
    },
    getView(): View {
      return (cork ?? atlas).getView();
    },
    setBordersVisible(b: boolean): void {
      bordersVisible = b;
      atlas.setBordersVisible(b);
      cork?.setBordersVisible(b);
    },
    setMicrostatesEnlarged(b: boolean): void {
      microstatesEnlarged = b;
      atlas.setMicrostatesEnlarged(b);
      if (cork) {
        cork.setMicrostatesEnlarged(b);
        cork.setCountries(active());
      }
    },
    setPlayable(codes: ReadonlySet<string>): void {
      playable = new Set(codes);
      atlas.setPlayable(codes);
      if (cork) {
        cork.setPlayable(codes);
        cork.setCountries(active());
      }
    },
    setCrimea(choice: CrimeaChoice): void {
      crimea = choice;
      atlas.setCrimea(choice);
      if (cork) {
        cork.setCrimea(choice);
        cork.setCountries(active());
      }
    },
    setStartView(v: View): void {
      startView = { ...v };
      view = { ...v };
      atlas.setStartView(v);
      cork?.setStartView(v);
    },
    setTheme(next: ResolvedTheme): void {
      theme = next;
      atlas.setTheme(next);
      cork?.setTheme(next);
    },
    async setGlobeStyle(next: GlobeStyle): Promise<boolean> {
      if (next === 'cork') {
        const ok = await loadCork();
        if (ok) {
          style = 'cork';
          atlas.setGlobeStyle('atlas');
        } else {
          // A failed cork load always falls back to Atlas, never to a hidden style.
          style = 'atlas';
          atlas.setGlobeStyle('atlas');
          showAtlas();
        }
        return ok;
      }
      if (style === 'cork') showAtlas();
      style = next;
      atlas.setGlobeStyle(next);
      atlas.setView(view); // return to the camera the cork globe was showing
      return true;
    },
    fillCountry(code: string): void {
      fills.add(code);
      atlas.fillCountry(code);
      if (cork) cork.fillCountry(code);
    },
    paint(code: string, pin: LonLat): void {
      fills.add(code);
      atlas.fillCountry(code);
      if (cork) cork.paint(code, pin);
    },
    clearFill(code: string): void {
      fills.delete(code);
      atlas.clearFill(code);
      cork?.clearFill(code);
    },
    reset(): void {
      fills.clear();
      atlas.reset();
      cork?.reset();
      view = { ...startView };
      for (const cb of resetCallbacks) cb();
    },
    render(): void {
      (cork ?? atlas).render();
    },
    ready: atlas.ready,
    snapshot(): string {
      return (cork ?? atlas).snapshot();
    },
    project(p: LonLat): { x: number; y: number; visible: boolean } {
      return (cork ?? atlas).project(p);
    },
    async renderCard(width: number, height: number, v: View, look?: CardLook) {
      // Cork cards use the live paint state when Cork is playing; otherwise a card-only
      // globe prepared by prepareCardStyle draws them. Everything else is Atlas.
      const style = look?.style ?? 'atlas';
      const source = style === 'cork' ? (cork ?? cardCork) : null;
      if (source) return source.renderCard(width, height, v, look?.theme ?? 'dark');
      return atlas.renderCard(width, height, v, look);
    },
    async prepareCardStyle(next: GlobeStyle): Promise<boolean> {
      if (next !== 'cork' || cork) return true;
      const globe = await loadCardCork();
      if (!globe) return false;
      if (globe !== cork) syncCardCork(globe);
      return true;
    },
    onReset(cb: () => void): void {
      resetCallbacks.push(cb);
    },
    stats(): { calls: number; triangles: number } {
      const s = (cork ?? atlas).stats();
      return { calls: s.calls, triangles: s.triangles };
    },
    painted(): number {
      return cork?.painted() ?? 0;
    },
  };
}
