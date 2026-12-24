/**
 * Panal — el llavero del teléfono.
 *
 * Crea wallets aquí mismo y las guarda cifradas con un PIN. Ni la semilla ni
 * las doce palabras salen del móvil: no hay servidor al que mandarlas, y esta
 * capa no hace una sola petición de red.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * CÓMO SE HACE LA CLAVE
 *
 * `generateMnemonic` de viem, que ya está instalado. Por dentro pide entropía a
 * `crypto.getRandomValues` —en Android, el generador del sistema— y la
 * convierte en doce palabras por BIP-39. No hay criptografía escrita a mano
 * aquí, y no hace falta ninguna librería nueva.
 *
 * Las palabras van en INGLÉS aunque la app esté en español. Son la única forma
 * de recuperar la wallet, y hay que poder escribirlas en cualquier wallet del
 * mundo: la lista inglesa la aceptan todas, la española no. Un juego de
 * palabras que solo entiende esta app no es una copia de seguridad.
 *
 * DÓNDE VIVE
 *
 * En `localStorage`, que en Android es un archivo dentro del cajón privado de
 * la aplicación (`/data/data/lat.panal.app/`): otra app no lo lee sin root, y
 * desde que el manifiesto lleva `allowBackup="false"` tampoco viaja en la copia
 * automática de Google.
 *
 * HASTA DÓNDE LLEGA EL PIN, dicho sin adornos
 *
 * Seis dígitos son un millón de combinaciones. La derivación va a 310.000
 * vueltas de PBKDF2 —unos 100 ms aquí, medio segundo en un teléfono—, así que
 * probarlas todas cuesta días de trabajo con el archivo ya en la mano. Eso
 * frena a quien te roba el móvil apagado; no frena a quien te lo coge
 * desbloqueado y tiene tiempo. Para eso hace falta el chip seguro del
 * teléfono, y el WebView no llega ahí sin un plugin nativo. La pantalla lo
 * dice, y este comentario existe para que nadie lo suba de categoría por el
 * camino.
 *
 * LO QUE ENTRA DE FUERA
 *
 * Además de crearlas, el llavero admite wallets que ya existen: doce (o
 * veinticuatro) palabras, o una clave privada suelta. Se guardan igual de
 * cifradas y se distinguen por `tipo`, porque una clave privada no tiene doce
 * palabras que enseñar y la pantalla no puede prometerlas.
 *
 * Una wallet que entra de fuera nace con `copiada: true`: su copia de
 * seguridad existe ya en algún sitio —de allí ha salido— y avisar de que «no
 * está apuntada» sería un aviso falso, que es peor que ninguno.
 *
 * FIRMAR ES OTRO ARCHIVO
 *
 * `cuentaDe` devuelve la cuenta de viem lista para firmar, y hasta ahí llega
 * esto: quien la usa para mandar dinero es `lib/enviar.ts`. La promesa de que
 * este archivo no hace una sola petición de red sigue en pie.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { english, generateMnemonic, mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import type { HDAccount, PrivateKeyAccount } from 'viem';
import { claseDeSecreto, limpiarClave, limpiarFrase, validarPalabras } from '~/lib/envio';
import { textos } from '~/i18n/idiomas';
import { capaDelChip, type CapaSegura, type Sobre } from '~/lib/secureKey';
import { semillaDePalabras } from '~/lib/semillaDePalabras';
import { CLAVE_HUELLA } from '~/lib/huella';
import { leerReloj, type Reloj } from '~/lib/reloj';

const CLAVE = 'panal:llavero:v1';

/**
 * El mismo llavero, vuelto a cifrar con la clave del chip seguro de Android.
 * Ver `prepararLlavero` y `lib/secureKey.ts`.
 */
const CLAVE_CHIP = 'panal:llavero:v2';
/**
 * Donde se aparta uno que el chip no supo descifrar. NUNCA se pisa: si ya hay
 * uno, el siguiente va a `…:2`, `…:3`. Ver `apartarLlavero`.
 */
const CLAVE_ILEGIBLE = 'panal:llavero:v2:ilegible';
/** Cuántos se miran. Pasar de uno ya sería raro; de diez, un teléfono roto. */
const MAX_APARTADOS = 10;

/** 310.000 es lo que recomienda OWASP para PBKDF2-SHA256. */
const VUELTAS = 310_000;

/** Lo que se cifra para poder decir «ese PIN no es» sin tener ninguna wallet. */
const TESTIGO = 'panal:llavero';

/**
 * Lo que cabe en un nombre.
 *
 * Es el mismo `maxLength` del campo de importar, y aquí se repite a propósito:
 * el `maxLength` de un input lo respeta quien escribe, no quien pega, y el
 * nombre se pinta en filas de una línea que un texto largo revienta.
 */
