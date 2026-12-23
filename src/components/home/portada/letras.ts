/**
 * El título de la portada, en letras con volumen.
 *
 * Salen del título de verdad, el `h1` de la página: se mira dónde ha puesto el
 * navegador cada letra, se dibuja en un lienzo, se sigue su contorno y se le da
 * grosor. Así vale para los diez idiomas —también para el árabe, el urdu, el
 * hindi y el bengalí, que unen las letras: ahí la pieza es la palabra entera— y
 * cae exactamente encima del texto, que sigue en la página para quien lo lee con
 * un lector de pantalla y para quien no tiene 3D.
 */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ONDAS } from './pared';

/** Una letra, o una palabra, tal y como está en la página. En píxeles del lienzo. */
export interface Trozo {
  texto: string;
  x: number;
  /** La línea en que se apoya. */
  base: number;
  ancho: number;
  /** Lo que mide la letra. */
  cuerpo: number;
  fuente: string;
  /** La inclinación y el grosor, como los pide el lienzo: «italic 900». */
  peso: string;
  miel: boolean;
  rtl: boolean;
  /** De qué renglón es: 0, 1, 2… */
  linea: number;
}

/** Los idiomas que unen las letras: partirlos rompe la escritura. */
const UNIDAS = /^(ar|ur|hi|bn)\b/;

/** Lee el título: qué letras hay y dónde. `lineas` son sus renglones, y `[data-miel]` el de color. */
export function leerTitulo(lineas: HTMLElement[], lienzo: DOMRect): Trozo[] {
  const trozos: Trozo[] = [];
  const unida = UNIDAS.test(document.documentElement.lang);
  const rango = document.createRange();
  lineas.forEach((linea, n) => {
    const estilo = getComputedStyle(linea);
    const cuerpo = parseFloat(estilo.fontSize);
    // Un testigo sin tamaño, apoyado en la línea de base: dice a qué altura está.
    const testigo = document.createElement('span');
    testigo.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    linea.prepend(testigo);
    const nodos: Text[] = [];
    const paseo = document.createTreeWalker(linea, NodeFilter.SHOW_TEXT);
    while (paseo.nextNode()) nodos.push(paseo.currentNode as Text);
    const base0 = testigo.getBoundingClientRect().bottom;
    let desde: number | null = null;
    for (const nodo of nodos) {
      const trocitos = unida ? nodo.data.matchAll(/\S+/g) : nodo.data.matchAll(/\S\p{M}*/gu);
      for (const m of trocitos) {
        rango.setStart(nodo, m.index);
        rango.setEnd(nodo, m.index + m[0].length);
        const r = rango.getClientRects()[0];
        if (!r || r.width < 0.5) continue;
        // Del borde de arriba de la caja a la base: lo mismo en todas las letras.
        desde ??= base0 - r.top;
        trozos.push({
          texto: m[0],
          x: r.left - lienzo.left,
          base: r.top + desde - lienzo.top,
          ancho: r.width,
          cuerpo,
          fuente: estilo.fontFamily,
          peso: `${estilo.fontStyle} ${estilo.fontWeight}`,
          miel: linea.hasAttribute('data-miel'),
          rtl: estilo.direction === 'rtl',
          linea: n,
        });
      }
    }
    testigo.remove();
  });
  return trozos;
}

/* ── del dibujo de una letra a su contorno ── */

/** A qué tamaño se dibuja para seguirle el borde. Con el suavizado, de sobra. */
const TALLA = 150;

type Punto = [number, number];

