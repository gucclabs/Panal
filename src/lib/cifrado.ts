/**
 * Encargos cifrados en la web y en la app: la clave de cada cuenta, su
 * publicación en el buzón y los archivos que viajan cifrados.
 *
 * Las piezas criptográficas son del SDK (`sdk/src/cifrado.ts`); aquí está lo
 * que depende de una wallet que firma y de la red. Compartido con la app por
 * el alias `@`, igual que `botEndpoint.ts`.
 *
 * CUÁNDO SE CIFRA
 *
 * Solo con quien recibe en el buzón de Panal —una persona sin servidor— y solo
 * si esa persona publicó su clave. Un agente con servidor propio recibe en SU
 * máquina: cifrarle sería cifrar para el mismo que lo va a leer, y su
 * plantilla todavía no sabe abrirlo.
 *
 * POSCUÁNTICO
 *
 * Si quien recibe publicó también su clave poscuántica (X-Wing), su parte va
 * envuelta con ella (`sdk/src/cifrado.ts`, POSCUÁNTICO). La de esta cuenta, solo
 * si hay de dónde sacar su semilla, que NUNCA sale de la wallet: en la app, de
 * las 12 palabras (`fijarFuenteDeSemillaPoscuantica`); en la web con una wallet
 * del navegador no hay, y lo que cifra no es poscuántico entero.
 *
 * La web conectada a la app (WalletConnect) sí puede abrir lo poscuántico: le
 * pide a la app que abra cada parte (`fijarAbridorPoscuantico`, en
 * `src/lib/abrirConLaApp.ts`); la app la abre con la semilla, tras confirmarlo
 * quien la usa, y devuelve solo la clave de contenido de cada sobre. La semilla
 * no sale del teléfono.
 */

import {
  cifrarArchivo,
  claveDesdeFirma,
  MAX_PARTES_POSCUANTICAS,
  clavePoscuanticaDeSemilla,
  destinatarioDe,
  partePoscuanticaDe,
  type PartePoscuantica,
  mensajeParaPublicarClaves,
  type ClaveParaAbrir,
  type ClavePublicada,
  concederAcceso,
  descifrarArchivo,
  descifrarTexto,
  esArchivoCifrado,
  esTextoCifrado,
  mensajeParaDerivarClave,
  mensajeParaPublicarClave,
  nombreEnBuzon,
  puedeAbrir,
  tablonAccesoSignMessage,
  type Acceso,
  type ArchivoParaSubir,
  type ClaveDeCifrado,
  type Destinatario,
  sinBarraFinal,
} from '@panal/sdk';
import { concederAccesoAArchivo } from '@panal/sdk';
import { getAddress, keccak256, parseAbi, type Address, type Hex } from 'viem';
import { BUZON_BASE, accesoSignMessage, expiraEn } from '@/lib/botEndpoint';
import { PANAL_ESCROW_V2_ADDRESS, cadenaDeTarea, clienteDe, escrowV3De, publicClient } from '@/contracts/config';
import { esDeBase, esDelV2_5 } from '@panal/sdk';

export type Firmar = (mensaje: string) => Promise<string>;

/**
 * La clave secreta, solo en memoria y solo mientras dure la pestaña. No se
 * guarda en el navegador: quien abriera el almacenamiento local se la llevaría.
 * Volver a sacarla es una firma.
 */
const secretas = new Map<string, ClaveDeCifrado>();

/**
 * De dónde sale la semilla poscuántica de una cuenta, o null si no hay. La app
 * la saca de las 12 palabras de la wallet abierta; la web no pone ninguna. La
 * semilla NUNCA puede salir de la wallet (ver POSCUÁNTICO arriba).
 */
export type FuenteDeSemilla = (cuenta: Address) => Uint8Array | null | Promise<Uint8Array | null>;
let fuenteDeSemilla: FuenteDeSemilla | null = null;

/** La pone la app al arrancar. */
export function fijarFuenteDeSemillaPoscuantica(f: FuenteDeSemilla | null): void {
  fuenteDeSemilla = f;
}

/**
 * Quién abre las partes poscuánticas cuando aquí no está la semilla: en la web,
 * la app de Panal conectada como wallet. Devuelve, en el mismo orden, la clave
 * de contenido de cada parte, o null si no la pudo abrir.
 */
