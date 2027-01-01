/**
 * Panal Bot — los TRATOS del buzón: lo que dos personas acuerdan antes de pagar.
 *
 * Un trato es una ronda de ofertas firmadas —precio, moneda, plazo y la
 * descripción del trabajo— que acaba en un «acepto» y, después, en un encargo
 * del escrow V3 que lo paga. El formato y el porqué están en `sdk/src/tratos.ts`;
 * aquí está lo que hace el buzón con ellos:
 *
 *   GET  /buzon/trato/:id           el trato, con las ofertas tal cual (cifradas)
 *   POST /buzon/trato/:id           lo crea, con la primera oferta
 *   POST /buzon/trato/:id/oferta    una contraoferta, de quien no hizo la última
 *   POST /buzon/trato/:id/acepto    se acepta la última oferta
 *   POST /buzon/trato/:id/cancelo   una de las partes lo deja
 *   POST /buzon/trato/:id/tarea     el encargo del escrow que lo paga
 *   POST /buzon/tratos/bandeja      los tratos dirigidos a una cuenta (firmando)
 *   POST /buzon/tratos/bloqueo      que una cuenta no te pueda dirigir tratos
 *
 * QUÉ COMPRUEBA
 *
 * Que cada oferta y cada «acepto» llevan la firma de quien dicen (y el
 * «acepto» de quien no hizo ninguna oferta, su `pruebaDeParte`), que los
 * términos son pagables (moneda del escrow, mínimo, plazo), que se contesta por
 * turnos y solo entre las dos mismas cuentas, que quien entra por primera vez
 * tiene el enlace entero y no solo el número (`accesoDeTrato`), y que el
 * encargo que dice pagar el trato existe en la cadena, es de quien paga a quien
 * cobra, por lo acordado y con el plazo acordado (`falloDelPago`), se creó
 * después de aceptar y no paga ya otro trato.
 *
 * QUÉ NO PUEDE HACER
 *
 * Leer la descripción —va cifrada con una clave que solo está en el enlace— ni
 * cambiar una oferta: la firma cubre el sobre y los términos. Tampoco mover
 * dinero: aquí no hay ninguna wallet.
 *
 * TRATOS POR DIRECCIÓN (diciembre de 2026)
 *
 * Quien crea un trato puede dirigirlo a una cuenta en vez de mandar el enlace:
 * trae `para` y una `invitacion` —la clave del trato cifrada para esa cuenta—,
 * y la otra parte queda fijada desde el principio. Solo a cuentas que ya
 * publicaron su clave de cifrado (si no, no hay para quién cifrar), con la
 * otra cuenta entre quienes pueden abrir la invitación, y con límites para que
 * esto no sea una forma de mandar estafas a cualquier dirección: unos pocos
 * al día por cuenta, pocos abiertos a la vez con la misma, un tope de los
 * que una cuenta recibe al día (de todas juntas, por las cuentas de usar y
 * tirar) con la mitad reservada a quien ya terminó algún encargo, y quien
 * recibe puede bloquear a quien se los manda. La bandeja de
 * cada cuenta se pide firmando: sin firma, cualquiera sabría quién le propone
 * qué a quién.
 *
 * Un archivo JSON por trato y escritura atómica, como el resto del buzón. Lo
 * caducado y lo cancelado se borra a los `CADUCIDAD_TRATO_DIAS`; lo pagado, a
 * los 30 días: a partir de ahí lo que importa es el encargo, y ese tiene su
 * conversación y su expediente.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAddress, isAddress, isHex, verifyMessage, type Address, type Hex } from 'viem';
import { clientIp, crearLimitador } from './net.js';
import {
  CADUCIDAD_TRATO_DIAS,
  DIRIGIDOS_ABIERTOS_POR_CUENTA,
  DIRIGIDOS_RECIBIDOS_POR_DIA,
  DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL,
  DIRIGIDOS_POR_DIA,
  MAX_INVITACION_TRATO,
  MAX_OFERTAS_TRATO,
  MAX_SOBRE_TRATO,
  MONEDAS_DE_TRATO,
  cadenaDeTerminos,
  ofertaDelFormato,
  esAccesoDeTrato,
  esIdDeTrato,
  estadoDeTrato,
  falloDeTerminos,
  falloDelPago,
  cuentasDeInvitacion,
  hashDeOferta,
  mensajeDeAceptar,
  mensajeDeBandeja,
  mensajeDeBloqueo,
  mensajeDeCancelar,
  mensajeDeOferta,
  rolContrario,
  VIDA_FIRMA_DE_BANDEJA_S,
  VIDA_FIRMA_DE_BLOQUEO_S,
  verificadorDeAcceso,
  type EncargoDeTrato,
  type MonedaDeTrato,
  type OfertaDeTrato,
  type RolDeTrato,
  type TerminosDeTrato,
  type Trato,
} from './tratos-formato.js';

/** Lo pagado se guarda un mes: de ahí en adelante manda el encargo. */
const RETENCION_PAGADOS_DIAS = 30;
/** El sobre es base64url: ni espacios ni nada raro. */
const SOBRE = /^[A-Za-z0-9_-]{40,}$/;
/** Tratos nuevos por IP y hora. Crear es gratis; llenar el disco no debería serlo. */
const NUEVOS_POR_HORA = 30;
/**
 * Y entre todas las IP: con muchas, el límite de arriba no frena a nadie. Con
 * sobres de 24 KB y veinte ofertas, esto deja como mucho ~1 GB por hora, y lo
 * que no avanza se borra a los 14 días.
 */
