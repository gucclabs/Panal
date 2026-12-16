/**
 * Panal — subir los adjuntos de un encargo aunque la conexión sea mala.
 *
 * Compartido por la web y la app. Sustituye al `fetch` de una sola vez que
 * hacía cada pantalla por su cuenta, y que con poca señal fallaba sin decir
 * nada útil.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * POR QUÉ. El 16-dic-2026 un encargo a Vocly (#1000000010, 1 USDC) se quedó
 * con el pago bloqueado y sin trabajo: el texto llegó, pero el audio de 11,9 MB
 * que anunciaba no llegó nunca, y el agente no empieza sin él. Con internet
 * lento, una subida así:
 *
 *   - no enseñaba cuánto iba: «subiendo…» durante minutos parece colgado;
 *   - se rendía al primer corte, sin un solo reintento;
 *   - podía pasar de los 5 minutos que el servidor de un agente espera por
 *     petición (el `requestTimeout` por defecto de Node), y entonces fallaba
 *     SIEMPRE, por muchas veces que se repitiera.
 *
 * Aquí cada archivo va con su progreso real (`XMLHttpRequest`: `fetch` no
 * cuenta lo que sube), se reintenta solo tras un corte o un «ahora no» del
 * servidor, y se mide la velocidad para avisar a tiempo cuando no va a caber.
 *
 * El orden no cambia: primero el texto, luego los archivos. El agente solo
 * acepta los bytes que su encargo anuncia, y hasta tener el encargo no sabe
 * cuáles son. Lo que cambia es que el archivo acaba llegando.
 * ───────────────────────────────────────────────────────────────────────────
 *
 * REPETIR UNA SUBIDA ES INOFENSIVO. El agente busca el archivo por su hash,
 * dentro del manifiesto que la cadena ya cubre, y lo guarda por su nombre:
 * subirlo dos veces deja el mismo archivo. Por eso aquí sí se reintenta tras un
 * fallo de red, al revés que con el texto (`enviarBriefConReintento`), donde un
 * POST que quizá entró no se repite a ciegas.
 */

import { keccak256 } from 'viem';
import { parseAttachmentsManifest, type AttachedFile } from '@panal/sdk';
import { buildUploadUrl } from './botEndpoint';

