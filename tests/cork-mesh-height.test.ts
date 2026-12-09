import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { displacedSphere } from '../src/globe/cork-globe';
import type { HeightField } from '../src/zen/height';

// A bump one height-map pixel wide: a coarse mesh smears it, and everything that must
// sit on the surface has to read the smeared mesh, not the sharp map.
const field: HeightField = { width: 64, height: 32, data: new Float32Array(64 * 32) };
field.data[16 * 64 + 40] = 5000;

describe('displacedSphere radiusAt', () => {
  const { geometry, radiusAt } = displacedSphere(field, 16, 8);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;

  it('equals the drawn vertex radius at every grid node', () => {
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      const r = v.length();
      const n = v.clone().normalize();
      const lat = (Math.asin(n.y) * 180) / Math.PI;
      const lon = (Math.atan2(n.x, n.z) * 180) / Math.PI;
      expect(radiusAt(lon, lat)).toBeCloseTo(r, 4);
    }
  });

  it('stays between the neighbouring nodes inside a cell', () => {
    const lo = Math.min(radiusAt(0, 0), radiusAt(22.5, 0));
    const hi = Math.max(radiusAt(0, 0), radiusAt(22.5, 0));
    const mid = radiusAt(11.25, 0);
    expect(mid).toBeGreaterThanOrEqual(lo - 1e-6);
    expect(mid).toBeLessThanOrEqual(hi + 1e-6);
  });
});