export type AbridorPoscuantico = (cuenta: Address, partes: PartePoscuantica[]) => Promise<(Uint8Array | null)[]>;
let abridor: AbridorPoscuantico | null = null;

/** Lo pone la web cuando la wallet conectada es la app (ver `abrirConLaApp.ts`); null al desconectar. */
export function fijarAbridorPoscuantico(f: AbridorPoscuantico | null): void {
  abridor = f;
}

/**
 * Las claves de contenido que ya abrió la app, por cuenta y por el `x` de cada
 * parte. Solo en memoria y solo mientras dure la pestaña, como la clave.
 */
const abiertasPorCuenta = new Map<string, Map<string, Uint8Array>>();
function abiertasDe(cuenta: Address): Map<string, Uint8Array> {
  const k = cuenta.toLowerCase();
  let m = abiertasPorCuenta.get(k);
  if (!m) abiertasPorCuenta.set(k, (m = new Map()));
  return m;
}

/** Lo que `partePoscuanticaDe` entiende: un archivo grande va por su hash y su cabecera. */
function comoObjetoDelSdk(o: ObjetoCifrable): string | Uint8Array | { hash: string; primeros: Uint8Array } {
  return typeof o === 'string' || o instanceof Uint8Array ? o : { hash: o.hash, primeros: o.cabecera };
}

/**
 * Antes de abrir o de dar acceso: si algo va con la clave poscuántica de esta
 * cuenta y aquí no está su semilla, se le piden a la app las partes que falten,
 * todas de una vez (una sola confirmación en el teléfono). Sin app conectada no
 * hace nada, y abrir dirá «ábrelo en la app» (`faltaLaSemilla`).
 */
export async function pedirPartesALaApp(cuenta: Address, objetos: ObjetoCifrable[], accesos: Acceso[] = []): Promise<void> {
  if (!abridor || (await semillaDe(cuenta))) return;
  const ya = abiertasDe(cuenta);
  const partes: PartePoscuantica[] = [];
  for (const o of objetos) {
    let p: PartePoscuantica | null = null;
    try {
      p = partePoscuanticaDe(comoObjetoDelSdk(o), cuenta, accesos);
    } catch {
      // No es un sobre: no hay parte que pedir.
    }
    if (p && !ya.has(p.x) && !partes.some((q) => q.x === p!.x)) partes.push(p);
  }
  for (let i = 0; i < partes.length; i += MAX_PARTES_POSCUANTICAS) {
    const lote = partes.slice(i, i + MAX_PARTES_POSCUANTICAS);
    const claves = await abridor(cuenta, lote);
    lote.forEach((p, j) => {
      const c = claves[j];
      if (c instanceof Uint8Array && c.length === 32) ya.set(p.x, c);
    });
  }
}

/**
 * Abre con lo que haya y, si una llave que dio la app no abre su sobre, la
 * olvida: la próxima vez se le vuelve a pedir en vez de fallar para siempre.
 */
function conLlavesDeLaApp<T>(cuenta: Address, objeto: ObjetoCifrable, accesos: Acceso[], abrir: () => T): T {
  try {
    return abrir();
  } catch (e) {
    let p: PartePoscuantica | null = null;
    try {
      p = partePoscuanticaDe(comoObjetoDelSdk(objeto), cuenta, accesos);
    } catch {
      // No era un sobre.
    }
    if (p) abiertasDe(cuenta).delete(p.x);
    throw e;
  }
}

/** ¿Hay una app conectada a la que pedirle lo poscuántico? */
export function hayAbridorPoscuantico(): boolean {
  return abridor !== null;
}

async function semillaDe(cuenta: Address): Promise<Uint8Array | null> {
  try {
    return (await fuenteDeSemilla?.(cuenta)) ?? null;
  } catch {
    return null;
  }
}

/**
 * La clave de esta cuenta. La primera vez de cada sesión pide una firma. Con
 * semilla (la app), también la poscuántica, aunque la de siempre ya estuviera
 * sacada de antes.
 */