export const MAX_NOMBRE = 28;

/**
 * Deja el nombre en algo que quepa en una fila, o el de repuesto.
 *
 * Los saltos de línea se van: pegar dos líneas en el campo dejaba un nombre que
 * en la lista se ve cortado y en la hoja de firmar empuja el botón fuera.
 */
export function limpiarNombre(nombre: string, repuesto: string): string {
  const limpio = nombre.replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE);
  return limpio || repuesto;
}

/** Qué se guardó: doce palabras, o una clave privada a secas. */
export type Tipo = 'palabras' | 'clave';

export interface WalletGuardada {
  id: string;
  nombre: string;
  direccion: string;
  /** Epoch en milisegundos. */
  creada: number;
  /** Si el dueño ha dicho que ya apuntó las doce palabras. */
  copiada: boolean;
  tipo: Tipo;
  /** Si vino de fuera en vez de nacer aquí. */
  importada: boolean;
}

/**
 * Una fila del disco. `tipo` e `importada` van opcionales porque las wallets
 * escritas antes de que existieran no los tienen, y un llavero de verdad no se
 * puede migrar a la fuerza: si el campo falta, es una wallet de doce palabras
 * creada aquí, que es lo único que había entonces.
 */
type Fila = Omit<WalletGuardada, 'tipo' | 'importada'> & {
  tipo?: Tipo;
  importada?: boolean;
  semilla: Cifrado;
};

/** Lo guardado en el disco. Las direcciones van en claro; las semillas no. */
interface Guardado {
  version: 1;
  sal: string;
  testigo: Cifrado;
  wallets: Fila[];
}

interface Cifrado {
  iv: string;
  datos: string;
}

/** El PIN ya comprobado, en memoria. Se pierde al cerrar la app, a propósito. */
export type Llave = CryptoKey;

/* ── base64, que es como cabe un binario en localStorage ─────────────────── */

function aBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function deBase64(texto: string): Uint8Array {
  const s = atob(texto);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/* ── el disco ────────────────────────────────────────────────────────────── */

/**
 * La capa del chip, si la hay. `null` —en el navegador, en las pruebas, o si
 * el chip falló al migrar— es guardar como siempre, solo con el PIN.
 */
let capa: CapaSegura | null = null;
/**
 * Con chip, el llavero tal y como se guardaba antes —cifrado con el PIN—, ya
 * sacado de la capa del chip. La pantalla lee de forma síncrona y el chip
 * contesta tarde, así que se saca una vez al arrancar y se lee de aquí.
 */
let enMemoria: string | null = null;
/** Las escrituras al chip, en fila: la última siempre gana. */
let cola: Promise<void> = Promise.resolve();

/**
 * Por qué hay un llavero en el teléfono y no se puede abrir ahora:
 *   - `sin-clave`: el almacén de claves ya no tiene la que lo cifró. No va a
 *     volver: queda recuperar las wallets con sus doce palabras.
 *   - `fallo`: el chip falló esta vez (está ocupado, arrancando…). Puede ir bien
 *     en el siguiente intento, y el llavero sigue entero en su sitio.
 * `null`: se abrió, o no había ninguno.
 */
export type Cierre = 'sin-clave' | 'fallo';
let cierre: Cierre | null = null;

/** Si hay un llavero que esta vez no se pudo sacar del chip, y por qué. */
export function llaveroCerrado(): Cierre | null {
  return cierre;
}

/** Lo que se espera entre un intento de abrirlo y el siguiente. */
const PAUSAS_MS = [250, 900];

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** `SecureKey.java` lo dice con este código cuando la clave no existe: reintentar no sirve. */
function esSinClave(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'SIN_CLAVE';
}

/** Un sobre del chip, con reintentos: un fallo pasajero no es un llavero perdido. */
async function sacarDelChip(c: CapaSegura, sobre: string, pausas: readonly number[]): Promise<{ texto: string } | { cierre: Cierre }> {
  let contenido: Sobre;
  try {
    contenido = JSON.parse(sobre) as Sobre;
  } catch {
    return { cierre: 'sin-clave' };
  }
  for (let intento = 0; ; intento++) {
    try {
      return { texto: await c.descifrar(contenido) };
    } catch (err) {
      if (esSinClave(err)) return { cierre: 'sin-clave' };
      if (intento >= pausas.length) return { cierre: 'fallo' };
      await dormir(pausas[intento]!);
    }
  }
}

/** Las claves del disco con un llavero apartado, de la primera a la última. */
function clavesApartadas(): string[] {
  const claves: string[] = [];
  for (let n = 1; n <= MAX_APARTADOS; n++) {
    const clave = n === 1 ? CLAVE_ILEGIBLE : `${CLAVE_ILEGIBLE}:${n}`;
    if (localStorage.getItem(clave) !== null) claves.push(clave);
  }
  return claves;
}

/**
 * Prepara el llavero antes de pintar nada. Va en `main.tsx`.
 *
 * Con chip: si ya está la versión del chip, se descifra; si solo está la de
 * antes, se MIGRA —se cifra con el chip, se comprueba que vuelve idéntica y
 * solo entonces se quita la de antes—. Un fallo en cualquier paso deja las
 * cosas como estaban: nada de lo guardado se pierde por intentarlo.
 *
 * Si el chip no abre el que hay, se reintenta, y si sigue sin poder el llavero
 * SE QUEDA DONDE ESTÁ y se dice en pantalla (`llaveroCerrado`). Antes se
 * apartaba al primer fallo y la app seguía como recién instalada: quien no
 * apuntó sus palabras creía haber perdido la wallet, y el chip funcionaba un
 * momento después. Los que se apartaron así se vuelven a probar en cada
 * arranque.
 *
 * `capaParaPruebas` y `pausas` son para las pruebas en Node, donde no hay chip.
 */
export async function prepararLlavero(capaParaPruebas?: CapaSegura | null, pausas: readonly number[] = PAUSAS_MS): Promise<void> {
  const c = capaParaPruebas === undefined ? capaDelChip() : capaParaPruebas;
  capa = null;
  enMemoria = null;
  cierre = null;
  recuperables = [];

  const sobre = localStorage.getItem(CLAVE_CHIP);
  if (!c) {
    // Hay un llavero del chip y esta vez no hay chip con el que abrirlo: no es
    // un teléfono recién estrenado, y uno nuevo escrito aquí lo taparía el de
    // siempre en el siguiente arranque.
    if (sobre) cierre = 'fallo';
    return;
  }

  if (sobre) {
    const r = await sacarDelChip(c, sobre, pausas);
    if ('texto' in r) {
      enMemoria = r.texto;
      capa = c;
    } else {
      cierre = r.cierre;
    }
    return;
  }

  const antes = localStorage.getItem(CLAVE);
  if (!antes) {
    // Sin llavero, pero con uno apartado en otro arranque: si ahora abre, es el
    // de esta persona y vuelve a su sitio.
    for (const clave of clavesApartadas()) {
      const apartado = localStorage.getItem(clave)!;
      const r = await sacarDelChip(c, apartado, pausas);
      if (!('texto' in r)) continue;
      localStorage.setItem(CLAVE_CHIP, apartado);
      localStorage.removeItem(clave);
      enMemoria = r.texto;
      break;
    }
    capa = c;
    return;
  }
  try {
    const nuevo = await c.cifrar(antes);
    if ((await c.descifrar(nuevo)) !== antes) throw new Error('el chip no lo devuelve igual');
    localStorage.setItem(CLAVE_CHIP, JSON.stringify(nuevo));
    localStorage.removeItem(CLAVE);
    enMemoria = antes;
    capa = c;
  } catch {
    // Sin chip esta vez: el llavero de antes sigue donde estaba y se usa.
    capa = null;
  }
}

/**
 * Aparta el llavero que no se puede abrir, para empezar uno nuevo. Solo lo
 * decide la persona, desde la pantalla que lo explica. Va a un sitio libre: lo
 * que ya estaba apartado se queda.
 */
export function apartarLlavero(capaParaPruebas?: CapaSegura | null): void {
  const sobre = localStorage.getItem(CLAVE_CHIP);
  if (!cierre || !sobre) return;
  let clave = CLAVE_ILEGIBLE;
  for (let n = 2; localStorage.getItem(clave) !== null; n++) clave = `${CLAVE_ILEGIBLE}:${n}`;
  localStorage.setItem(clave, sobre);
  localStorage.removeItem(CLAVE_CHIP);
  // El PIN guardado con la huella era el de ese llavero, y los fallos también:
  // siguen contando para él (ver `recuperarApartado`).
  localStorage.removeItem(CLAVE_HUELLA);
  const fallos = leerFallos();
  if (fallos.n > leerFallos(CLAVE_FALLOS_APARTADO).n) guardarFallos(fallos, CLAVE_FALLOS_APARTADO);
  guardarFallos(null);
  capa = capaParaPruebas === undefined ? capaDelChip() : capaParaPruebas;
  enMemoria = null;
  cierre = null;
}

/** Un llavero apartado que ha vuelto a abrirse: sus wallets, sin descifrar nada. */
export interface Recuperable {
  clave: string;
  wallets: { nombre: string; direccion: string }[];
}

let recuperables: { clave: string; guardado: Guardado }[] = [];

/**
 * Los llaveros apartados que hoy sí se pueden sacar del chip, con wallets que no
 * están ya en el de ahora. Se mira al abrir la pantalla del llavero, no al
 * arrancar: no puede retrasar la app. Para meterlos hace falta su PIN.
 */
export async function buscarApartados(capaParaPruebas?: CapaSegura | null): Promise<Recuperable[]> {
  const c = capaParaPruebas === undefined ? capaDelChip() : capaParaPruebas;
  if (!c || cierre) return [];
  const encontrados: typeof recuperables = [];
  for (const clave of clavesApartadas()) {
    const r = await sacarDelChip(c, localStorage.getItem(clave) ?? '', []);
    const guardado = 'texto' in r ? comoLlavero(r.texto) : null;
    if (guardado) encontrados.push({ clave, guardado });
  }
  recuperables = encontrados;
  const puestas = new Set((leer()?.wallets ?? []).map((w) => w.direccion.toLowerCase()));
  return encontrados
    .map(({ clave, guardado }) => ({
      clave,
      wallets: guardado.wallets.filter((w) => !puestas.has(w.direccion.toLowerCase())).map(({ nombre, direccion }) => ({ nombre, direccion })),
    }))
    .filter((r) => r.wallets.length > 0);
}

/**
 * Mete en el llavero de ahora las wallets de uno apartado. `pin` es el PIN de
 * ENTONCES. `null` si no es ese, o si toca esperar: tiene su propia cuenta de
 * fallos (`esperaDelApartado`), que el PIN de ahora no borra. Si la compartiera,
 * quien empezó de nuevo con un PIN suyo podría probar el de otra persona sin
 * esperas.
 *
 * El apartado se borra solo cuando sus wallets ya están guardadas aquí.
 */
export async function recuperarApartado(llave: Llave, clave: string, pin: string): Promise<number | null> {
  const apartado = recuperables.find((r) => r.clave === clave)?.guardado;
  const g = leer();
  if (!apartado || !g) throw new Error('No hay nada que recuperar');
  if ((await esperaDelApartado()) > 0) return null;
  const deEntonces = await derivar(pin, deBase64(apartado.sal));
  try {
    if ((await descifrar(deEntonces, apartado.testigo)) !== TESTIGO) throw new Error('otro PIN');
  } catch {
    guardarFallos(fallo(leerFallos(CLAVE_FALLOS_APARTADO).n + 1, await leerReloj()), CLAVE_FALLOS_APARTADO);
    return null;
  }
  const puestas = new Set(g.wallets.map((w) => w.direccion.toLowerCase()));
  const nuevas: Fila[] = [];
  for (const w of apartado.wallets) {
    if (puestas.has(w.direccion.toLowerCase())) continue;
    nuevas.push({ ...w, semilla: await cifrar(llave, await descifrar(deEntonces, w.semilla)) });
  }
  g.wallets.push(...nuevas);
  await escribir(g);
  localStorage.removeItem(clave);
  recuperables = recuperables.filter((r) => r.clave !== clave);
  guardarFallos(null, CLAVE_FALLOS_APARTADO);
  return nuevas.length;
}

function textoGuardado(): string | null {
  return capa ? enMemoria : localStorage.getItem(CLAVE);
}

function leer(): Guardado | null {
  return comoLlavero(textoGuardado());
}

function comoLlavero(texto: string | null): Guardado | null {
  try {
    if (!texto) return null;
    const g = JSON.parse(texto) as Guardado;
    // Un llavero de otra versión o a medias es mejor tratarlo como que no
    // está: sobrescribirlo perdería claves de verdad.
    if (g.version !== 1 || !g.sal || !Array.isArray(g.wallets)) return null;
    return g;
  } catch {
    return null;
  }
}

/**
 * Guarda el llavero. Con chip, la promesa se cumple cuando ya está cifrado y en
 * el disco: crear o importar una wallet la ESPERA, porque una wallet que solo
 * está en memoria se pierde al cerrar la app. Cambiar un nombre no espera.
 */
function escribir(g: Guardado): Promise<void> {
  // Con uno sin abrir en el disco, escribir otro sería taparlo o pisarlo.
  if (cierre) return Promise.reject(new Error('Hay un llavero que no se ha podido abrir'));
  const texto = JSON.stringify(g);
  // Sin try/catch: si esto falla, la wallet que se acaba de crear NO está
  // guardada, y quien llama tiene que enterarse en vez de creer que sí.
  if (!capa) {
    localStorage.setItem(CLAVE, texto);
    return Promise.resolve();
  }
  const c = capa;
  const previo = enMemoria;
  enMemoria = texto;
  const hecho = cola.then(async () => {
    // Lo que haya en memoria AHORA, no lo de esta llamada: si llegan dos
    // escrituras seguidas, la segunda lleva ya las dos.
    const actual = enMemoria;
    if (actual === null) return;
    localStorage.setItem(CLAVE_CHIP, JSON.stringify(await c.cifrar(actual)));
  });
  cola = hecho.catch(() => undefined);
  return hecho.catch((err) => {
    if (enMemoria === texto) enMemoria = previo;
    throw err;
  });
}

/* ── cifrar y descifrar ──────────────────────────────────────────────────── */

async function derivar(pin: string, sal: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: sal as BufferSource, iterations: VUELTAS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function cifrar(llave: Llave, texto: string): Promise<Cifrado> {
  // IV nuevo por cada cifrado. Repetir uno con la misma clave rompe AES-GCM
  // del todo, así que nunca se reutiliza ni se deriva de nada.
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    llave,
    new TextEncoder().encode(texto),
  );
  return { iv: aBase64(iv), datos: aBase64(new Uint8Array(datos)) };
}

async function descifrar(llave: Llave, c: Cifrado): Promise<string> {
  const claro = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: deBase64(c.iv) as BufferSource },
    llave,
    deBase64(c.datos) as BufferSource,
  );
  return new TextDecoder().decode(claro);
}