const NUEVOS_POR_HORA_EN_TOTAL = 2_000;
/** Cuerpo máximo de un POST: el sobre, la invitación y algo de margen. */
const MAX_BODY = MAX_SOBRE_TRATO + MAX_INVITACION_TRATO + 4_096;
/**
 * Bandejas pedidas por IP y hora. La web y la app la miran cada minuto mientras
 * están abiertas (60 a la hora por pestaña), y detrás de una misma IP de una
 * red móvil puede haber muchas personas. Leer una cuesta poco (ver el índice).
 */
const BANDEJAS_POR_HORA = 600;
/** Bloqueos y desbloqueos por IP y hora. */
const BLOQUEOS_POR_HORA = 60;
/** Cuentas que una puede tener bloqueadas. */
const MAX_BLOQUEADOS = 500;
/** Tratos que devuelve una bandeja, del más reciente al más viejo. */
const MAX_EN_BANDEJA = 100;
/** Margen para el reloj de quien firma: una firma «hasta» un poco más allá del máximo, vale. */
const MARGEN_RELOJ_S = 300;

/* ── almacén ─────────────────────────────────────────────────────────────── */

export class TratosStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = resolve(dir);
    mkdirSync(this.dir, { recursive: true });
  }

  private ruta(id: string): string {
    if (!esIdDeTrato(id)) throw new Error('id de trato inválido');
    return join(this.dir, `${id}.json`);
  }

  leer(id: string): Trato | null {
    if (!esIdDeTrato(id)) return null;
    const f = this.ruta(id);
    if (!existsSync(f)) return null;
    try {
      return JSON.parse(readFileSync(f, 'utf8')) as Trato;
    } catch {
      return null;
    }
  }

  guardar(t: Trato): void {
    const f = this.ruta(t.id);
    const tmp = `${f}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(t));
    renameSync(tmp, f);
    this.apuntar(t);
  }

  /**
   * El trato que ya paga este encargo, si es otro. Recorre la carpeta: se hace
   * una vez por trato, al pagarlo, y lo viejo se va borrando.
   */
  tratoDelEncargo(taskId: string, salvo: string): string | null {
    for (const nombre of readdirSync(this.dir)) {
      if (!nombre.endsWith('.json') || nombre === `${salvo}.json`) continue;
      const t = this.leer(nombre.slice(0, -5));
      if (t?.tarea?.taskId === taskId) return t.id;
    }
    return null;
  }

  /** Todos los tratos guardados. Se recorre la carpeta: lo viejo se va borrando, así que son pocos. */
  todos(): Trato[] {
    const lista: Trato[] = [];
    for (const nombre of readdirSync(this.dir)) {
      if (!nombre.endsWith('.json')) continue;
      const t = this.leer(nombre.slice(0, -5));
      if (t) lista.push(t);
    }
    return lista;
  }

  /**
   * Los ids de los tratos DIRIGIDOS de cada cuenta (la que lo creó y la otra),
   * en memoria. Se arma recorriendo la carpeta una vez, al primer uso, y luego
   * se mantiene al guardar y al borrar.
   *
   * Sin él, cada bandeja y cada trato dirigido nuevo leían TODOS los tratos de
   * la carpeta: con muchos guardados, pedir bandejas sin parar bastaba para
   * dejar el buzón sin aire. Así se leen solo los de esa cuenta. Vale porque el
   * buzón es un solo proceso: es el único que escribe en esta carpeta.
   */
  private indice: Map<string, Set<string>> | null = null;

  private indiceDeDirigidos(): Map<string, Set<string>> {
    if (!this.indice) {
      this.indice = new Map();
      for (const t of this.todos()) this.apuntar(t);
    }
    return this.indice;
  }

  private apuntar(t: Trato): void {
    if (!this.indice || t.invitacion === undefined) return;
    for (const c of [t.creador, t.otra]) {
      if (!c) continue;
      const k = c.toLowerCase();
      let ids = this.indice.get(k);
      if (!ids) this.indice.set(k, (ids = new Set()));
      ids.add(t.id);
    }
  }

  private desapuntar(id: string): void {
    if (!this.indice) return;
    for (const [k, ids] of this.indice) {
      if (ids.delete(id) && ids.size === 0) this.indice.delete(k);
    }
  }

  /** Los tratos dirigidos en los que está una cuenta: los que recibió y los que dirigió ella. */
  dirigidosDe(cuenta: Address): Trato[] {
    const ids = this.indiceDeDirigidos().get(cuenta.toLowerCase());
    if (!ids) return [];
    const lista: Trato[] = [];
    for (const id of [...ids]) {
      const t = this.leer(id);
      if (t && t.invitacion !== undefined && (t.otra === cuenta || t.creador === cuenta)) lista.push(t);
      else if (!t) this.desapuntar(id);
    }
    return lista;
  }

  private rutaDeBloqueos(cuenta: Address): string {
    // `getAddress` deja solo 0x y hex: no hay forma de salirse de la carpeta.
    return join(this.dir, 'bloqueos', `${getAddress(cuenta).toLowerCase()}.json`);
  }

  /** Las cuentas que `cuenta` no deja que le dirijan tratos. */
  bloqueados(cuenta: Address): Address[] {
    const f = this.rutaDeBloqueos(cuenta);
    if (!existsSync(f)) return [];
    try {
      const v = JSON.parse(readFileSync(f, 'utf8')) as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && isAddress(x)).map((x) => getAddress(x)) : [];
    } catch {
      return [];
    }
  }

  guardarBloqueados(cuenta: Address, lista: Address[]): void {
    const f = this.rutaDeBloqueos(cuenta);
    mkdirSync(join(this.dir, 'bloqueos'), { recursive: true });
    const tmp = `${f}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(lista));
    renameSync(tmp, f);
  }

  /** Borra lo que ya no sirve. Devuelve cuántos. */
  limpiar(ahoraMs: number = Date.now()): number {
    let borrados = 0;
    for (const nombre of readdirSync(this.dir)) {
      if (!nombre.endsWith('.json')) continue;
      const t = this.leer(nombre.slice(0, -5));
      if (!t) continue;
      const dias = (ahoraMs - t.actualizado) / 86_400_000;
      const estado = estadoDeTrato(t, ahoraMs);
      const caduca = estado === 'pagado' ? RETENCION_PAGADOS_DIAS : CADUCIDAD_TRATO_DIAS;
      if (dias > caduca) {
        rmSync(this.ruta(t.id), { force: true });
        this.desapuntar(t.id);
        borrados++;
      }
    }
    return borrados;
  }
}

