/**
 * La portada: una abeja cruza el título, dibuja el logo de Panal y se queda a
 * vivir en él.
 *
 *   0 s     entra volando por el lado del texto. A su paso, cada letra de la
 *           página se vuelve maciza, de marfil o de oro, y da un salto.
 *   1,3 s   le da la vuelta al logo y lo va dibujando, al rojo.
 *   3 s     deja caer la gota de miel: es el núcleo. Una onda recorre el panal.
 *   3,7 s   y empieza una vuelta de 23 segundos que se repite: pasa por detrás
 *           del logo y por dentro de su aro, toca la miel, se posa en el borde a
 *           descansar y se acerca a las letras.
 *
 * La cámara está puesta para que, en el plano del texto, cien píxeles sean una
 * unidad: por eso las letras 3D caen justo encima de las de la página, y el logo
 * va donde diga la maquetación, en cualquier pantalla y en los diez idiomas.
 *
 * Con `prefers-reduced-motion` se pinta un solo fotograma: la abeja, posada. Sin
 * WebGL, o si el aparato no puede, se avisa con `falla` y queda un dibujo.
 */
import * as THREE from 'three';
import { crearAbeja } from './abeja';
import { crearEstela } from './estela';
import { crearTitulo, leerTitulo, type Titulo } from './letras';
import { crearLogo } from './logo';
import { crearAmbiente } from './luz';
import { crearPared, type Pared } from './pared';
import { ARO, crearVuelo, desdeAro, DURA, ENCAJE, TOQUES, VUELTA, type Vuelo } from './vuelo';

/** Píxeles por unidad. */
const U = 100;
const FOV = 32;
/** A qué profundidad está la pared, y a cuál el logo. */
const Z_PARED = -1.9;
const Z_LOGO = 0.35;
/** Las letras se levantan un poco antes de que llegue la abeja. */
const ADELANTO = 0.17;
/** Lo que tarda una letra en dar su salto. */
const SALTO = 0.8;
/** El fotograma quieto: la abeja, posada en el logo. */
const DESCANSO = VUELTA + 13.6;

export interface Portada {
  /** Vuelve a mirar dónde está todo: al cambiar de idioma o de tamaño. */
  recoloca: () => void;
  libera: () => void;
}

interface Opciones {
  /** Donde va el lienzo: cubre la sección entera. */
  caja: HTMLElement;
  /** El hueco que la página le deja al logo. */
  sitio: HTMLElement;
  /** El `h1`: sus hijos son los renglones. */
  titulo: HTMLElement;
  /** Todo el texto, para dejarlo en penumbra. */
  texto: HTMLElement;
  /** El aparato no puede con esto: que se vea el dibujo. */
  falla: () => void;
}

/* ── el aparato: cuánto se puede dibujar ── */

/**
 * ¿Es un teléfono, una tableta o un equipo modesto?
 *
 * No se mira el ancho de la ventana: en «modo escritorio» el navegador del móvil
 * dice medir unos 980 px y se presenta como un ordenador. Lo que el modo
 * escritorio no cambia es que la pantalla se toca en vez de usarse con un ratón.
 */
function equipoModesto(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean }; deviceMemory?: number };
  const tactil = window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches;
  const movil = nav.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  const pocoHierro = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
  return tactil || movil || pocoHierro;
}

const suave = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};
/** Llega, se pasa un poco y vuelve. */
const rebota = (u: number) => {
  const x = Math.min(1, Math.max(0, u)) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};

