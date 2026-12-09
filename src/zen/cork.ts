// The Zen materials: warm procedural cork over the baked relief, and the painterly
// overlay with its noisy wet edge. Both use the same low raking sun and the same
// tangent-space normal map, so the paint follows the mountains under it.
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
  uSun: { value: new THREE.Vector3(-0.6, 0.4, 0.6).normalize() },
  uSunColor: { value: new THREE.Color('#fff5e6').convertSRGBToLinear() },
  uAmbUp: { value: new THREE.Color('#c9bda9').convertSRGBToLinear() },
  uAmbDown: { value: new THREE.Color('#786b5b').convertSRGBToLinear() },
});

export type ZenMaterials = {
  cork: THREE.ShaderMaterial;
  paint: (pin: THREE.Vector3, maxAngle: number, feather: number, noise: number) => THREE.ShaderMaterial;
  sun: THREE.Vector3;
};

export function createZenMaterials(
  heightMap: THREE.Texture,
  normalMap: THREE.Texture,
  paintMap: THREE.Texture,
): ZenMaterials {
  const u = sharedUniforms();
  u.uHeightMap.value = heightMap;
  u.uNormalMap.value = normalMap;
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
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform vec3 uAmbUp;
      uniform vec3 uAmbDown;
      uniform vec3 uCorkLand;
      uniform vec3 uCorkSea;
      uniform float uZoom;
      varying vec2 vUv;
      varying vec3 vDir;
      varying vec3 vPos;
      ${GLSL_NOISE}
      void main() {
        vec3 p = normalize(vDir);
        vec3 n = surfaceNormal(p, uNormalMap);
        float land = smoothstep(0.15, 0.85, texture2D(uHeightMap, vUv).b);

        // Cork grain: broad mottling, stretched fibres, dark pits. The finest
        // octave only appears when zoomed in, so it cannot sparkle at globe scale.
        float broad = fbm(p * 95.0);
        float fibre = vnoise(p * vec3(180.0, 760.0, 180.0));
        float detail = smoothstep(0.85, 0.04, uZoom);
        float speck = vnoise(p * mix(220.0, 9000.0, detail));
        float fine = 0.0;
        float pits = 0.0;
        if (detail > 0.01) {
          fine = fbm(p * 12000.0);
          pits = smoothstep(0.62, 0.80, speck);
          // tactile bumps at close range, where the 4k bathymetry has run out
          vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(1e-5));
          vec3 north = cross(p, east);
          float e = 0.18;
          float gx = vnoise(p * 9000.0 + vec3(e, 0.0, 0.0)) - vnoise(p * 9000.0 - vec3(e, 0.0, 0.0));
          float gy = vnoise(p * 9000.0 + vec3(0.0, e, 0.0)) - vnoise(p * 9000.0 - vec3(0.0, e, 0.0));
          n = normalize(n + (east * gx + north * gy) * detail * 1.8);
        }
        vec3 base = mix(uCorkSea, uCorkLand, land);
        base *= 0.86 + 0.22 * broad + 0.10 * fibre + (speck - 0.5) * (0.10 + 0.16 * detail);
        base *= 0.98 + 0.08 * fine * detail;
        float farPore = smoothstep(0.72, 0.88, vnoise(p * 320.0));
        float macroPore = smoothstep(0.70, 0.87, vnoise(p * 90.0));
        float micro = smoothstep(0.2, 0.005, uZoom);
        float grit = vnoise(p * 26000.0);
        base *= 0.94 + 0.12 * grit * micro;
        base = mix(base, base * 0.66, farPore * 0.14 + macroPore * 0.12);
        base = mix(base, base * 0.52, pits * (0.28 + 0.55 * detail));

        vec3 col = lightSurface(base, n);

        // A faint waxy sheen keeps cork from reading as flat matte paper.
        vec3 viewDir = normalize(cameraPosition - vPos);
        vec3 halfDir = normalize(normalize(uSun) + viewDir);
        col += vec3(1.0, 0.86, 0.68) * pow(max(dot(n, halfDir), 0.0), 28.0) * 0.035;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    toneMapped: true,
  });

  const paint = (
    pin: THREE.Vector3,
    maxAngle: number,
    feather: number,
    noise: number,
  ): THREE.ShaderMaterial => {
    const local = {
      ...u,
      uPaintMap: { value: paintMap },
      uPin: { value: pin },
      uRadius: { value: 0 },
      uMaxAngle: { value: maxAngle },
      uFeather: { value: feather },
      uNoise: { value: noise },
      uWet: { value: 1 },
    };
    return new THREE.ShaderMaterial({
      uniforms: local,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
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
        uniform sampler2D uNormalMap;
        uniform sampler2D uPaintMap;
        uniform vec3 uPin;
        uniform vec3 uSun;
        uniform vec3 uSunColor;
        uniform vec3 uAmbUp;
        uniform vec3 uAmbDown;
        uniform float uRadius;
        uniform float uMaxAngle;
        uniform float uFeather;
        uniform float uNoise;
        uniform float uWet;
        varying vec2 vUv;
        varying vec3 vDir;
        varying vec3 vPos;
        ${GLSL_NOISE}
        void main() {
          vec3 p = normalize(vDir);
          float ang = acos(clamp(dot(p, uPin), -1.0, 1.0));
          float edge = uRadius + (fbm(p * 140.0) - 0.5) * uNoise;
          float alpha = 1.0 - smoothstep(edge - uFeather, edge, ang);
          if (alpha < 0.004) discard;

          vec3 n = surfaceNormal(p, uNormalMap);
          vec3 base = texture2D(uPaintMap, vUv).rgb;
          // lift and enrich the painting so placed countries read as the reward
          base = pow(base, vec3(0.86)) * 1.06;
          float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
          base = mix(vec3(lum), base, 1.12);
          // canvas tooth, so the revealed image reads as paint rather than a photo
          base *= 0.95 + 0.10 * fbm(p * 700.0);
          vec3 wet = base * vec3(0.86, 0.88, 0.90);
          vec3 col = mix(base, wet, uWet) * 1.05;
          col = lightSurface(col, n);

          vec3 viewDir = normalize(cameraPosition - vPos);
          vec3 halfDir = normalize(normalize(uSun) + viewDir);
          float gloss = pow(max(dot(n, halfDir), 0.0), 42.0);
          col += vec3(1.0, 0.93, 0.78) * gloss * uWet * 0.28;
          // a wet rim just inside the spreading edge
          float rim = exp(-pow((ang - (edge - uFeather * 1.4)) / (uFeather * 1.6), 2.0));
          col += vec3(1.0, 0.85, 0.62) * rim * uWet * 0.08;

          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      toneMapped: true,
    });
  };

  return { cork, paint, sun: u.uSun.value as THREE.Vector3 };
}
