/** El hexágono del logo: un vértice a la derecha y las esquinas redondeadas. */
import * as THREE from 'three';

export function vertices(r: number, cx = 0, cy = 0): [number, number][] {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 3) * k;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/** Lo añade a un trazado. Con `redondeo` a 0, las esquinas son vivas. */
export function trazaHex(p: THREE.Path, r: number, redondeo: number): void {
  const v = vertices(r);
  const f = Math.min(0.45, redondeo / r);
  for (let k = 0; k < 6; k++) {
    const [x0, y0] = v[(k + 5) % 6];
    const [x1, y1] = v[k];
    const [x2, y2] = v[(k + 1) % 6];
    const ax = x1 + (x0 - x1) * f;
    const ay = y1 + (y0 - y1) * f;
    if (k === 0) p.moveTo(ax, ay);
    else p.lineTo(ax, ay);
    p.quadraticCurveTo(x1, y1, x1 + (x2 - x1) * f, y1 + (y2 - y1) * f);
  }
  p.closePath();
}

export function formaHex(r: number, redondeo: number, hueco?: { r: number; redondeo: number }): THREE.Shape {
  const s = new THREE.Shape();
  trazaHex(s, r, redondeo);
  if (hueco) {
    const h = new THREE.Path();
    trazaHex(h, hueco.r, hueco.redondeo);
    s.holes.push(h);
  }
  return s;
}