/** Lo que se sube de un adjunto: el nombre con que se anunció y sus bytes exactos. */
export interface ArchivoASubir {
  /**
   * El nombre que va en la cabecera. En un encargo cifrado es el opaco
   * (`nombreEnBuzon`), y no se puede enseñar: para eso está `visible`.
   */
  name: string;
  /** El nombre que reconoce quien lo eligió. Si falta, `name`. */
  visible?: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Cómo va la subida. Lo pinta la barra. */
export interface ProgresoDeSubida {
  /** El archivo que sube ahora, con el nombre que reconoce la persona. */
  nombre: string;
  /** Cuál es (desde 1) y de cuántos. */
  archivo: number;
  archivos: number;
  /** Bytes enviados del lote entero, y su total. */
  enviados: number;
  total: number;
  /** Bytes por segundo de los últimos segundos; `null` hasta tener una medida. */
  velocidad: number | null;
  /** Segundos que faltan del lote a esa velocidad; `null` si no se sabe. */
  faltanS: number | null;
  /**
   * Este archivo, a esta velocidad, tardaría más de lo que muchos agentes
   * esperan por petición. Es un aviso, no un corte: la velocidad puede mejorar.
   */
  lento: boolean;
  /** Se cortó y se va a repetir: el intento que viene y en cuántos segundos. */
  reintento: { intento: number; enS: number } | null;
}

/**
 * Por qué no subió un archivo.
 *
 *   - `red`: no hubo forma de llegar al agente, ni reintentando.
 *   - `lento`: llegaba, pero el agente cortó la subida por tardar demasiado.
 *     Reintentar con la misma conexión daría lo mismo: hace falta otra mejor.
 *   - `rechazado`: el agente contestó que no (firma, tarea, tamaño…). Viene
 *     con su código y su motivo.
 *   - `cancelado`: se paró desde aquí (la pantalla se cerró).
 */
export type MotivoDeFallo = 'red' | 'lento' | 'rechazado' | 'cancelado';

export interface FalloDeArchivo {
  name: string;
  visible: string;
  motivo: MotivoDeFallo;
  /** El código HTTP de la última respuesta; 0 si no la hubo. */
  status: number;
  /** El `error` que devolvió el agente, si lo dio. */
  detalle: string | null;
}

export interface ResultadoDeSubida {
  /** Los `name` que el agente confirmó (2xx). */
  subidos: string[];
  /** Los que no, con su porqué. Vacío si subieron todos. */
  fallidos: FalloDeArchivo[];
}

/**
 * Lo que un agente con la plantilla espera, por defecto, a que termine una
 * petición: 300 s, el `requestTimeout` de Node. Se avisa un poco antes.
 */
export const LIMITE_HABITUAL_S = 270;

/** Códigos que significan «ahora no»: el mismo archivo puede entrar en otro intento. */
const REINTENTABLES = new Set([0, 408, 425, 429, 500, 502, 503, 504]);

/** Esperas entre intentos: cinco intentos en total, en algo menos de dos minutos. */
const ESPERAS_S = [3, 10, 30, 60];

/** Sin avanzar ni un byte durante esto, la subida se da por atascada y se repite. */
const ATASCO_MS = 60_000;

/** Lo que se espera a la respuesta cuando ya subió todo (el agente lee la cadena). */
const RESPUESTA_MS = 120_000;

/** La ventana sobre la que se mide la velocidad. */
const VENTANA_MS = 8_000;

/** Lo que se puede cambiar desde una prueba. En la app y la web, lo de verdad. */
export interface Entorno {
  crearXhr: () => XMLHttpRequest;
  ahora: () => number;
  dormir: (ms: number, senal?: AbortSignal) => Promise<void>;
  /** Cada cuánto se mira si la subida está atascada. */
  vigilarCadaMs: number;
  atascoMs: number;
  respuestaMs: number;
  esperasS: number[];
}

const dormirDeVerdad = (ms: number, senal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (senal?.aborted) return resolve();
    const t = setTimeout(() => {
      senal?.removeEventListener('abort', fin);
      resolve();
    }, ms);
    const fin = (): void => {
      clearTimeout(t);
      resolve();
    };
    senal?.addEventListener('abort', fin, { once: true });
  });

function entornoDeVerdad(): Entorno {
  return {
    crearXhr: () => new XMLHttpRequest(),
    ahora: () => Date.now(),
    dormir: dormirDeVerdad,
    vigilarCadaMs: 5_000,
    atascoMs: ATASCO_MS,
    respuestaMs: RESPUESTA_MS,
    esperasS: ESPERAS_S,
  };
}

/** Lo que devolvió un intento. */
interface Intento {
  status: number;
  cuerpo: string;
  /** Cuánto duró, de abrir a cerrar. */
  duroMs: number;
}

/**
 * Un intento de subir un archivo. Nunca rechaza: un fallo de red es `status` 0.
 *
 * Mientras suben los bytes, un vigía mira que avancen: el móvil que pierde la
 * señal a mitad no siempre da error, a veces se queda esperando para siempre.
 * Cuando ya subió todo, deja de mirar el avance (ya no hay) y espera la
 * respuesta con su propio plazo.
 */