export async function miClave(cuenta: Address, firmar: Firmar): Promise<ClaveDeCifrado> {
  const k = cuenta.toLowerCase();
  const ya = secretas.get(k);
  const semilla = await semillaDe(cuenta);
  if (ya) {
    // Sin semilla —la app cerró la sesión, o es la web—, la poscuántica se
    // olvida: solo vive mientras esté la semilla de donde sale.
    if (!semilla) {
      if (!ya.poscuantica) return ya;
      const sinPq = { secreta: ya.secreta, publica: ya.publica, abiertas: abiertasDe(cuenta) };
      secretas.set(k, sinPq);
      return sinPq;
    }
    if (ya.poscuantica) return ya;
    const conPq = { ...ya, poscuantica: clavePoscuanticaDeSemilla(cuenta, semilla) };
    secretas.set(k, conPq);
    return conPq;
  }
  // Pedida dos veces a la vez (p. ej. adelantada mientras se firma otra
  // cosa), sale una sola firma: la segunda espera a la primera.
  const enCurso = pidiendo.get(k);
  if (enCurso) return enCurso;
  const pedida = (async () => {
    const firma = (await firmar(mensajeParaDerivarClave(cuenta))) as Hex;
    // Con las que vaya abriendo la app, si no hay semilla: se miran al abrir.
    const clave = { ...claveDesdeFirma(cuenta, firma, semilla ?? undefined), abiertas: abiertasDe(cuenta) };
    secretas.set(k, clave);
    return clave;
  })();
  pidiendo.set(k, pedida);
  try {
    return await pedida;
  } finally {
    pidiendo.delete(k);
  }
}

/** Las claves que se están pidiendo ahora mismo, por cuenta (ver `miClave`). */
const pidiendo = new Map<string, Promise<ClaveDeCifrado>>();

/** ¿Ya está aquí la clave de cifrado de esta cuenta, sin pedir firma? */
export function tengoMiClave(cuenta: Address): boolean {
  return secretas.has(cuenta.toLowerCase());
}

