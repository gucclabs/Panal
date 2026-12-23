/**
 * La abeja de la portada, modelada aquí mismo: sin archivo que descargar.
 *
 * Mira hacia +Z y tiene el lomo hacia +Y. Mide unas dos unidades de la cabeza a
 * la punta. Es de la misma familia que los dibujos de la web —plástico brillante,
 * formas redondas, amarillo y negro del logo— salvo el tórax, que lleva pelo de
 * verdad: capas de la misma esfera, cada una un poco más grande y con menos pelos.
 */
import * as THREE from 'three';

export interface Abeja {
  grupo: THREE.Group;
  /** Alas, antenas, patas y respiración, en el segundo `t`. `prisa` de 0 (posada) a 1 (volando). */
  mueve: (t: number, prisa: number) => void;
  libera: () => void;
}

const NEGRO = '#17110B';
const ORO = '#EE9611';

/** Azar fijo: la abeja sale igual en cada visita. */
function azar(semilla: number) {
  let a = semilla;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

/** El dibujo de un ala: la membrana y, dentro, sus celdas, que son un panal. */
function texturaDeAla(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#3c3c3c';
  x.fillRect(0, 0, 512, 256);
  x.strokeStyle = '#ffffff';
  x.lineJoin = 'round';
  const r = 34;
  for (let i = -1; i < 12; i++) {
    for (let j = -1; j < 6; j++) {
      const cx = i * r * 1.5;
      const cy = j * r * Math.sqrt(3) + (i % 2 ? (r * Math.sqrt(3)) / 2 : 0);
      // Hacia la punta, las celdas se deshacen: la vena es más fina.
      x.lineWidth = Math.max(1.6, 5.5 - (cx / 512) * 4);
      x.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      x.closePath();
      x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** Un ala tumbada sobre el suelo (plano XZ), con la bisagra en el origen y la punta en +X. */
function geometriaDeAla(largo: number, ancho: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(largo * 0.22, ancho * 0.34, largo * 0.62, ancho * 0.52, largo * 0.9, ancho * 0.36);
  s.bezierCurveTo(largo * 1.04, ancho * 0.26, largo * 1.02, -ancho * 0.16, largo * 0.86, -ancho * 0.36);
  s.bezierCurveTo(largo * 0.62, -ancho * 0.62, largo * 0.2, -ancho * 0.42, 0, 0);
  const g = new THREE.ShapeGeometry(s, 18);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i);
    const Y = p.getY(i);
    uv[i * 2] = X / largo;
    uv[i * 2 + 1] = Y / ancho + 0.5;
    // Un poco abombada, como una pala.
    p.setXYZ(i, X, Math.sin((X / largo) * Math.PI) * 0.06 - (Y / ancho) ** 2 * 0.1, -Y);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function tubo(puntos: [number, number, number][], grosor: number, lados = 10): THREE.TubeGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(puntos.map((p) => new THREE.Vector3(...p))), puntos.length * 6, grosor, lados);
}

export function crearAbeja({ capas }: { capas: number }): Abeja {
  const grupo = new THREE.Group();
  const cuerpo = new THREE.Group();
  grupo.add(cuerpo);
  const basura: { dispose: () => void }[] = [];
  const guarda = <T extends { dispose: () => void }>(x: T): T => {
    basura.push(x);
    return x;
  };

  const negro = guarda(new THREE.MeshPhysicalMaterial({ color: NEGRO, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.12 }));
  const oro = guarda(new THREE.MeshPhysicalMaterial({ color: ORO, roughness: 0.34, clearcoat: 0.9, clearcoatRoughness: 0.16, emissive: ORO, emissiveIntensity: 0.1 }));
  const ojo = guarda(new THREE.MeshPhysicalMaterial({ color: '#0A0705', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }));
  const chispa = guarda(new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false }));

  const pon = (padre: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(guarda(geo), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    padre.add(m);
    return m;
  };

  /* ── el abdomen: seis anillos, cada uno metido un poco en el anterior ── */
  const abdomen = new THREE.Group();
  abdomen.position.set(0, -0.02, -0.12);
  abdomen.rotation.x = -0.2;
  cuerpo.add(abdomen);
  const LARGO = 1.42;
  const perfil = (s: number) => 0.56 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + s * 0.9)), 0.62) * (1 - 0.16 * s);
  const ANILLOS = 6;
  for (let k = 0; k < ANILLOS; k++) {
    const s0 = k / ANILLOS;
    const s1 = (k + 1) / ANILLOS;
    const puntos: THREE.Vector2[] = [];
    // Cada anillo es una pieza cerrada, con su tapa delante y detrás. Y de atrás
    // hacia delante: el torno mira hacia fuera solo si los puntos van subiendo. Al
    // revés se dibujaba por dentro, y al darse la vuelta la abeja se veía hueca.
    puntos.push(new THREE.Vector2(0, -s1 * LARGO + (s1 < 1 ? 0.02 : -0.012)));
    for (let i = 12; i >= 0; i--) {
      const u = i / 12;
      const s = s0 + (s1 - s0) * u;
      // Abombado en medio y remetido en el borde de atrás: se ve dónde acaba uno y empieza otro.
      const bulto = 1 + 0.055 * Math.sin(Math.PI * Math.min(1, u * 1.08)) - (u > 0.9 ? (u - 0.9) * 0.55 : 0);
      puntos.push(new THREE.Vector2(Math.max(0.001, perfil(s) * bulto), -s * LARGO));
    }
    puntos.push(new THREE.Vector2(0, -s0 * LARGO - 0.02));
    const g = new THREE.LatheGeometry(puntos, 40);
    g.rotateX(Math.PI / 2);
    // El torno gira hacia -Y; con el giro de arriba, el abdomen queda hacia atrás.
    pon(abdomen, g, k % 2 === 0 ? negro : oro);
  }
  const aguijon = new THREE.ConeGeometry(0.05, 0.24, 12);
  aguijon.rotateX(-Math.PI / 2);
  pon(abdomen, aguijon, negro, 0, 0, -LARGO - 0.08);

  /* ── el tórax, con pelo ── */
  const torax = new THREE.Group();
  torax.position.set(0, 0.06, 0.2);
  cuerpo.add(torax);
  const base = new THREE.SphereGeometry(0.43, 32, 24);
  const mBase = guarda(new THREE.MeshStandardMaterial({ color: '#7A4A10', roughness: 1 }));
  const mTorax = pon(torax, base, mBase);
  mTorax.scale.set(1.04, 0.98, 1);
  const pelo = guarda(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.92 }));
  pelo.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDir;\nvarying float vCapa;`)
      .replace(
        '#include <begin_vertex>',
        `vDir = normalize(position);
        vCapa = (float(gl_InstanceID) + 1.0) / ${capas.toFixed(1)};
        vec3 transformed = position + normal * vCapa * 0.17;
        // El pelo cae un poco y se peina hacia atrás.
        transformed += vec3(0.0, -0.035, -0.05) * vCapa * vCapa;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDir;
        varying float vCapa;
        float azar3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 celda = vDir * 25.0;
        vec3 id = floor(celda);
        float a = azar3(id);
        vec3 d = fract(celda) - 0.5 - (vec3(a, azar3(id + 7.0), azar3(id + 13.0)) - 0.5) * 0.5;
        // Cada pelo es más fino cuanto más arriba, y no todos llegan a la punta.
        float grosor = 0.56 * (1.0 - vCapa * 0.86);
        if (length(d) > grosor || vCapa > 0.45 + 0.55 * a) discard;
        vec3 raiz = vec3(0.3, 0.1, 0.0);
        vec3 punta = mix(vec3(0.93, 0.42, 0.02), vec3(1.0, 0.68, 0.16), a);
        diffuseColor.rgb = mix(raiz, punta, smoothstep(0.0, 0.85, vCapa));`,
      );
  };
  const melena = new THREE.InstancedMesh(base, pelo, capas);
  const id = new THREE.Matrix4();
  for (let i = 0; i < capas; i++) melena.setMatrixAt(i, id);
  melena.frustumCulled = false;
  melena.scale.copy(mTorax.scale);
  torax.add(melena);

  /* ── la cabeza ── */
  const cabeza = new THREE.Group();
  cabeza.position.set(0, 0.05, 0.8);
  cuerpo.add(cabeza);
  const craneo = pon(cabeza, new THREE.SphereGeometry(0.36, 36, 28), oro);
  craneo.scale.set(1.12, 0.98, 0.86);
  // La sonrisa.
  const boca = pon(cabeza, tubo([[-0.085, 0.022, 0], [-0.045, -0.018, 0.014], [0, -0.03, 0.018], [0.045, -0.018, 0.014], [0.085, 0.022, 0]], 0.0135), negro, 0, -0.125, 0.285);
  boca.castShadow = false;
  for (const lado of [-1, 1]) {
    const o = pon(cabeza, new THREE.SphereGeometry(0.175, 32, 24), ojo, 0.245 * lado, 0.055, 0.17);
    o.scale.set(0.86, 1.22, 0.7);
    o.rotation.set(0, 0.5 * lado, -0.18 * lado);
    // El brillo, pegado al ojo: dentro de él, para que siga su curva también de perfil.
    for (const [x, y, r] of [
      [0.05, 0.075, 0.034],
      [-0.03, -0.05, 0.016],
    ]) {
      const z = 0.175 * Math.sqrt(Math.max(0, 1 - (x / 0.175) ** 2 - (y / 0.175) ** 2));
      const c = pon(o, new THREE.SphereGeometry(r, 14, 10), chispa, x, y, z);
      c.scale.set(1, 0.82, 0.3);
      c.lookAt(o.localToWorld(new THREE.Vector3(x * 2, y * 2, z * 2)));
      c.castShadow = false;
    }
  }

  /* ── las antenas ── */
  const antenas: THREE.Group[] = [];
  for (const lado of [-1, 1]) {
    const a = new THREE.Group();
    a.position.set(0.12 * lado, 0.3, 0.14);
    pon(a, tubo([[0, 0, 0], [0.06 * lado, 0.2, 0.08], [0.15 * lado, 0.36, 0.26], [0.22 * lado, 0.38, 0.44]], 0.024), negro);
    pon(a, new THREE.SphereGeometry(0.058, 16, 12), oro, 0.225 * lado, 0.38, 0.46);
    cabeza.add(a);
    antenas.push(a);
  }

  /* ── las patas: tres por lado, y las de atrás con su bola de polen ── */
  const patas: THREE.Group[] = [];
  const polen = guarda(new THREE.MeshStandardMaterial({ color: '#FFB02E', roughness: 0.95 }));
  for (const lado of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const p = new THREE.Group();
      const z = 0.42 - k * 0.24;
      p.position.set(0.24 * lado, -0.28, z);
      const atras = -0.1 - k * 0.16;
      pon(
        p,
        tubo([[0, 0, 0], [0.18 * lado, -0.1, atras * 0.3], [0.24 * lado, -0.32, atras], [0.2 * lado, -0.5, atras * 1.7]], 0.034 - k * 0.002),
        negro,
      );
      if (k === 2) {
        const b = pon(p, new THREE.SphereGeometry(0.1, 16, 12), polen, 0.24 * lado, -0.32, atras);
        b.scale.set(0.8, 1.15, 0.9);
      }
      torax.add(p);
      p.position.sub(torax.position).add(new THREE.Vector3(0, 0.06, 0));
      patas.push(p);
    }
  }

  /* ── las alas: dos por lado y, de cada una, su estela al batir ── */
  const dibujo = guarda(texturaDeAla());
  const grande = guarda(geometriaDeAla(1.42, 0.62));
  const pequena = guarda(geometriaDeAla(0.95, 0.44));
  interface Ala {
    eje: THREE.Group;
    lado: number;
    fase: number;
    giro: number;
    mat: THREE.MeshPhysicalMaterial;
    fuerza: number;
  }
  const alas: Ala[] = [];
  for (const lado of [-1, 1]) {
    for (const [geo, y, z, giro] of [
      [grande, 0.4, 0.3, 0.32],
      [pequena, 0.36, 0.08, 0.78],
    ] as const) {
      for (let e = 0; e < 3; e++) {
        const mat = guarda(
          new THREE.MeshPhysicalMaterial({
            color: '#FFF3DC',
            emissive: '#FFD894',
            emissiveIntensity: 0.32,
            emissiveMap: dibujo,
            alphaMap: dibujo,
            transparent: true,
            opacity: 0,
            roughness: 0.12,
            iridescence: 1,
            iridescenceIOR: 1.35,
            iridescenceThicknessMinimum: 180,
            iridescenceThicknessMaximum: 420,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        const eje = new THREE.Group();
        eje.position.set(0.2 * lado, y, z);
        const m = new THREE.Mesh(geo, mat);
        m.scale.x = lado;
        eje.add(m);
        cuerpo.add(eje);
        alas.push({ eje, lado, fase: e * 0.42 + (geo === pequena ? 0.35 : 0), giro, mat, fuerza: [0.85, 0.42, 0.24][e] });
      }
    }
  }

  const rnd = azar(7);
  const manias = Array.from({ length: 8 }, () => rnd() * 6.28);

  const mueve = (t: number, prisa: number) => {
    const bate = t * 74;
    for (const a of alas) {
      const sube = Math.sin(bate - a.fase);
      // Posada, las alas se recogen hacia atrás, sobre el lomo.
      const abre = THREE.MathUtils.lerp(0.16, 0.34 + 0.8 * sube, prisa);
      a.eje.rotation.order = 'YZX';
      a.eje.rotation.y = a.lado * THREE.MathUtils.lerp(1.12 + a.giro * 0.2, a.giro + 0.12 * Math.cos(bate - a.fase), prisa);
      a.eje.rotation.z = a.lado * abre;
      a.eje.rotation.x = 0.22 * Math.cos(bate - a.fase) * prisa;
      const estela = a.fuerza === 0.85 ? 1 : prisa;
      a.mat.opacity = a.fuerza * estela;
    }
    antenas.forEach((a, k) => {
      a.rotation.x = Math.sin(t * 2.3 + manias[k]) * 0.1 - 0.12 * prisa;
      a.rotation.z = Math.sin(t * 1.7 + manias[k + 2]) * 0.09;
    });
    patas.forEach((p, k) => {
      p.rotation.x = 0.42 * prisa + Math.sin(t * 3.1 + k) * 0.07;
      p.rotation.z = Math.sin(t * 2.2 + k * 1.7) * 0.05;
    });
    abdomen.rotation.x = -0.2 + Math.sin(t * 2.6) * 0.05;
    cabeza.rotation.y = Math.sin(t * 0.9 + 1) * 0.16;
    cabeza.rotation.x = Math.sin(t * 1.3) * 0.08;
    cuerpo.position.y = Math.sin(t * 5.2) * 0.03 * prisa;
  };
  mueve(0, 1);

  return {
    grupo,
    mueve,
    libera: () => {
      basura.forEach((b) => b.dispose());
      melena.dispose();
    },
  };
}
