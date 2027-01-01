/**
 * Panal — el almacén del buzón.
 *
 * Guarda dos textos por encargo: el que escribió el cliente y el que entregó
 * quien lo hizo. Nada más. Ni claves, ni saldos, ni permisos.
 *
 * ES UN RELEVO, NO UN ARCHIVO. El brief ya vive en el navegador del cliente
 * (`taskBriefs`) y la entrega también en cuanto la descarga (`expedientes.ts`).
 * Esto solo cubre el trecho entre que uno escribe y el otro lee, y por eso
 * puede caducar: `RETENCION_DIAS` borra lo viejo y nadie pierde su copia.
 *
 * Y no puede mentir sobre lo que guarda. El texto de la entrega está atado a
 * la cadena por `keccak256`, y quien la descarga lo recomprueba: si un byte
 * cambiara aquí, el cliente lo vería en rojo. Ver `buzon.ts`.
 *
 * Un archivo JSON por encargo, escritura atómica (tmp + rename) igual que
 * `store.ts`. No hay índice ni base de datos: la clave es la dirección del
 * agente y el número de la tarea, que es exactamente como se pregunta por
 * ellos, y así un encargo corrupto no se lleva por delante a los demás.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { keccak256 } from 'viem';
import { join, resolve } from 'node:path';
import { claveDeVigia } from './vigia.js';

/** Un archivo que pasó por el buzón, apuntado en el índice del encargo. */
export interface ArchivoGuardado {
  /** El nombre con el que se enseña y con el que se pide. */
  name: string;
  /** `keccak256` de los bytes, en minúsculas. Es también su nombre en disco. */
  hash: string;
  size: number;
  mime?: string;
  /** Quién lo dejó: el cliente lo adjunta al encargo, el trabajador lo entrega. */
  de: 'cliente' | 'trabajador';
  ts: number;
}

/** Lo que el buzón guarda de un encargo. Todo es opcional. */
export interface Encargo {
  /** El encargo TAL Y COMO lo firmó el cliente. Su keccak es el `taskHash`. */
  brief?: string;
  /** Cuándo llegó (epoch ms). */
  briefTs?: number;
  /** La entrega, tal y como se ancló —o se anclará— en la cadena. */
  entrega?: string;
  entregaTs?: number;
  /**
   * El anuncio público, si este encargo se publicó en el tablón.
   *
   * Es lo único de aquí dentro que se sirve SIN firma, así que va con la de su
   * cliente al lado: quien lea el tablón puede comprobar que el texto es el
   * que él escribió y no uno que el buzón haya cambiado.
   */
  oferta?: { publico: string; firma: string; cliente: string; ts: number };
  /**
   * Los archivos que han pasado por aquí, en un índice.
   *
   * Los bytes NO están en este JSON: viven al lado, en `<tarea>.files/<hash>`.
   * Se guardan por su hash y no por su nombre, y eso resuelve dos cosas a la
   * vez: un nombre no puede escaparse a otra carpeta —un hash son 64 hex— y
   * el mismo archivo mandado dos veces ocupa una.
   */
  archivos?: ArchivoGuardado[];
  /**
   * Los accesos a lo cifrado de este encargo (`sdk/src/cifrado.ts`, `Acceso`):
   * la clave de un sobre envuelta para quien no estaba entre sus
   * destinatarios —quien coge un encargo del tablón, quien decide una
   * disputa—. El buzón los guarda y los sirve; no puede usarlos, y uno falso
   * no abre nada: el contenido no pasa la comprobación con otra clave.
   */
  accesos?: AccesoGuardado[];
  /**
   * La conversación del encargo, entre su cliente y quien lo hace. Solo existe
   * con el dinero ya bloqueado: es lo contrario de un chat abierto a cualquiera
   * antes de pagar. Si las dos partes publicaron su clave, cada texto es un
   * sobre que el buzón no puede abrir.
   */
  mensajes?: MensajeGuardado[];
  /** Los archivos de esa conversación. Aparte de los del encargo: no gastan su cupo. */
  archivosDelChat?: ArchivoGuardado[];
  /**
   * Las pruebas de una disputa: el motivo, lo que aporta cada parte y su
   * respuesta (`sdk/src/pruebas.ts`). Cada pieza va firmada por su autor sobre
   * su contenido; si va cifrada, el buzón guarda el sobre.
   */
  pruebas?: PiezaGuardada[];
  /** Los archivos de esas pruebas, aparte de los del encargo y los del chat. */
  archivosDePruebas?: ArchivoGuardado[];
  /**
   * Los archivos GRANDES (más de 25 MB) del encargo, de la entrega y de la
   * conversación (estos últimos, solo los que mandó el APK 2.45.0). Sus
   * bytes no están aquí sino en R2 (ver `r2.ts` y `grandes.ts`); esto dice
   * cuáles son y dónde.
   */
  grandes?: ArchivoGrandeGuardado[];
}

/** Para qué es un archivo grande. En la conversación ya no se aceptan nuevos. */
export type ParaDeGrande = 'adjunto' | 'entrega' | 'conversacion';

/** Un archivo grande: los bytes en R2, aquí qué es y dónde está. */
export interface ArchivoGrandeGuardado {
  /** El hash por trozos de los bytes (`grandes.ts`), en minúsculas y con `0x`. */
  hash: string;
  size: number;
  /** Un adjunto del encargo, un archivo de la entrega o uno de la conversación. */
  para: ParaDeGrande;
  de: 'cliente' | 'trabajador';
  /** Su clave en R2. La escribe el buzón; quien sube no elige nada de ella. */
  clave: string;
  ts: number;
}