/* ── lo que llega ────────────────────────────────────────────────────────── */

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function leerCuerpo(req: IncomingMessage): Promise<Record<string, unknown> | null | 'grande'> {
  return new Promise((ok) => {
    const trozos: Buffer[] = [];
    let total = 0;
    req.on('data', (t: Buffer) => {
      total += t.length;
      // Se contesta ya y se tira el resto sin cortar la conexión: cortándola,
      // el 413 no llegaba a salir y el cliente solo veía «socket cerrado».
      if (total > MAX_BODY) {
        trozos.length = 0;
        ok('grande');
        return;
      }
      trozos.push(t);
    });
    req.on('end', () => {
      if (total > MAX_BODY) return;
      try {
        const v = JSON.parse(Buffer.concat(trozos).toString('utf8') || '{}') as unknown;
        ok(v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
      } catch {
        ok(null);
      }
    });
    req.on('error', () => ok(null));
  });
}

function cuenta(x: unknown): Address | null {
  return typeof x === 'string' && isAddress(x) ? getAddress(x) : null;
}

function rol(x: unknown): RolDeTrato | null {
  return x === 'paga' || x === 'cobra' ? x : null;
}

function terminos(x: unknown): TerminosDeTrato | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.precio !== 'string' || typeof o.plazoDias !== 'number') return null;
  if (!MONEDAS_DE_TRATO.includes(o.moneda as MonedaDeTrato)) return null;
  // La cadena, solo en el formato 2. Si viene, número; lo demás lo mira falloDeTerminos.
  if (o.cadena !== undefined && typeof o.cadena !== 'number') return null;
  const t: TerminosDeTrato = {
    precio: o.precio,
    moneda: o.moneda as MonedaDeTrato,
    plazoDias: o.plazoDias,
    ...(o.cadena === undefined ? {} : { cadena: o.cadena }),
  };
  return falloDeTerminos(t) === null ? t : null;
}

