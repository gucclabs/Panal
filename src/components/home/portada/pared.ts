/**
 * La pared de la portada: un panal de celdas macizas que suben y bajan.
 *
 * Son cientos de prismas, pero una sola pieza para la gráfica (`InstancedMesh`):
 * cada celda sabe dónde está, de qué es y su azar, y su altura y su luz las
 * calcula el sombreador. Así una onda recorre la pared entera sin que el
 * procesador toque una celda.
 *
 * Detrás hay luz de miel: solo se ve por las rendijas, cuando una celda sale.
 */
import * as THREE from 'three';
import { formaHex } from './hexagono';

export const ONDAS = 3;

export interface Pared {
  malla: THREE.InstancedMesh;
  fondo: THREE.Mesh;
  uniformes: {
    uT: { value: number };
    /** Cuánto de la pared ha salido ya, de 0 a 1 (la entrada). */
    uSale: { value: number };
    /** La luz de detrás, de 0 a 1. */
    uFondo: { value: number };
    /** Lo que alumbra el núcleo a las celdas de su alrededor. */
    uMiel: { value: number };
    /** x, y: de dónde sale la onda. z: el segundo en que salió. w: su fuerza. */
    uOndas: { value: THREE.Vector4[] };
    /** x, y: dónde está la abeja. z: cuánto alumbra. */
    uAbeja: { value: THREE.Vector3 };
    /** Lo mismo, para el ratón. */
    uRaton: { value: THREE.Vector3 };
    uLogo: { value: THREE.Vector3 };
    /** La penumbra de debajo del texto: dirección (xy), dónde empieza y dónde acaba. */
    uVela: { value: THREE.Vector4 };
    uVelaMin: { value: number };
  };
  libera: () => void;
}

interface Encargo {
  /** Lo que se ve, en unidades de la escena y con el margen que haga falta. */
  ancho: number;
  alto: number;
  /** Radio de una celda. */
  celda: number;
  logo: { x: number; y: number; r: number };
  /** Hacia dónde está el texto: ahí la pared es toda oscura. */
  esTexto: (x: number, y: number) => boolean;
  biseles: number;
  /** El barniz de las celdas y las sombras: solo si el aparato puede. */
  barniz: boolean;
  sombras: boolean;
}

const NEGRO = new THREE.Color('#15110C');
const CARBON = new THREE.Color('#2B241B');
const GRAFITO = new THREE.Color('#453B2E');
const ORO = new THREE.Color('#E8960F');
const MARFIL = new THREE.Color('#F3EBDD');

