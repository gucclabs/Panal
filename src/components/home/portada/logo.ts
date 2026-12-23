/**
 * El logo de Panal con volumen: el aro de marfil y el núcleo de miel, en su sitio
 * exacto de `public/logo.svg` (desplazado un poco a la derecha y hacia abajo).
 */
import * as THREE from 'three';
import { formaHex } from './hexagono';

export interface Logo {
  grupo: THREE.Group;
  aro: THREE.Mesh;
  nucleo: THREE.Mesh;
  uniformes: {
    /** Cuánto del aro se ha trazado ya, de 0 a 1, desde `uDesde` (radianes). */
    uTrazo: { value: number };
    uDesde: { value: number };
    /** -1, en el sentido del reloj; 1, al revés (árabe y urdu). */
    uGiro: { value: number };
    uT: { value: number };
    /** Lo que arde el núcleo de más: sube al encajar y con cada onda. */
    uAscua: { value: number };
    /** Lo que alumbra la miel a la cara de dentro del aro. */
    uMiel: { value: number };
  };
  libera: () => void;
}

/**
 * Una gota con el contorno del hexágono: abombada por delante y plana por detrás.
 * Son anillos cada vez más pequeños y más altos, y las normales, suaves.
 */
function gota(r: number, redondeo: number, alto: number, anillos: number): THREE.BufferGeometry {
  const orilla = formaHex(r, redondeo).getSpacedPoints(120);
  orilla.pop();
  const n = orilla.length;
  const sitios: number[] = [];
  const caras: number[] = [];
  for (let j = 0; j < anillos; j++) {
    // Casi vertical en la orilla y casi llana arriba.
    const u = j / anillos;
    const talla = Math.pow(1 - Math.pow(u, 2.6), 1 / 2.6);
    const z = alto * Math.pow(1 - Math.pow(1 - u, 2.6), 1 / 2.6);
    for (const q of orilla) sitios.push(q.x * talla, q.y * talla, z);
  }
  sitios.push(0, 0, alto);
  const punta = n * anillos;
  for (let j = 0; j < anillos; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i;
      const b = j * n + ((i + 1) % n);
      if (j === anillos - 1) caras.push(a, b, punta);
      else caras.push(a, b, b + n, a, b + n, a + n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sitios, 3));
  g.setIndex(caras);
  g.computeVertexNormals();
  return g;
}

/** Con el aro de radio 1. El grupo se escala al tamaño que toque. */
export function crearLogo(biseles: number): Logo {
  const BANDA = 0.125;
  const uniformes: Logo['uniformes'] = {
    uTrazo: { value: 1 },
    uDesde: { value: Math.PI },
    uGiro: { value: -1 },
    uT: { value: 0 },
    uAscua: { value: 0 },
    uMiel: { value: 1 },
  };

  const FONDO = 0.11;
  const geoAro = new THREE.ExtrudeGeometry(formaHex(1 + BANDA / 2, BANDA * 0.7, { r: 1 - BANDA / 2, redondeo: BANDA * 0.32 }), {
    depth: FONDO,
    bevelEnabled: true,
    bevelThickness: 0.062,
    bevelSize: 0.046,
    bevelOffset: -0.028,
    bevelSegments: biseles,
    curveSegments: 10,
  });
  geoAro.translate(0, 0, -FONDO / 2);
  const matAro = new THREE.MeshPhysicalMaterial({
    color: '#FFFAF0',
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: '#FFF3DF',
    emissiveIntensity: 0.33,
  });
  matAro.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniformes);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSitio;\nvarying vec3 vCara;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSitio = position;\nvCara = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSitio;\nvarying vec3 vCara;\nuniform float uTrazo, uDesde, uGiro, uMiel;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // La abeja lo va trazando: detrás de ella, al rojo; luego se enfría a marfil.
        float vuelta = mod(uGiro * (atan(vSitio.y, vSitio.x) - uDesde), 6.28318) / 6.28318;
        if (uTrazo < 1.0 && vuelta > uTrazo) discard;
        float reciente = uTrazo >= 1.35 ? 0.0 : exp(-max(0.0, uTrazo - vuelta) * 9.0);
        totalEmissiveRadiance += vec3(1.0, 0.5, 0.06) * reciente * 3.2;
        float haciaMiel = max(0.0, dot(vCara.xy, -normalize(vSitio.xy)));
        totalEmissiveRadiance += vec3(1.0, 0.46, 0.05) * haciaMiel * uMiel * 0.9;`,
      );
  };
  const aro = new THREE.Mesh(geoAro, matAro);
  aro.castShadow = true;
  aro.receiveShadow = true;

  // El núcleo: una gota de miel con forma de celda.
  const R = 0.375;
  const geoNucleo = gota(R, R * 0.17, 0.15, biseles * 3);
  const matNucleo = new THREE.MeshPhysicalMaterial({
    color: '#E08C0A',
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  matNucleo.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniformes);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSitio;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSitio = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSitio;\nuniform float uT, uAscua;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Luz por dentro, como la miel al trasluz: más clara abajo y en los bordes.
        float borde = max(abs(vSitio.y), abs(vSitio.x) * 0.866 + abs(vSitio.y) * 0.5) / ${(R * 0.866).toFixed(4)};
        float dentro = 0.17 + 0.22 * smoothstep(0.45, 1.0, borde) + 0.16 * smoothstep(0.25, -0.38, vSitio.y);
        dentro += 0.03 * sin(uT * 1.7);
        totalEmissiveRadiance += vec3(1.0, 0.43, 0.025) * dentro + vec3(1.0, 0.56, 0.2) * uAscua;`,
      );
  };
  const nucleo = new THREE.Mesh(geoNucleo, matNucleo);
  nucleo.castShadow = true;
  nucleo.position.set(0.0893, -0.0536, 0.04);

  const grupo = new THREE.Group();
  grupo.add(aro, nucleo);
  return {
    grupo,
    aro,
    nucleo,
    uniformes,
    libera: () => {
      for (const x of [geoAro, matAro, geoNucleo, matNucleo]) x.dispose();
    },
  };
}