/** Una oferta que llega, con su firma comprobada. null si algo no cuadra. */
async function ofertaFirmada(id: string, n: number, x: unknown): Promise<Omit<OfertaDeTrato, 'ts'> | null> {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const de = cuenta(o.de);
  const r = rol(o.rol);
  const t = terminos(o.terminos);
  const sobre = typeof o.sobre === 'string' && o.sobre.length <= MAX_SOBRE_TRATO && SOBRE.test(o.sobre) ? o.sobre : null;
  const firma = typeof o.firma === 'string' && isHex(o.firma) ? (o.firma as Hex) : null;
  if (!de || !r || !t || !sobre || !firma) return null;
  const hash = hashDeOferta(id, n, de, r, t, sobre);
  const ok = await verifyMessage({ address: de, message: mensajeDeOferta(id, n, r, t, hash), signature: firma }).catch(
    () => false,
  );
  return ok ? { n, de, rol: r, terminos: t, sobre, firma } : null;
}

/** El rol de una cuenta en el trato, o null si no es parte. Con `otra` sin fijar, quien no es el creador lo sería. */
function rolEn(t: Trato, c: Address): RolDeTrato | null {
  if (c === t.creador) return t.rolDelCreador;
  if (!t.otra || c === t.otra) return rolContrario(t.rolDelCreador);
  return null;
}

/**
 * El trato como lo ve quien lo pide: con su estado ya calculado, en TODAS las
 * respuestas, y sin el verificador del acceso, que es cosa del buzón.
 */
function conEstado(t: Trato): Omit<Trato, 'verificador'> & { estado: ReturnType<typeof estadoDeTrato> } {
  const { verificador: _, ...resto } = t;
  return { ...resto, estado: estadoDeTrato(t) };
}

/**
 * Si `cuenta` puede actuar sin traer el acceso: el creador y la otra parte ya
 * fijada sí. Quien entra por primera vez tiene que demostrar que tiene el
 * enlace entero; los tratos sin verificador (anteriores a diciembre de 2026)
 * no se lo piden a nadie.
 */
function entra(t: Trato, cuenta: Address, acceso: unknown): boolean {
  if (cuenta === t.creador || (t.otra && cuenta === t.otra)) return true;
  if (!t.verificador) return true;
  return esAccesoDeTrato(acceso) && verificadorDeAcceso(acceso) === t.verificador;
}

/** El trato en los registros: lo justo para seguirle la pista, no para entrar en él. */
function corto(id: string): string {
  return `${id.slice(0, 8)}…`;
}

/* ── el servicio ─────────────────────────────────────────────────────────── */

/** Un encargo del escrow V3 como lo necesita un trato, y si sigue abierto (sin entregar ni cerrar). */
export type EncargoLeido = EncargoDeTrato & { abierto: boolean };

/** Dónde se pagan los tratos de una cadena: su escrow, sus monedas y sus números. */
export interface CadenaDeTratos {
  /** Lectura de un encargo de su escrow V3 (inyectable en las pruebas). */
  leerEncargo: (taskId: bigint) => Promise<EncargoLeido>;
  /** La dirección de cada moneda en su escrow (la nativa = la cero). */
  monedas: Partial<Record<MonedaDeTrato, Address>>;
  /**
   * Si un número de encargo es de su escrow: desde mil millones los del V3 de
   * Monad, desde dos mil millones los de Base. Un número de otra cadena leería
   * en el escrow equivocado.
   */
  esSuyo: (taskId: bigint) => boolean;
}

export interface TratosDeps {
  store: TratosStore;
  /**
   * Las cadenas donde el buzón comprueba pagos, por chainId. Un trato acordado
   * en una cadena que no está aquí no se da por pagado.
   */
  cadenas: Readonly<Record<number, CadenaDeTratos>>;
  /**
   * Si una cuenta publicó su clave de cifrado en el buzón. Sin esto no se
   * pueden dirigir tratos a una dirección (solo con enlace, como antes).
   */
  tieneClave?: (cuenta: Address) => boolean;
  /**
   * Si una cuenta ya terminó algún encargo con otra (ver historial.ts). Solo se
   * pregunta cuando a quien recibe le quedan los sitios reservados del día. Sin
   * esto, o si no se puede saber, la cuenta cuenta como nueva: si no, bastaría
   * con que el índice no contestara para saltarse la reserva.
   */
  tieneHistorial?: (cuenta: Address) => Promise<boolean>;
}

export interface Tratos {
  /** Atiende `/buzon/trato/:id[/accion]`. El CORS y el límite general ya los puso el buzón. */
  atender(req: IncomingMessage, res: ServerResponse, id: string, accion: string): Promise<void>;
  /** Atiende `/buzon/tratos/:accion`: la bandeja de una cuenta y sus bloqueos. */
  atenderCuenta(req: IncomingMessage, res: ServerResponse, accion: string): Promise<void>;
}