/** Las líneas que separan la tinta del papel, cerradas y siempre con la tinta al mismo lado. */
function contornos(tinta: Uint8ClampedArray, w: number, h: number): Punto[][] {
  const en = (x: number, y: number) => tinta[(y * w + x) * 4 + 3];
  // Cada borde de la rejilla es un nudo: los de lado, primero; los de arriba abajo, después.
  const N = w * h;
  const sigue = new Int32Array(N * 2).fill(-1);
  const T = (x: number, y: number) => y * w + x;
  const L = (x: number, y: number) => N + y * w + x;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const c = (en(x, y) > 127 ? 1 : 0) | (en(x + 1, y) > 127 ? 2 : 0) | (en(x + 1, y + 1) > 127 ? 4 : 0) | (en(x, y + 1) > 127 ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const t = T(x, y);
      const b = T(x, y + 1);
      const l = L(x, y);
      const r = L(x + 1, y);
      if (c === 1) sigue[t] = l;
      else if (c === 2) sigue[r] = t;
      else if (c === 3) sigue[r] = l;
      else if (c === 4) sigue[b] = r;
      else if (c === 5) {
        sigue[t] = l;
        sigue[b] = r;
      } else if (c === 6) sigue[b] = t;
      else if (c === 7) sigue[b] = l;
      else if (c === 8) sigue[l] = b;
      else if (c === 9) sigue[t] = b;
      else if (c === 10) {
        sigue[r] = t;
        sigue[l] = b;
      } else if (c === 11) sigue[r] = b;
      else if (c === 12) sigue[l] = r;
      else if (c === 13) sigue[t] = r;
      else sigue[l] = t;
    }
  }
  const donde = (n: number): Punto => {
    if (n < N) {
      const x = n % w;
      const y = (n - x) / w;
      const a = en(x, y);
      const b = en(x + 1, y);
      return [x + (127.5 - a) / (b - a), y];
    }
    const x = (n - N) % w;
    const y = (n - N - x) / w;
    const a = en(x, y);
    const b = en(x, y + 1);
    return [x, y + (127.5 - a) / (b - a)];
  };
  const salida: Punto[][] = [];
  for (let i = 0; i < sigue.length; i++) {
    if (sigue[i] < 0) continue;
    const vuelta: Punto[] = [];
    let n = i;
    while (n >= 0 && sigue[n] >= 0) {
      vuelta.push(donde(n));
      const s = sigue[n];
      sigue[n] = -1;
      n = s;
    }
    if (vuelta.length > 8) salida.push(vuelta);
  }
  return salida;
}

/** Quita los puntos que sobran en lo recto (Douglas-Peucker), sobre una línea cerrada. */
function simplifica(p: Punto[], tolerancia: number): Punto[] {
  const guarda = new Uint8Array(p.length);
  let lejos = 0;
  let max = -1;
  p.forEach(([x, y], i) => {
    const d = (x - p[0][0]) ** 2 + (y - p[0][1]) ** 2;
    if (d > max) {
      max = d;
      lejos = i;
    }
  });
  guarda[0] = guarda[lejos] = 1;
  const pila: [number, number][] = [
    [0, lejos],
    [lejos, p.length],
  ];
  while (pila.length) {
    const [a, b] = pila.pop()!;
    const [ax, ay] = p[a];
    const [bx, by] = p[b % p.length];
    const largo = Math.hypot(bx - ax, by - ay) || 1;
    let peor = 0;
    let cual = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (p[i][1] - ay) - (by - ay) * (p[i][0] - ax)) / largo;
      if (d > peor) {
        peor = d;
        cual = i;
      }
    }
    if (cual >= 0 && peor > tolerancia) {
      guarda[cual] = 1;
      pila.push([a, cual], [cual, b]);
    }
  }
  return p.filter((_, i) => guarda[i]);
}

/**
 * Devuelve la punta a las esquinas. Al seguir el borde, cada esquina sale cortada en
 * dos o tres puntos casi juntos. Con el bisel, que mete el contorno hacia dentro, se
 * cruzarían, y la cara de la letra saldría mal troceada.
 */