/* ── lo que usa la pantalla ──────────────────────────────────────────────── */

/** Si ya hay un PIN puesto. Antes de eso la pantalla pide crearlo. */
export function hayLlavero(): boolean {
  return leer() !== null;
}

/**
 * Las wallets que hay, sin descifrar nada: nombre y dirección van en claro.
 *
 * Se copian los campos uno a uno en vez de quitar `semilla` con un rest: así,
 * el día que se guarde algo más junto a la semilla, no sale de aquí por
 * descuido.
 */
export function listar(): WalletGuardada[] {
  const g = leer();
  if (!g) return [];
  return g.wallets.map((w) => ({
    id: w.id,
    nombre: w.nombre,
    direccion: w.direccion,
    creada: w.creada,
    copiada: w.copiada,
    tipo: w.tipo ?? 'palabras',
    importada: w.importada ?? false,
  }));
}

/**
 * El nombre que se le pone sola a una wallet nueva: el primer número libre.
 *
 * Contar las que hay y sumar uno parece lo mismo y no lo es. Con tres wallets,
 * borrar la segunda y crear otra daba «Wallet 3» habiendo ya una «Wallet 3»: dos
 * filas idénticas en una lista donde lo que se elige es con cuál se paga.
 */
export function nombrePorDefecto(): string {
  const puestos = new Set(listar().map((w) => w.nombre));
  for (let n = 1; ; n++) {
    const propuesta = `Wallet ${n}`;
    if (!puestos.has(propuesta)) return propuesta;
  }
}

