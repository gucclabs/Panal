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
 *
 * QUÉ COMPRUEBA
 *
 * Que cada oferta y cada «acepto» llevan la firma de quien dicen, que los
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
  MAX_OFERTAS_TRATO,
  MAX_SOBRE_TRATO,
  MONEDAS_DE_TRATO,
  esAccesoDeTrato,
  esIdDeTrato,
  estadoDeTrato,
  falloDeTerminos,
  falloDelPago,
  hashDeOferta,
  mensajeDeAceptar,
  mensajeDeCancelar,
  mensajeDeOferta,
  rolContrario,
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
/** Cuerpo máximo de un POST: el sobre y algo de margen. */
const MAX_BODY = MAX_SOBRE_TRATO + 4_096;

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
  const t: TerminosDeTrato = { precio: o.precio, moneda: o.moneda as MonedaDeTrato, plazoDias: o.plazoDias };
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

export interface TratosDeps {
  store: TratosStore;
  /** Lectura de un encargo del escrow V3 (inyectable en las pruebas). */
  leerEncargo: (taskId: bigint) => Promise<EncargoLeido>;
  /** La dirección de cada moneda en el escrow V3 (MON = la cero). */
  monedas: Record<MonedaDeTrato, Address>;
  /** Si un número de encargo es del escrow V3 (desde mil millones). */
  esDelV3: (taskId: bigint) => boolean;
}

export interface Tratos {
  /** Atiende `/buzon/trato/:id[/accion]`. El CORS y el límite general ya los puso el buzón. */
  atender(req: IncomingMessage, res: ServerResponse, id: string, accion: string): Promise<void>;
}

export function crearTratos(deps: TratosDeps): Tratos {
  const nuevos = crearLimitador(NUEVOS_POR_HORA, 3_600_000);
  const nuevosEnTotal = crearLimitador(NUEVOS_POR_HORA_EN_TOTAL, 3_600_000);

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
    // El total se cuenta solo con los que llegan hasta aquí: firmar una oferta
    // cuesta algo, mandar basura no debería gastar el cupo de todos.
    if (!nuevosEnTotal.permite('todos')) return json(res, 429, { error: 'too many new deals' });
    const ahora = Date.now();
    const t: Trato = {
      v: 1,
      id,
      rolDelCreador,
      creador: oferta.de,
      otra: null,
      ofertas: [{ ...oferta, ts: ahora }],
      ...(esAccesoDeTrato(cuerpo.verificador) ? { verificador: cuerpo.verificador } : {}),
      creado: ahora,
      actualizado: ahora,
    };
    deps.store.guardar(t);
    console.log(`[tratos] nuevo ${corto(id)}`);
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
    const hash = hashDeOferta(t.id, ultima.n, ultima.de, ultima.rol, ultima.terminos, ultima.sobre);
    const ok = await verifyMessage({
      address: por,
      message: mensajeDeAceptar(t.id, ultima.n, ultima.terminos, hash),
      signature: firma,
    }).catch(() => false);
    if (!ok) return json(res, 403, { error: 'bad signature' });
    const ahora = Date.now();
    t.aceptado = { por, n: ultima.n, firma, ts: ahora };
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
    if (!deps.esDelV3(taskId)) return json(res, 400, { error: 'not a V3 task' });
    let encargo: EncargoLeido;
    try {
      encargo = await deps.leerEncargo(taskId);
    } catch {
      return json(res, 502, { error: 'rpc error' });
    }
    const fallo = falloDelPago(t, encargo, deps.monedas);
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
  };
}
