/**
 * Por dónde vuela la abeja, segundo a segundo.
 *
 * Todo sale de la hora: dada una `t`, siempre está en el mismo sitio y mirando al
 * mismo lado. Por eso no se descuadra si el aparato va lento o se cambia de
 * pestaña, y la estela se dibuja preguntando dónde estaba hace un momento.
 *
 * Los sitios se escriben en radios del logo y desde su centro: si el logo se
 * mece, la abeja se mece con él, y cuando se posa en su borde no resbala.
 */
import * as THREE from 'three';

interface Paso {
  t: number;
  p: THREE.Vector3;
  /** 0: mira hacia donde va. 1: mira a quien está delante de la pantalla. */
  mira: number;
  /** Aquí se para del todo. */
  quieta?: boolean;
}

export interface Sitio {
  /** El logo en reposo: su sitio, su giro y su radio. */
  reposo: THREE.Matrix4;
  radio: number;
  /** Lo que ocupa el título, en unidades de la escena. */
  titulo: { x0: number; x1: number; y0: number; y1: number };
  /** Media pantalla. */
  medio: { x: number; y: number };
  /** 1 si se lee de izquierda a derecha; -1 en árabe y urdu. */
  lado: 1 | -1;
  /** El logo va encima del texto (móvil) y no a su lado. */
  retrato: boolean;
  /** El tamaño de la abeja, en unidades de la escena. */
  talla: number;
}

/** Cruza el título. */
const TITULO = { desde: 0, hasta: 1.3 };
/** Traza el aro. */
export const ARO = { desde: 1.35, hasta: 2.75 };
/** Deja caer la miel: el núcleo encaja y sale la gran onda. */
export const ENCAJE = 3.05;
/** Aquí empieza la vuelta que se repite. */
export const VUELTA = 3.75;
/** Lo que dura una vuelta. */
export const DURA = 23.2;
/** En qué segundos de la vuelta toca la miel, y sale una onda. */
export const TOQUES = [8.7, 21.8];
/** Mientras tanto, posada en el borde de arriba. */
const POSADA = { desde: 12.1, hasta: 15.4 };

/** Por dónde empieza a trazar: el vértice de la izquierda (o el de la derecha, en árabe). */
export const desdeAro = (lado: 1 | -1) => (lado === 1 ? Math.PI : 0);

/** Lo que cuelgan las patas por debajo del centro de la abeja, a talla 1. */
const PATAS = 0.66;

export interface Vuelo {
  /** El logo ahora mismo. Se le copia su matriz en cada fotograma. */
  base: THREE.Matrix4;
  /** Dónde está, en la escena. */
  en: (t: number, salida: THREE.Vector3) => THREE.Vector3;
  /** Hacia dónde mira y cuánto se inclina. */
  giro: (t: number, salida: THREE.Quaternion) => THREE.Quaternion;
  rapidez: (t: number) => number;
  /** De 0, posada, a 1, volando. */
  prisa: (t: number) => number;
  /** En qué segundo pasa por encima de esta x al cruzar el título. */
  cuandoPasa: (x: number, porDonde: (t: number) => number) => number;
}

function curva(pasos: Paso[], cierra: number | null) {
  const n = pasos.length;
  const toma = (i: number): Paso => {
    if (cierra === null) return pasos[Math.min(n - 1, Math.max(0, i))];
    const v = Math.floor(i / n);
    const q = pasos[i - v * n];
    return v === 0 ? q : { ...q, t: q.t + v * cierra };
  };
  const tangente = (i: number, s: THREE.Vector3) => {
    if (toma(i).quieta) return s.set(0, 0, 0);
    const a = toma(i - 1);
    const b = toma(i + 1);
    return s.subVectors(b.p, a.p).divideScalar(Math.max(0.001, b.t - a.t));
  };
  const m0 = new THREE.Vector3();
  const m1 = new THREE.Vector3();
  const tramo = (t: number) => {
    let i = 0;
    while (i < n - (cierra === null ? 2 : 1) && toma(i + 1).t <= t) i++;
    const a = toma(i);
    const b = toma(i + 1);
    const h = b.t - a.t;
    return { i, a, b, h, u: Math.min(1, Math.max(0, (t - a.t) / h)) };
  };
  return {
    en(t: number, s: THREE.Vector3) {
      const { i, a, b, h, u } = tramo(t);
      tangente(i, m0);
      tangente(i + 1, m1);
      const u2 = u * u;
      const u3 = u2 * u;
      return s
        .copy(a.p)
        .multiplyScalar(2 * u3 - 3 * u2 + 1)
        .addScaledVector(m0, (u3 - 2 * u2 + u) * h)
        .addScaledVector(b.p, -2 * u3 + 3 * u2)
        .addScaledVector(m1, (u3 - u2) * h);
    },
    mira(t: number) {
      const { a, b, u } = tramo(t);
      return a.mira + (b.mira - a.mira) * u * u * (3 - 2 * u);
    },
  };
}