function intentar(o: {
  url: string;
  cabeceras: Record<string, string>;
  bytes: Uint8Array<ArrayBuffer>;
  alAvanzar: (enviados: number) => void;
  senal?: AbortSignal;
  e: Entorno;
}): Promise<Intento> {
  return new Promise((resolve) => {
    const { e } = o;
    const xhr = e.crearXhr();
    const empezo = e.ahora();
    let ultimo = empezo;
    let subido = false;
    let cerrado = false;
    const vigia = setInterval(() => {
      const quieto = e.ahora() - ultimo;
      if (subido ? quieto > e.respuestaMs : quieto > e.atascoMs) xhr.abort();
    }, e.vigilarCadaMs);
    const parar = (): void => xhr.abort();
    o.senal?.addEventListener('abort', parar, { once: true });
    const fin = (status: number, cuerpo: string): void => {
      if (cerrado) return;
      cerrado = true;
      clearInterval(vigia);
      o.senal?.removeEventListener('abort', parar);
      resolve({ status, cuerpo, duroMs: e.ahora() - empezo });
    };
    try {
      xhr.open('POST', o.url);
      for (const [k, v] of Object.entries(o.cabeceras)) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (ev: ProgressEvent) => {
        ultimo = e.ahora();
        o.alAvanzar(ev.loaded);
      };
      xhr.upload.onload = () => {
        subido = true;
        ultimo = e.ahora();
        o.alAvanzar(o.bytes.byteLength);
      };
      xhr.onload = () => fin(xhr.status, typeof xhr.responseText === 'string' ? xhr.responseText : '');
      xhr.onerror = () => fin(0, '');
      xhr.onabort = () => fin(0, '');
      xhr.ontimeout = () => fin(0, '');
      xhr.send(new Blob([o.bytes]));
    } catch {
      fin(0, '');
    }
  });
}

/** El `error` de una respuesta del agente, si la dio en JSON. */
function errorDe(cuerpo: string): string | null {
  try {
    const j = JSON.parse(cuerpo) as { error?: unknown };
    return typeof j.error === 'string' && j.error ? j.error.slice(0, 300) : null;
  } catch {
    return null;
  }
}

/**
 * Sube los adjuntos de un encargo, uno detrás de otro, hasta que entren.
 *
 * `yaSubidos` (por `name`) se saltan: un reintento solo sube lo que falta.
 * Si uno no entra se sigue con los demás —el agente guarda los que llegan y
 * espera al resto—, y al final se dice cuáles faltan y por qué.
 */
