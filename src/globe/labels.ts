// Practice mode: country names written on the globe. One DOM label per playable country,
// moved with the camera. A label shows only when its country is big enough on screen to
// hold the name, and never over a bigger country's label.
import { countryName } from '../i18n';
import type { Country, LonLat } from '../types';

type LabelGlobe = { project(p: LonLat): { x: number; y: number; visible: boolean } };
type Item = { el: HTMLElement; at: LonLat; spanLon: number; spanLat: number; w: number };

/** The largest polygon's bbox centre and size, so France is labelled in Europe, not Guiana. */
export function labelAnchor(c: Country): { at: LonLat; spanLon: number; spanLat: number } {
  let best = { at: [0, 0] as LonLat, spanLon: 0, spanLat: 0 };
  let bestArea = -1;
  for (const poly of c.polygons) {
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    for (const [lon, lat] of poly[0]) {
      if (lon < x0) x0 = lon;
      if (lon > x1) x1 = lon;
      if (lat < y0) y0 = lat;
      if (lat > y1) y1 = lat;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area > bestArea) {
      bestArea = area;
      best = { at: [(x0 + x1) / 2, (y0 + y1) / 2], spanLon: x1 - x0, spanLat: y1 - y0 };
    }
  }
  return best;
}

export function createLabels(globe: LabelGlobe, root = document.querySelector<HTMLElement>('#app')!) {
  const layer = document.createElement('div');
  layer.className = 'pins country-labels';
  layer.setAttribute('aria-hidden', 'true');
  root.append(layer);
  let items: Item[] = [];

  return {
    set(countries: Country[] | null): void {
      layer.replaceChildren();
      items = (countries ?? []).map((c) => {
        const el = document.createElement('div');
        el.className = 'country-label';
        const label = countryName(c.code, c.name);
        el.textContent = label;
        el.style.display = 'none';
        layer.append(el);
        return { el, ...labelAnchor(c), w: label.length * 6.6 };
      });
    },
    update(): void {
      if (items.length === 0) return;
      const placed: { x: number; y: number; w: number }[] = [];
      const shown: { it: Item; x: number; y: number; size: number }[] = [];
      for (const it of items) {
        const c = globe.project(it.at);
        let size = 0;
        if (c.visible) {
          const e = globe.project([it.at[0] + it.spanLon / 2, it.at[1]]);
          const n = globe.project([it.at[0], Math.min(89, it.at[1] + it.spanLat / 2)]);
          size = Math.max(Math.hypot(e.x - c.x, e.y - c.y), Math.hypot(n.x - c.x, n.y - c.y)) * 2;
        }
        if (size >= it.w * 0.7 && size >= 24) shown.push({ it, x: c.x, y: c.y, size });
        else it.el.style.display = 'none';
      }
      shown.sort((a, b) => b.size - a.size);
      for (const s of shown) {
        const w = s.it.w;
        const clash = placed.some((p) => Math.abs(p.x - s.x) < (p.w + w) / 2 && Math.abs(p.y - s.y) < 14);
        if (clash) {
          s.it.el.style.display = 'none';
          continue;
        }
        placed.push({ x: s.x, y: s.y, w });
        s.it.el.style.display = '';
        s.it.el.style.transform = `translate(${s.x - w / 2}px, ${s.y - 6}px)`;
      }
    },
  };
}