/** Estrena el llavero con un PIN. Falla si ya había uno, para no pisarlo. */
export async function crearLlavero(pin: string): Promise<Llave> {
  if (cierre || leer()) throw new Error('Ya hay un llavero en este teléfono');
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const llave = await derivar(pin, sal);
  await escribir({
    version: 1,
    sal: aBase64(sal),
    testigo: await cifrar(llave, TESTIGO),
    wallets: [],
  });
  return llave;
}

/**
 * Abre el llavero. `null` es «ese PIN no es», no un error.
 *
 * Se comprueba descifrando el testigo: AES-GCM trae su propia autenticación,
 * así que con la clave equivocada el descifrado falla en vez de devolver
 * basura. Y funciona igual con el llavero vacío, que es justo el caso en que
 * no habría ninguna semilla contra la que probar.
 */
/* ── los fallos de PIN ──────────────────────────────────────────────────── */

/**
 * Los PIN equivocados seguidos, y cuándo fue el último. En disco y no en
 * memoria: cerrar la app y volver a abrirla no los borra.
 *
 * Sin esto, quien tiene el teléfono desbloqueado en la mano podía probar el
 * millón de combinaciones a medio segundo cada una: unos seis días. Con las
 * esperas, a partir del décimo fallo cada intento cuesta una hora, y probarlas
 * todas pasa de cien años. Los cinco primeros no esperan: equivocarse al
 * teclear es normal.
 *
 * Las esperas se miden con el reloj del arranque (`reloj.ts`), no con la hora
 * del teléfono: esa se adelanta en Ajustes, y adelantarla se saltaba la
 * espera. Ver `faltaParaProbar`.
 */