export async function subirAdjuntos(o: {
  botUrl: string;
  taskId: bigint;
  /** Quien pagó: `x-panal-address`. */
  quien: string;
  /** La firma de `Panal brief #<id>`, la misma del texto. */
  firma: string;
  archivos: ArchivoASubir[];
  yaSubidos?: ReadonlySet<string>;
  alProgresar?: (p: ProgresoDeSubida) => void;
  /** Tras cada archivo confirmado: para apuntarlo en el teléfono en el momento. */
  alSubir?: (name: string) => void;
  senal?: AbortSignal;
  entorno?: Partial<Entorno>;
}): Promise<ResultadoDeSubida> {
  const e: Entorno = { ...entornoDeVerdad(), ...o.entorno };
  const url = buildUploadUrl(o.botUrl, o.taskId);
  const pendientes = o.archivos.filter((a) => !o.yaSubidos?.has(a.name));
  const total = pendientes.reduce((s, a) => s + a.bytes.byteLength, 0);
  const subidos: string[] = [];
  const fallidos: FalloDeArchivo[] = [];

  /** Lo que ya cuenta del lote: los archivos terminados, entren o no. */
  let hechos = 0;
  /**
   * Muestras (momento, bytes del lote) para medir la velocidad. Solo de los
   * avances de verdad, y desde el PRIMERO de cada intento, no desde el cero:
   * lo primero que el navegador da por enviado es lo que cabe en el búfer del
   * sistema, que sale de golpe. Medido desde el cero, con 3 KB/s reales Chrome
   * daba 6,4 y el aviso de «lento» no salía.
   */
  const muestras: { t: number; b: number }[] = [];
  const medir = (b: number, apuntar: boolean): number | null => {
    if (apuntar) {
      const t = e.ahora();
      muestras.push({ t, b });
      while (muestras.length > 2 && t - muestras[0]!.t > VENTANA_MS) muestras.shift();
    }
    if (muestras.length < 2) return null;
    const primera = muestras[0]!;
    const ultima = muestras[muestras.length - 1]!;
    const dt = (ultima.t - primera.t) / 1000;
    // Con menos de dos segundos medidos la cifra baila demasiado para enseñarla.
    return dt >= 2 && ultima.b > primera.b ? (ultima.b - primera.b) / dt : null;
  };

  for (let i = 0; i < pendientes.length; i++) {
    const a = pendientes[i]!;
    const visible = a.visible ?? a.name;
    const tam = a.bytes.byteLength;
    const avisar = (enviados: number, reintento: ProgresoDeSubida['reintento'], avance = false): void => {
      const lote = hechos + Math.min(enviados, tam);
      const velocidad = medir(lote, avance);
      o.alProgresar?.({
        nombre: visible,
        archivo: i + 1,
        archivos: pendientes.length,
        enviados: lote,
        total,
        velocidad,
        faltanS: velocidad ? Math.ceil((total - lote) / velocidad) : null,
        lento: velocidad !== null && tam / velocidad > LIMITE_HABITUAL_S,
        reintento,
      });
    };

    let ultimo: Intento = { status: 0, cuerpo: '', duroMs: 0 };
    let cortadoPorLento = false;
    for (let n = 0; n <= e.esperasS.length; n++) {
      if (o.senal?.aborted) break;
      if (n > 0) {
        const espera = e.esperasS[n - 1]!;
        avisar(0, { intento: n + 1, enS: espera });
        await e.dormir(espera * 1000, o.senal);
        if (o.senal?.aborted) break;
      }
      // Cada intento mide desde su primer avance: lo de antes de un corte ya
      // no dice nada de la conexión de ahora.
      muestras.length = 0;
      avisar(0, null);
      ultimo = await intentar({
        url,
        cabeceras: {
          'content-type': 'application/octet-stream',
          'x-panal-address': o.quien,
          'x-panal-signature': o.firma,
          // Percent-encoded: una cabecera HTTP no admite nada fuera de latin-1.
          'x-panal-filename': encodeURIComponent(a.name),
        },
        bytes: a.bytes,
        alAvanzar: (enviados) => avisar(enviados, null, true),
        senal: o.senal,
        e,
      });
      if (ultimo.status >= 200 && ultimo.status < 300) break;
      // Cortado después de casi el plazo del servidor: no fue la red, fue el tiempo.
      if ((ultimo.status === 0 || ultimo.status === 408) && ultimo.duroMs >= LIMITE_HABITUAL_S * 1000) cortadoPorLento = true;
      if (!REINTENTABLES.has(ultimo.status)) break;
    }

    hechos += tam;
    if (ultimo.status >= 200 && ultimo.status < 300) {
      subidos.push(a.name);
      o.alSubir?.(a.name);
      continue;
    }
    const motivo: MotivoDeFallo = o.senal?.aborted
      ? 'cancelado'
      : cortadoPorLento
        ? 'lento'
        : REINTENTABLES.has(ultimo.status)
          ? 'red'
          : 'rechazado';
    fallidos.push({ name: a.name, visible, motivo, status: ultimo.status, detalle: errorDe(ultimo.cuerpo) });
    console.warn(`[panal] no subió "${visible}": ${motivo} (${ultimo.status})`);
    if (o.senal?.aborted) {
      // Los que ni se intentaron también faltan.
      for (const r of pendientes.slice(i + 1)) {
        fallidos.push({ name: r.name, visible: r.visible ?? r.name, motivo: 'cancelado', status: 0, detalle: null });
      }
      break;
    }
  }
  return { subidos, fallidos };
}

/** El peor motivo de una lista, para decirlo en una frase. */
export function motivoPrincipal(fallidos: readonly FalloDeArchivo[]): MotivoDeFallo | null {
  if (fallidos.length === 0) return null;
  for (const m of ['rechazado', 'lento', 'red', 'cancelado'] as const) {
    if (fallidos.some((f) => f.motivo === m)) return m;
  }
  return fallidos[0]!.motivo;
}

/**
 * Lo que de verdad falta, según el propio agente.
 *
 * Al recibir el texto, un agente con la plantilla contesta qué adjuntos le
 * faltan (`faltanAdjuntos`, con su hash). Con eso un reintento no vuelve a
 * subir lo que ya llegó —con internet lento, megas que no hace falta mover—, ni
 * se queda pidiendo un archivo que el agente ya tiene porque la respuesta de
 * la subida se perdió por el camino. Quien no lo dice (el buzón, un agente con
 * una plantilla vieja) los recibe todos: repetir una subida no rompe nada.
 */
