/** La cinta de luz que deja la abeja: brilla en la punta y se apaga por detrás. */
import * as THREE from 'three';

export interface Estela {
  malla: THREE.Mesh;
  /** `donde` dice en qué sitio estaba en cada segundo; `fuerza`, cuánto se ve. */
  mueve: (t: number, donde: (t: number, s: THREE.Vector3) => THREE.Vector3, camara: THREE.Vector3, fuerza: number) => void;
  libera: () => void;
}

export function crearEstela(tramos: number, grosor: number): Estela {
  const n = tramos + 1;
  const puntos = new Float32Array(n * 2 * 3);
  const datos = new Float32Array(n * 2 * 2);
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    datos.set([i / tramos, -1, i / tramos, 1], i * 4);
    if (i < tramos) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(puntos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aDato', new THREE.BufferAttribute(datos, 2));
  geo.setIndex(indices);
  const uniformes = { uFuerza: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: uniformes,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: 'attribute vec2 aDato; varying vec2 vD; void main() { vD = aDato; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vD; uniform float uFuerza;
      void main() {
        float ancho = 1.0 - vD.y * vD.y;
        float cola = pow(1.0 - vD.x, 1.7);
        float alma = pow(ancho, 7.0);
        vec3 c = mix(vec3(1.0, 0.46, 0.04), vec3(1.0, 0.86, 0.55), alma * (1.0 - vD.x));
        gl_FragColor = vec4(c, (ancho * 0.34 + alma * 0.9) * cola * uFuerza);
        #include <colorspace_fragment>
      }`,
  });
  const malla = new THREE.Mesh(geo, mat);
  malla.frustumCulled = false;
  malla.renderOrder = 5;
  const p = new THREE.Vector3();
  const antes = new THREE.Vector3();
  const va = new THREE.Vector3();
  const ojo = new THREE.Vector3();
  return {
    malla,
    mueve: (t, donde, camara, fuerza) => {
      uniformes.uFuerza.value = fuerza;
      malla.visible = fuerza > 0.01;
      if (!malla.visible) return;
      const PASO = 0.95 / tramos;
      donde(t + PASO, antes);
      for (let i = 0; i < n; i++) {
        donde(Math.max(-0.2, t - i * PASO), p);
        va.subVectors(antes, p);
        ojo.subVectors(camara, p);
        // De canto a la cámara no se vería: siempre se abre hacia ella.
        va.cross(ojo).normalize().multiplyScalar(grosor * (0.25 + 0.75 * Math.pow(1 - i / n, 0.6)));
        puntos.set([p.x - va.x, p.y - va.y, p.z - va.z, p.x + va.x, p.y + va.y, p.z + va.z], i * 6);
        antes.copy(p);
      }
      geo.getAttribute('position').needsUpdate = true;
    },
    libera: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
