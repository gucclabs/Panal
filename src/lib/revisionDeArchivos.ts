/**
 * Panal — el aviso antes de guardar un archivo que te ha mandado otro.
 *
 * Cada archivo que se descarga —una entrega, un adjunto, uno del chat o del
 * tablón— pasa por `revisarArchivo` (en el SDK) justo antes de guardarse, ya
 * comprobado contra su hash y, si iba cifrado, ya abierto. Si sale limpio, se
 * guarda sin más. Si no, se para y se pregunta: la pantalla enseña qué se vio y
 * hace falta confirmar a propósito para seguir.
 *
 * Es un almacén y no un componente para que lo pueda usar cualquier sitio que
 * guarda —que en la web son funciones sueltas, no componentes— y para que el
 * aviso se pinte una sola vez, en la raíz: `DialogoRevision` en la web y
 * `HojaRevision` en la app. Compartido con la app por el alias `@`.
 *
 * MALWARE CONOCIDO. A la vez que la revisión, se pregunta al buzón de Panal si
 * su antivirus ya rechazó este mismo archivo (`/buzon/malware/<prefijo>`, ver
 * bot/src/malware-conocido.ts): la entrega de un agente con servidor propio,
 * por ejemplo, se baja de su servidor y no pasa por el buzón, pero su copia sí
 * pasó. Se manda solo el principio del SHA-256 (cuatro cifras hex, uno de cada
 * 65 536 archivos lo comparte) y se busca el hash entero aquí: el buzón no
 * sabe qué archivo era. Solo los de hasta 25 MB, que son los que el buzón
 * acepta y por tanto los únicos que puede haber visto. Si no contesta en tres
 * segundos, se sigue sin esa parte: es un aviso de más, no una condición.
 */

import { MAX_FILE_BYTES, revisarArchivo, revisarArchivoGrande, type LectorDeBytes, type RevisionDeArchivo } from '@panal/sdk';

export interface ArchivoEnRevision {
  nombre: string;
  revision: RevisionDeArchivo;
}

let actual: (ArchivoEnRevision & { responder: (seguir: boolean) => void }) | null = null;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