export function segunElAgente(
  archivos: readonly ArchivoASubir[],
  respuesta: unknown,
): { archivos: ArchivoASubir[]; yaLosTiene: string[] } {
  const faltan = (respuesta as { faltanAdjuntos?: unknown } | null)?.faltanAdjuntos;
  if (!Array.isArray(faltan)) return { archivos: [...archivos], yaLosTiene: [] };
  // Le faltan al menos tantos como hay aquí: los necesita todos. Sin hashear,
  // que con cinco archivos de 25 MB son segundos en un teléfono.
  if (faltan.length >= archivos.length) return { archivos: [...archivos], yaLosTiene: [] };
  const hashes = new Set(
    faltan.map((f) => {
      const h = (f as { hash?: unknown } | null)?.hash;
      return typeof h === 'string' ? h.toLowerCase() : '';
    }),
  );
  const quedan: ArchivoASubir[] = [];
  const yaLosTiene: string[] = [];
  for (const a of archivos) {
    if (hashes.has(keccak256(a.bytes).toLowerCase())) quedan.push(a);
    else yaLosTiene.push(a.name);
  }
  return { archivos: quedan, yaLosTiene };
}

/** El cuerpo JSON de una respuesta, o `null` si no lo es. No lanza. */
export async function cuerpoDe(res: Response): Promise<unknown> {
  try {
    return await res.clone().json();
  } catch {
    return null;
  }
}

/**
 * Los adjuntos de siempre (`[panal-attach/1]`) que anuncia un encargo: los que
 * hay que subir al agente. Los grandes van aparte (`archivosGrandes`).
 */
export function adjuntosAnunciados(brief: string | null | undefined): AttachedFile[] {
  return brief ? parseAttachmentsManifest(brief) : [];
}

/**
 * Un archivo elegido OTRA VEZ, cuando en este teléfono o navegador no quedó
 * copia: si sus bytes son los de uno de los anunciados, listo para subir con el
 * nombre anunciado. Si no, `null`.
 *
 * Se compara el hash, como hace el agente al recibirlo: el nombre lo puede
 * cambiar cualquiera y no prueba nada. Solo sirve en un encargo en claro; en
 * uno cifrado lo anunciado es el archivo ya cifrado, y cifrar otra vez da
 * otros bytes.
 */
export function cuadraConElEncargo(
  anunciados: readonly AttachedFile[],
  bytes: Uint8Array<ArrayBuffer>,
  nombreElegido: string,
): ArchivoASubir | null {
  const hash = keccak256(bytes).toLowerCase();
  const iguales = anunciados.filter((a) => a.hash.toLowerCase() === hash);
  if (iguales.length === 0) return null;
  const elegido = iguales.find((a) => a.name === nombreElegido) ?? iguales[0]!;
  return { name: elegido.name, visible: elegido.name, bytes };
}

/** Segundos a minutos enteros para enseñar, como mínimo 1. */
export function minutosDe(segundos: number): number {
  return Math.max(1, Math.round(segundos / 60));
}

/**
 * El porqué de un fallo, como clave de la web (`subida.*`) y sus variables.
 * La app tiene el suyo con sus textos (`textoDelFalloDeSubida`).
 */
export function claveDelFalloDeSubida(fallidos: readonly FalloDeArchivo[]): {
  clave: 'subida.failedRejected' | 'subida.failedSlow' | 'subida.failedNetwork';
  vars?: { reason: string };
} {
  const m = motivoPrincipal(fallidos);
  if (m === 'rechazado') {
    const f = fallidos.find((x) => x.motivo === 'rechazado')!;
    return { clave: 'subida.failedRejected', vars: { reason: f.detalle ?? `HTTP ${f.status}` } };
  }
  return { clave: m === 'lento' ? 'subida.failedSlow' : 'subida.failedNetwork' };
}

/** «08:08» si es hoy; «17 dic, 08:08» si no, en el idioma que se pida. */
export function horaLocal(ms: number, idioma: string, ahora = Date.now()): string {
  const d = new Date(ms);
  const hora = d.toLocaleTimeString(idioma, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date(ahora).toDateString()) return hora;
  return `${d.toLocaleDateString(idioma, { day: 'numeric', month: 'short' })}, ${hora}`;
}
