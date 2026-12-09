// The Zen material: warm procedural cork over the baked relief, with the painterly
// paint composited *on the terrain fragment* by a screen-space country id. Paint has
// no overlay surface, so a coarse triangle can never sink under a mountain, and the
// whole look of a country costs one material whatever accumulates.
import * as THREE from 'three';
import { EARTH_RADIUS_M, HEIGHT_MAX_M, HEIGHT_MIN_M, RELIEF } from './config';
import { ZEN_TERRACE_M } from './relief';

const GLSL_NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return v;
}
const float INV_TWO_PI = 0.15915494309;
const float INV_PI = 0.31830988618;

vec2 dirUv(vec3 p) {
  return vec2(
    atan(p.x, p.z) * INV_TWO_PI + 0.5,
    asin(clamp(p.y, -1.0, 1.0)) * INV_PI + 0.5
  );
}

vec3 perturb(vec3 p, vec3 nT) {
  vec3 east = normalize(vec3(p.z, 0.0, -p.x) + vec3(1e-5));
  vec3 north = cross(p, east);
  return normalize(east * nT.x + north * nT.y + p * nT.z);
}
vec3 surfaceNormal(vec3 p, sampler2D normalMap) {
  return perturb(p, texture2D(normalMap, dirUv(p)).xyz * 2.0 - 1.0);
}
vec3 lightSurface(vec3 base, vec3 n) {
  vec3 amb = mix(uAmbDown, uAmbUp, n.y * 0.5 + 0.5);
  // Plain Lambert with a real ambient floor. The ambient is the cork board's bounce
  // light: without it the exaggerated mountain normals would crush to black, which
  // read as rendering glitches rather than carved relief.
  float ndl = max(dot(n, uSun), 0.0);
  return base * (amb + uSunColor * ndl * 1.75);
}
`;

// The speedrun low-poly globe's geodesic grid, evaluated per fragment. A coarse
// icosahedron face is selected on the unit sphere, the fragment is projected into
// that face's planar triangle, and its barycentric cell picks one small triangle at
// the current level. Zen reuses the same grid but derives the face normal from the
// baked relief, so the terrain reads as carved, flat cork facets.
const GLSL_FACET = /* glsl */ `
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