export function crearTratos(deps: TratosDeps): Tratos {
  const nuevos = crearLimitador(NUEVOS_POR_HORA, 3_600_000);
  const nuevosEnTotal = crearLimitador(NUEVOS_POR_HORA_EN_TOTAL, 3_600_000);
  const bandejas = crearLimitador(BANDEJAS_POR_HORA, 3_600_000);
  const bloqueos = crearLimitador(BLOQUEOS_POR_HORA, 3_600_000);

  /**
   * A quién se dirige un trato que se está creando, comprobado: la cuenta, que
   * no sea quien lo crea, que pueda abrir la invitación, que tenga clave, que
   * no le haya bloqueado y que quien lo crea no se pase de los límites.
   * `{ error }` con el código y el mensaje si algo falla.
   *
   * `conHistorial` es null mientras no se ha mirado. Si hace falta saberlo
   * contesta `{ falta: 'historial' }`, y quien llama lo mira y vuelve a pasar
   * por aquí entera: entre medias han podido llegar otros.
   */
  const destino = (
    cuerpo: Record<string, unknown>,
    de: Address,
    conHistorial: boolean | null,
  ): { para: Address; invitacion: string } | { error: [number, string] } | { falta: 'historial' } => {
    if (!deps.tieneClave) return { error: [404, 'direct deals are off'] };
    const para = cuenta(cuerpo.para);
    const invitacion =
      typeof cuerpo.invitacion === 'string' && cuerpo.invitacion.length <= MAX_INVITACION_TRATO ? cuerpo.invitacion : null;
    if (!para || !invitacion) return { error: [400, 'bad recipient'] };
    if (para === de) return { error: [400, 'cannot deal with yourself'] };
    if (!cuentasDeInvitacion(invitacion)?.includes(para.toLowerCase())) {
      return { error: [400, 'invitation is not for the recipient'] };
    }
    if (!deps.tieneClave(para)) return { error: [409, 'recipient has no key'] };
    const bloqueadasPorEl = deps.store.bloqueados(para);
    if (bloqueadasPorEl.includes(de)) return { error: [403, 'recipient blocked you'] };
    // Cuentan también los cancelados: cancelar no devuelve el cupo del día.
    const suyos = deps.store.dirigidosDe(de).filter((t) => t.creador === de);
    const hace24h = Date.now() - 86_400_000;
    if (suyos.filter((t) => t.creado > hace24h).length >= DIRIGIDOS_POR_DIA) {
      return { error: [429, 'too many direct deals today'] };
    }
    if (suyos.filter((t) => t.otra === para && estadoDeTrato(t) === 'negociando').length >= DIRIGIDOS_ABIERTOS_POR_CUENTA) {
      return { error: [429, 'too many open deals with this account'] };
    }
    // Y lo que recibe quien sea, de todos: muchas cuentas de usar y tirar no
    // le llenan la bandeja a nadie. Lo de las que ya bloqueó no cuenta: si
    // no, bloquearlas no le devolvería el sitio a los demás.
    const recibidos = deps.store
      .dirigidosDe(para)
      .filter((t) => t.otra === para && t.creado > hace24h && !bloqueadasPorEl.includes(t.creador));
    if (recibidos.length >= DIRIGIDOS_RECIBIDOS_POR_DIA) return { error: [429, 'recipient gets too many deals today'] };
    // Los últimos sitios del día, para quien ya ha terminado algún encargo.
    if (recibidos.length >= DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL && conHistorial !== true) {
      return conHistorial === null ? { falta: 'historial' } : { error: [429, 'recipient gets too many deals today'] };
    }
    return { para, invitacion };
  };

  /**
   * La cuenta que firmó `mensaje` con una caducidad razonable, o null. La
   * caducidad va DENTRO de lo firmado: no se puede alargar por el camino.
   */
  const firmante = async (
    cuerpo: Record<string, unknown>,
    vidaS: number,
    mensaje: (cuenta: Address, hasta: number) => string,
  ): Promise<Address | null> => {
    const c = cuenta(cuerpo.cuenta);
    const hasta = cuerpo.hasta;
    const firma = typeof cuerpo.firma === 'string' && isHex(cuerpo.firma) ? (cuerpo.firma as Hex) : null;
    if (!c || !firma || typeof hasta !== 'number' || !Number.isInteger(hasta)) return null;
    const ahoraS = Math.floor(Date.now() / 1000);
    if (hasta <= ahoraS || hasta > ahoraS + vidaS + MARGEN_RELOJ_S) return null;
    const ok = await verifyMessage({ address: c, message: mensaje(c, hasta), signature: firma }).catch(() => false);
    return ok ? c : null;
  };

  /**
   * La bandeja de una cuenta: los tratos dirigidos que recibió —menos los de
   * cuentas que bloqueó— y los que dirigió ella, para que los vea desde otro
   * dispositivo. Y su lista de bloqueadas, para poder deshacerlo.
   */
  const bandeja = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!bandejas.permite(clientIp(req))) return json(res, 429, { error: 'too many requests' });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const yo = await firmante(cuerpo, VIDA_FIRMA_DE_BANDEJA_S, mensajeDeBandeja);
    if (!yo) return json(res, 403, { error: 'bad signature' });
    const bloqueadas = deps.store.bloqueados(yo);
    const tratos = deps.store
      .dirigidosDe(yo)
      .filter((t) => !(t.otra === yo && bloqueadas.includes(t.creador)))
      .sort((a, b) => b.actualizado - a.actualizado)
      .slice(0, MAX_EN_BANDEJA)
      .map(conEstado);
    json(res, 200, { tratos, bloqueados: bloqueadas });
  };

  const bloqueo = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!bloqueos.permite(clientIp(req))) return json(res, 429, { error: 'too many requests' });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const otra = cuenta(cuerpo.otra);
    const bloquear = cuerpo.bloquear === true ? true : cuerpo.bloquear === false ? false : null;
    if (!otra || bloquear === null) return json(res, 400, { error: 'bad block' });
    const yo = await firmante(cuerpo, VIDA_FIRMA_DE_BLOQUEO_S, (c, h) => mensajeDeBloqueo(c, otra, bloquear, h));
    if (!yo) return json(res, 403, { error: 'bad signature' });
    if (yo === otra) return json(res, 400, { error: 'cannot block yourself' });
    const lista = deps.store.bloqueados(yo).filter((x) => x !== otra);
    if (bloquear) {
      if (lista.length >= MAX_BLOQUEADOS) return json(res, 409, { error: 'too many blocked accounts' });
      lista.push(otra);
    }
    deps.store.guardarBloqueados(yo, lista);
    json(res, 200, { bloqueados: lista });
  };

  const crear = async (req: IncomingMessage, res: ServerResponse, id: string): Promise<void> => {
    if (!nuevos.permite(clientIp(req))) return json(res, 429, { error: 'too many new deals' });
    if (deps.store.leer(id)) return json(res, 409, { error: 'deal exists' });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const rolDelCreador = rol(cuerpo.rolDelCreador);
    const oferta = await ofertaFirmada(id, 1, cuerpo.oferta);
    if (!rolDelCreador || !oferta) return json(res, 400, { error: 'bad offer' });
    if (oferta.rol !== rolDelCreador) return json(res, 400, { error: 'role mismatch' });
    // Opcional para no romper las apps que aún no lo mandan; si viene, bien hecho.
    if (cuerpo.verificador !== undefined && !esAccesoDeTrato(cuerpo.verificador)) {
      return json(res, 400, { error: 'bad verifier' });
    }
    // Dirigido a una cuenta: con su invitación, y la otra parte fijada ya.
    let dirigido: { para: Address; invitacion: string } | null = null;
    if (cuerpo.para !== undefined || cuerpo.invitacion !== undefined) {
      let d = destino(cuerpo, oferta.de, null);
      if ('falta' in d) {
        const conHistorial = (await deps.tieneHistorial?.(oferta.de).catch(() => false)) ?? false;
        d = destino(cuerpo, oferta.de, conHistorial);
      }
      if ('falta' in d) return json(res, 503, { error: 'try again' });
      if ('error' in d) return json(res, d.error[0], { error: d.error[1] });
      dirigido = d;
    }
    // El total se cuenta solo con los que llegan hasta aquí: firmar una oferta
    // cuesta algo, mandar basura no debería gastar el cupo de todos.
    if (!nuevosEnTotal.permite('todos')) return json(res, 429, { error: 'too many new deals' });
    // Otra vez, ahora que no queda ninguna espera: dos creaciones del mismo id a
    // la vez no pisan la primera.
    if (deps.store.leer(id)) return json(res, 409, { error: 'deal exists' });
    const ahora = Date.now();
    const t: Trato = {
      // El formato lo pone la primera oferta: con cadena es del 2 y todas las
      // siguientes tienen que llevar la misma (`ofertaDelFormato`).
      v: oferta.terminos.cadena === undefined ? 1 : 2,
      id,
      rolDelCreador,
      creador: oferta.de,
      otra: dirigido?.para ?? null,
      ofertas: [{ ...oferta, ts: ahora }],
      ...(esAccesoDeTrato(cuerpo.verificador) ? { verificador: cuerpo.verificador } : {}),
      ...(dirigido ? { invitacion: dirigido.invitacion } : {}),
      creado: ahora,
      actualizado: ahora,
    };
    deps.store.guardar(t);
    console.log(`[tratos] nuevo ${corto(id)}${dirigido ? ' (dirigido)' : ''}`);
    json(res, 201, conEstado(t));
  };

  const contraoferta = async (req: IncomingMessage, res: ServerResponse, t: Trato): Promise<void> => {
    if (estadoDeTrato(t) !== 'negociando') return json(res, 409, { error: `deal is ${estadoDeTrato(t)}` });
    if (t.ofertas.length >= MAX_OFERTAS_TRATO) return json(res, 409, { error: 'too many offers' });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const oferta = await ofertaFirmada(t.id, t.ofertas.length + 1, cuerpo);
    if (!oferta) return json(res, 400, { error: 'bad offer' });
    // Ni una oferta del formato 1 en un trato del 2 ni al revés, ni cambiar de
    // cadena a mitad: la web y la app lo darían por manipulado.
    if (!ofertaDelFormato(t.v, oferta.terminos, t.ofertas[0]!.terminos)) return json(res, 400, { error: 'bad format' });
    const suRol = rolEn(t, oferta.de);
    if (!suRol) return json(res, 403, { error: 'not a party' });
    if (oferta.rol !== suRol) return json(res, 400, { error: 'role mismatch' });
    if (!entra(t, oferta.de, cuerpo.acceso)) return json(res, 403, { error: 'no access' });
    // Por turnos: contesta quien NO hizo la última. Si no, uno solo podría
    // apilar ofertas hasta llenar el trato.
    if (t.ofertas[t.ofertas.length - 1]!.de === oferta.de) return json(res, 409, { error: 'not your turn' });
    const ahora = Date.now();
    t.ofertas.push({ ...oferta, ts: ahora });
    if (!t.otra && oferta.de !== t.creador) t.otra = oferta.de;
    t.actualizado = ahora;
    deps.store.guardar(t);
    json(res, 200, conEstado(t));
  };

  const acepto = async (req: IncomingMessage, res: ServerResponse, t: Trato): Promise<void> => {
    if (estadoDeTrato(t) !== 'negociando') return json(res, 409, { error: `deal is ${estadoDeTrato(t)}` });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const por = cuenta(cuerpo.por);
    const firma = typeof cuerpo.firma === 'string' && isHex(cuerpo.firma) ? (cuerpo.firma as Hex) : null;
    const ultima = t.ofertas[t.ofertas.length - 1]!;
    if (!por || !firma || cuerpo.n !== ultima.n) return json(res, 400, { error: 'bad accept' });
    if (!rolEn(t, por)) return json(res, 403, { error: 'not a party' });
    if (ultima.de === por) return json(res, 409, { error: 'cannot accept your own offer' });
    if (!entra(t, por, cuerpo.acceso)) return json(res, 403, { error: 'no access' });
    // Quien acepta sin haber hecho ninguna oferta trae la prueba de que tiene
    // la clave del trato (`pruebaDeParte`). El buzón no la puede comprobar —no
    // tiene la clave—, pero la guarda para quien paga, que sí: así un buzón
    // comprometido no puede colar su propia wallet como la otra parte. Se exige
    // aquí para que falte al aceptar, que se ve, y no al pagar.
    if (cuerpo.prueba !== undefined && !esAccesoDeTrato(cuerpo.prueba)) return json(res, 400, { error: 'bad proof' });
    const prueba = esAccesoDeTrato(cuerpo.prueba) ? cuerpo.prueba : undefined;
    if (!prueba && !t.ofertas.some((o) => o.de === por)) return json(res, 400, { error: 'proof required' });
    const hash = hashDeOferta(t.id, ultima.n, ultima.de, ultima.rol, ultima.terminos, ultima.sobre);
    const ok = await verifyMessage({
      address: por,
      message: mensajeDeAceptar(t.id, ultima.n, ultima.terminos, hash),
      signature: firma,
    }).catch(() => false);
    if (!ok) return json(res, 403, { error: 'bad signature' });
    const ahora = Date.now();
    t.aceptado = { por, n: ultima.n, firma, ts: ahora, ...(prueba ? { prueba } : {}) };
    if (!t.otra) t.otra = por;
    t.actualizado = ahora;
    deps.store.guardar(t);
    console.log(`[tratos] aceptado ${corto(t.id)}`);
    json(res, 200, conEstado(t));
  };

  const cancelo = async (req: IncomingMessage, res: ServerResponse, t: Trato): Promise<void> => {
    const estado = estadoDeTrato(t);
    if (estado !== 'negociando' && estado !== 'aceptado') return json(res, 409, { error: `deal is ${estado}` });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo) return json(res, 400, { error: 'bad json' });
    const por = cuenta(cuerpo.por);
    const firma = typeof cuerpo.firma === 'string' && isHex(cuerpo.firma) ? (cuerpo.firma as Hex) : null;
    if (!por || !firma) return json(res, 400, { error: 'bad cancel' });
    // Cancela una de las dos partes YA fijadas: quien solo ha abierto el
    // enlace no ha entrado en el trato y no lo puede tirar.
    if (por !== t.creador && por !== t.otra) return json(res, 403, { error: 'not a party' });
    const ok = await verifyMessage({ address: por, message: mensajeDeCancelar(t.id), signature: firma }).catch(() => false);
    if (!ok) return json(res, 403, { error: 'bad signature' });
    const ahora = Date.now();
    t.cancelado = { por, firma, ts: ahora };
    t.actualizado = ahora;
    deps.store.guardar(t);
    json(res, 200, conEstado(t));
  };

  /**
   * El encargo que paga el trato. Sin firma: lo que se comprueba es la cadena.
   * Un encargo que no sea de quien paga a quien cobra, por lo acordado, en la
   * moneda acordada, con el plazo acordado y creado después de aceptar
   * (`falloDelPago`), no se apunta, lo mande quien lo mande. Tampoco uno que
   * ya se entregó o se cerró, ni uno que ya paga otro trato: dos tratos iguales
   * con un solo pago serían dos trabajos por el precio de uno.
   */
  const tarea = async (req: IncomingMessage, res: ServerResponse, t: Trato): Promise<void> => {
    if (estadoDeTrato(t) !== 'aceptado') return json(res, 409, { error: `deal is ${estadoDeTrato(t)}` });
    const cuerpo = await leerCuerpo(req);
    if (cuerpo === 'grande') return json(res, 413, { error: 'body too large' });
    if (!cuerpo || typeof cuerpo.taskId !== 'string' || !/^\d{1,20}$/.test(cuerpo.taskId)) {
      return json(res, 400, { error: 'bad task id' });
    }
    const taskId = BigInt(cuerpo.taskId);
    // El encargo se lee en la cadena acordada, y en ninguna otra: ahí es donde
    // tiene que estar el pago.
    const acordada = t.ofertas.find((o) => o.n === t.aceptado?.n);
    if (!acordada) return json(res, 409, { error: 'deal is not accepted' });
    const cadena = cadenaDeTerminos(acordada.terminos);
    const donde = deps.cadenas[cadena];
    if (!donde) return json(res, 409, { error: 'chain not available' });
    if (!donde.esSuyo(taskId)) return json(res, 400, { error: 'not a task of the deal chain' });
    let encargo: EncargoLeido;
    try {
      encargo = await donde.leerEncargo(taskId);
    } catch {
      return json(res, 502, { error: 'rpc error' });
    }
    const fallo = falloDelPago(t, encargo, donde.monedas, cadena);
    if (fallo) return json(res, 409, { error: 'task does not match the deal', fallo });
    if (!encargo.abierto) return json(res, 409, { error: 'task is not open' });
    if (deps.store.tratoDelEncargo(taskId.toString(), t.id)) return json(res, 409, { error: 'task already pays another deal' });
    const ahora = Date.now();
    t.tarea = { taskId: taskId.toString(), ts: ahora };
    t.actualizado = ahora;
    deps.store.guardar(t);
    console.log(`[tratos] pagado ${corto(t.id)} · encargo #${taskId}`);
    json(res, 200, conEstado(t));
  };

  return {
    async atender(req, res, id, accion) {
      if (!esIdDeTrato(id)) return json(res, 404, { error: 'not found' });
      if (req.method === 'POST' && accion === '') return crear(req, res, id);
      const t = deps.store.leer(id);
      if (!t) return json(res, 404, { error: 'not found' });
      if (req.method === 'GET' && accion === '') return json(res, 200, conEstado(t));
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      switch (accion) {
        case 'oferta':
          return contraoferta(req, res, t);
        case 'acepto':
          return acepto(req, res, t);
        case 'cancelo':
          return cancelo(req, res, t);
        case 'tarea':
          return tarea(req, res, t);
        default:
          return json(res, 404, { error: 'not found' });
      }
    },
    async atenderCuenta(req, res, accion) {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!deps.tieneClave) return json(res, 404, { error: 'not found' });
      if (accion === 'bandeja') return bandeja(req, res);
      if (accion === 'bloqueo') return bloqueo(req, res);
      return json(res, 404, { error: 'not found' });
    },
  };
}
