/**
 * Lo que se refleja en el logo, en las letras y en la abeja: un plató con cuatro
 * pantallas de luz. Se dibuja una sola vez, al empezar.
 */
import * as THREE from 'three';

export function crearAmbiente(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const plato = new THREE.Scene();
  plato.background = new THREE.Color('#060504');
  const cubo = new THREE.BoxGeometry();
  const pantallas: [string, number, [number, number, number], [number, number, number]][] = [
    // color, fuerza, sitio, tamaño
    ['#FFF6E8', 9, [-5, 6, 4], [5, 0.2, 3]],
    ['#FFFFFF', 5, [6, 3, 5], [0.2, 5, 1.2]],
    ['#FFB347', 7, [0, -7, 2], [8, 0.2, 2]],
    ['#FFC45C', 4, [-7, 0, -3], [0.2, 4, 3]],
    ['#FFE3B0', 3, [2, 5, -6], [6, 2, 0.2]],
  ];
  const mats: THREE.Material[] = [];
  for (const [color, fuerza, sitio, talla] of pantallas) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(fuerza) });
    mats.push(m);
    const p = new THREE.Mesh(cubo, m);
    p.position.set(...sitio);
    p.scale.set(...talla);
    plato.add(p);
  }
  const pmrem = new THREE.PMREMGenerator(gl);
  const t = pmrem.fromScene(plato, 0.035);
  pmrem.dispose();
  cubo.dispose();
  mats.forEach((m) => m.dispose());
  return t;
}