function afila(p: Punto[]): Punto[] {
  const n = p.length;
  const largo = (a: Punto, b: Punto) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const corto = (i: number) => largo(p[i % n], p[(i + 1) % n]) < 1.9;
  // Se empieza por un punto que no esté en mitad de una esquina.
  let desde = 0;
  while (desde < n && corto(desde + n - 1)) desde++;
  if (desde === n) return p;
  const q: Punto[] = [];
  for (let k = 0; k < n; ) {
    const i = desde + k;
    let m = 0;
    while (k + m < n - 1 && corto(i + m)) m++;
    k += m + 1;
    const a = p[i % n];
    const b = p[(i + m) % n];
    // Suelto, o una curva de verdad: se queda como está.
    if (m === 0 || largo(a, b) > 3) {
      for (let j = 0; j <= m; j++) q.push(p[(i + j) % n]);
      continue;
    }
    // La punta está donde se cruzan los dos lados. Si es tan aguda que queda lejos, basta con juntarlos.
    const z = p[(i + n - 1) % n];
    const d = p[(i + m + 1) % n];
    const ux = a[0] - z[0];
    const uy = a[1] - z[1];
    const vx = d[0] - b[0];
    const vy = d[1] - b[1];
    const cruz = ux * vy - uy * vx;
    const u = Math.abs(cruz) < 1e-6 ? Infinity : ((b[0] - a[0]) * vy - (b[1] - a[1]) * vx) / cruz;
    const punta: Punto = [a[0] + ux * u, a[1] + uy * u];
    q.push(largo(punta, a) < 5 ? punta : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  return q.length > 2 ? q : p;
}

function area(p: Punto[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
  return a / 2;
}

function dentro([x, y]: Punto, p: Punto[]): boolean {
  let si = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) si = !si;
  }
  return si;
}

let taller: CanvasRenderingContext2D | null = null;

/** La silueta de una letra, con la letra de cuerpo 1, la base en y = 0 y su borde izquierdo en x = 0. */
function silueta(t: Trozo): THREE.Shape[] {
  taller ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!taller) return [];
  const x = taller;
  const letra = `${t.peso} ${TALLA}px ${t.fuente}`;
  x.font = letra;
  const mide = x.measureText(t.texto);
  // Por los lados y por arriba y abajo, aire de sobra: hay letras que se salen de su caja.
  const izq = Math.ceil(Math.max(0, mide.actualBoundingBoxLeft) + TALLA * 0.12);
  const der = Math.ceil(Math.max(mide.width, mide.actualBoundingBoxRight) + TALLA * 0.12);
  const arriba = Math.ceil(mide.actualBoundingBoxAscent + TALLA * 0.08);
  const abajo = Math.ceil(Math.max(0, mide.actualBoundingBoxDescent) + TALLA * 0.08);
  const w = izq + der;
  const h = arriba + abajo;
  x.canvas.width = w;
  x.canvas.height = h;
  // Cambiar el tamaño del lienzo borra la letra puesta.
  x.font = letra;
  x.textAlign = 'left';
  x.direction = t.rtl ? 'rtl' : 'ltr';
  x.fillStyle = '#000';
  x.fillText(t.texto, izq, arriba);
  const lineas = contornos(x.getImageData(0, 0, w, h).data, w, h)
    .map((c) => afila(simplifica(c, 0.22)))
    .filter((c) => c.length > 2 && Math.abs(area(c)) > 6);
  const fuera = lineas.filter((c) => area(c) > 0).map((c) => ({ c, a: area(c), huecos: [] as Punto[][] }));
  for (const c of lineas) {
    if (area(c) > 0) continue;
    const dueno = fuera.filter((f) => dentro(c[0], f.c)).sort((a, b) => a.a - b.a)[0];
    dueno?.huecos.push(c);
  }
  const pasa = (c: Punto[]) => c.map(([a, b]) => new THREE.Vector2((a - izq) / TALLA, (arriba - b) / TALLA));
  return fuera.map(({ c, huecos }) => {
    const s = new THREE.Shape(pasa(c));
    s.holes = huecos.map((q) => new THREE.Path(pasa(q)));
    return s;
  });
}

/* ── y del contorno, la letra maciza ── */

/** Con la letra a cuerpo 1. */
const GROSOR = 0.14;
const BISEL = 0.026;

interface Tinta {
  arriba: string;
  abajo: string;
  /** El bisel, que es lo que más luce. */
  filo: string;
  /** El fondo del canto. */
  atras: string;
  /** Si es la cara de delante, o el canto. */
  cara: boolean;
  /** De miel: se mueve por dentro. */
  liquida: boolean;
}

/**
 * La letra con su grosor. El bisel va hacia dentro, para que mida lo mismo que en la
 * página; si en algún trazo muy fino no cabe y la cara sale mal, más pequeño, o sin él.
 */
function maciza(formas: THREE.Shape[], bisel: number, biseles: number): THREE.BufferGeometry {
  const extruye = (b: number) =>
    new THREE.ExtrudeGeometry(formas, {
      depth: GROSOR + (b ? 0 : 2 * BISEL),
      bevelEnabled: b > 0,
      bevelThickness: BISEL,
      bevelSize: b,
      bevelOffset: -b,
      bevelSegments: biseles,
      curveSegments: 1,
    });
  let g = extruye(bisel);
  if (malTroceada(g, formas, bisel)) {
    g.dispose();
    g = extruye(bisel * 0.4);
    if (malTroceada(g, formas, bisel * 0.4)) {
      g.dispose();
      g = extruye(0);
      g.translate(0, 0, -BISEL);
    }
  }
  g.deleteAttribute('uv');
  const lisa = alisa(g);
  if (lisa !== g) g.dispose();
  return lisa;
}