float facetHash(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

struct ZenFacet {
  vec3 cen;
  vec3 p0;
  vec3 p1;
  vec3 p2;
  float jitter;
};

ZenFacet zenFacet(vec3 p) {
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
  ZenFacet facet;
  if (down) {
    facet.p0 = normalize(a * (iu + 1.0) + b * (iv + 1.0) + c * iw);
    facet.p1 = normalize(a * (iu + 1.0) + b * iv + c * (iw + 1.0));
    facet.p2 = normalize(a * iu + b * (iv + 1.0) + c * (iw + 1.0));
  } else {
    facet.p0 = normalize(a * (iu + 1.0) + b * iv + c * iw);
    facet.p1 = normalize(a * iu + b * (iv + 1.0) + c * iw);
    facet.p2 = normalize(a * iu + b * iv + c * (iw + 1.0));
  }
  facet.cen = normalize(facet.p0 + facet.p1 + facet.p2);
  facet.jitter =
    (facetHash(vec3(float(bi), iu + iv * 1.37, iw + (down ? 13.0 : 0.0))) - 0.5) * 0.04;
  return facet;
}
`;

const sharedUniforms = (): Record<string, THREE.IUniform> => ({
  uHeightMap: { value: null },
  uNormalMap: { value: null },
  uPaintMap: { value: null },
  uIdMap: { value: null },
  uPaintState: { value: null },
  uCorkAlbedo: { value: null },
  uCorkNormal: { value: null },
  uIdResolution: { value: new THREE.Vector2(1, 1) },
  uBorderPx: { value: 2 },
  uPaintStateWidth: { value: 512 },
  uSun: { value: new THREE.Vector3(-0.6, 0.4, 0.6).normalize() },
  uSunColor: { value: new THREE.Color('#fff5e6').convertSRGBToLinear() },
  // These hexes are deliberately light: THREE.Color already converts the hex to
  // linear, then the material converts again, so a mid-brown hex bakes out to a
  // near-black ambient.
  uAmbUp: { value: new THREE.Color('#efe6d6').convertSRGBToLinear() },
  uAmbDown: { value: new THREE.Color('#b9ab95').convertSRGBToLinear() },
  uBorderColor: { value: new THREE.Color('#2b1a0d').convertSRGBToLinear() },
  uBorderStrength: { value: 0.62 },
  uBordersVisible: { value: 1 },
  uCoastStrength: { value: 0.62 },
  uPlayableMap: { value: null },
  uGreyUnplayable: { value: 0 },
  uFacetLevel: { value: 4 },
  uFacetTilt: { value: 0.55 },
  uFacetMix: { value: 0.32 },
  uValleyAO: { value: 0.84 },
  uSeaGrey: { value: 0.4 },
  uTerrace: { value: ZEN_TERRACE_M },
  uRelief: { value: RELIEF / EARTH_RADIUS_M },
  uHeightMin: { value: HEIGHT_MIN_M },
  uHeightRange: { value: HEIGHT_MAX_M - HEIGHT_MIN_M },
});

export type ZenMaterials = {
  cork: THREE.ShaderMaterial;
  sun: THREE.Vector3;
};

export function createZenMaterials(
  heightMap: THREE.Texture,
  normalMap: THREE.Texture,
  paintMap: THREE.Texture,
  idMap: THREE.Texture,
  paintStateWidth: number,
  paintState: THREE.Texture,
  corkAlbedo: THREE.Texture,
  corkNormal: THREE.Texture,
): ZenMaterials {
  const u = sharedUniforms();
  u.uHeightMap.value = heightMap;
  u.uNormalMap.value = normalMap;
  u.uPaintMap.value = paintMap;
  u.uIdMap.value = idMap;
  u.uPaintState.value = paintState;
  u.uPaintStateWidth.value = paintStateWidth;
  u.uCorkAlbedo.value = corkAlbedo;
  u.uCorkNormal.value = corkNormal;
  u.uCorkLand = { value: new THREE.Color('#f7f0e3').convertSRGBToLinear() };
  // The sea is the same cork board dyed a calm blue: a light shelf tone and a deeper
  // ocean tone. The dye multiplies the cork granule's luminance, so grain survives.
  u.uCorkSeaShallow = { value: new THREE.Color('#78b4cf').convertSRGBToLinear() };
  u.uCorkSeaDeep = { value: new THREE.Color('#356d8f').convertSRGBToLinear() };
  u.uZoom = { value: 1.5 };

  const cork = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDir;
      varying vec3 vPos;
      void main() {
        vUv = uv;
        vDir = normalize(position);
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uHeightMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uPaintMap;
      uniform sampler2D uIdMap;
      uniform sampler2D uPaintState;
      uniform sampler2D uCorkAlbedo;
      uniform sampler2D uCorkNormal;
      uniform vec2 uIdResolution;
      uniform float uBorderPx;
      uniform float uPaintStateWidth;
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform vec3 uAmbUp;
      uniform vec3 uAmbDown;
      uniform vec3 uCorkLand;
      uniform vec3 uCorkSeaShallow;
      uniform vec3 uCorkSeaDeep;
      uniform vec3 uBorderColor;
      uniform float uBorderStrength;
      uniform float uBordersVisible;
      uniform float uCoastStrength;
      uniform sampler2D uPlayableMap;
      uniform float uGreyUnplayable;
      uniform float uZoom;
      uniform float uFacetLevel;
      uniform float uFacetTilt;
      uniform float uFacetMix;
      uniform float uValleyAO;
      uniform float uSeaGrey;
      uniform float uTerrace;
      uniform float uRelief;
      uniform float uHeightMin;
      uniform float uHeightRange;
      varying vec2 vUv;
      varying vec3 vDir;
      varying vec3 vPos;
      ${GLSL_NOISE}
      ${GLSL_FACET}

      // Decode the same 16-bit packed elevation the CPU displaces with, then pull it
      // partway towards a cork layer. Sampling it at the three facet corners gives a
      // flat carved normal; the soft step keeps shelves and trenches readable without
      // turning every layer edge into a cliff.
      float elevationAt(vec3 p) {
        vec2 e = texture2D(uHeightMap, dirUv(p)).rg;
        float q = floor(e.r * 255.0 + 0.5) * 256.0 + floor(e.g * 255.0 + 0.5);
        float h = uHeightMin + (q / 65535.0) * uHeightRange;
        float stepped = floor(h / uTerrace + 0.5) * uTerrace;
        return mix(h, stepped, 0.55);
      }

      float radiusAt(vec3 p) {
        return 1.0 + elevationAt(p) * uRelief;
      }

      vec3 facetNormal(ZenFacet facet) {
        vec3 a = facet.p0 * radiusAt(facet.p0);
        vec3 b = facet.p1 * radiusAt(facet.p1);
        vec3 c = facet.p2 * radiusAt(facet.p2);
        vec3 n = normalize(cross(b - a, c - a));
        return dot(n, facet.cen) < 0.0 ? -n : n;
      }

      // Triplanar cork, projected from the sphere direction. No UV seam, no pole
      // pinch, and a cheap two-scale split keeps granules readable from orbit to the
      // closest Zen zoom.
      vec3 triWeights(vec3 p) {
        vec3 w = pow(abs(p), vec3(3.0));
        return w / max(dot(w, vec3(1.0)), 1e-6);
      }

      vec3 corkAlbedo(vec3 p, float scale, vec2 shift) {
        vec3 w = triWeights(p);
        return texture2D(uCorkAlbedo, p.zy * scale + shift).rgb * w.x
             + texture2D(uCorkAlbedo, p.xz * scale + shift).rgb * w.y
             + texture2D(uCorkAlbedo, p.xy * scale + shift).rgb * w.z;
      }

      // The tangent component of the triplanar normal. Dropping the radial part lets
      // it perturb any surface normal without fighting the relief.
      vec3 corkTangent(vec3 p, float scale, vec2 shift) {
        vec3 w = triWeights(p);
        vec3 s = sign(p + vec3(1e-5));
        vec3 nx = texture2D(uCorkNormal, p.zy * scale + shift).xyz * 2.0 - 1.0;
        vec3 ny = texture2D(uCorkNormal, p.xz * scale + shift).xyz * 2.0 - 1.0;
        vec3 nz = texture2D(uCorkNormal, p.xy * scale + shift).xyz * 2.0 - 1.0;
        vec3 wx = vec3(nx.z * s.x, nx.y, nx.x);
        vec3 wy = vec3(ny.x, ny.z * s.y, ny.y);
        vec3 wz = vec3(nz.x, nz.y, nz.z * s.z);
        vec3 n = wx * w.x + wy * w.y + wz * w.z;
        vec3 east = normalize(vec3(p.z, 0.0, -p.x) + vec3(1e-5));
        vec3 north = cross(p, east);
        return east * dot(n, east) + north * dot(n, north);
      }

      float countryId(vec2 uv) {
        return floor(texture2D(uIdMap, clamp(uv, vec2(0.0), vec2(1.0))).r * 255.0 + 0.5);
      }

      float countryPlayable(float id) {
        return texture2D(uPlayableMap, vec2((id + 0.5) / 256.0, 0.5)).r;
      }

      // 0 = no edge, 1 = border between two countries, 2 = coast against the sea.
      float edgeCode(vec2 uv, float id) {
        float nid = countryId(uv);
        if (abs(nid - id) < 0.5) return 0.0;
        return ((id > 0.5) == (nid > 0.5)) ? 1.0 : 2.0;
      }

      void main() {
        vec3 p = normalize(vDir);
        // The judged country at this pixel. The id pass rasterises the exact country
        // rings at screen resolution, so the land edge, paint mask and border all use
        // the same shape. Taking land from the polygons as well as the height map is
        // what makes Malta, Singapore and the atolls read as land, not sea.
        vec2 idUv = gl_FragCoord.xy / uIdResolution;
        float id = countryId(idUv);
        float heightLand = smoothstep(0.15, 0.85, texture2D(uHeightMap, vUv).b);
        float polygonLand = step(0.5, id);
        float land = max(heightLand, polygonLand);

        // Carved relief: the baked 4k relief normal per fragment gives smooth ranges;
        // only up close does the facet grid add its cut, and then only part of its
        // tilt. A raw facet normal on the 30x displacement turns steep mountain faces
        // into black parallelograms, which reads as a rendering glitch, not rock.
        ZenFacet facet = zenFacet(p);
        float detail = smoothstep(0.85, 0.04, uZoom);
        vec3 reliefN = surfaceNormal(p, uNormalMap);
        if (detail > 0.02) {
          vec3 carved = facetNormal(facet);
          carved = normalize(mix(p, carved, uFacetTilt));
          reliefN = normalize(mix(reliefN, carved, uFacetMix * detail));
        }
        // The sea is a flat sheet of cork under the same board: its bathymetry must
        // not shade like a mountain range, or open water turns into black facets.
        float sea = 1.0 - land;
        reliefN = normalize(mix(reliefN, p, sea * 0.78));

        // Sea cork is the same granule pressed denser, cooler and a shade flatter than
        // the land board.
        float density = mix(1.5, 1.0, land);
        float coarseScale = 6.0 * density;
        float fineScale = 15.0 * density;
        vec2 coarseShift = vec2(0.11, 0.73);
        vec2 fineShift = vec2(0.47, 0.29);
        vec2 microShift = vec2(0.83, 0.17);

        // detail is uniform for the frame, so these branches are coherent and the
        // world view costs one tile instead of both tiles' albedo and normal.
        vec3 alb;
        vec3 corkT;
        if (detail > 0.9) {
          alb = corkAlbedo(p, fineScale, fineShift);
          corkT = corkTangent(p, fineScale, fineShift) * 0.9;
        } else {
          alb = corkAlbedo(p, coarseScale, coarseShift);
          corkT = corkTangent(p, coarseScale, coarseShift) * 0.42 * (1.0 - detail);
          if (detail > 0.02) {
            // Mid zoom blends both; the fine tile wins completely up close, or the
            // coarse granule would become a giant honeycomb over the whole screen.
            alb = mix(alb, corkAlbedo(p, fineScale, fineShift), detail);
            corkT += corkTangent(p, fineScale, fineShift) * detail * 0.9;
          }
        }
        // The closest zoom resolves one granule across many pixels; a second, finer
        // octave adds the crumb and dust that real agglomerate cork has between its
        // chips. It fades in only when the screen is that close.
        float micro = smoothstep(0.55, 0.94, detail);
        if (micro > 0.01) {
          float microScale = fineScale * 2.6;
          alb = mix(alb, corkAlbedo(p, microScale, microShift), 0.32 * micro);
          corkT += corkTangent(p, microScale, microShift) * 0.35 * micro;
        }
        // Low-frequency variation breaks the tile repeat at world view.
        alb *= 0.94 + 0.10 * vnoise(p * 2.4) + 0.05 * vnoise(p * 6.7 + 11.0);

        // The sea board is greyer than the warm land cork, so it does not read as
        // orange bark.
        float grey = dot(alb, vec3(0.299, 0.587, 0.114));
        alb = mix(alb, vec3(grey), (1.0 - land) * uSeaGrey);

        // Soft valley occlusion: the cork is pressed down in valleys and trenches, so
        // they sit a little deeper than ridges under the same light. The sea sheet is
        // already the dark cork, so it does not need the extra sink.
        float elevation = elevationAt(p);
        float valley = mix(
          uValleyAO,
          1.0,
          smoothstep(-1500.0, 2500.0, elevation)
        );
        valley = mix(1.0, valley, land);

        // Dye only the sea cork: deeper water darker, the shelf lighter, while the
        // granule luminance still shows through the blue. Land stays natural cork.
        float deep = smoothstep(300.0, 4000.0, -elevation);
        vec3 seaDye = mix(uCorkSeaShallow, uCorkSeaDeep, deep);
        float grain = dot(alb, vec3(0.299, 0.587, 0.114));
        vec3 seaBase = seaDye * (0.60 + 0.85 * grain);
        vec3 landBase = uCorkLand * alb * 1.22;
        // Land outside the active Speedrun region is dyed a grey-brown cork. It keeps
        // the grain and the relief, so it reads as unpainted material rather than as
        // one of the playable countries. Zen leaves this mix at zero.
        float playable = 1.0;
        if (uGreyUnplayable > 0.5 && id > 0.5) playable = countryPlayable(id);
        float unplayable = (1.0 - playable) * step(0.5, id) * land * uGreyUnplayable;
        float landLum = dot(landBase, vec3(0.299, 0.587, 0.114));
        vec3 dyedLand = mix(vec3(landLum), vec3(landLum) * vec3(0.92, 0.87, 0.80), 0.45) * 0.92;
        landBase = mix(landBase, dyedLand, unplayable);
        vec3 base = mix(seaBase, landBase, land) * valley;
        base *= 0.98 + facet.jitter;
        vec3 n = normalize(reliefN + corkT * 0.9 * mix(0.72, 1.0, land));
        vec3 col = lightSurface(base, n);

        // Cork is matte: only a faint waxy sheen, never a plastic highlight.
        vec3 viewDir = normalize(cameraPosition - vPos);
        vec3 halfDir = normalize(normalize(uSun) + viewDir);
        col += vec3(1.0, 0.88, 0.72) * pow(max(dot(n, halfDir), 0.0), 80.0) * 0.012;

        // The judged country at this pixel (id is sampled at the top of main).
        if (id > 0.5) {
          float index = id * 2.0;
          vec4 record = texture2D(uPaintState, vec2((index + 0.5) / uPaintStateWidth, 0.5));
          if (record.w > 0.0) {
            vec4 shape = texture2D(uPaintState, vec2((index + 1.5) / uPaintStateWidth, 0.5));
            float ang = acos(clamp(dot(p, record.xyz), -1.0, 1.0));
            float edge = record.w + (fbm(p * 140.0) - 0.5) * shape.z;
            float alpha = 1.0 - smoothstep(edge - shape.y, edge, ang);
            if (alpha > 0.001) {
              vec3 paint = texture2D(uPaintMap, vUv).rgb;
              // richer and brighter than the photo, so a placed country is the reward
              paint = pow(paint, vec3(0.82)) * 1.12;
              float lum = dot(paint, vec3(0.2126, 0.7152, 0.0722));
              paint = mix(vec3(lum), paint, 1.18);
              // brush strokes and canvas tooth, visible at phone size
              paint *= 0.90 + 0.20 * vnoise(p * vec3(340.0, 130.0, 340.0));
              paint *= 0.93 + 0.14 * vnoise(p * vec3(760.0, 110.0, 760.0));
              paint *= 0.96 + 0.08 * fbm(p * 900.0);
              // a whisper of the cork tone under the pigment
              paint *= 0.87 + 0.24 * dot(alb, vec3(0.333));
              vec3 wet = paint * vec3(0.86, 0.90, 0.92);
              vec3 paintCol = mix(paint, wet, shape.w) * 1.04;
              // paint sits on the carved cork: catch the facet and the cork bump
              vec3 paintN = normalize(mix(reliefN, p, 0.22) + corkT);
              paintCol = lightSurface(paintCol, paintN);
              float gloss = pow(max(dot(paintN, halfDir), 0.0), 42.0);
              paintCol += vec3(1.0, 0.93, 0.78) * gloss * shape.w * 0.28;
              col = mix(col, paintCol, alpha);
              float rim = exp(-pow((ang - (edge - shape.y * 1.4)) / (shape.y * 1.6), 2.0));
              col += vec3(1.0, 0.85, 0.62) * rim * shape.w * 0.08 * alpha;
            }
          }
        }

        // Inked borders: an id edge within a pixel or two, so the line follows the
        // fill exactly and stays readable at high device pixel ratios without any
        // border triangles. Coasts always stay inked; country borders follow the
        // level, so Hard keeps a coastline without any country lines.
        vec2 t = uBorderPx / uIdResolution;
        vec2 d = t * 0.7071;
        float borderInk = 0.0;
        float coastInk = 0.0;
        float code = edgeCode(idUv + vec2(t.x, 0.0), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv - vec2(t.x, 0.0), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv + vec2(0.0, t.y), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv - vec2(0.0, t.y), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv + d, id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv + vec2(d.x, -d.y), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv + vec2(-d.x, d.y), id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        code = edgeCode(idUv - d, id);
        borderInk = max(borderInk, step(0.5, code) * step(code, 1.5));
        coastInk = max(coastInk, step(1.5, code));
        float ink = max(borderInk * uBorderStrength * uBordersVisible, coastInk * uCoastStrength);
        col = mix(col, uBorderColor, ink);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    toneMapped: true,
  });

  return { cork, sun: u.uSun.value as THREE.Vector3 };
}
