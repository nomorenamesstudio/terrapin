// The Zen material: warm procedural cork over the baked relief, with the painterly
// paint composited *on the terrain fragment* by a screen-space country id. Paint has
// no overlay surface, so a coarse triangle can never sink under a mountain, and the
// whole look of a country costs one material whatever accumulates.
import * as THREE from 'three';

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
vec3 perturb(vec3 p, vec3 nT) {
  vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(1e-5));
  vec3 north = cross(p, east);
  return normalize(east * nT.x + north * nT.y + p * nT.z);
}
vec3 surfaceNormal(vec3 p, sampler2D normalMap) {
  return perturb(p, texture2D(normalMap, vUv).xyz * 2.0 - 1.0);
}
vec3 lightSurface(vec3 base, vec3 n) {
  vec3 amb = mix(uAmbDown, uAmbUp, n.y * 0.5 + 0.5);
  float ndl = max(dot(n, normalize(uSun)), 0.0);
  return base * (amb + uSunColor * ndl * 1.55);
}
`;

const sharedUniforms = (): Record<string, THREE.IUniform> => ({
  uHeightMap: { value: null },
  uNormalMap: { value: null },
  uPaintMap: { value: null },
  uIdMap: { value: null },
  uPaintState: { value: null },
  uIdResolution: { value: new THREE.Vector2(1, 1) },
  uBorderPx: { value: 2 },
  uPaintStateWidth: { value: 512 },
  uSun: { value: new THREE.Vector3(-0.6, 0.4, 0.6).normalize() },
  uSunColor: { value: new THREE.Color('#fff5e6').convertSRGBToLinear() },
  uAmbUp: { value: new THREE.Color('#c9bda9').convertSRGBToLinear() },
  uAmbDown: { value: new THREE.Color('#786b5b').convertSRGBToLinear() },
  uBorderColor: { value: new THREE.Color('#2b1a0d').convertSRGBToLinear() },
  uBorderStrength: { value: 0.62 },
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
): ZenMaterials {
  const u = sharedUniforms();
  u.uHeightMap.value = heightMap;
  u.uNormalMap.value = normalMap;
  u.uPaintMap.value = paintMap;
  u.uIdMap.value = idMap;
  u.uPaintState.value = paintState;
  u.uPaintStateWidth.value = paintStateWidth;
  u.uCorkLand = { value: new THREE.Color('#e6d0ae').convertSRGBToLinear() };
  u.uCorkSea = { value: new THREE.Color('#c9b08c').convertSRGBToLinear() };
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
      uniform vec2 uIdResolution;
      uniform float uBorderPx;
      uniform float uPaintStateWidth;
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform vec3 uAmbUp;
      uniform vec3 uAmbDown;
      uniform vec3 uCorkLand;
      uniform vec3 uCorkSea;
      uniform vec3 uBorderColor;
      uniform float uBorderStrength;
      uniform float uZoom;
      varying vec2 vUv;
      varying vec3 vDir;
      varying vec3 vPos;
      ${GLSL_NOISE}

      float countryId(vec2 uv) {
        return floor(texture2D(uIdMap, clamp(uv, vec2(0.0), vec2(1.0))).r * 255.0 + 0.5);
      }

      void main() {
        vec3 p = normalize(vDir);
        vec3 n = surfaceNormal(p, uNormalMap);
        float land = smoothstep(0.15, 0.85, texture2D(uHeightMap, vUv).b);

        // Cork grain: broad mottling, stretched fibres, dark pits. Frequencies ride
        // with the zoom so a pore never becomes a giant blob, and the high-frequency
        // grain fades out at globe distance where it would only shimmer.
        float detail = smoothstep(0.85, 0.04, uZoom);
        float grainScale = mix(1.0, 18.0, detail);
        float grainFade = 1.0 - smoothstep(1.5, 2.9, uZoom);
        float broad = fbm(p * 95.0);
        float fibre = vnoise(p * vec3(180.0 * grainScale, 760.0 * mix(1.0, 2.0, detail), 180.0 * grainScale));
        float speck = vnoise(p * mix(220.0, 9000.0, detail));
        float fine = 0.0;
        float pits = 0.0;
        if (detail > 0.01) {
          fine = fbm(p * 12000.0);
          pits = smoothstep(0.62, 0.80, speck);
          // tactile bumps at close range, where the bathymetry has run out
          vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(1e-5));
          vec3 north = cross(p, east);
          float e = 0.18;
          float gx = vnoise(p * 9000.0 + vec3(e, 0.0, 0.0)) - vnoise(p * 9000.0 - vec3(e, 0.0, 0.0));
          float gy = vnoise(p * 9000.0 + vec3(0.0, e, 0.0)) - vnoise(p * 9000.0 - vec3(0.0, e, 0.0));
          n = normalize(n + (east * gx + north * gy) * detail * 1.8);
        }
        vec3 base = mix(uCorkSea, uCorkLand, land);
        base *= 0.88 + 0.20 * broad + 0.10 * fibre * grainFade + (speck - 0.5) * (0.10 + 0.16 * detail) * grainFade;
        base *= 0.98 + 0.08 * fine * detail;
        float farPore = smoothstep(0.72, 0.88, vnoise(p * (320.0 * grainScale)));
        float macroPore = smoothstep(0.70, 0.87, vnoise(p * (90.0 * grainScale)));
        float micro = smoothstep(0.2, 0.005, uZoom);
        float grit = vnoise(p * 26000.0);
        base *= 0.94 + 0.12 * grit * micro;
        base = mix(base, base * 0.66, (farPore * 0.14 + macroPore * 0.12) * grainFade);
        base = mix(base, base * 0.52, pits * (0.28 + 0.55 * detail));

        vec3 col = lightSurface(base, n);

        // A faint waxy sheen keeps cork from reading as flat matte paper.
        vec3 viewDir = normalize(cameraPosition - vPos);
        vec3 halfDir = normalize(normalize(uSun) + viewDir);
        col += vec3(1.0, 0.86, 0.68) * pow(max(dot(n, halfDir), 0.0), 28.0) * 0.035;

        // The judged country at this pixel. The id pass rasterises the exact rings
        // at screen resolution, so the paint mask and the border are the same edge.
        vec2 idUv = gl_FragCoord.xy / uIdResolution;
        float id = countryId(idUv);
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
              vec3 wet = paint * vec3(0.86, 0.90, 0.92);
              vec3 paintCol = mix(paint, wet, shape.w) * 1.04;
              // let the brushed surface catch the light without the mountains eating it
              paintCol = lightSurface(paintCol, normalize(mix(n, p, 0.35)));
              float gloss = pow(max(dot(n, halfDir), 0.0), 42.0);
              paintCol += vec3(1.0, 0.93, 0.78) * gloss * shape.w * 0.28;
              col = mix(col, paintCol, alpha);
              float rim = exp(-pow((ang - (edge - shape.y * 1.4)) / (shape.y * 1.6), 2.0));
              col += vec3(1.0, 0.85, 0.62) * rim * shape.w * 0.08 * alpha;
            }
          }
        }

        // Inked borders: an id edge within a pixel or two, so the line follows the
        // fill exactly and stays readable at high device pixel ratios without any
        // border triangles.
        vec2 t = uBorderPx / uIdResolution;
        vec2 d = t * 0.7071;
        float ink = 0.0;
        ink = max(ink, step(0.5, abs(countryId(idUv + vec2(t.x, 0.0)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv - vec2(t.x, 0.0)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv + vec2(0.0, t.y)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv - vec2(0.0, t.y)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv + d) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv + vec2(d.x, -d.y)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv + vec2(-d.x, d.y)) - id)));
        ink = max(ink, step(0.5, abs(countryId(idUv - d) - id)));
        col = mix(col, uBorderColor, ink * uBorderStrength);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    toneMapped: true,
  });

  return { cork, sun: u.uSun.value as THREE.Vector3 };
}