/** ¿Mide la cara de delante lo que tiene que medir? */
function malTroceada(g: THREE.BufferGeometry, formas: THREE.Shape[], bisel: number): boolean {
  let debe = 0;
  let todo = 0;
  /** Cada contorno da una vuelta entera, y en sus esquinas el bisel quita algo menos. */
  let vueltas = 0;
  for (const f of formas) {
    for (const [k, borde] of [f as THREE.Path, ...f.holes].entries()) {
      const v = borde.getPoints(1);
      const a = Math.abs(THREE.ShapeUtils.area(v));
      debe += (k === 0 ? a : -a) - bisel * borde.getLength();
      if (k === 0) todo += a;
      vueltas++;
    }
  }
  const p = g.getAttribute('position');
  const alto = GROSOR + BISEL - 1e-4;
  let sale = 0;
  for (let i = 0; i < p.count; i += 3) {
    if (p.getZ(i) < alto || p.getZ(i + 1) < alto || p.getZ(i + 2) < alto) continue;
    sale += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getY(i + 2) - p.getY(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getY(i + 1) - p.getY(i))) / 2;
  }
  return Math.abs(sale - debe) > 0.03 * todo + 8 * bisel * bisel * vueltas;
}

/** Las normales suaves en las curvas, y la cara de delante, plana del todo: si no, salen vetas. */
function alisa(bruta: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = toCreasedNormals(bruta, 0.72);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i += 3) {
    if (Math.abs(p.getZ(i) - p.getZ(i + 1)) < 1e-5 && Math.abs(p.getZ(i) - p.getZ(i + 2)) < 1e-5) {
      const z = n.getZ(i) < 0 ? -1 : 1;
      for (let k = 0; k < 3; k++) n.setXYZ(i + k, 0, 0, z);
    }
  }
  return g;
}

export interface Letra {
  malla: THREE.Mesh;
  /** Su sitio, en unidades de la escena. */
  x: number;
  y: number;
  /** Dónde está en la línea, de 0 a 1 según se lee: para que entren en orden. */
  turno: number;
  linea: number;
}

export interface Titulo {
  grupo: THREE.Group;
  letras: Letra[];
  uniformes: { uT: { value: number }; uLuz: { value: THREE.Vector3 }; uOndas: { value: THREE.Vector4[] } };
  libera: () => void;
}

interface Montaje {
  /** De píxeles del lienzo a unidades de la escena. */
  aX: (px: number) => number;
  aY: (px: number) => number;
  /** Lo que mide un píxel. */
  escala: number;
  biseles: number;
  /** Las ondas de la pared: al pasar, también encienden las letras. */
  ondas: { value: THREE.Vector4[] };
  /** Se llama entre letra y letra: deja que la página siga moviéndose. */
  respira: () => Promise<void> | void;
}