const CLAVE_FALLOS = 'panal:llavero:fallos:v1';
/** Los del PIN de un llavero apartado, por su cuenta: ver `recuperarApartado`. */
const CLAVE_FALLOS_APARTADO = 'panal:llavero:fallos:apartado:v1';
const ESPERAS_MS = [30_000, 60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000];
const LIBRES = 5;

export interface Fallos {
  n: number;
  /** La hora de pared del último fallo: solo cuenta sin reloj del arranque. */
  ultimo: number;
  /** El reloj del arranque en el último fallo, si lo había. */
  desdeArranque?: number;
}

function leerFallos(clave: string = CLAVE_FALLOS): Fallos {
  try {
    const f = JSON.parse(localStorage.getItem(clave) ?? 'null') as Partial<Fallos> | null;
    if (!f || !Number.isFinite(f.n) || !Number.isFinite(f.ultimo)) return { n: 0, ultimo: 0 };
    const leido: Fallos = { n: Number(f.n), ultimo: Number(f.ultimo) };
    if (Number.isFinite(f.desdeArranque) && Number(f.desdeArranque) >= 0) leido.desdeArranque = Number(f.desdeArranque);
    return leido;
  } catch {
    return { n: 0, ultimo: 0 };
  }
}

/** Un fallo más, con la hora de los dos relojes. */
function fallo(n: number, r: Reloj): Fallos {
  const f: Fallos = { n, ultimo: r.pared };
  if (r.desdeArranque !== undefined) f.desdeArranque = r.desdeArranque;
  return f;
}

function guardarFallos(f: Fallos | null, clave: string = CLAVE_FALLOS): void {
  try {
    if (f) localStorage.setItem(clave, JSON.stringify(f));
    else localStorage.removeItem(clave);
  } catch {
    /* sin disco, la espera dura lo que dure la sesión */
  }
}

/** Lo que toca esperar tras `n` fallos seguidos. */
export function esperaTrasFallos(n: number): number {
  if (n < LIBRES) return 0;
  return ESPERAS_MS[Math.min(n - LIBRES, ESPERAS_MS.length - 1)];
}

/**
 * Cuánto falta para probar otro PIN tras estos fallos, según este reloj, en
 * ms (0: ya se puede). Pura: `corregir`, si viene, es lo que hay que guardar.
 *
 * Con el reloj del arranque en el fallo y ahora, lo que ha pasado es, como
 * poco:
 *   - si la lectura de ahora es mayor, la diferencia. En el mismo arranque es
 *     exacta; si entre medias se reinició, se queda corta (pasó también lo de
 *     antes de reiniciar) y se espera de más, nunca de menos;
 *   - si es menor, el teléfono se reinició: lo que lleva encendido, porque el
 *     fallo fue antes de encender. Reiniciar no salta nada.
 * La hora del teléfono no entra en la cuenta. Tampoco el contador de
 * arranques del sistema: se cambia con `adb` y fingiría un reinicio.
 *
 * Sin reloj del arranque en alguno de los dos lados (el navegador, o un fallo
 * guardado por una versión anterior), la hora de pared, como antes: un reloj
 * que vuelve atrás no acorta la espera, cuenta entera desde ahora.
 */
export function faltaParaProbar(f: Fallos, r: Reloj): { falta: number; corregir?: Fallos } {
  const espera = esperaTrasFallos(f.n);
  if (!espera) return { falta: 0 };
  if (f.desdeArranque !== undefined && r.desdeArranque !== undefined) {
    const pasado = r.desdeArranque >= f.desdeArranque ? r.desdeArranque - f.desdeArranque : r.desdeArranque;
    return { falta: Math.max(0, espera - pasado) };
  }
  if (r.pared < f.ultimo) return { falta: espera, corregir: { ...f, ultimo: r.pared } };
  return { falta: Math.max(0, f.ultimo + espera - r.pared) };
}

/** Cuánto falta para poder probar otro PIN, en ms (0: ya se puede). */
export function esperaDelPin(): Promise<number> {
  return esperaDe(CLAVE_FALLOS);
}

/** Lo mismo para el PIN de un llavero apartado. */
export function esperaDelApartado(): Promise<number> {
  return esperaDe(CLAVE_FALLOS_APARTADO);
}

async function esperaDe(clave: string): Promise<number> {
  const f = leerFallos(clave);
  if (!esperaTrasFallos(f.n)) return 0;
  const { falta, corregir } = faltaParaProbar(f, await leerReloj());
  if (corregir) guardarFallos(corregir, clave);
  return falta;
}

/**
 * Abre el llavero con el PIN. `null` si no es, o si aún toca esperar (eso lo
 * dice `esperaDelPin`). `deHuella`: el PIN lo da el chip seguro tras la huella,
 * así que no espera ni cuenta como fallo de nadie tecleando.
 */