export function suscribirseARevision(f: () => void): () => void {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

/** El archivo que espera respuesta, o null. Es la foto que leen los componentes. */
export function archivoEnRevision(): ArchivoEnRevision | null {
  return actual;
}

/** Lo que contesta quien lo va a abrir: seguir, o no guardarlo. */
export function responderRevision(seguir: boolean): void {
  const pendiente = actual;
  actual = null;
  avisar();
  pendiente?.responder(seguir);
}

/**
 * Revisa unos bytes y dice si se pueden guardar: enseguida si salen limpios, o
 * cuando la persona conteste si no. Si ya había otro esperando, ese se da por
 * no guardado: dos avisos a la vez se confunden.
 */
export async function revisarAntesDeGuardar(nombre: string, bytes: Uint8Array, mime?: string): Promise<boolean> {
  const [revision, malware] = await Promise.all([revisarArchivo(nombre, bytes, mime), malwareConocido(bytes)]);
  return preguntarSiHaceFalta(nombre, conMalware(revision, malware));
}

/**
 * Lo mismo para un archivo grande (hasta 300 MB), sin tenerlo entero en
 * memoria: se lee a pedazos de donde esté (un Blob, un archivo del disco).
 */
export async function revisarGrandeAntesDeGuardar(nombre: string, lector: LectorDeBytes, mime?: string): Promise<boolean> {
  const malware = lector.size > 0 && lector.size <= MAX_FILE_BYTES ? lector.leer(0, lector.size).then(malwareConocido) : Promise.resolve(null);
  const [revision, firma] = await Promise.all([revisarArchivoGrande(nombre, lector, mime), malware.catch(() => null)]);
  return preguntarSiHaceFalta(nombre, conMalware(revision, firma));
}

/** A dónde se pregunta y cuánto se espera. Las pruebas lo cambian; `base: null` no pregunta. */
interface ConsultaDeMalware {
  base: string | null;
  plazoMs: number;
  fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>;
}
const CONSULTA_POR_DEFECTO: ConsultaDeMalware = {
  base: 'https://api.panal.lat/buzon',
  plazoMs: 3_000,
  fetch: (url, init) => globalThis.fetch(url, { ...init, credentials: 'omit' }),
};
let consulta: ConsultaDeMalware = CONSULTA_POR_DEFECTO;

export function configurarMalwareConocido(cambios: Partial<ConsultaDeMalware> | null): void {
  consulta = cambios ? { ...CONSULTA_POR_DEFECTO, ...cambios } : CONSULTA_POR_DEFECTO;
}

const HASH = /^0x[0-9a-f]{64}$/;

/**
 * La firma con la que el antivirus del buzón rechazó estos bytes, o null si no
 * los rechazó, si son más de 25 MB o si no se pudo preguntar. Nunca lanza.
 */
export async function malwareConocido(bytes: Uint8Array): Promise<string | null> {
  const { base, plazoMs, fetch } = consulta;
  if (!base || bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) return null;
  const corte = new AbortController();
  let reloj: ReturnType<typeof setTimeout> | undefined;
  // El plazo no depende de que `fetch` respete el aborto: pasado, se sigue sin
  // la respuesta aunque la petición se quede colgada.
  const plazo = new Promise<null>((ok) => {
    reloj = setTimeout(() => {
      corte.abort();
      ok(null);
    }, plazoMs);
  });
  try {
    return await Promise.race([preguntar(base, bytes, fetch, corte.signal), plazo]);
  } finally {
    clearTimeout(reloj);
  }
}

async function preguntar(base: string, bytes: Uint8Array, fetch: ConsultaDeMalware['fetch'], signal: AbortSignal): Promise<string | null> {
  try {
    const hash = `0x${hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)))}`;
    const r = await fetch(`${base}/malware/${hash.slice(2, 6)}`, { signal });
    if (!r.ok) return null;
    // Lo que contesta el buzón se trata como de fuera: tope de tamaño, forma
    // comprobada, y la firma recortada y sin saltos antes de llegar a la pantalla.
    const texto = await r.text();
    if (texto.length > 2_000_000) return null;
    const cuerpo = JSON.parse(texto) as { malware?: unknown };
    if (!Array.isArray(cuerpo.malware)) return null;
    for (const m of cuerpo.malware as { hash?: unknown; firma?: unknown }[]) {
      if (typeof m?.hash === 'string' && HASH.test(m.hash) && m.hash === hash && typeof m.firma === 'string') {
        return limpiarFirma(m.firma);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function hex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

/** «Win.Trojan.Agent-123»: solo lo que lleva un nombre de firma, y corto. */
function limpiarFirma(firma: string): string {
  const limpia = firma.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 120);
  return limpia || 'malware';
}

/** La revisión con el aviso del antivirus delante, si lo hay. */
function conMalware(revision: RevisionDeArchivo, firma: string | null): RevisionDeArchivo {
  if (!firma) return revision;
  return { veredicto: 'sospechoso', motivos: [{ codigo: 'malwareConocido', detalle: firma }, ...revision.motivos] };
}

/** Si lo que espera respuesta lo reconoció el antivirus: el aviso va en rojo. */
export function esMalwareConocido(revision: RevisionDeArchivo): boolean {
  return revision.motivos.some((m) => m.codigo === 'malwareConocido');
}

function preguntarSiHaceFalta(nombre: string, revision: RevisionDeArchivo): Promise<boolean> | true {
  if (revision.veredicto === 'limpio') return true;
  if (actual) responderRevision(false);
  return new Promise<boolean>((resolve) => {
    actual = { nombre, revision, responder: resolve };
    avisar();
  });
}