export async function crearTitulo(trozos: Trozo[], { aX, aY, escala, biseles, ondas, respira }: Montaje): Promise<Titulo> {
  const uniformes = { uT: { value: 0 }, uLuz: { value: new THREE.Vector3(0, 0, 0) }, uOndas: ondas };

  /**
   * El color lo pone la letra —de arriba abajo, y del borde hacia atrás— y las
   * luces solo le dan relieve: así son del mismo marfil y de la misma miel que las
   * de la página, y se leen igual de bien.
   */
  const material = ({ arriba, abajo, filo, atras, cara, liquida }: Tinta) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#FFFFFF',
      emissive: '#000000',
      roughness: liquida ? 0.14 : 0.3,
      clearcoat: 1,
      clearcoatRoughness: liquida ? 0.05 : 0.12,
      toneMapped: false,
    });
    const tintas = { uArriba: { value: new THREE.Color(arriba) }, uAbajo: { value: new THREE.Color(abajo) }, uFilo: { value: new THREE.Color(filo) }, uAtras: { value: new THREE.Color(atras) } };
    // three reparte un mismo programa entre los materiales que se parecen: estos cuatro no son el mismo.
    mat.customProgramCacheKey = () => `letra-${cara}-${liquida}`;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniformes, tintas);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMundo;\nvarying vec3 vLocal;\nvarying vec3 vCara;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMundo = (modelMatrix * vec4(position, 1.0)).xyz;\nvLocal = position;\nvCara = normal;');
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vMundo;
          varying vec3 vLocal;
          varying vec3 vCara;
          uniform float uT;
          uniform vec3 uLuz, uArriba, uAbajo, uFilo, uAtras;
          uniform vec4 uOndas[${ONDAS}];
          float olas(vec2 p) {
            return sin(p.x * 2.1 + uT * 0.55 + 1.3 * sin(p.y * 1.7 - uT * 0.31)) + sin(p.y * 3.3 - uT * 0.42 + 1.1 * sin(p.x * 1.3 + uT * 0.27)) + 0.5 * sin((p.x + p.y) * 4.1 + uT * 0.6);
          }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          liquida
            ? `#include <normal_fragment_maps>
          // La miel no está quieta: su superficie se mueve, y con ella lo que refleja.
          vec2 q = vMundo.xy;
          float o = olas(q);
          normal = normalize(normal + vec3(olas(q - vec2(0.03, 0.0)) - o, olas(q - vec2(0.0, 0.03)) - o, 0.0) * 2.4);`
            : '#include <normal_fragment_maps>',
        )
        .replace(
          '#include <opaque_fragment>',
          `// Al pasar la abeja o una onda, la letra se enciende.
          float dl = distance(vMundo.xy, uLuz.xy);
          float encendida = exp(-dl * dl * 0.9) * uLuz.z;
          for (int i = 0; i < ${ONDAS}; i++) {
            float edad = uT - uOndas[i].z;
            if (edad > 0.0 && edad < 6.0) {
              float frenteO = (distance(vMundo.xy, uOndas[i].xy) - edad * 3.4) / 0.5;
              encendida += exp(-frenteO * frenteO) * uOndas[i].w * 0.6;
            }
          }
          vec3 brillo = max(vec3(0.0), outgoingLight - totalDiffuse - totalEmissiveRadiance);
          float relieve = clamp(dot(totalDiffuse, vec3(0.42)), 0.0, 1.0);
          ${
            cara
              ? 'vec3 tinta = mix(uAbajo, uArriba, smoothstep(-0.36, 0.4, vLocal.y));\n          outgoingLight = tinta * (0.8 + 0.22 * relieve) + brillo * BRILLO;'
              : 'vec3 tinta = mix(mix(uAtras, uAbajo, smoothstep(FONDO, 0.0, vLocal.z)), uFilo, smoothstep(0.08, 0.7, vCara.z));\n          outgoingLight = tinta * (0.62 + 0.45 * relieve) + brillo * BRILLO;'
          }
          outgoingLight += vec3(1.0, 0.6, 0.16) * encendida * 0.55;
          #include <opaque_fragment>`
            // En la miel el reflejo también es de miel: en blanco la volvía rosada.
            .replace(/BRILLO/g, liquida ? 'vec3(0.62, 0.57, 0.28)' : '0.3')
            .replace('FONDO', (-GROSOR - 2 * BISEL).toFixed(3)),
        );
    };
    return mat;
  };

  const marfil = material({ arriba: '#FFFFFF', abajo: '#F3E6CF', filo: '#FFFFFF', atras: '#FFFFFF', cara: true, liquida: false });
  // A media altura, la miel del logo (#E29A2E): la de la palabra que importa en
  // los demás títulos.
  const miel = material({ arriba: '#EFAC45', abajo: '#DC9224', filo: '#FFFFFF', atras: '#FFFFFF', cara: true, liquida: true });
  const cantoOro = material({ arriba: '#FFFFFF', abajo: '#D98A12', filo: '#FFCB62', atras: '#5E3305', cara: false, liquida: false });
  const cantoMiel = material({ arriba: '#FFFFFF', abajo: '#A85F08', filo: '#FBD38C', atras: '#3E1F02', cara: false, liquida: false });

  const grupo = new THREE.Group();
  const letras: Letra[] = [];
  const hechas = new Map<string, THREE.BufferGeometry>();
  const total = Math.max(1, trozos.length - 1);
  for (const [i, t] of trozos.entries()) {
    await respira();
    const clave = `${t.texto}|${t.fuente}|${t.peso}`;
    let geo = hechas.get(clave);
    if (!geo) {
      // En las escrituras finas, un bisel fino.
      geo = maciza(silueta(t), /Nastaliq/.test(t.fuente) ? 0.008 : 0.02, biseles);
      // El centro de la letra, en su centro: así puede girar sobre sí misma.
      // Y la cara de delante, en z = 0: justo encima del texto de la página.
      geo.translate(-t.ancho / t.cuerpo / 2, -0.35, -GROSOR - BISEL);
      hechas.set(clave, geo);
    }
    const malla = new THREE.Mesh(geo, t.miel ? [miel, cantoMiel] : [marfil, cantoOro]);
    malla.scale.setScalar(t.cuerpo * escala);
    malla.castShadow = true;
    malla.receiveShadow = true;
    const x = aX(t.x + t.ancho / 2);
    const y = aY(t.base - 0.35 * t.cuerpo);
    malla.position.set(x, y, 0);
    grupo.add(malla);
    letras.push({ malla, x, y, turno: i / total, linea: t.linea });
  }

  return {
    grupo,
    letras,
    uniformes,
    libera: () => {
      hechas.forEach((g) => g.dispose());
      for (const m of [marfil, miel, cantoOro, cantoMiel]) m.dispose();
    },
  };
}