export async function abrir(pin: string, o: { deHuella?: boolean } = {}): Promise<Llave | null> {
  const g = leer();
  if (!g) return null;
  if (!o.deHuella && (await esperaDelPin()) > 0) return null;
  const llave = await derivar(pin, deBase64(g.sal));
  let bien = false;
  try {
    bien = (await descifrar(llave, g.testigo)) === TESTIGO;
  } catch {
    bien = false;
  }
  if (bien) guardarFallos(null);
  else if (!o.deHuella) guardarFallos(fallo(leerFallos().n + 1, await leerReloj()));
  return bien ? llave : null;
}

export interface WalletNueva {
  wallet: WalletGuardada;
  /** Las doce palabras, UNA sola vez: después hay que volver a pedir el PIN. */
  palabras: string[];
}

/** Genera una wallet, la guarda cifrada y devuelve sus palabras para apuntar. */
export async function crearWallet(llave: Llave, nombre: string): Promise<WalletNueva> {
  const g = leer();
  if (!g) throw new Error('No hay llavero');

  const frase = generateMnemonic(english);
  const cuenta = mnemonicToAccount(frase);

  const wallet: WalletGuardada = {
    id: crypto.randomUUID(),
    nombre: limpiarNombre(nombre, textos().comun.sinNombre),
    direccion: cuenta.address,
    creada: Date.now(),
    copiada: false,
    tipo: 'palabras',
    importada: false,
  };

  g.wallets.push({ ...wallet, semilla: await cifrar(llave, frase) });
  await escribir(g);

  return { wallet, palabras: frase.split(' ') };
}

export interface Secreto {
  tipo: Tipo;
  /** La frase entera, o la clave privada con su `0x`. */
  texto: string;
}

/** Lo que se guardó, descifrado. Exige el llavero abierto. */
export async function verSecreto(llave: Llave, id: string): Promise<Secreto> {
  const g = leer();
  const w = g?.wallets.find((x) => x.id === id);
  if (!w) throw new Error('Esa wallet no está');
  return { tipo: w.tipo ?? 'palabras', texto: await descifrar(llave, w.semilla) };
}

/** Las doce palabras. Falla si esa wallet entró como clave privada. */
export async function verPalabras(llave: Llave, id: string): Promise<string[]> {
  const s = await verSecreto(llave, id);
  if (s.tipo !== 'palabras') throw new Error('Esa wallet no tiene palabras');
  return s.texto.split(' ');
}

/**
 * De dónde sale la clave poscuántica de esta wallet: la semilla de sus 12
 * palabras. De las palabras se saca la cuenta; de la cuenta —ni de su clave
 * privada, que un ordenador cuántico sacaría de cualquier firma— no se vuelve a
 * las palabras. Por eso una wallet que entró con su clave privada no tiene
 * poscuántica: null. Ver «POSCUÁNTICO» en sdk/src/cifrado.ts.
 */
export async function semillaPoscuanticaDe(llave: Llave, id: string): Promise<Uint8Array | null> {
  const s = await verSecreto(llave, id);
  return s.tipo === 'palabras' ? semillaDePalabras(s.texto) : null;
}

/**
 * La cuenta de viem, lista para firmar.
 *
 * Es la única puerta por la que sale la clave de este archivo, y sale ya
 * envuelta: quien la recibe puede firmar con ella, pero no leerla. Para leerla
 * está `verSecreto`, que se llama desde una pantalla que enseña un aviso.
 */
export async function cuentaDe(llave: Llave, id: string): Promise<HDAccount | PrivateKeyAccount> {
  const s = await verSecreto(llave, id);
  return s.tipo === 'clave'
    ? privateKeyToAccount(s.texto as `0x${string}`)
    : mnemonicToAccount(s.texto);
}

/* ── traer una wallet de fuera ───────────────────────────────────────────── */

/** Por qué no entró. Clave y no frase: la pantalla la escribe en su idioma. */
export type PegaImportar = 'ni-palabras-ni-clave' | 'palabras-no-cuadran' | 'ilegible' | 'repetida';

export type Importacion =
  | { ok: true; wallet: WalletGuardada }
  | { ok: false; pega: PegaImportar };

/**
 * Mete en el llavero una wallet que ya existía.
 *
 * Devuelve la pega en vez de lanzarla porque aquí todos los fallos son de
 * quien escribe, no del programa: una palabra mal, una clave a medias, una
 * wallet que ya estaba. Eso se enseña en la pantalla tal cual, y un `throw`
 * habría acabado siendo un «no se pudo importar» que no dice cuál de las tres.
 *
 * La suma de control la comprueba viem (`validateMnemonic`), no nosotros: una
 * frase con dos palabras intercambiadas sigue siendo doce palabras válidas y
 * da una dirección distinta y vacía. Sin esa comprobación, importar mal
 * parecería haber funcionado.
 */