function hash(i: number, j: number, k = 0): number {
  const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export function crearPared({ ancho, alto, celda, logo, esTexto, biseles, barniz, sombras }: Encargo): Pared {
  const dx = 1.5 * celda;
  const dy = Math.sqrt(3) * celda;
  // Alineada con el logo: su centro cae en el centro de una celda.
  const sitios: { x: number; y: number; i: number; j: number }[] = [];
  const ni = Math.ceil(ancho / dx) + 2;
  const nj = Math.ceil(alto / dy) + 2;
  for (let i = -ni; i <= ni; i++) {
    for (let j = -nj; j <= nj; j++) {
      const x = logo.x + i * dx;
      const y = logo.y + j * dy + (Math.abs(i) % 2 ? dy / 2 : 0);
      if (Math.abs(x) < ancho / 2 + celda && Math.abs(y) < alto / 2 + celda) sitios.push({ x, y, i, j });
    }
  }

  const HONDO = 2.6;
  const geo = new THREE.ExtrudeGeometry(formaHex(celda * 0.885, celda * 0.12), {
    depth: HONDO,
    bevelEnabled: true,
    bevelThickness: celda * 0.11,
    bevelSize: celda * 0.075,
    bevelSegments: biseles,
    curveSegments: 3,
  });
  // La cara de delante, en z = 0.
  geo.translate(0, 0, -HONDO - celda * 0.11);

  const datos = new Float32Array(sitios.length * 4);
  const mat = barniz
    ? new THREE.MeshPhysicalMaterial({ color: '#FFFFFF', roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.24 })
    : new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.34 });
  const malla = new THREE.InstancedMesh(geo, mat, sitios.length);
  malla.receiveShadow = sombras;
  malla.frustumCulled = false;
  const m = new THREE.Matrix4();
  sitios.forEach(({ x, y, i, j }, k) => {
    m.makeTranslation(x, y, 0);
    malla.setMatrixAt(k, m);
    const d = Math.hypot(x - logo.x, y - logo.y);
    const a = hash(i, j);
    let tipo = 0;
    let color = a < 0.5 ? NEGRO : a < 0.82 ? CARBON : GRAFITO;
    // Las celdas de color, lejos del logo y del texto: que no compitan con ellos.
    if (d > logo.r * 1.3 && !esTexto(x, y)) {
      const b = hash(i, j, 3);
      if (b < 0.12) color = ORO;
      else if (b < 0.18) color = MARFIL;
      else if (b < 0.36) tipo = 1; // con miel
    }
    malla.setColorAt(k, color);
    datos.set([a, tipo, d, hash(i, j, 9)], k * 4);
  });
  geo.setAttribute('aCelda', new THREE.InstancedBufferAttribute(datos, 4));

  const uniformes: Pared['uniformes'] = {
    uT: { value: 0 },
    uSale: { value: 1 },
    uFondo: { value: 1 },
    uMiel: { value: 1 },
    uOndas: { value: Array.from({ length: ONDAS }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uAbeja: { value: new THREE.Vector3(0, 0, 0) },
    uRaton: { value: new THREE.Vector3(0, 0, 0) },
    uLogo: { value: new THREE.Vector3(logo.x, logo.y, logo.r) },
    uVela: { value: new THREE.Vector4(1, 0, -4, 1) },
    uVelaMin: { value: 0.12 },
  };

  mat.customProgramCacheKey = () => `pared-${celda.toFixed(4)}`;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniformes);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aCelda;
        uniform float uT, uSale;
        uniform vec4 uOndas[${ONDAS}];
        uniform vec3 uAbeja, uRaton, uLogo;
        varying vec3 vLocal;
        varying vec3 vN;
        varying vec2 vSitio;
        varying float vLuz;
        varying float vTipo;
        varying float vAzar;
        varying float vSale;
        varying float vPozo;`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
        vec2 sitio = instanceMatrix[3].xy;
        float lejos = aCelda.z;
        // Cada una respira a su aire.
        float altura = (aCelda.x - 0.5) * 0.86 + 0.1 * sin(uT * 0.7 + aCelda.w * 6.28);
        float luz = 0.0;
        for (int i = 0; i < ${ONDAS}; i++) {
          vec4 o = uOndas[i];
          float edad = uT - o.z;
          if (edad > 0.0 && edad < 6.0) {
            float d = distance(sitio, o.xy);
            float frente = (d - edad * 3.4) / 0.85;
            float onda = exp(-frente * frente) * o.w / (1.0 + d * 0.1);
            altura += onda * 0.95;
            luz += onda;
          }
        }
        // Debajo de la abeja y del ratón, las celdas se asoman.
        float da = distance(sitio, uAbeja.xy);
        float cerca = exp(-da * da * 0.85) * uAbeja.z;
        float dr = distance(sitio, uRaton.xy);
        float raton = exp(-dr * dr * 0.7) * uRaton.z;
        altura += cerca * 0.42 + raton * 0.6;
        luz += cerca * 0.75 + raton * 0.8;
        // Dentro del aro del logo, hundidas: el logo flota sobre un pozo.
        float pozo = 1.0 - smoothstep(uLogo.z * 0.86, uLogo.z * 1.08, lejos);
        altura = mix(altura, -1.15 + (aCelda.x - 0.5) * 0.3, pozo);
        // La entrada: salen del fondo, del logo hacia fuera.
        vSale = smoothstep(0.0, 1.0, uSale * 2.3 - lejos * 0.085 - aCelda.w * 0.35);
        altura -= (1.0 - vSale) * 0.95;
        vPozo = pozo;
        transformed.z += altura;
        vLocal = position;
        vN = normal;
        vSitio = sitio;
        vLuz = luz;
        vTipo = aCelda.y;
        vAzar = aCelda.w;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uT, uVelaMin;
        uniform vec4 uVela;
        uniform vec3 uLogo;
        varying vec3 vLocal;
        varying vec3 vN;
        varying vec2 vSitio;
        varying float vLuz;
        varying float vTipo;
        varying float vAzar;
        varying float vSale;
        varying float vPozo;
        uniform float uFondo, uMiel;
        const vec3 MIEL = vec3(1.0, 0.44, 0.035);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float r = max(abs(vLocal.y), abs(vLocal.x) * 0.866 + abs(vLocal.y) * 0.5) / ${(celda * 0.866 * 0.95).toFixed(4)};
        // La celda con miel: el borde macizo y, dentro, la miel.
        float miel = vTipo * step(0.5, vN.z) * (1.0 - smoothstep(0.7, 0.74, r));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.24, 0.004), miel);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.12, miel);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float canto = 1.0 - clamp(vN.z, 0.0, 1.0);
        float abajo = smoothstep(-0.1, -1.5, vLocal.z);
        // La luz de detrás sube por las paredes, y con una onda llega al filo.
        totalEmissiveRadiance += MIEL * canto * (abajo * (1.15 + vLuz * 2.2 + 0.4 * sin(vSitio.x * 0.55 + uT * 0.5 + 1.4 * sin(vSitio.y * 0.6 - uT * 0.33))) * uFondo + vLuz * 0.55);
        // Y el pozo del logo se llena de la luz de su miel.
        float hastaMiel = distance(vSitio + vLocal.xy, uLogo.xy + vec2(0.09, -0.05) * uLogo.z) / uLogo.z;
        totalEmissiveRadiance += MIEL * vPozo * uMiel * (0.3 + 0.7 * canto) * exp(-hastaMiel * hastaMiel * 4.2);
        totalEmissiveRadiance += MIEL * miel * (0.2 + 0.06 * sin(uT * 1.3 + vAzar * 6.28) + vLuz * 0.7) * (0.35 + 1.3 * r * r);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float abierto = smoothstep(uVela.z, uVela.w, dot(vSitio, uVela.xy));
        float vela = mix(uVelaMin, 1.0, abierto);
        // Y todo se apaga hacia lo lejos del logo.
        float lejos = distance(vSitio, uLogo.xy) / uLogo.z;
        vela *= mix(1.0, 0.42, smoothstep(1.6, 4.6, lejos));
        outgoingLight *= (vela + vLuz * 0.12) * vSale;
        // Debajo del texto no hay luces ni brillos —lo tacharían—: solo el dibujo del panal, muy bajo.
        float raya = smoothstep(0.86, 0.97, r) * step(0.4, vN.z);
        vec3 callado = vec3(0.0035, 0.0028, 0.002) + vec3(0.012, 0.0085, 0.004) * raya + vec3(0.05, 0.022, 0.002) * vLuz;
        outgoingLight = mix(callado * vSale, outgoingLight, abierto);
        #include <opaque_fragment>`,
      );
  };

  // El resplandor del fondo, que asoma por las rendijas.
  const matFondo = new THREE.ShaderMaterial({
    uniforms: { uLogo: uniformes.uLogo, uVela: uniformes.uVela, uVelaMin: uniformes.uVelaMin, uFondo: uniformes.uFondo },
    vertexShader: `varying vec2 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec2 vP; uniform vec3 uLogo; uniform vec4 uVela; uniform float uVelaMin, uFondo;
      void main() {
        float d = distance(vP, uLogo.xy) / uLogo.z;
        float vela = mix(uVelaMin, 1.0, smoothstep(uVela.z, uVela.w, dot(vP, uVela.xy)));
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.06) * vela * uFondo * (0.2 + 0.9 * exp(-d * d * 0.32)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const fondo = new THREE.Mesh(new THREE.PlaneGeometry(ancho * 1.6, alto * 1.6), matFondo);

  return {
    malla,
    fondo,
    uniformes,
    libera: () => {
      geo.dispose();
      mat.dispose();
      malla.dispose();
      matFondo.dispose();
      fondo.geometry.dispose();
    },
  };
}