/**
 * Una subida grande en curso: del «quiero subir esto» hasta que el buzón ha
 * comprobado lo que llegó a R2. Vive aparte, en `_subidas/<id>.json`.
 */
export interface SubidaGrande {
  id: string;
  agente: string;
  taskId: string;
  para: ParaDeGrande;
  de: 'cliente' | 'trabajador';
  /** Quién la empezó: la misma cuenta tiene que terminarla. */
  cuenta: string;
  size: number;
  clave: string;
  /** El UploadId de R2. */
  subida: string;
  ts: number;
  estado: 'subiendo' | 'comprobando' | 'lista' | 'mal';
  hash?: string;
  error?: string;
}

export interface PiezaGuardada {
  /** Una de las dos partes o, desde la v2, un juez de la multisig. */
  de: 'cliente' | 'trabajador' | 'juez';
  /** La dirección que firmó, con su checksum. */
  autor: string;
  /** El texto, o el sobre cifrado. */
  texto: string;
  /** Archivos ya subidos a `archivosDePruebas`, por su hash y su tamaño. */
  archivos: { hash: string; size: number }[];
  /** keccak256 del contenido (`contenidoDePieza`): lo que firmó, y con lo que se ven las repetidas. */
  contenido: string;
  /** La fecha que firmó el autor, ISO 8601 en UTC. */
  fecha: string;
  firma: string;
  /** Cuándo llegó aquí. */
  recibida: number;
}

/** Piezas por parte en una disputa (`sdk/src/pruebas.ts`, MAX_PIEZAS_POR_PARTE). */
export const MAX_PIEZAS_POR_PARTE = 20;
/** Y por juez: cada uno las suyas (`MAX_PIEZAS_POR_JUEZ`). */
export const MAX_PIEZAS_POR_JUEZ = 20;
/** Archivos de las pruebas de una disputa, y lo que pueden ocupar entre todos. */
export const MAX_ARCHIVOS_DE_PRUEBAS = 40;
export const MAX_BYTES_DE_PRUEBAS = 100 * 1024 * 1024;

export interface MensajeGuardado {
  de: 'cliente' | 'trabajador';
  /** El texto, o el sobre cifrado (`sdk/src/cifrado.ts`). */
  texto: string;
  ts: number;
  /** Archivos ya subidos a `archivosDelChat` (o a R2, los `grande`), por su hash. */
  archivos?: { name: string; size: number; hash: string; mime?: string; grande?: true }[];
}

/**
 * Mensajes de CADA PARTE en un encargo: de sobra para trabajar, y un tope para
 * que no sea un disco. Por parte y no entre las dos: con un tope común, una
 * podía gastarlo entero y la otra ya no podía escribir en un encargo suyo.
 */
export const MAX_MENSAJES_POR_PARTE = 500;
/** Archivos de cada parte en la conversación de un encargo, y lo que pueden ocupar los suyos. */
export const MAX_ARCHIVOS_DEL_CHAT = 30;
export const MAX_BYTES_DEL_CHAT = 100 * 1024 * 1024;

export interface AccesoGuardado {
  /** keccak256 de lo que abre, en minúsculas. */
  o: string;
  /** Quién lo recibe, en minúsculas. */
  a: string;
  /**
   * Quién lo dio, en minúsculas. Lo pone el buzón con la firma de quien lo deja:
   * una parte solo puede cambiar los SUYOS. Falta en los de antes del 24-dic.
   */
  de?: string;
  /** Su clave efímera X25519; o, si quien lo recibe tiene clave poscuántica, `x`. Uno de los dos. */
  e?: string;
  x?: string;
  n: string;
  k: string;
}

/** Cuántos accesos se guardan por encargo: de sobra para un agente y tres árbitros. */
export const MAX_ACCESOS_POR_CUENTA = 200;

/**
 * Cuánto se guarda. Treinta días.
 *
 * El plazo más largo que ofrece la web es una semana y el auto-release son 72
 * horas, así que un mes cubre de sobra la vida de un encargo y su disputa. Lo
 * que se borra pasado ese tiempo no desaparece del mundo: sigue en las dos
 * copias de las partes, y su hash sigue en la cadena para siempre.
 */
export const RETENCION_DIAS = 30;

/**
 * Lo que cabe por archivo, por encargo y cuántos.
 *
 * El de 25 MB es el mismo que ya usan la web, la plantilla y el SDK; cambiarlo
 * aquí solo serviría para rechazar por un motivo distinto del que el cliente
 * ve anunciado. Los otros dos son del buzón: es disco nuestro y de otros, así
 * que hay un techo por encargo aunque cada archivo quepa. Cada parte tiene el
 * suyo: los adjuntos de quien paga y la entrega de quien trabaja no compiten.
 */
export const MAX_ARCHIVO_BYTES = 25 * 1024 * 1024;
export const MAX_ARCHIVOS_POR_ENCARGO = 10;
export const MAX_BYTES_POR_ENCARGO = 60 * 1024 * 1024;