export async function importarWallet(
  llave: Llave,
  nombre: string,
  secreto: string,
): Promise<Importacion> {
  const g = leer();
  if (!g) throw new Error('No hay llavero');

  const clase = claseDeSecreto(secreto);
  if (!clase)
    return { ok: false, pega: 'ni-palabras-ni-clave' };

  let texto: string;
  let direccion: string;
  try {
    if (clase === 'clave') {
      texto = limpiarClave(secreto) as string;
      direccion = privateKeyToAccount(texto as `0x${string}`).address;
    } else {
      texto = limpiarFrase(secreto);
      if (!validarPalabras(texto))
        return { ok: false, pega: 'palabras-no-cuadran' };
      direccion = mnemonicToAccount(texto).address;
    }
  } catch {
    return { ok: false, pega: 'ilegible' };
  }

  if (g.wallets.some((w) => w.direccion.toLowerCase() === direccion.toLowerCase()))
    return { ok: false, pega: 'repetida' };

  const wallet: WalletGuardada = {
    id: crypto.randomUUID(),
    nombre: limpiarNombre(nombre, 'Importada'),
    direccion,
    creada: Date.now(),
    // Su copia de seguridad está fuera desde antes: de ahí ha venido.
    copiada: true,
    tipo: clase,
    importada: true,
  };

  g.wallets.push({ ...wallet, semilla: await cifrar(llave, texto) });
  await escribir(g);

  return { ok: true, wallet };
}

/** Marca que las palabras ya están apuntadas fuera del teléfono. */
export function marcarCopiada(id: string): void {
  const g = leer();
  if (!g) return;
  const w = g.wallets.find((x) => x.id === id);
  if (!w) return;
  w.copiada = true;
  void escribir(g);
}

/**
 * Le cambia el nombre a una wallet, y devuelve el que se ha quedado.
 *
 * Devuelve el nombre en vez de nada porque el que se guarda no es siempre el
 * que se escribió —se recorta, y en blanco se cae al de repuesto—, y quien
 * llama tiene que enseñar lo que hay en el disco y no lo que tecleó. `null` si
 * esa wallet ya no está: la pantalla que la tenía abierta se quedó vieja.
 */
export function renombrar(id: string, nombre: string): string | null {
  const g = leer();
  if (!g) return null;
  const w = g.wallets.find((x) => x.id === id);
  if (!w) return null;
  w.nombre = limpiarNombre(nombre, textos().comun.sinNombre);
  void escribir(g);
  return w.nombre;
}

/**
 * Borra una wallet del teléfono.
 *
 * Sin las doce palabras esto es irreversible y no hay a quién reclamar, así
 * que la pantalla lo pregunta dos veces. Aquí no se pregunta nada.
 */
export function borrar(id: string): void {
  const g = leer();
  if (!g) return;
  g.wallets = g.wallets.filter((x) => x.id !== id);
  void escribir(g);
}

/**
 * Tira el llavero entero: el PIN, el testigo y todas las wallets cifradas.
 *
 * ESTO EXISTE POR UN MOTIVO CONCRETO. Desde que la app pide el PIN al abrirse,
 * olvidarlo no deja a alguien sin sus wallets: lo deja sin la APP, delante de
 * una pantalla que no se puede pasar y que no lleva a ningún sitio. La única
 * salida honesta es poder empezar de cero.
 *
 * Y de cero es de cero: sin el PIN no hay forma de descifrar lo que hay
 * dentro, ni aquí ni en ninguna parte, así que borrarlo no pierde nada que se
 * pudiera recuperar de otro modo. Lo que sí se pierde para siempre es una
 * wallet cuyas doce palabras no estén apuntadas fuera del teléfono. Quien lo
 * pulse tiene que saber exactamente eso, y por eso la pantalla lo dice con esas
 * palabras antes de preguntar.
 */
export function borrarLlavero(): void {
  // Uno que el chip no abre no se borra: se aparta, y se vuelve a probar.
  if (cierre) return apartarLlavero();
  enMemoria = null;
  try {
    localStorage.removeItem(CLAVE);
    localStorage.removeItem(CLAVE_CHIP);
    // El PIN guardado con la huella era el de ESTE llavero. Con uno nuevo no
    // abriría nada, y no tiene por qué quedarse por ahí.
    localStorage.removeItem(CLAVE_HUELLA);
    // Un llavero nuevo empieza sin fallos: borrar este no abre nada.
    localStorage.removeItem(CLAVE_FALLOS);
  } catch {
    /* si no se puede escribir, tampoco se pudo guardar nada */
  }
}
