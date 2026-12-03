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
 * turnos y solo entre las dos mismas cuentas, y que el encargo que dice pagar
 * el trato existe en la cadena, es de quien paga a quien cobra y por lo acordado.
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
import type { Task } from './chain.js';
import { TaskStatus } from './chain.js';
import {
  CADUCIDAD_TRATO_DIAS,
  MAX_OFERTAS_TRATO,
  MAX_SOBRE_TRATO,
  MONEDAS_DE_TRATO,
  esIdDeTrato,
  estadoDeTrato,
  falloDeTerminos,
  hashDeOferta,
  importeDeTrato,
  mensajeDeAceptar,
  mensajeDeCancelar,
  mensajeDeOferta,
  partesDe,
  rolContrario,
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

/** El trato como lo ve quien lo pide: con su estado ya calculado, en TODAS las respuestas. */
function conEstado(t: Trato): Trato & { estado: ReturnType<typeof estadoDeTrato> } {
  return { ...t, estado: estadoDeTrato(t) };
}

/* ── el servicio ─────────────────────────────────────────────────────────── */

export interface TratosDeps {
  store: TratosStore;
  /** Lectura de un encargo del escrow (inyectable en las pruebas). */
  fetchTask: (taskId: bigint) => Promise<Task>;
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
    const ahora = Date.now();
    const t: Trato = {
      v: 1,
      id,
      rolDelCreador,
      creador: oferta.de,
      otra: null,
      ofertas: [{ ...oferta, ts: ahora }],
      creado: ahora,
      actualizado: ahora,
    };
    deps.store.guardar(t);
    console.log(`[tratos] nuevo ${id} · ${oferta.terminos.precio} ${oferta.terminos.moneda}`);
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
    console.log(`[tratos] aceptado ${t.id}`);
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
   * Un encargo que no sea de quien paga a quien cobra, por lo acordado y en la
   * moneda acordada, no se apunta, lo mande quien lo mande.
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
    let task: Task;
    try {
      task = await deps.fetchTask(taskId);
    } catch {
      return json(res, 502, { error: 'rpc error' });
    }
    const { paga, cobra } = partesDe(t);
    const acordada = t.ofertas.find((o) => o.n === t.aceptado!.n)!;
    const cuadra =
      !!paga &&
      !!cobra &&
      task.client.toLowerCase() === paga.toLowerCase() &&
      task.worker.toLowerCase() === cobra.toLowerCase() &&
      task.currency.toLowerCase() === deps.monedas[acordada.terminos.moneda].toLowerCase() &&
      task.amount === importeDeTrato(acordada.terminos) &&
      task.status !== TaskStatus.Cancelled;
    if (!cuadra) return json(res, 409, { error: 'task does not match the deal' });
    const ahora = Date.now();
    t.tarea = { taskId: taskId.toString(), ts: ahora };
    t.actualizado = ahora;
    deps.store.guardar(t);
    console.log(`[tratos] pagado ${t.id} · encargo #${taskId}`);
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