/** `0x` + 40 hex. Se valida ANTES de tocar el disco: es parte de una ruta. */
const DIRECCION = /^0x[0-9a-fA-F]{40}$/;
/** Solo dígitos, y con tope: un taskId de 400 cifras no es un taskId. */
const TAREA = /^\d{1,20}$/;
/** `0x` + 64 hex, como en los manifiestos y como en la cadena. */
const HASH = /^0x[0-9a-f]{64}$/;

/**
 * El hash, sin el `0x`, que es como se llama su archivo.
 *
 * El prefijo se quita solo para el disco: en el índice y en los manifiestos el
 * hash lleva `0x` porque es lo que viaja anclado en la cadena, y guardar dos
 * formatos del mismo número acaba comparándolos.
 */
function nombreEnDisco(hash: string): string {
  return hash.slice(2);
}

/**
 * La clave pública de cifrado de una cuenta, con la firma que la ata a ella.
 * El buzón la guarda y la sirve, pero no puede cambiarla: quien la usa
 * comprueba la firma (`sdk/src/cifrado.ts`, `comprobarClavePublicada`).
 */
export interface ClaveGuardada {
  clave: string;
  firma: string;
  /** La clave poscuántica (X-Wing) y la firma que la ata a la cuenta y a `clave`. Solo si la publicó. */
  poscuantica?: string;
  firma2?: string;
  /** La fecha que firmó (segundos Unix): no se acepta una publicación más vieja. */
  fecha?: number;
  ts: number;
}

/**
 * Las claves viven aparte y no caducan con los encargos: una persona publica
 * la suya una vez, y si se borrara a los 30 días sus clientes volverían a
 * escribirle en claro sin que nadie se enterara.
 */
const CARPETA_CLAVES = '_claves';

/**
 * Los archivos que un agente le deja a otro con una pregunta x402 (y los que
 * le devuelve). No son de ningún encargo: van por destinatario y por hash.
 */
const CARPETA_CONSULTAS = '_consultas';

/**
 * Los tratos (ver `tratos.ts`) viven dentro del buzón pero se limpian con sus
 * propias reglas: esta limpieza los tomaría por la carpeta de un agente.
 */
export const CARPETA_TRATOS = '_tratos';

/** Las subidas grandes en curso (ver `SubidaGrande`). */
const CARPETA_SUBIDAS = '_subidas';

/** Un id de subida: 32 hex, nuestros. Es parte de una ruta. */
const ID_DE_SUBIDA = /^[0-9a-f]{32}$/;

/**
 * Lo que dura una subida sin terminar. Seis horas dan para 300 MB por una
 * conexión mala; las URLs firmadas caducan antes (`grandes.ts`).
 */
export const VIDA_DE_SUBIDA_MS = 6 * 3_600_000;

/**
 * Lo que dura un archivo de consulta. Una pregunta x402 se contesta en
 * segundos o minutos: una semana da para reintentos y para que quien recibe
 * una respuesta con archivos los baje, y no convierte el buzón en un disco.
 */
export const RETENCION_CONSULTAS_DIAS = 7;

/** Lo que el buzón apunta de un archivo de consulta. */
export interface ArchivoDeConsulta {
  /** Quién lo dejó: la otra cuenta que puede leerlo, además del destinatario. */
  de: string;
  name: string;
  size: number;
  mime?: string;
  ts: number;
}

export class BuzonStore {
  private readonly dir: string;
  private readonly retencionMs: number;

  private readonly retencionConsultasMs: number;

  constructor(dir: string, retencionDias: number = RETENCION_DIAS, retencionConsultasDias: number = RETENCION_CONSULTAS_DIAS) {
    this.dir = resolve(dir);
    this.retencionMs = retencionDias * 86_400_000;
    this.retencionConsultasMs = retencionConsultasDias * 86_400_000;
    mkdirSync(this.dir, { recursive: true });
  }

  /** La clave con la que se hacen los testigos de las conversaciones (ver vigia.ts). */
  claveDeVigia(): Buffer {
    return claveDeVigia(this.dir);
  }

  /** La carpeta de los archivos de consulta de `para`, o `null` si no es una dirección. */
  private carpetaConsultas(para: string): string | null {
    return DIRECCION.test(para) ? join(this.dir, CARPETA_CONSULTAS, para.toLowerCase()) : null;
  }