/** El resplandor de detrás del logo: un círculo que se apaga hacia fuera. */
function texturaDeHalo(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  if (x) {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,.42)');
    g.addColorStop(0.7, 'rgba(255,255,255,.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

export async function crearPortada({ caja, sitio, titulo: h1, texto, falla }: Opciones): Promise<Portada | null> {
  const quieta = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Con los colores forzados del sistema, el texto es del sistema.
  const conLetras = !window.matchMedia('(forced-colors: active)').matches;
  const modesto = equipoModesto();

  const lienzo = document.createElement('canvas');
  lienzo.className = 'absolute inset-0 h-full w-full';
  let gl: THREE.WebGLRenderer;
  try {
    gl = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 0.92;
  gl.shadowMap.enabled = !modesto;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.setClearColor('#070605');
  caja.append(lienzo);

  /* ── lo que no depende del tamaño de la pantalla ── */
  const escena = new THREE.Scene();
  const ambiente = crearAmbiente(gl);
  escena.environment = ambiente.texture;
  escena.environmentIntensity = 0.8;
  const camara = new THREE.PerspectiveCamera(FOV, 1, 0.5, 60);
  // La proyección se hace a mano (ver `enfoca`): que nadie la recalcule.
  camara.matrixAutoUpdate = true;

  const logo = crearLogo(modesto ? 4 : 7);
  const abeja = crearAbeja({ capas: modesto ? 9 : 16 });
  abeja.grupo.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.castShadow = true;
  });
  const estela = crearEstela(modesto ? 26 : 44, 0.16);
  const texturaHalo = texturaDeHalo();
  const matHalo = new THREE.SpriteMaterial({ map: texturaHalo, color: '#FF9A1F', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const halo = new THREE.Sprite(matHalo);
  const matDestello = new THREE.SpriteMaterial({ map: texturaHalo, color: '#FFE2A8', transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  const destello = new THREE.Sprite(matDestello);
  destello.renderOrder = 6;

  const sol = new THREE.DirectionalLight('#FFF0D8', 2.5);
  sol.castShadow = !modesto;
  sol.shadow.mapSize.set(2048, 2048);
  sol.shadow.radius = 5;
  sol.shadow.bias = -0.0006;
  sol.shadow.normalBias = 0.03;
  const luzAbeja = new THREE.PointLight('#FFC979', 0, 4.5, 1.7);
  escena.add(logo.grupo, abeja.grupo, estela.malla, halo, destello, sol, sol.target, luzAbeja);

  /* ── lo que sí ── */
  let W = 1;
  let H = 1;
  let D = 10;
  let radio = 1;
  let talla = 0.6;
  let lado: 1 | -1 = 1;
  let sobreLaPared = 1;
  const centro = new THREE.Vector2();
  const reposo = new THREE.Vector3();
  let pared: Pared | null = null;
  let titulo: Titulo | null = null;
  let vuelo: Vuelo | null = null;
  let entradas: number[] = [];
  let bordes = { izquierda: 0, ancho: 1 };
  /** El tamaño de la letra, en píxeles. */
  let cuerpo = 80;

  let nivel = 0;
  let sinLetras = !conLetras;
  const resolucion = () => {
    // Un tope de píxeles: una pantalla 4K no puede costar cuatro veces más.
    const tope = Math.sqrt((modesto ? 2.4e6 : 4.4e6) / (W * H));
    const entera = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, tope));
    return Math.max(0.75, entera * [1, 0.78, 0.6][nivel]);
  };

  /** Una ventana, no una foto: el plano del texto no se mueve y lo demás, según su fondo. */
  const enfoca = (cx: number, cy: number) => {
    camara.position.set(cx, cy, D);
    const w = W / U / 2;
    const h = H / U / 2;
    const e = camara.near / D;
    camara.projectionMatrix.makePerspective((-w - cx) * e, (w - cx) * e, (h - cy) * e, (-h - cy) * e, camara.near, camara.far);
    camara.projectionMatrixInverse.copy(camara.projectionMatrix).invert();
  };

  let ultima = performance.now();
  /** Si lleva demasiado rato trabajando, deja pasar a la página. */
  const respira = () => {
    if (performance.now() - ultima < 8) return;
    return new Promise<void>((sigue) => {
      setTimeout(() => {
        ultima = performance.now();
        sigue();
      }, 0);
    });
  };

  /** Al empezar, la cámara llega de lado: cuánto le falta. */
  const deLado = (t: number) => (quieta ? 0 : 1 - suave(t / 3.2));
  const paso = new THREE.Vector3();
  /** Por dónde se ve a la abeja sobre el título: va por delante de su plano, y la cámara, de lado. */
  const porDonde = (t: number) => {
    if (!vuelo) return 0;
    vuelo.en(t, paso);
    const ojo = deLado(t) * -1.7 * lado;
    return (paso.x - ojo) * (D / (D - paso.z)) + ojo;
  };

  let turno = 0;
  /** Mira la página y lo coloca todo. Devuelve si sigue valiendo (nadie lo ha vuelto a pedir). */
  const monta = async (): Promise<boolean> => {
    const este = ++turno;
    const marco = caja.getBoundingClientRect();
    if (marco.width < 2 || marco.height < 2) return false;
    W = marco.width;
    H = marco.height;
    lado = document.documentElement.dir === 'rtl' ? -1 : 1;
    D = H / 2 / U / Math.tan((FOV * Math.PI) / 360);
    gl.setPixelRatio(resolucion());
    gl.setSize(W, H, false);
    const aX = (px: number) => (px - W / 2) / U;
    const aY = (px: number) => (H / 2 - px) / U;

    const hueco = sitio.getBoundingClientRect();
    const letra = texto.getBoundingClientRect();
    const t = { x0: aX(letra.left - marco.left), x1: aX(letra.right - marco.left), y0: aY(letra.bottom - marco.top), y1: aY(letra.top - marco.top) };
    // El logo, encima del texto o a su lado.
    const retrato = hueco.bottom < letra.top + 60;
    radio = (Math.min(hueco.width, hueco.height) / 2 / U) * (retrato ? 0.77 : 0.82);
    const deLaAbeja = () => Math.min(0.78, Math.max(0.3, radio * (retrato ? 0.34 : 0.28)));
    talla = deLaAbeja();
    centro.set(aX(hueco.left + hueco.width / 2 - marco.left), aY(hueco.top + hueco.height * (retrato ? 0.61 : 0.5) - marco.top));
    // En el borde de arriba se posa la abeja, y tiene que caber entera, con sus
    // antenas: si no, el logo baja; y si ya no puede bajar más, encoge.
    const cerca = D / (D - Z_LOGO);
    const techo = H / 2 / U - 0.03;
    const suelo = retrato ? t.y1 + 0.05 : 0.2 - H / 2 / U;
    for (let i = 0; i < 40 && (centro.y + radio * 0.95 + talla * 1.75) * cerca > techo; i++) {
      if ((centro.y - 0.02 - radio * 0.95) * cerca > suelo) centro.y -= 0.02;
      else {
        radio *= 0.98;
        talla = deLaAbeja();
      }
    }
    reposo.set(centro.x, centro.y, Z_LOGO);

    /* la pared */
    const k = (D - Z_PARED) / D;
    sobreLaPared = (D - Z_PARED) / (D - Z_LOGO);
    const ancho = (W / U) * k + 1.2;
    const alto = (H / U) * k + 1.2;
    const celda = Math.min(1, Math.max(0.36, 0.62 * Math.sqrt((W * H) / (1440 * 900))));
    const nueva = crearPared({
      ancho,
      alto,
      celda,
      logo: { x: centro.x * sobreLaPared, y: centro.y * sobreLaPared, r: radio * sobreLaPared },
      esTexto: (x, y) => (retrato ? y < (t.y1 + 0.5) * k : x * lado < (Math.max(t.x0 * lado, t.x1 * lado) + 0.5) * k),
      biseles: modesto ? 2 : 3,
      barniz: !modesto,
      sombras: !modesto,
    });
    nueva.malla.position.z = Z_PARED;
    nueva.fondo.position.z = Z_PARED - 2.35;
    const u = nueva.uniformes;
    if (retrato) u.uVela.value.set(0, 1, (t.y1 - 0.1) * k, (centro.y - radio * 0.7) * k);
    else {
      const desde = lado === 1 ? t.x0 : -t.x1;
      u.uVela.value.set(lado, 0, (desde + (t.x1 - t.x0) * 0.74) * k, (centro.x * lado - radio * 0.72) * k);
    }
    // Si ya había ondas en marcha, siguen.
    if (pared) {
      pared.uniformes.uOndas.value.forEach((o, i) => u.uOndas.value[i].copy(o));
      escena.remove(pared.malla, pared.fondo);
      pared.libera();
    }
    pared = nueva;
    escena.add(nueva.malla, nueva.fondo);

    /* las luces */
    sol.position.set(-5 * lado, 7, 9);
    sol.target.position.set(0, 0, -1);
    const s = sol.shadow.camera;
    s.left = -W / U / 2 - 1.5;
    s.right = W / U / 2 + 1.5;
    s.top = H / U / 2 + 2;
    s.bottom = -H / U / 2 - 2;
    s.near = 1;
    s.far = 30;
    s.updateProjectionMatrix();
    halo.scale.setScalar(radio * 4.4);
    halo.position.set(centro.x, centro.y, -0.9);
    destello.position.set(centro.x + 0.0893 * radio, centro.y - 0.0536 * radio, Z_LOGO + 0.6);

    /* el título */
    if (titulo) {
      escena.remove(titulo.grupo);
      titulo.libera();
      titulo = null;
    }
    const trozos = leerTitulo([...h1.children] as HTMLElement[], marco);
    const caben = trozos.length ? { x0: aX(Math.min(...trozos.map((q) => q.x))), x1: aX(Math.max(...trozos.map((q) => q.x + q.ancho))), y0: aY(Math.max(...trozos.map((q) => q.base))), y1: aY(Math.min(...trozos.map((q) => q.base - q.cuerpo * 0.7))) } : t;
    logo.grupo.position.copy(reposo);
    logo.grupo.scale.setScalar(radio);
    logo.grupo.rotation.set(0.13, -0.3 * lado, 0);
    logo.grupo.updateMatrixWorld(true);
    logo.uniformes.uDesde.value = desdeAro(lado);
    logo.uniformes.uGiro.value = -lado;
    vuelo = crearVuelo({ reposo: logo.grupo.matrixWorld, radio, titulo: caben, medio: { x: W / U / 2, y: H / U / 2 }, lado, retrato, talla });
    // El lienzo se ha vaciado al cambiar de tamaño: el fondo vuelve ya, sin esperar a las letras.
    if (montada) repinta();
    if (!sinLetras) {
      const hecho = await crearTitulo(trozos, { aX, aY, escala: 1 / U, biseles: modesto ? 2 : 3, ondas: u.uOndas, respira });
      if (este !== turno) {
        hecho.libera();
        return false;
      }
      titulo = hecho;
      escena.add(hecho.grupo);
      const v = vuelo;
      cuerpo = Math.max(...trozos.map((q) => q.cuerpo));
      entradas = hecho.letras.map((l, i) => v.cuandoPasa(l.x - (lado * trozos[i].ancho) / U / 2, porDonde) - ADELANTO);
    }
    const caja1 = h1.getBoundingClientRect();
    bordes = { izquierda: caja1.left - marco.left, ancho: caja1.width };
    return true;
  };

  /* ── las letras de la página se van apagando según se encienden las otras ── */
  const tapa = (valor: string) => {
    h1.style.setProperty('-webkit-mask-image', valor);
    h1.style.setProperty('mask-image', valor);
  };
  const enseñaTexto = (si: boolean) => {
    tapa('');
    h1.style.opacity = si ? '' : '0';
  };

  /* ── un fotograma ── */
  const raton = { x: 0, y: 0, fuerza: 0, meta: 0 };
  const camaraMeta = { x: 0, y: 0 };
  const camaraAhora = { x: 0, y: 0 };
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();

  const onda = (t: number, x: number, y: number) => {
    let suma = 0;
    if (!pared) return 0;
    for (const o of pared.uniformes.uOndas.value) {
      const edad = t - o.z;
      if (edad <= 0 || edad > 6) continue;
      const frente = (Math.hypot(x - o.x, y - o.y) - edad * 3.4) / 0.85;
      suma += Math.exp(-frente * frente) * o.w;
    }
    return suma;
  };

  const pinta = (t: number, dt: number) => {
    if (!pared || !vuelo) return;
    const u = pared.uniformes;
    u.uT.value = logo.uniformes.uT.value = t;
    u.uSale.value = quieta ? 1 : Math.min(1, t / 2.6);

    /* las ondas: la del encaje y las de cada vez que toca la miel */
    const cx = centro.x * sobreLaPared;
    const cy = centro.y * sobreLaPared;
    const ondas = u.uOndas.value;
    ondas[0].set(cx, cy, ENCAJE, 1);
    const vueltas = Math.floor((t - VUELTA) / DURA);
    const hora = (t - VUELTA) % DURA;
    let toque = -99;
    if (t > VUELTA) {
      for (const h of TOQUES) if (h <= hora) toque = VUELTA + vueltas * DURA + h;
      if (toque < 0 && vueltas > 0) toque = VUELTA + (vueltas - 1) * DURA + TOQUES[TOQUES.length - 1];
    }
    ondas[1].set(cx, cy, toque, 0.6);

    /* el logo */
    const vivo = suave((t - ENCAJE) / 1.5) * (quieta ? 0 : 1);
    logo.uniformes.uTrazo.value = t < ARO.desde ? 0 : (t - ARO.desde) / (ARO.hasta - ARO.desde);
    logo.aro.visible = t > ARO.desde;
    logo.grupo.position.set(reposo.x, reposo.y + Math.sin(t * 0.8) * 0.05 * vivo, reposo.z);
    logo.grupo.rotation.set(0.13 + (Math.sin(t * 0.6) * 0.05 - camaraAhora.y * 0.12) * vivo, -0.3 * lado + (Math.sin(t * 0.45) * 0.09 + camaraAhora.x * 0.12) * vivo, 0);
    const cae = (t - (ENCAJE - 0.3)) / 0.3;
    logo.nucleo.visible = cae > 0;
    logo.nucleo.position.z = 0.03 + (1 - suave(cae)) * 0.5;
    logo.nucleo.scale.setScalar(Math.max(0.001, rebota((t - (ENCAJE - 0.3)) / 0.62)));
    const golpe = t > ENCAJE ? Math.exp(-(t - ENCAJE) * 2.4) : 0;
    const roce = t > toque ? Math.exp(-(t - toque) * 1.9) : 0;
    logo.uniformes.uAscua.value = golpe * 1.5 + roce * 0.55;
    logo.grupo.updateMatrixWorld(true);
    vuelo.base.copy(logo.grupo.matrixWorld);

    /* la abeja */
    vuelo.en(t, p);
    vuelo.giro(t, q);
    const prisa = vuelo.prisa(t);
    abeja.grupo.position.copy(p);
    abeja.grupo.quaternion.copy(q);
    abeja.grupo.scale.setScalar(talla);
    abeja.mueve(t, prisa);
    const rapidez = vuelo.rapidez(t);
    estela.mueve(t, vuelo.en, camara.position, quieta ? 0 : Math.min(1, rapidez / 5) * (t < ENCAJE ? 1 : 0.55));
    u.uAbeja.value.set(p.x * 1.05, p.y * 1.05, Math.max(0, 0.85 - (p.z - Z_PARED) * 0.12) * (0.35 + 0.65 * prisa));
    luzAbeja.position.set(p.x, p.y - 0.2 * talla, p.z + 1.1 * talla);
    luzAbeja.intensity = 2.2;

    /* la luz de la miel: antes de caer la gota, el panal está casi a oscuras */
    const encendida = quieta ? 1 : suave((t - (ENCAJE - 0.2)) / 0.5);
    u.uFondo.value = quieta ? 1 : suave(t / 2) * 0.4 + suave((t - ENCAJE) / 1.4) * 0.6;
    u.uMiel.value = logo.uniformes.uMiel.value = encendida * (0.55 + Math.sin(t * 1.7) * 0.05 + golpe * 1.6 + roce * 0.6);
    matHalo.opacity = encendida * 0.2 + golpe * 0.5 + roce * 0.16;
    matDestello.opacity = golpe * golpe * 0.9;
    destello.scale.setScalar(radio * (1.2 + (1 - golpe) * 4));
    destello.visible = golpe > 0.03;

    /* las letras (escondidas mientras se rehacen: ver `recoloca`) */
    if (titulo?.grupo.visible) {
      titulo.uniformes.uT.value = t;
      titulo.uniformes.uLuz.value.set(p.x, p.y, 0.95 * prisa * Math.max(0, 1 - Math.abs(p.z) * 0.22));
      titulo.letras.forEach((l, i) => {
        const u1 = quieta ? 1 : (t - entradas[i]) / SALTO;
        l.malla.visible = u1 >= 0;
        if (u1 < 0) return;
        const salto = u1 < 1 ? Math.sin(Math.PI * Math.pow(u1, 0.72)) : 0;
        const o = onda(t, l.x, l.y);
        l.malla.position.set(l.x, l.y + salto * 0.1 * l.malla.scale.x, salto * 0.95 * l.malla.scale.x + o * 0.16);
        l.malla.rotation.set(-salto * 0.42 - o * 0.1, salto * 0.6 * lado, salto * -0.07 * lado);
      });
      if (!quieta && t < 1.6) {
        // Cada letra de la página se apaga cuando salta la suya: ni dobles ni huecos.
        const px = porDonde(Math.min(1.34, t + ADELANTO)) * U + W / 2 - bordes.izquierda;
        const borde = (lado === 1 ? px : bordes.ancho - px) + cuerpo * 0.28;
        tapa(`linear-gradient(to ${lado === 1 ? 'right' : 'left'}, transparent ${(borde - 5).toFixed(1)}px, #000 ${(borde + 5).toFixed(1)}px)`);
      } else if (h1.style.opacity !== '0') enseñaTexto(false);
    }

    /* la cámara: se asoma según el ratón, y al empezar llega de lado */
    const llega = deLado(t);
    const baja = Math.min(1, Math.max(0, window.scrollY / H));
    const tira = 1 - Math.exp(-dt * 3.2);
    camaraAhora.x += (camaraMeta.x - camaraAhora.x) * tira;
    camaraAhora.y += (camaraMeta.y - camaraAhora.y) * tira;
    const mece = quieta ? 0 : 1;
    enfoca(camaraAhora.x + (Math.sin(t * 0.31) * 0.22 * mece - llega * 1.7) * lado, camaraAhora.y + Math.sin(t * 0.23) * 0.14 * mece + llega * 0.5 - baja * 2.6);
    raton.fuerza += (raton.meta - raton.fuerza) * tira;
    u.uRaton.value.set(raton.x * sobreLaPared, raton.y * sobreLaPared, raton.fuerza);

    gl.render(escena, camara);
  };

  /* ── el reloj ── */
  let hora = 0;
  /** El mismo instante otra vez, ya: para lo que cambia entre un fotograma y el siguiente. */
  const repinta = () => pinta(quieta ? DESCANSO : hora, 0);
  let raf = 0;
  let antes = 0;
  let seVe = true;
  let montada = false;
  let muerta = false;

  // Si va a tirones, se baja la resolución; y si aun así no puede, se queda quieta.
  let cuadros = 0;
  let gastado = 0;
  const vigila = (ms: number) => {
    if (ms > 400) return; // la pestaña estaba escondida
    cuadros++;
    if (cuadros < 12) return; // los primeros siempre van lentos
    gastado += ms;
    if (cuadros < 52) return;
    const media = gastado / 40;
    cuadros = 11;
    gastado = 0;
    // Hasta 30 por segundo vale: es lo que dan muchos móviles para ahorrar batería.
    if (media < 38) return;
    if (nivel < 2) {
      nivel++;
      gl.setPixelRatio(resolucion());
      gl.setSize(W, H, false);
      // Con tan poca resolución las letras se verían borrosas: vuelven las de la página.
      if (resolucion() < Math.min(1.25, window.devicePixelRatio || 1) && titulo) {
        sinLetras = true;
        escena.remove(titulo.grupo);
        titulo.libera();
        titulo = null;
        enseñaTexto(true);
      }
      repinta();
    } else if (media > 75) {
      libera();
      falla();
    }
  };

  const cuadro = (ahora: number) => {
    raf = requestAnimationFrame(cuadro);
    const ms = antes ? ahora - antes : 16;
    antes = ahora;
    const dt = Math.min(0.05, ms / 1000);
    hora += dt;
    pinta(hora, dt);
    vigila(ms);
  };
  const arranca = () => {
    cancelAnimationFrame(raf);
    if (muerta || !montada) return;
    if (quieta) {
      pinta(DESCANSO, 1);
      return;
    }
    antes = 0;
    if (seVe) raf = requestAnimationFrame(cuadro);
  };

  /* ── lo que pasa alrededor ── */
  const mirador = new IntersectionObserver((e) => {
    const ahora = e[e.length - 1].isIntersecting;
    if (ahora === seVe) return;
    seVe = ahora;
    arranca();
  });
  const mueve = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const r = caja.getBoundingClientRect();
    raton.x = (e.clientX - r.left - W / 2) / U;
    raton.y = (H / 2 - e.clientY + r.top) / U;
    raton.meta = e.clientY < r.bottom ? 1 : 0;
    camaraMeta.x = (raton.x / (W / U)) * 1.5;
    camaraMeta.y = (raton.y / (H / U)) * 1;
  };
  const sale = () => {
    raton.meta = 0;
    camaraMeta.x = camaraMeta.y = 0;
  };
  /** Un toque en la portada, y sale una onda de ahí. */
  const toca = (e: PointerEvent) => {
    if (!pared || quieta) return;
    const r = caja.getBoundingClientRect();
    pared.uniformes.uOndas.value[2].set(((e.clientX - r.left - W / 2) / U) * sobreLaPared, ((H / 2 - e.clientY + r.top) / U) * sobreLaPared, hora, 0.7);
  };
  const seccion = caja.parentElement ?? caja;
  window.addEventListener('pointermove', mueve, { passive: true });
  document.documentElement.addEventListener('pointerleave', sale);
  seccion.addEventListener('pointerdown', toca, { passive: true });

  let espera = 0;
  const recoloca = () => {
    if (muerta || !montada) return;

    // Mientras se rehacen las letras, se ven las de la página, que ya están en su sitio.
    // Y las del lienzo se quitan en el acto: un fotograma más, y saldrían dobles.
    turno++;
    enseñaTexto(true);
    if (titulo?.grupo.visible) {
      titulo.grupo.visible = false;
      repinta();
    }
    window.clearTimeout(espera);
    espera = window.setTimeout(async () => {
      await document.fonts.ready;
      if (muerta) return;
      // El reloj no se toca: si la abeja iba a medio camino, sigue por donde iba.
      if (!(await monta()) || muerta) return;
      if (!titulo) enseñaTexto(true);
      arranca();
    }, 170);
  };
  let medida = '';
  const vigia = new ResizeObserver(() => {
    const r = caja.getBoundingClientRect();
    const c = h1.getBoundingClientRect();
    const s = sitio.getBoundingClientRect();
    const ahora = [r.width, r.height, c.width, c.height, c.top - r.top, s.width, s.top - r.top].map(Math.round).join();
    if (medida && ahora !== medida) recoloca();
    medida = ahora;
  });

  const libera = () => {
    if (muerta) return;
    muerta = true;
    turno++;
    cancelAnimationFrame(raf);
    window.clearTimeout(espera);
    mirador.disconnect();
    vigia.disconnect();
    window.removeEventListener('pointermove', mueve);
    document.documentElement.removeEventListener('pointerleave', sale);
    seccion.removeEventListener('pointerdown', toca);
    lienzo.removeEventListener('webglcontextlost', pierde);
    enseñaTexto(true);
    pared?.libera();
    titulo?.libera();
    logo.libera();
    abeja.libera();
    estela.libera();
    texturaHalo.dispose();
    matHalo.dispose();
    matDestello.dispose();
    ambiente.dispose();
    sol.shadow.map?.dispose();
    gl.dispose();
    // El navegador solo deja unos cuantos lienzos 3D a la vez: este se devuelve ya.
    if (!gl.getContext().isContextLost()) gl.forceContextLoss();
    lienzo.remove();
  };
  const pierde = (e: Event) => {
    e.preventDefault();
    libera();
    falla();
  };
  lienzo.addEventListener('webglcontextlost', pierde);

  if (!(await monta())) {
    libera();
    return null;
  }
  enfoca(0, 0);
  // Los sombreadores se preparan antes de empezar: así la entrada no da tirones.
  await gl.compileAsync(escena, camara);
  if (muerta) return null;
  montada = true;
  mirador.observe(caja);
  // El padre del texto, por si algo de alrededor lo empuja sin cambiarle el tamaño.
  for (const el of [caja, h1, sitio, texto, texto.parentElement ?? texto]) vigia.observe(el);
  arranca();
  lienzo.dataset.lista = '';
  return { recoloca, libera };
}