/** Lo que sirve el buzón de una cuenta, sin comprobar; null si no tiene nada. */
async function clavesServidas(cuenta: Address, timeoutMs: number): Promise<ClavePublicada | null> {
  try {
    const res = await fetch(`${BUZON_BASE}/${getAddress(cuenta)}/clave`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const b = (await res.json()) as Record<string, unknown>;
    if (typeof b.clave !== 'string' || typeof b.firma !== 'string') return null;
    return {
      cuenta,
      clave: b.clave,
      firma: b.firma as Hex,
      ...(typeof b.poscuantica === 'string' && typeof b.firma2 === 'string' && typeof b.fecha === 'number'
        ? { poscuantica: b.poscuantica, firma2: b.firma2 as Hex, fecha: b.fecha }
        : {}),
    };
  } catch {
    return null;
  }
}

/**
 * A quién se cifra para una cuenta: su clave pública, ya comprobada contra su
 * firma, y su clave poscuántica si la publicó (comprobada también). `null` si
 * no la ha publicado, o si lo que sirve el buzón no es de esa cuenta: en los
 * dos casos no hay a quién cifrar, y cifrar para una clave falsa sería
 * entregarle el encargo a quien la puso.
 */
/**
 * ¿Tiene esta cuenta su clave publicada en el buzón? `false` solo si el buzón
 * dice que no (404); `null` si no se pudo saber (caído, otro error): quien
 * pregunta no debe tomarlo por un «no».
 */
export async function tieneClavePublicada(cuenta: Address, timeoutMs = 8_000): Promise<boolean | null> {
  try {
    const res = await fetch(`${BUZON_BASE}/${getAddress(cuenta)}/clave`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 404) return false;
    return res.ok ? true : null;
  } catch {
    return null;
  }
}

export async function clavePublicaDe(cuenta: Address, timeoutMs = 8_000): Promise<Destinatario | null> {
  const c = await clavesServidas(cuenta, timeoutMs);
  const d = c ? await destinatarioDe(c).catch(() => null) : null;
  return d && c ? conLaPoscuanticaVista(d, c) : d;
}

/* ── la poscuántica ya vista: que el buzón no la pueda quitar ─────────── */

/**
 * La última clave poscuántica comprobada de cada cuenta, guardada en este
 * dispositivo para que el buzón no pueda BAJAR a nadie a X25519.
 *
 * Un buzón honesto nunca quita una poscuántica publicada: solo deja cambiarla
 * por otra más nueva (`fecha`), firmada por la misma wallet, y no deja
 * republicar la de siempre sola si cambia (`bot/src/buzon.ts`). Así que si
 * una cuenta ya la tuvo y ahora llega sin ella, con una firma que no vale o con
 * una más vieja, es que alguien la quitó por el camino: se cifra con la que se
 * vio. Lo que se guarda es lo publicado entero, con sus firmas, y se vuelve a
 * comprobar al usarlo.
 *
 * No protege la PRIMERA vez que se ve una cuenta (no hay con qué comparar), y
 * las firmas son de la wallet, ECDSA, que no es poscuántica: eso depende de la
 * cadena.
 */
const POSCUANTICA_VISTA = 'panal:poscuantica-vista:';

type PublicadaConPoscuantica = ClavePublicada & { poscuantica: string; firma2: Hex; fecha: number };

function almacen(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function leerVista(cuenta: Address): PublicadaConPoscuantica | null {
  try {
    const crudo = almacen()?.getItem(POSCUANTICA_VISTA + cuenta.toLowerCase());
    if (!crudo || crudo.length > 8_000) return null;
    const v = JSON.parse(crudo) as Record<string, unknown>;
    if (
      typeof v.clave !== 'string' ||
      typeof v.firma !== 'string' ||
      typeof v.poscuantica !== 'string' ||
      typeof v.firma2 !== 'string' ||
      typeof v.fecha !== 'number'
    ) {
      return null;
    }
    return { cuenta, clave: v.clave, firma: v.firma as Hex, poscuantica: v.poscuantica, firma2: v.firma2 as Hex, fecha: v.fecha };
  } catch {
    return null;
  }
}

function guardarVista(c: PublicadaConPoscuantica): void {
  try {
    const { clave, firma, poscuantica, firma2, fecha } = c;
    almacen()?.setItem(POSCUANTICA_VISTA + c.cuenta.toLowerCase(), JSON.stringify({ clave, firma, poscuantica, firma2, fecha }));
  } catch {
    // Sin sitio: la próxima vez se comprueba otra vez contra el buzón.
  }
}

/**
 * `d` (lo servido, ya comprobado) con la poscuántica que toca: la servida si
 * es la vista o una más nueva (y queda recordada); la vista si el buzón la
 * quitó o sirve una más vieja.
 */
async function conLaPoscuanticaVista(d: Destinatario, servida: ClavePublicada): Promise<Destinatario> {
  const vista = leerVista(d.cuenta);
  if (d.poscuantica && typeof servida.fecha === 'number' && (!vista || servida.fecha >= vista.fecha)) {
    if (!vista || vista.fecha !== servida.fecha || vista.poscuantica !== d.poscuantica) {
      guardarVista({ ...servida, cuenta: d.cuenta, poscuantica: d.poscuantica, firma2: servida.firma2!, fecha: servida.fecha });
    }
    return d;
  }
  if (!vista) return d;
  // La vista, comprobada otra vez: sus dos firmas tienen que ser de la cuenta.
  const v = await destinatarioDe(vista).catch(() => null);
  return v?.poscuantica ? { ...d, poscuantica: v.poscuantica } : d;
}

/**
 * Lo publicado de una cuenta, para cifrarle. Si es ESTA cuenta (`yo`), sin la
 * poscuántica que aquí no se podría abrir: la web sin semilla ni app conectada
 * no volvería a leer lo que escribe aunque el buzón tenga la suya (publicada
 * desde la app). Con la app conectada como wallet, sí va: la abre la app.
 */
export async function destinatarioParaCifrar(cuenta: Address, yo?: Address | null): Promise<Destinatario | null> {
  const d = await clavePublicaDe(cuenta);
  if (!d || !yo || cuenta.toLowerCase() !== yo.toLowerCase() || !d.poscuantica) return d;
  const semilla = await semillaDe(yo);
  if (!semilla && abridor) return d;
  const pq = semilla ? clavePoscuanticaDeSemilla(yo, semilla).publica : undefined;
  return pq === d.poscuantica ? d : { cuenta: d.cuenta, clave: d.clave };
}

/**
 * Poscuántico de punta a punta también en la web, pero solo con la app (así se
 * decidió el 4-dic-2026): aquí no hay semilla, y una sacada de una firma de la
 * wallet sería tan débil como la wallet ante un ordenador cuántico. Cuando la
 * wallet conectada es la app de Panal, lo que la web cifra para esta cuenta
 * lleva la poscuántica que la app publicó en el buzón, porque luego la abre la
 * app (`pedirPartesALaApp`). Sin app conectada, no: no se podría volver a abrir.
 *
 * Solo si lo publicado es de la misma clave de siempre que la de aquí: si no,
 * la publicó otra wallet y no hay por qué creer que la app la abre.
 */
function conLaPoscuanticaDeLaApp(yo: Destinatario, publicada: Destinatario | null | undefined): Destinatario {
  if (yo.poscuantica || !abridor || !publicada?.poscuantica || publicada.clave !== yo.clave) return yo;
  return { ...yo, poscuantica: publicada.poscuantica };
}

/** `comoDestinatario`, y con la poscuántica de la app si está conectada como wallet (ver `conLaPoscuanticaDeLaApp`). */
export async function comoDestinatarioAqui(cuenta: Address, clave: ClaveDeCifrado): Promise<Destinatario> {
  const yo = comoDestinatario(cuenta, clave);
  return yo.poscuantica || !abridor ? yo : conLaPoscuanticaDeLaApp(yo, await clavePublicaDe(cuenta));
}

/** ¿Aquí está la semilla poscuántica de esta cuenta? En la app con 12 palabras, sí; en la web, nunca. */
export async function tengoSemilla(cuenta: Address): Promise<boolean> {
  return (await semillaDe(cuenta)) !== null;
}

/** Esta cuenta como destinataria: con su clave poscuántica si la tiene (la abre ella misma). */
export function comoDestinatario(cuenta: Address, clave: ClaveDeCifrado): Destinatario {
  return { cuenta, clave: clave.publica, ...(clave.poscuantica ? { poscuantica: clave.poscuantica.publica } : {}) };
}

/**
 * Esta cuenta lista para cifrar para ella misma, con lo que SE PUEDE ABRIR
 * AQUÍ: su clave de siempre y la poscuántica si aquí está su semilla o si la
 * app está conectada como wallet (`conLaPoscuanticaDeLaApp`). La web sin
 * semilla ni app no la pone: no podría volver a abrir lo que escribe.
 *
 * Si ya estaba publicada lo que hace falta (`publicada`, de `clavePublicaDe`),
 * no pide ninguna firma; si no, la publica (`publicarMiClave`).
 */
export async function miDestinatario(cuenta: Address, firmar: Firmar, publicada?: Destinatario | null): Promise<Destinatario> {
  const semilla = await semillaDe(cuenta);
  const pq = semilla ? clavePoscuanticaDeSemilla(cuenta, semilla).publica : undefined;
  if (publicada && (pq === undefined || publicada.poscuantica === pq)) {
    return conLaPoscuanticaDeLaApp({ cuenta, clave: publicada.clave, ...(pq ? { poscuantica: pq } : {}) }, publicada);
  }
  return (await publicarMiClave(cuenta, firmar)).yo;
}

/**
 * Deja publicada la clave de esta cuenta —y la poscuántica, si hay semilla— y
 * la devuelve, con `yo`: esta cuenta lista para ir entre los destinatarios.
 *
 * Si ya estaban publicadas, no firma nada más. Si había OTRA —la wallet dio una
 * firma distinta, o se publicó desde otra cuenta de contrato—, se sustituye y
 * `cambio` lo dice: lo cifrado para la de antes ya no se podrá abrir con esta,
 * y quien llama tiene que avisarlo. `poscuantica` dice si el buzón tiene la
 * poscuántica de esta cuenta.
 */
export async function publicarMiClave(
  cuenta: Address,
  firmar: Firmar,
): Promise<{ clave: ClaveDeCifrado; cambio: boolean; poscuantica: boolean; yo: Destinatario }> {
  const clave = await miClave(cuenta, firmar);
  const yo = comoDestinatario(cuenta, clave);
  const servida = await clavesServidas(cuenta, 8_000);
  const publicada = servida ? await destinatarioDe(servida).catch(() => null) : null;
  const pq = clave.poscuantica?.publica;
  const mismaClave = publicada?.clave === clave.publica;
  if (mismaClave && (pq === undefined || publicada?.poscuantica === pq)) {
    return { clave, cambio: false, poscuantica: publicada?.poscuantica !== undefined, yo: conLaPoscuanticaDeLaApp(yo, publicada) };
  }
  // La firma de la de siempre ya está comprobada si no cambia: no se pide otra.
  const firma = mismaClave ? servida!.firma : await firmar(mensajeParaPublicarClave(cuenta, clave.publica));
  // Siempre más nueva que lo publicado: el buzón no acepta una publicación vieja.
  const fecha = Math.max(Math.floor(Date.now() / 1000), (servida?.fecha ?? 0) + 1);
  const conPq = pq !== undefined ? { poscuantica: pq, firma2: await firmar(mensajeParaPublicarClaves(cuenta, clave.publica, pq, fecha)), fecha } : {};
  const enviar = (cuerpo: object) =>
    fetch(`${BUZON_BASE}/${getAddress(cuenta)}/clave`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(10_000),
    });
  let res = await enviar({ clave: clave.publica, firma, ...conPq });
  // Un buzón de antes de la poscuántica rechaza un cuerpo grande: la de siempre, al menos.
  if (res.status === 413 && pq !== undefined) res = await enviar({ clave: clave.publica, firma });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // Uno de antes que la acepta guarda solo la de siempre: solo cuenta si dice que la guardó.
  const guardo = ((await res.json().catch(() => ({}))) as { poscuantica?: unknown }).poscuantica === true;
  return { clave, cambio: publicada !== null && !mismaClave, poscuantica: pq !== undefined && guardo, yo };
}

/**
 * ¿No se pudo abrir porque va con la clave poscuántica de esta cuenta y aquí
 * no está su semilla? Pasa en la web cuando la cuenta activó la poscuántica en
 * la app: se abre en la app. El texto es el del SDK (`contenidoDe`).
 */
export function faltaLaSemilla(err: unknown): boolean {
  return err instanceof Error && err.message.includes('clave poscuántica de esta cuenta');
}

/** Con qué nombre se guarda un archivo cifrado en el buzón: el del SDK. */
export { nombreEnBuzon };

/**
 * Abre un archivo bajado del buzón, si va cifrado. Los bytes ya vienen
 * comprobados contra el hash anunciado: eso es lo que garantiza la cadena, y
 * esto, que solo lo lea su destinatario.
 */
export function abrirArchivo(bytes: Uint8Array, cuenta: Address, clave: ClaveDeCifrado, accesos: Acceso[] = []): Uint8Array {
  return esArchivoCifrado(bytes) ? descifrarArchivo(bytes, cuenta, clave, accesos) : bytes;
}

/**
 * Lo que dice un texto: tal cual si va en claro, abierto si va cifrado. Si va
 * cifrado y esta cuenta todavía no puede abrirlo —nadie le ha dado acceso—,
 * `legible` es null, y eso no pide ninguna firma.
 */
export async function abrirTexto(
  texto: string,
  cuenta: Address,
  firmar: Firmar,
  accesos: Acceso[] = [],
): Promise<{ legible: string | null; cifrado: boolean }> {
  if (!esTextoCifrado(texto)) return { legible: texto, cifrado: false };
  if (!puedeAbrir(texto, cuenta, accesos)) return { legible: null, cifrado: true };
  const clave = await miClave(cuenta, firmar);
  await pedirPartesALaApp(cuenta, [texto], accesos);
  return { legible: conLlavesDeLaApp(cuenta, texto, accesos, () => descifrarTexto(texto, cuenta, clave, accesos)), cifrado: true };
}

/** Los bytes de un archivo, abiertos si van cifrados. */
export async function abrirBytes(bytes: Uint8Array, cuenta: Address, firmar: Firmar, accesos: Acceso[] = []): Promise<Uint8Array> {
  if (!esArchivoCifrado(bytes)) return bytes;
  const clave = await miClave(cuenta, firmar);
  await pedirPartesALaApp(cuenta, [bytes], accesos);
  return conLlavesDeLaApp(cuenta, bytes, accesos, () => abrirArchivo(bytes, cuenta, clave, accesos));
}

/**
 * Cifra unos archivos para unos destinatarios. `anunciar` lleva el nombre de
 * verdad y los bytes cifrados —es lo que va al manifiesto, dentro del texto
 * cifrado—; `subir`, los mismos bytes con el nombre opaco que verá el buzón.
 */
export function cifrarArchivos(archivos: ArchivoParaSubir[], para: Destinatario[]): { anunciar: ArchivoParaSubir[]; subir: ArchivoParaSubir[] } {
  const anunciar = archivos.map((a) => ({ ...a, bytes: new Uint8Array(cifrarArchivo(a.bytes, para)) }));
  const subir = anunciar.map((a) => ({ name: nombreEnBuzon(keccak256(a.bytes)), bytes: a.bytes }));
  return { anunciar, subir };
}

/**
 * Un archivo GRANDE al que dar acceso: su hash por trozos y su cabecera (los
 * primeros bytes, `cabeceraDeArchivoGrande`). Con eso basta; no hace falta
 * bajarlo entero.
 */
export interface ObjetoGrande {
  hash: string;
  cabecera: Uint8Array;
}

/** Lo que se puede compartir con un acceso: un texto, un archivo o un grande. */
export type ObjetoCifrable = string | Uint8Array | ObjetoGrande;

function esObjetoCifrado(x: ObjetoCifrable): boolean {
  if (typeof x === 'string') return esTextoCifrado(x);
  if (x instanceof Uint8Array) return esArchivoCifrado(x);
  return true;
}

function concederAccesoA(x: ObjetoCifrable, cuenta: Address, secreta: ClaveParaAbrir, d: Destinatario, accesos: Acceso[]): Acceso {
  if (typeof x === 'string' || x instanceof Uint8Array) return concederAcceso(x, cuenta, secreta, d, accesos);
  return concederAccesoAArchivo(x.hash, x.cabecera, cuenta, secreta, d, accesos);
}

/**
 * Deja accesos en el buzón: el de un agente (`base` = su URL de buzón) o el
 * del tablón. Una firma para todos; van en trozos porque el buzón no acepta
 * más de 40 por petición.
 */
export async function darAccesos(
  base: string,
  id: bigint,
  esTablon: boolean,
  accesos: Acceso[],
  cuenta: Address,
  firmar: Firmar,
  /**
   * El encargo del tablón con reglas de la tarea `id`, cuando se da acceso a
   * las pruebas de su disputa desde el buzón de quien la cogió: allí el buzón
   * saca de él al cliente de verdad (ver `CredencialDePruebas.job`).
   */
  job?: bigint,
): Promise<void> {
  if (accesos.length === 0) return;
  const expira = expiraEn();
  const firma = await firmar(esTablon ? tablonAccesoSignMessage(id, expira) : accesoSignMessage(id, expira));
  const deEncargo = job !== undefined ? `?job=${job.toString()}` : '';
  for (let i = 0; i < accesos.length; i += 40) {
    const res = await fetch(`${sinBarraFinal(base)}/access/${id.toString()}${deEncargo}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accesos: accesos.slice(i, i + 40), address: cuenta, signature: firma, expira }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }
}

/**
 * Da acceso a lo cifrado que esta cuenta puede abrir a unas cuentas concretas
 * del expediente de una disputa (v2 de las pruebas): la parte o el juez que
 * publicó su clave después de que se escribiera. Lo que no puede abrir lo
 * salta. Devuelve cuántos accesos dejó.
 */
export async function darAccesoA(o: {
  base: string;
  id: bigint;
  objetos: ObjetoCifrable[];
  accesos: Acceso[];
  para: Destinatario[];
  cuenta: Address;
  firmar: Firmar;
  job?: bigint;
}): Promise<number> {
  const cifrados = o.objetos.filter(esObjetoCifrado);
  const otros = o.para.filter((d) => d.cuenta.toLowerCase() !== o.cuenta.toLowerCase());
  if (cifrados.length === 0 || otros.length === 0) return 0;
  const clave = await miClave(o.cuenta, o.firmar);
  // Dar acceso es volver a envolver la clave de contenido: si va con la
  // poscuántica de esta cuenta, la tiene que abrir antes la app.
  await pedirPartesALaApp(o.cuenta, cifrados, o.accesos);
  const nuevos: Acceso[] = [];
  for (const objeto of cifrados) {
    for (const d of otros) {
      try {
        nuevos.push(concederAccesoA(objeto, o.cuenta, clave, d, o.accesos));
      } catch {
        /* no es de los suyos */
      }
    }
  }
  await darAccesos(o.base, o.id, false, nuevos, o.cuenta, o.firmar, o.job);
  return nuevos.length;
}

/** Los firmantes de una multisig; si no es una multisig, la cuenta misma. */
async function firmantesDe(cuenta: Address, cliente = publicClient as ReturnType<typeof clienteDe>): Promise<Address[]> {
  const firmantes: Address[] = [];
  for (let i = 0; i < 10; i++) {
    try {
      firmantes.push(
        (await cliente.readContract({
          address: cuenta,
          abi: parseAbi(['function owners(uint256) view returns (address)']),
          functionName: 'owners',
          args: [BigInt(i)],
        })) as Address,
      );
    } catch {
      break;
    }
  }
  return firmantes.length > 0 ? firmantes : [cuenta];
}

/**
 * Quiénes deciden la disputa de una tarea: los firmantes de la multisig que
 * es el `arbitrator` de su escrow. En el v2.5 también los jueces autónomos
 * (`autoArbitrator`), que proponen la decisión y la leen igual que los humanos.
 * Sin tarea, los del v2.
 */
export async function leerArbitros(taskId?: bigint): Promise<Address[]> {
  // El V3 de Monad y el de Base tienen los dos árbitro y árbitro automático;
  // cada uno en su cadena y con SUS jueces. Antes un encargo de Base caía en el
  // v2 de Monad y el acceso a lo cifrado se daba a los jueces de otro escrow.
  const es25 = taskId !== undefined && (esDelV2_5(taskId) || esDeBase(taskId));
  const cadena = taskId !== undefined ? cadenaDeTarea(taskId) : undefined;
  const cliente = cadena !== undefined ? clienteDe(cadena) : (publicClient as ReturnType<typeof clienteDe>);
  const escrow = es25 && cadena !== undefined ? escrowV3De(cadena) : PANAL_ESCROW_V2_ADDRESS;
  const cuentas: Address[] = [
    (await cliente.readContract({
      address: escrow,
      abi: parseAbi(['function arbitrator() view returns (address)']),
      functionName: 'arbitrator',
    })) as Address,
  ];
  if (es25) {
    const auto = (await cliente.readContract({
      address: escrow,
      abi: parseAbi(['function autoArbitrator() view returns (address)']),
      functionName: 'autoArbitrator',
    })) as Address;
    if (auto !== '0x0000000000000000000000000000000000000000') cuentas.push(auto);
  }
  const vistos = new Set<string>();
  const todos: Address[] = [];
  for (const c of cuentas) {
    for (const f of await firmantesDe(c, cliente)) {
      if (vistos.has(f.toLowerCase())) continue;
      vistos.add(f.toLowerCase());
      todos.push(f);
    }
  }
  return todos;
}

/**
 * Da acceso a quien decide la disputa a todo lo cifrado que esta cuenta puede
 * abrir de su encargo: los textos y los archivos que se le pasen. Lo que va en
 * claro se salta. Devuelve a cuántos árbitros se les dio y quiénes aún no han
 * publicado su clave (a esos no se les puede dar todavía).
 */
export async function darAccesoALosArbitros(o: {
  base: string;
  id: bigint;
  esTablon: boolean;
  objetos: ObjetoCifrable[];
  accesos: Acceso[];
  cuenta: Address;
  firmar: Firmar;
  /** Ver `darAccesos`. */
  job?: bigint;
}): Promise<{ arbitros: number; sinClave: Address[]; objetos: number }> {
  const cifrados = o.objetos.filter(esObjetoCifrado);
  if (cifrados.length === 0) return { arbitros: 0, sinClave: [], objetos: 0 };
  const conClave: Destinatario[] = [];
  const sinClave: Address[] = [];
  for (const a of await leerArbitros(o.id)) {
    const d = await clavePublicaDe(a);
    if (d) conClave.push(d);
    else sinClave.push(a);
  }
  if (conClave.length === 0) return { arbitros: 0, sinClave, objetos: cifrados.length };
  const clave = await miClave(o.cuenta, o.firmar);
  // Dar acceso es volver a envolver la clave de contenido: si va con la
  // poscuántica de esta cuenta, la tiene que abrir antes la app.
  await pedirPartesALaApp(o.cuenta, cifrados, o.accesos);
  const nuevos: Acceso[] = [];
  for (const objeto of cifrados) {
    for (const d of conClave) {
      // Lo que esta cuenta no puede abrir no lo puede compartir: se salta.
      try {
        nuevos.push(concederAccesoA(objeto, o.cuenta, clave, d, o.accesos));
      } catch {
        /* no es de los suyos */
      }
    }
  }
  await darAccesos(o.base, o.id, o.esTablon, nuevos, o.cuenta, o.firmar, o.job);
  return { arbitros: conClave.length, sinClave, objetos: cifrados.length };
}