const escalon = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export function crearVuelo({ reposo, radio, titulo, medio, lado, retrato, talla }: Sitio): Vuelo {
  /** Un punto de alrededor del logo, en radios suyos. */
  const L = (x: number, y: number, z: number) => new THREE.Vector3(x * lado, y, z);
  /** Un punto de la escena, contado desde el logo. */
  const alLogo = reposo.clone().invert();
  const E = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(alLogo);

  /* ── la entrada: por delante del título, y luego dibuja el aro ── */
  const alto = titulo.y1 - titulo.y0;
  const ancho = titulo.x1 - titulo.x0;
  const tx = (u: number) => (lado === 1 ? titulo.x0 + ancho * u : titulo.x1 - ancho * u);
  const ty = (u: number) => titulo.y0 + alto * u;
  const cerca = retrato ? 1.6 : 2.4;
  const entrada: Paso[] = [
    { t: 0, p: E(-lado * (medio.x + talla * 2.4), ty(-0.25), cerca + 0.6), mira: 0 },
    { t: 0.42, p: E(tx(0.16), ty(0.3), cerca + 0.4), mira: 0 },
    { t: 0.84, p: E(tx(0.6), ty(0.55), cerca), mira: 0 },
    { t: 1.14, p: E(tx(retrato ? 0.98 : 1), ty(retrato ? 1 : 0.8), cerca * 0.7), mira: 0 },
  ];
  // El aro, vértice a vértice, un pelo por fuera de su borde.
  for (let k = 0; k <= 12; k++) {
    const a = desdeAro(1) - (Math.PI * 2 * k) / 12;
    // En los medios de cada lado, el hexágono está más cerca del centro.
    const r = k % 2 === 0 ? 1.03 : 0.92;
    entrada.push({ t: ARO.desde + ((ARO.hasta - ARO.desde) * k) / 12, p: L(r * Math.cos(a), r * Math.sin(a), 0.2 + (0.18 * talla) / radio), mira: 0 });
  }
  entrada.push(
    { t: ENCAJE - 0.05, p: L(0.02, 0.24, 0.5), mira: 0.4 },
    { t: ENCAJE + 0.18, p: L(0.05, 0.42, 0.62), mira: 0.85 },
    { t: VUELTA, p: L(-0.1, 0.62, 0.75), mira: 1 },
  );

  /* ── la vuelta: por delante, por detrás, por dentro del aro, y a descansar encima ── */
  // Entre el logo y la pared hay sitio para pasar.
  const atras = -0.85 / radio;
  const arriba = 0.935 + (PATAS * talla) / radio;
  const lejos = retrato ? 1.15 : 1.36;
  // Para pasar detrás del logo lo rodea por su lado; si por ahí se saldría de la pantalla, salta por encima.
  const hueco = (medio.x - reposo.elements[12] * lado) / radio;
  const porElLado = hueco > lejos + (1.1 * talla) / radio;
  const vuelta: Paso[] = [
    { t: 0, p: L(-0.1, 0.62, 0.75), mira: 1 },
    ...(porElLado
      ? [
          { t: 1.6, p: L(0.85, retrato ? 0.7 : 0.88, 0.45), mira: 0.2 },
          { t: 2.7, p: L(lejos * 0.96, 0.18, 0), mira: 0 },
          { t: 3.7, p: L(0.82, -0.5, atras), mira: 0 },
        ]
      : [
          { t: 1.5, p: L(0.42, 1, 0.5), mira: 0.25 },
          { t: 2.5, p: L(0.62, arriba + 0.24, -0.02), mira: 0.1 },
          { t: 3.6, p: L(0.52, 0.42, atras), mira: 0 },
        ]),
    { t: 4.7, p: L(-0.08, -0.46, atras), mira: 0 },
    // En pantalla grande cabe por dentro del aro, de atrás hacia delante; en el móvil, lo rodea.
    { t: 5.6, p: retrato ? L(-1.2, -0.1, atras * 0.3) : L(-0.53, 0, 0.02), mira: 0.1 },
    { t: 6.6, p: L(-0.66, 0.42, 0.7), mira: 0.5 },
    { t: 7.8, p: L(0, 0.46, 0.6), mira: 0.75 },
    // Toca la miel.
    { t: 8.7, p: L(0.09, 0.2, 0.36), mira: 0.6 },
    { t: 9.7, p: L(-0.2, 0.7, 0.6), mira: 0.8 },
    { t: 11, p: L(0.02, arriba + 0.3, 0.22), mira: 0.5 },
    // Se posa en el borde de arriba, y descansa.
    { t: POSADA.desde, p: L(0.1, arriba, 0), mira: 1, quieta: true },
    { t: POSADA.hasta, p: L(0.1, arriba, 0), mira: 1, quieta: true },
    { t: 16.4, p: L(0.02, arriba + 0.34, 0.45), mira: 0.8 },
    // Se acerca a mirar las letras.
    { t: 17.8, p: L(-lejos * 0.92, 0.62, 0.9), mira: 0.6 },
    { t: 19, p: L(-lejos, -0.18, 0.8), mira: 0.4 },
    { t: 20, p: L(-0.55, -0.74, 0.55), mira: 0.05 },
    { t: 21, p: L(0.42, -0.4, 0.46), mira: 0.3 },
    { t: 21.8, p: L(0.18, 0.16, 0.38), mira: 0.6 },
  ];

  const a = curva(entrada, null);
  const b = curva(vuelta, DURA);
  const base = reposo.clone();

  const hora = (t: number) => (t - VUELTA) % DURA;
  const prisa = (t: number) => {
    if (t < VUELTA) return 1;
    const h = hora(t);
    return 1 - escalon(POSADA.desde - 0.12, POSADA.desde + 0.3, h) * (1 - escalon(POSADA.hasta - 0.35, POSADA.hasta, h));
  };
  const en = (t: number, s: THREE.Vector3) => {
    if (t < VUELTA) a.en(t, s);
    else b.en(hora(t), s);
    s.applyMatrix4(base);
    // El temblor de quien se sostiene en el aire.
    const aire = Math.min(1, Math.max(0, (t - ENCAJE) / 1.2)) * prisa(t) * talla;
    s.x += Math.sin(t * 1.9) * 0.08 * aire;
    s.y += Math.sin(t * 2.7 + 1) * 0.1 * aire;
    return s;
  };
  const mira = (t: number) => (t < VUELTA ? a.mira(t) : b.mira(hora(t)));

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const va = new THREE.Vector3();
  const acelera = new THREE.Vector3();
  const frente = new THREE.Vector3();
  const sube = new THREE.Vector3();
  const derecha = new THREE.Vector3();
  const reposa = new THREE.Vector3();
  const ejes = new THREE.Matrix4();
  const giroLogo = new THREE.Quaternion();
  const nada = new THREE.Vector3();
  const nada2 = new THREE.Vector3();

  return {
    base,
    en,
    prisa,
    rapidez: (t) => en(t + 0.03, p1).distanceTo(en(t - 0.03, p0)) / 0.06,
    giro: (t, q) => {
      const h = 0.09;
      en(t - h, p0);
      en(t, p1);
      en(t + h, p2);
      va.subVectors(p2, p0).divideScalar(2 * h);
      acelera.copy(p2).add(p0).addScaledVector(p1, -2).divideScalar(h * h);
      const v = va.length();
      // Parada no hay rumbo que seguir: entonces mira al frente.
      const rumbo = Math.min(1, v / 1.6) * (1 - mira(t));
      frente.set(0.18 * lado * Math.sin(t * 0.7), -0.06, 1).multiplyScalar(1 - rumbo);
      if (v > 0.001) frente.addScaledVector(va, rumbo / v);
      // De perfil siempre deja ver algo la cara: ni de espaldas del todo ni de canto.
      frente.z += 0.3 * rumbo;
      frente.normalize();
      // Se inclina hacia dentro de la curva, y sube el morro al frenar.
      sube.set(0, 1, 0).addScaledVector(acelera, 0.022 * rumbo).normalize();
      // Posada, de tres cuartos y derecha sobre el borde del logo.
      const suelo = 1 - prisa(t);
      if (suelo > 0) {
        base.decompose(nada, giroLogo, nada2);
        reposa.set(-0.66 * lado, 0, 0.75).applyQuaternion(giroLogo);
        frente.lerp(reposa, suelo).normalize();
        reposa.set(0, 1, 0).applyQuaternion(giroLogo);
        sube.lerp(reposa, suelo).normalize();
      }
      derecha.crossVectors(sube, frente).normalize();
      sube.crossVectors(frente, derecha).normalize();
      return q.setFromRotationMatrix(ejes.makeBasis(derecha, sube, frente));
    },
    cuandoPasa: (x, porDonde) => {
      for (let t = TITULO.desde; t < TITULO.hasta; t += 0.01) if ((porDonde(t) - x) * lado >= 0) return t;
      return TITULO.hasta;
    },
  };
}