  /**
   * Guarda un archivo que `de` deja para `para`. El hash se calcula AQUÍ sobre
   * los bytes recibidos: es su nombre en disco y lo que se sirve luego.
   */
  guardarArchivoDeConsulta(
    para: string,
    de: string,
    nombre: string,
    bytes: Uint8Array,
    mime?: string,
  ): { hash: string } | { error: 'clave' | 'grande' } {
    const carpeta = this.carpetaConsultas(para);
    if (!carpeta || !nombre || !DIRECCION.test(de)) return { error: 'clave' };
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ARCHIVO_BYTES) return { error: 'grande' };
    const hash = keccak256(bytes).toLowerCase();
    mkdirSync(carpeta, { recursive: true });
    const base = join(carpeta, nombreEnDisco(hash));
    writeFileSync(`${base}.bin.tmp`, bytes);
    renameSync(`${base}.bin.tmp`, `${base}.bin`);
    const meta: ArchivoDeConsulta = { de: de.toLowerCase(), name: nombre, size: bytes.byteLength, ...(mime ? { mime } : {}), ts: Date.now() };
    writeFileSync(`${base}.json.tmp`, JSON.stringify(meta));
    renameSync(`${base}.json.tmp`, `${base}.json`);
    return { hash };
  }

  /** Un archivo de consulta por su hash, o `null`. De la URL solo sale el hash, validado. */
  leerArchivoDeConsulta(para: string, hash: string): { meta: ArchivoDeConsulta; ruta: string } | null {
    const carpeta = this.carpetaConsultas(para);
    const h = hash.toLowerCase();
    if (!carpeta || !HASH.test(h)) return null;
    const base = join(carpeta, nombreEnDisco(h));
    try {
      return { meta: JSON.parse(readFileSync(`${base}.json`, 'utf8')) as ArchivoDeConsulta, ruta: `${base}.bin` };
    } catch {
      return null;
    }
  }

  /**
   * La ruta del encargo, o `null` si lo que piden no tiene forma de encargo.
   *
   * Todo lo que llega aquí viene de una URL. La dirección y el número se
   * comprueban contra su forma y no se limpian «lo mejor posible»: un
   * `../../etc` no es una dirección con algo raro, es otra cosa, y lo que hay
   * que hacer con otra cosa es no tocarla.
   */
  private ruta(agente: string, taskId: bigint | string): string | null {
    const dir = agente.toLowerCase();
    const tarea = taskId.toString();
    if (!DIRECCION.test(dir) || !TAREA.test(tarea)) return null;
    return join(this.dir, dir, `${tarea}.json`);
  }

  leerClave(cuenta: string): ClaveGuardada | null {
    const dir = cuenta.toLowerCase();
    if (!DIRECCION.test(dir)) return null;
    try {
      return JSON.parse(readFileSync(join(this.dir, CARPETA_CLAVES, `${dir}.json`), 'utf8')) as ClaveGuardada;
    } catch {
      return null;
    }
  }

  /** Guarda —o sustituye— la clave de una cuenta. Las firmas ya vienen comprobadas. */
  guardarClave(cuenta: string, clave: string, firma: string, pq?: { poscuantica: string; firma2: string; fecha: number }): boolean {
    const dir = cuenta.toLowerCase();
    if (!DIRECCION.test(dir)) return false;
    const carpeta = join(this.dir, CARPETA_CLAVES);
    mkdirSync(carpeta, { recursive: true });
    const file = join(carpeta, `${dir}.json`);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ clave, firma, ...(pq ?? {}), ts: Date.now() } satisfies ClaveGuardada), 'utf8');
    renameSync(tmp, file);
    return true;
  }

  leer(agente: string, taskId: bigint): Encargo | null {
    const file = this.ruta(agente, taskId);
    if (!file) return null;
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Encargo;
    } catch {
      // No existe, o quedó a medias. Las dos cosas se responden igual: aquí no
      // hay nada. Inventar un objeto vacío haría creer que sí lo hay.
      return null;
    }
  }

  /** Guarda el brief. Devuelve false si la clave no tiene forma de encargo. */
  guardarBrief(agente: string, taskId: bigint, brief: string): boolean {
    return this.escribir(agente, taskId, (previo) => ({
      ...previo,
      brief,
      briefTs: Date.now(),
    }));
  }

  /** Guarda la entrega. Quién puede hacerlo y cuándo lo decide `buzon.ts`. */
  guardarEntrega(agente: string, taskId: bigint, entrega: string): boolean {
    return this.escribir(agente, taskId, (previo) => ({
      ...previo,
      entrega,
      entregaTs: Date.now(),
    }));
  }

  private escribir(
    agente: string,
    taskId: bigint,
    cambio: (previo: Encargo) => Encargo,
  ): boolean {
    const file = this.ruta(agente, taskId);
    if (!file) return false;
    const previo = this.leer(agente, taskId) ?? {};
    const nuevo = cambio(previo);
    mkdirSync(join(this.dir, agente.toLowerCase()), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(nuevo), 'utf8');
    renameSync(tmp, file);
    return true;
  }

  /**
   * Añade los accesos que da `de`. El mismo objeto para la misma cuenta se
   * sustituye si lo dio él: dar acceso dos veces no deja dos. Devuelve cuántos
   * hay, o null si a `de` no le caben más.
   *
   * Cada uno con los suyos: en una disputa, una parte podía pisar el acceso que
   * la otra le había dado a un juez, o llenar el sitio de las dos.
   */
  guardarAccesos(agente: string, taskId: bigint, de: string, nuevos: AccesoGuardado[]): number | null {
    const quien = de.toLowerCase();
    let total: number | null = null;
    const ok = this.escribir(agente, taskId, (p) => {
      const clave = (x: AccesoGuardado) => `${x.o}|${x.a}|${x.de ?? ''}`;
      const porClave = new Map((p.accesos ?? []).map((x) => [clave(x), x]));
      for (const x of nuevos) {
        const suyo = { ...x, de: quien };
        porClave.set(clave(suyo), suyo);
      }
      if ([...porClave.values()].filter((x) => x.de === quien).length > MAX_ACCESOS_POR_CUENTA) return p;
      total = porClave.size;
      return { ...p, accesos: [...porClave.values()] };
    });
    return ok ? total : null;
  }

  /* ── el tablón ────────────────────────────────────────────────────────── */

  /** Publica —o corrige— el anuncio de un encargo sin dueño. */
  guardarOferta(
    agente: string,
    taskId: bigint,
    oferta: { publico: string; firma: string; cliente: string },
  ): boolean {
    return this.escribir(agente, taskId, (p) => ({
      ...p,
      oferta: { ...oferta, ts: Date.now() },
    }));
  }

  /**
   * Todas las ofertas publicadas, de la más nueva a la más vieja.
   *
   * Se lee el directorio entero porque no hay índice, y no lo hay a propósito:
   * un índice aparte es una segunda verdad que se desincroniza. Con el tablón
   * que puede caber en un buzón con retención de 30 días esto son unos cientos
   * de archivos pequeños; el día que sean muchos más, se pagina.
   *
   * NO mira la cadena: aquí no se sabe si una tarea sigue abierta o ya la cogió
   * alguien. Eso lo comprueba quien lo pinta, que es lo correcto — el estado de
   * una tarea lo dice el escrow y nadie más.
   */
  ofertas(agente: string, tope = 200): { taskId: string; oferta: NonNullable<Encargo['oferta']> }[] {
    const dir = agente.toLowerCase();
    if (!DIRECCION.test(dir)) return [];
    const carpeta = join(this.dir, dir);
    let nombres: string[];
    try {
      nombres = readdirSync(carpeta);
    } catch {
      return [];
    }
    const out: { taskId: string; oferta: NonNullable<Encargo['oferta']> }[] = [];
    for (const nombre of nombres) {
      if (!nombre.endsWith('.json')) continue;
      const taskId = nombre.slice(0, -5);
      if (!TAREA.test(taskId)) continue;
      const oferta = this.leer(agente, BigInt(taskId))?.oferta;
      if (oferta) out.push({ taskId, oferta });
    }
    return out.sort((a, b) => b.oferta.ts - a.oferta.ts).slice(0, tope);
  }

  /* ── los archivos ─────────────────────────────────────────────────────── */

  /** La carpeta de los bytes de un encargo, o `null` si la clave no vale. */
  private carpetaArchivos(agente: string, taskId: bigint): string | null {
    const file = this.ruta(agente, taskId);
    return file ? file.replace(/\.json$/, '.files') : null;
  }

  /**
   * Guarda un archivo y lo apunta en el índice del encargo.
   *
   * Devuelve el hash, o el motivo por el que no cabe. El hash se calcula AQUÍ,
   * sobre los bytes recibidos, y no se acepta el que venga escrito en ninguna
   * cabecera: lo que se sirve luego tiene que ser lo que se guardó.
   */
  guardarArchivo(
    agente: string,
    taskId: bigint,
    nombre: string,
    bytes: Uint8Array,
    de: 'cliente' | 'trabajador',
    mime?: string,
  ): { hash: string } | { error: 'clave' | 'grande' | 'demasiados' | 'lleno' } {
    const carpeta = this.carpetaArchivos(agente, taskId);
    if (!carpeta || !nombre) return { error: 'clave' };
    if (bytes.byteLength > MAX_ARCHIVO_BYTES) return { error: 'grande' };

    // Solo los de esta parte: lo que adjunta quien paga no le quita sitio a la
    // entrega, ni al revés. Con el cupo común, quien pagaba podía llenarlo y
    // dejar a quien trabaja sin poder entregar sus archivos.
    const archivos = (this.leer(agente, taskId)?.archivos ?? []).filter((a) => a.de === de);
    // Con `0x` delante, como en los manifiestos y como en la cadena: este hash
    // se compara con el que viaja dentro de la entrega, y dos formatos del
    // mismo número serían dos números.
    const hash = keccak256(bytes).toLowerCase();

    // El mismo archivo otra vez no ocupa otra vez: se sobrescribe su entrada y
    // los bytes ya están. Así un reintento a medias no llena el cupo.
    const yaEsta = archivos.find((a) => a.hash === hash && a.name === nombre);
    if (!yaEsta) {
      if (archivos.length >= MAX_ARCHIVOS_POR_ENCARGO) return { error: 'demasiados' };
      const ocupado = archivos.reduce((n, a) => n + a.size, 0);
      if (ocupado + bytes.byteLength > MAX_BYTES_POR_ENCARGO) return { error: 'lleno' };
    }

    mkdirSync(carpeta, { recursive: true });
    const destino = join(carpeta, `${nombreEnDisco(hash)}.bin`);
    const tmp = `${destino}.tmp`;
    writeFileSync(tmp, bytes);
    renameSync(tmp, destino);

    const entrada: ArchivoGuardado = {
      name: nombre,
      hash,
      size: bytes.byteLength,
      ...(mime ? { mime } : {}),
      de,
      ts: Date.now(),
    };
    this.escribir(agente, taskId, (p) => ({
      ...p,
      archivos: [...(p.archivos ?? []).filter((a) => !(a.hash === hash && a.name === nombre && a.de === de)), entrada],
    }));
    return { hash };
  }

  /**
   * Un archivo por su nombre y dónde está en el disco, o `null` si no lo hay.
   * Con `de`, solo los de esa parte: en el tablón el cliente y el agente pueden
   * subir dos archivos que se llamen igual, y cada uno busca los del otro.
   *
   * Da la ruta y no los bytes: se sirven leyendo del disco a trozos.
   */
  leerArchivo(
    agente: string,
    taskId: bigint,
    nombre: string,
    de?: 'cliente' | 'trabajador',
  ): { archivo: ArchivoGuardado; ruta: string } | null {
    // Se busca por el ÍNDICE y nunca por lo que llegue en la URL: el nombre lo
    // escribe quien sube, y de él no sale ninguna ruta.
    return this.enElDisco(agente, taskId, (this.leer(agente, taskId)?.archivos ?? []).find((a) => a.name === nombre && (!de || a.de === de)));
  }

  /** Dónde están los bytes de un archivo del índice. La ruta sale del hash: 64 hex escritos por nosotros. */
  private enElDisco(agente: string, taskId: bigint, archivo: ArchivoGuardado | undefined): { archivo: ArchivoGuardado; ruta: string } | null {
    const carpeta = this.carpetaArchivos(agente, taskId);
    if (!carpeta || !archivo || !HASH.test(archivo.hash)) return null;
    return { archivo, ruta: join(carpeta, `${nombreEnDisco(archivo.hash)}.bin`) };
  }

  /** Añade un mensaje a la conversación. `lleno` si quien escribe ya gastó los suyos. */
  guardarMensaje(agente: string, taskId: bigint, mensaje: MensajeGuardado): 'ok' | 'lleno' | 'clave' {
    let lleno = false;
    const ok = this.escribir(agente, taskId, (p) => {
      const mensajes = p.mensajes ?? [];
      if (mensajes.filter((m) => m.de === mensaje.de).length >= MAX_MENSAJES_POR_PARTE) {
        lleno = true;
        return p;
      }
      return { ...p, mensajes: [...mensajes, mensaje] };
    });
    if (!ok) return 'clave';
    return lleno ? 'lleno' : 'ok';
  }

  /** La conversación de un encargo, en orden. */
  leerMensajes(agente: string, taskId: bigint): MensajeGuardado[] {
    return this.leer(agente, taskId)?.mensajes ?? [];
  }

  /** Un archivo de la conversación. Por su hash, como los demás; aparte en el índice. */
  guardarArchivoDelChat(
    agente: string,
    taskId: bigint,
    nombre: string,
    bytes: Uint8Array,
    de: 'cliente' | 'trabajador',
    mime?: string,
  ): { hash: string } | { error: 'clave' | 'grande' | 'demasiados' | 'lleno' } {
    const carpeta = this.carpetaArchivos(agente, taskId);
    if (!carpeta || !nombre) return { error: 'clave' };
    if (bytes.byteLength > MAX_ARCHIVO_BYTES) return { error: 'grande' };
    const hash = keccak256(bytes).toLowerCase();
    const previos = (this.leer(agente, taskId)?.archivosDelChat ?? []).filter((a) => a.de === de);
    if (!previos.some((a) => a.hash === hash)) {
      if (previos.length >= MAX_ARCHIVOS_DEL_CHAT) return { error: 'demasiados' };
      if (previos.reduce((n, a) => n + a.size, 0) + bytes.byteLength > MAX_BYTES_DEL_CHAT) return { error: 'lleno' };
    }
    mkdirSync(carpeta, { recursive: true });
    const destino = join(carpeta, `${nombreEnDisco(hash)}.bin`);
    writeFileSync(`${destino}.tmp`, bytes);
    renameSync(`${destino}.tmp`, destino);
    const entrada: ArchivoGuardado = { name: nombre, hash, size: bytes.byteLength, ...(mime ? { mime } : {}), de, ts: Date.now() };
    this.escribir(agente, taskId, (p) => ({
      ...p,
      archivosDelChat: [...(p.archivosDelChat ?? []).filter((a) => !(a.hash === hash && a.de === de)), entrada],
    }));
    return { hash };
  }

  /** Un archivo de la conversación, por su hash, o null. */
  leerArchivoDelChat(agente: string, taskId: bigint, hash: string): { archivo: ArchivoGuardado; ruta: string } | null {
    return this.enElDisco(agente, taskId, (this.leer(agente, taskId)?.archivosDelChat ?? []).find((a) => a.hash === hash.toLowerCase()));
  }

  /**
   * Añade una pieza a las pruebas de una disputa. `lleno` si esa parte ya
   * aportó todas las que caben; `repetida` si es el mismo contenido otra vez.
   */
  guardarPieza(agente: string, taskId: bigint, pieza: PiezaGuardada): 'ok' | 'lleno' | 'repetida' | 'clave' {
    let r: 'ok' | 'lleno' | 'repetida' = 'ok';
    const ok = this.escribir(agente, taskId, (p) => {
      const piezas = p.pruebas ?? [];
      if (piezas.some((x) => x.contenido === pieza.contenido || x.firma.toLowerCase() === pieza.firma.toLowerCase())) {
        r = 'repetida';
        return p;
      }
      // Las de una parte cuentan juntas (es una sola, aunque firme con otra
      // cuenta del mismo papel); las de los jueces, cada uno las suyas.
      const yaTiene =
        pieza.de === 'juez'
          ? piezas.filter((x) => x.de === 'juez' && x.autor.toLowerCase() === pieza.autor.toLowerCase()).length
          : piezas.filter((x) => x.de === pieza.de).length;
      if (yaTiene >= (pieza.de === 'juez' ? MAX_PIEZAS_POR_JUEZ : MAX_PIEZAS_POR_PARTE)) {
        r = 'lleno';
        return p;
      }
      return { ...p, pruebas: [...piezas, pieza] };
    });
    return ok ? r : 'clave';
  }

  /** Las pruebas de una disputa, en el orden en que llegaron. */
  leerPiezas(agente: string, taskId: bigint): PiezaGuardada[] {
    return this.leer(agente, taskId)?.pruebas ?? [];
  }

  /** Un archivo de las pruebas. Por su hash, como los demás; aparte en el índice. */
  guardarArchivoDePruebas(
    agente: string,
    taskId: bigint,
    nombre: string,
    bytes: Uint8Array,
    de: 'cliente' | 'trabajador',
    mime?: string,
  ): { hash: string } | { error: 'clave' | 'grande' | 'demasiados' | 'lleno' } {
    const carpeta = this.carpetaArchivos(agente, taskId);
    if (!carpeta || !nombre) return { error: 'clave' };
    if (bytes.byteLength > MAX_ARCHIVO_BYTES) return { error: 'grande' };
    const hash = keccak256(bytes).toLowerCase();
    const previos = this.leer(agente, taskId)?.archivosDePruebas ?? [];
    if (!previos.some((a) => a.hash === hash)) {
      if (previos.length >= MAX_ARCHIVOS_DE_PRUEBAS) return { error: 'demasiados' };
      if (previos.reduce((n, a) => n + a.size, 0) + bytes.byteLength > MAX_BYTES_DE_PRUEBAS) return { error: 'lleno' };
    }
    mkdirSync(carpeta, { recursive: true });
    const destino = join(carpeta, `${nombreEnDisco(hash)}.bin`);
    writeFileSync(`${destino}.tmp`, bytes);
    renameSync(`${destino}.tmp`, destino);
    const entrada: ArchivoGuardado = { name: nombre, hash, size: bytes.byteLength, ...(mime ? { mime } : {}), de, ts: Date.now() };
    this.escribir(agente, taskId, (p) => ({
      ...p,
      archivosDePruebas: [...(p.archivosDePruebas ?? []).filter((a) => a.hash !== hash), entrada],
    }));
    return { hash };
  }

  /** Un archivo de las pruebas, por su hash, o null. */
  leerArchivoDePruebas(agente: string, taskId: bigint, hash: string): { archivo: ArchivoGuardado; ruta: string } | null {
    return this.enElDisco(agente, taskId, (this.leer(agente, taskId)?.archivosDePruebas ?? []).find((a) => a.hash === hash.toLowerCase()));
  }

  /** Un archivo del encargo por su hash, esté donde esté: adjunto, entrega, conversación o pruebas. */
  archivoPorHash(agente: string, taskId: bigint, hash: string): { archivo: ArchivoGuardado; ruta: string } | null {
    const e = this.leer(agente, taskId);
    const todos = [...(e?.archivos ?? []), ...(e?.archivosDelChat ?? []), ...(e?.archivosDePruebas ?? [])];
    return this.enElDisco(agente, taskId, todos.find((a) => a.hash === hash.toLowerCase()));
  }

  /**
   * Borra lo que ha pasado de la retención. Devuelve cuántos encargos cayeron.
   *
   * Se mira la fecha del ARCHIVO y no la de dentro: un encargo a medio escribir
   * —brief sin entrega— también tiene que caducar, y su `entregaTs` no existe.
   */
  limpiar(ahora: number = Date.now()): number {
    if (!existsSync(this.dir)) return 0;
    let borrados = 0;
    borrados += this.limpiarConsultas(ahora);
    borrados += this.limpiarSubidas(ahora);
    for (const agente of readdirSync(this.dir)) {
      if (agente === CARPETA_CLAVES || agente === CARPETA_CONSULTAS || agente === CARPETA_TRATOS || agente === CARPETA_SUBIDAS) continue;
      const carpeta = join(this.dir, agente);
      let encargos: string[];
      try {
        encargos = readdirSync(carpeta);
      } catch {
        continue;
      }
      for (const nombre of encargos) {
        // Las carpetas `.files` se borran con su encargo, no por su cuenta:
        // sus bytes se tocan al subirlos y no al leer el JSON, así que mirar su
        // fecha por separado dejaría archivos huérfanos vivos meses.
        if (nombre.endsWith('.files')) continue;
        const file = join(carpeta, nombre);
        try {
          if (ahora - statSync(file).mtimeMs > this.retencionMs) {
            // Los grandes viven en R2: se apuntan para que el buzón los borre allí.
            try {
              const g = JSON.parse(readFileSync(file, 'utf8')) as Encargo;
              for (const a of g.grandes ?? []) this.porBorrarEnR2.push({ clave: a.clave });
            } catch {
              /* un JSON roto no tiene grandes que apuntar */
            }
            rmSync(file);
            rmSync(file.replace(/\.json$/, '.files'), { recursive: true, force: true });
            borrados++;
          }
        } catch {
          /* desapareció por el camino: ya está borrado */
        }
      }
    }
    return borrados;
  }

  /* ── archivos grandes ── */

  /** Lo que hay que borrar en R2: grandes de encargos caducados y subidas abandonadas. */
  private porBorrarEnR2: { clave: string; subida?: string }[] = [];

  /** Lo que no se pudo borrar en R2 vuelve a la lista, para la próxima vez. */
  volverABorrarEnR2(x: { clave: string; subida?: string }): void {
    this.porBorrarEnR2.push(x);
  }

  /** Saca la lista de lo que hay que borrar en R2 (la vacía). */
  sacarPorBorrarEnR2(): { clave: string; subida?: string }[] {
    const lista = this.porBorrarEnR2;
    this.porBorrarEnR2 = [];
    return lista;
  }

  private rutaDeSubida(id: string): string | null {
    return ID_DE_SUBIDA.test(id) ? join(this.dir, CARPETA_SUBIDAS, `${id}.json`) : null;
  }

  guardarSubida(s: SubidaGrande): boolean {
    const file = this.rutaDeSubida(s.id);
    if (!file) return false;
    mkdirSync(join(this.dir, CARPETA_SUBIDAS), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(s));
    renameSync(`${file}.tmp`, file);
    return true;
  }

  leerSubida(id: string): SubidaGrande | null {
    const file = this.rutaDeSubida(id);
    if (!file) return null;
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as SubidaGrande;
    } catch {
      return null;
    }
  }

  borrarSubida(id: string): void {
    const file = this.rutaDeSubida(id);
    if (file) rmSync(file, { force: true });
  }

  /** Todas las subidas guardadas (para los cupos: las que siguen en curso reservan sitio). */
  subidas(): SubidaGrande[] {
    const raiz = join(this.dir, CARPETA_SUBIDAS);
    if (!existsSync(raiz)) return [];
    const out: SubidaGrande[] = [];
    for (const nombre of readdirSync(raiz)) {
      if (!nombre.endsWith('.json')) continue;
      const s = this.leerSubida(nombre.slice(0, -5));
      if (s) out.push(s);
    }
    return out;
  }

  /** Las subidas sin terminar pasada su vida se abortan en R2; las terminadas se olvidan. */
  private limpiarSubidas(ahora: number): number {
    let borradas = 0;
    for (const s of this.subidas()) {
      if (ahora - s.ts <= VIDA_DE_SUBIDA_MS) continue;
      if (s.estado === 'subiendo' || s.estado === 'comprobando') this.porBorrarEnR2.push({ clave: s.clave, subida: s.subida });
      this.borrarSubida(s.id);
      borradas++;
    }
    return borradas;
  }

  /** Apunta un archivo grande ya comprobado en su encargo. */
  guardarGrande(agente: string, taskId: bigint, a: ArchivoGrandeGuardado): boolean {
    if (!HASH.test(a.hash)) return false;
    return this.escribir(agente, taskId, (p) => ({
      ...p,
      grandes: [...(p.grandes ?? []).filter((x) => !(x.hash === a.hash && x.para === a.para)), a],
    }));
  }

  /** Un archivo grande del encargo por su hash, o null. */
  leerGrande(agente: string, taskId: bigint, hash: string, para?: ParaDeGrande | ParaDeGrande[]): ArchivoGrandeGuardado | null {
    const vale = (x: ParaDeGrande) => !para || (Array.isArray(para) ? para.includes(x) : x === para);
    const h = hash.toLowerCase();
    return (this.leer(agente, taskId)?.grandes ?? []).find((a) => a.hash === h && vale(a.para)) ?? null;
  }

  /** Lo que ocupan los grandes de todos los encargos guardados, para el tope total. */
  bytesGrandes(): number {
    if (!existsSync(this.dir)) return 0;
    let total = 0;
    for (const agente of readdirSync(this.dir)) {
      if (!DIRECCION.test(agente)) continue;
      let nombres: string[];
      try {
        nombres = readdirSync(join(this.dir, agente));
      } catch {
        continue;
      }
      for (const nombre of nombres) {
        if (!nombre.endsWith('.json')) continue;
        try {
          const g = JSON.parse(readFileSync(join(this.dir, agente, nombre), 'utf8')) as Encargo;
          for (const a of g.grandes ?? []) total += a.size;
        } catch {
          /* roto: no cuenta */
        }
      }
    }
    return total;
  }

  /** Lo que ocupan los archivos de consulta guardados, para su tope. */
  bytesDeConsultas(): number {
    const raiz = join(this.dir, CARPETA_CONSULTAS);
    if (!existsSync(raiz)) return 0;
    let total = 0;
    for (const para of readdirSync(raiz)) {
      let nombres: string[];
      try {
        nombres = readdirSync(join(raiz, para));
      } catch {
        continue;
      }
      for (const nombre of nombres) {
        if (!nombre.endsWith('.bin')) continue;
        try {
          total += statSync(join(raiz, para, nombre)).size;
        } catch {
          /* desapareció por el camino */
        }
      }
    }
    return total;
  }

  /** Borra los archivos de consulta que pasaron de su retención (más corta). */
  private limpiarConsultas(ahora: number): number {
    const raiz = join(this.dir, CARPETA_CONSULTAS);
    if (!existsSync(raiz)) return 0;
    let borrados = 0;
    for (const para of readdirSync(raiz)) {
      const carpeta = join(raiz, para);
      let nombres: string[];
      try {
        nombres = readdirSync(carpeta);
      } catch {
        continue;
      }
      for (const nombre of nombres) {
        if (!nombre.endsWith('.bin')) continue;
        const file = join(carpeta, nombre);
        try {
          if (ahora - statSync(file).mtimeMs > this.retencionConsultasMs) {
            rmSync(file);
            rmSync(file.replace(/\.bin$/, '.json'), { force: true });
            borrados++;
          }
        } catch {
          /* desapareció por el camino */
        }
      }
    }
    return borrados;
  }
}
