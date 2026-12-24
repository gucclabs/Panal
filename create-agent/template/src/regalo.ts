/**
 * ────────────────────────────────────────────────────────────────────────────
 *  El chat de regalo: quien te compra un paquete te escribe gratis un tiempo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * QUÉ ES. Una promoción que enciende quien lleva el agente desde el .env: quien
 * te compre un encargo entre dos fechas tiene `REGALO_DIAS` días de chat gratis
 * contigo (el chat de pago, POST /x402/ask), con un tope de mensajes al día. La
 * firma y su comprobación están en el SDK (`regalo.ts`); aquí se decide QUIÉN
 * tiene derecho y cuánto le queda.
 *
 * SIEMPRE, O POR FECHAS, O LAS DOS. `REGALO_SIEMPRE_DIAS` da esos días por
 * cualquier compra, sin fechas; `REGALO_DIAS`, con sus dos fechas, es la promoción
 * de un evento. Con las dos puestas, a cada compra le toca la que dé más días:
 * nunca se suman.
 *
 * QUIÉN TIENE DERECHO. Una wallet que fue CLIENTE de un encargo tuyo:
 *   - del escrow V3, en Monad o en Base (los del v2 no cuentan);
 *   - para la promoción, creado entre `REGALO_COMPRAS_DESDE` y
 *     `REGALO_COMPRAS_HASTA`, las dos incluidas (fechas UTC);
 *   - CERRADO con dinero para ti: aprobado, liberado al acabar la revisión, o
 *     una disputa o un pacto que te dio una parte.
 * Un encargo abierto, entregado sin aprobar, cancelado, vencido o rechazado no
 * da nada. Si contara al crearlo, bastaría con crear un encargo, cancelarlo y
 * recuperar el dinero para quedarse el regalo.
 *
 * CUÁNTO DURA. Sus días desde que el encargo se cerró. La cadena no guarda
 * cuándo se cerró, así que se toma la fecha del indexador, acotada con lo que sí
 * está en la cadena: no antes de la entrega ni después del fin de la revisión.
 *
 * DE DÓNDE SALE. El indexador dice qué encargos tiene esa wallet contigo, y CADA
 * UNO se vuelve a leer en la cadena antes de dar nada: un indexador equivocado
 * podría como mucho esconder un regalo, nunca inventarlo.
 *
 * LOS TOPES. `REGALO_POR_DIA` mensajes por wallet y día (UTC) y
 * `REGALO_POR_HORA` en total por hora, para que el regalo no se coma el modelo
 * con el que trabajas los encargos de pago. Se guardan en disco: un reinicio no
 * los pone a cero.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress } from 'viem';
import type { Address } from 'viem';
import { CierreV2_5, EstadoV2_5, PRIMER_ID_V2_5, type TareaV2_5 } from '@panal/sdk';

const DIA_S = 86_400;

export interface ConfigRegalo {
  /** Días de chat gratis por cualquier compra, sin fechas. 0 o nada: apagado. */
  siempre?: number;
  /** Los de la promoción, desde que se cerró la compra. 0: no hay promoción. */
  dias: number;
  /** Primer segundo en que una compra cuenta (unix, UTC). */
  desde: number;
  /** Primer segundo en que ya NO cuenta: el día siguiente a `REGALO_COMPRAS_HASTA`. */
  hasta: number;
  /** Mensajes de regalo por wallet y día. */
  porDia: number;
  /** Mensajes de regalo en total por hora. */
  porHora: number;
}

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

function fechaUtc(texto: string, nombre: string): number {
  const m = FECHA.exec(texto.trim());
  if (!m) throw new Error(`${nombre} tiene que ser una fecha AAAA-MM-DD (UTC), y es "${texto}"`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) {
    throw new Error(`${nombre} no es una fecha que exista: "${texto}"`);
  }
  return ms / 1000;
}

function entero(texto: string | undefined, nombre: string, porDefecto: number, min: number, max: number): number {
  if (texto === undefined || texto.trim() === '') return porDefecto;
  if (!/^\d+$/.test(texto.trim())) throw new Error(`${nombre} tiene que ser un número entero, y es "${texto}"`);
  const n = Number(texto.trim());
  if (n < min || n > max) throw new Error(`${nombre} tiene que estar entre ${min} y ${max}, y es ${n}`);
  return n;
}

/**
 * El regalo, del .env. `null` si está apagado (ni `REGALO_DIAS` ni `REGALO_SIEMPRE_DIAS`).
 * Lanza con un mensaje claro si algo está mal escrito: mejor no arrancar que
 * regalar con unas fechas que no son las que se querían.
 */
export function configRegalo(env: Record<string, string | undefined>): ConfigRegalo | null {
  const dias = entero(env.REGALO_DIAS, 'REGALO_DIAS', 0, 0, 365);
  // Un mes como mucho: es un regalo que no caduca nunca solo.
  const siempre = entero(env.REGALO_SIEMPRE_DIAS, 'REGALO_SIEMPRE_DIAS', 0, 0, 31);
  if (dias === 0 && siempre === 0) return null;
  const topes = {
    porDia: entero(env.REGALO_POR_DIA, 'REGALO_POR_DIA', 10, 1, 1000),
    porHora: entero(env.REGALO_POR_HORA, 'REGALO_POR_HORA', 30, 1, 100_000),
  };
  if (dias === 0) return { siempre, dias: 0, desde: 0, hasta: 0, ...topes };
  const desdeTxt = env.REGALO_COMPRAS_DESDE;
  const hastaTxt = env.REGALO_COMPRAS_HASTA;
  if (!desdeTxt?.trim() || !hastaTxt?.trim()) {
    throw new Error('Con REGALO_DIAS hacen falta REGALO_COMPRAS_DESDE y REGALO_COMPRAS_HASTA (AAAA-MM-DD, UTC)');
  }
  const desde = fechaUtc(desdeTxt, 'REGALO_COMPRAS_DESDE');
  const hasta = fechaUtc(hastaTxt, 'REGALO_COMPRAS_HASTA') + DIA_S;
  if (hasta <= desde) throw new Error('REGALO_COMPRAS_HASTA es anterior a REGALO_COMPRAS_DESDE');
  if (hasta - desde > 366 * DIA_S) throw new Error('las compras que dan regalo no pueden abarcar más de un año');
  return { siempre, dias, desde, hasta, ...topes };
}

/** Los días que le tocan a una compra por el día en que se creó. 0: ninguno. */
export function diasDeRegalo(config: ConfigRegalo, creado: number): number {
  const deLaPromocion = config.dias > 0 && creado >= config.desde && creado < config.hasta ? config.dias : 0;
  return Math.max(deLaPromocion, config.siempre ?? 0);
}

/** Un encargo que el indexador dice que la wallet te compró. Sin comprobar todavía. */
export interface CompraVista {
  taskId: bigint;
  /** Cuándo cambió por última vez según el indexador (unix, segundos): para un encargo cerrado, su cierre. */
  cambio: number;
  /** Cuándo se creó, según el indexador. Solo para mirar antes las que más regalo darían. */
  creado?: number;
}

/** El regalo de una wallet. */
export interface Derecho {
  /** Hasta cuándo (unix, segundos). */
  hasta: number;
  /** Mensajes que le quedan hoy. */
  quedanHoy: number;
}

export interface DepsRegalos {
  yo: Address;
  config: ConfigRegalo;
  dataDir: string;
  /** Los encargos que esa wallet te compró, según el indexador. */
  buscar: (cliente: Address) => Promise<CompraVista[]>;
  /** Un encargo leído de la cadena (V3 de Monad o de Base, por su número). */
  leer: (taskId: bigint) => Promise<TareaV2_5 | null>;
  /** Para las pruebas. */
  ahora?: () => number;
}

/** Cierres en los que quien trabajó cobra al menos una parte. */
const CIERRES_CON_PAGO_ENTERO = new Set<CierreV2_5>([CierreV2_5.Aprobada, CierreV2_5.PorTiempo]);
const CIERRES_CON_PARTE = new Set<CierreV2_5>([
  CierreV2_5.Arbitrada,
  CierreV2_5.DisputaCaducada,
  CierreV2_5.Acuerdo,
  CierreV2_5.ArbitradaAutonoma,
]);

/** Si un encargo, leído de la cadena, da regalo a esa wallet; y hasta cuándo. */
export function regaloDeLaTarea(
  t: TareaV2_5,
  cliente: Address,
  yo: Address,
  config: ConfigRegalo,
  cambioSegunIndexador: number,
): number | null {
  if (getAddress(t.client) !== getAddress(cliente) || getAddress(t.worker) !== getAddress(yo)) return null;
  if (t.estado !== EstadoV2_5.Cerrada) return null;
  const pagada =
    CIERRES_CON_PAGO_ENTERO.has(t.cierre) || (CIERRES_CON_PARTE.has(t.cierre) && t.workerShareBps > 0);
  if (!pagada) return null;
  const creado = Number(t.createdAt);
  const dias = diasDeRegalo(config, creado);
  if (dias === 0) return null;
  // Cuándo se cerró: el indexador, acotado con lo que sí dice la cadena.
  const entregado = Number(t.deliveredAt);
  const [min, max] =
    entregado > 0 ? [entregado, entregado + t.reviewWindow] : [creado, Math.max(creado, Number(t.deadline))];
  const cierre = Math.min(Math.max(cambioSegunIndexador, min), max);
  return cierre + dias * DIA_S;
}

interface Contadores {
  /** El día UTC de `usos`, AAAA-MM-DD. */
  dia: string;
  usos: Record<string, number>;
  /** Cuándo se usó cada mensaje de la última hora (unix, segundos). */
  hora: number[];
}

/** Lo que se consulta de cada wallet: lo positivo hasta que caduca, lo negativo un rato. */
interface EnCache {
  hasta: number | null;
  /** Cuándo volver a mirar (unix, segundos). */
  mirarDe: number;
}

/** Cuánto se recuerda que una wallet NO tiene regalo: lo justo para que una compra recién aprobada cuente pronto. */
const SIN_REGALO_S = 120;
/** Cuántos encargos de una wallet se leen de la cadena, como mucho, en cada consulta. */
const MAX_LECTURAS = 5;

export class Regalos {
  private readonly cache = new Map<string, EnCache>();
  private readonly archivo: string;
  private contadores: Contadores;

  constructor(private readonly deps: DepsRegalos) {
    this.archivo = join(deps.dataDir, 'regalos.json');
    this.contadores = this.leerContadores();
  }

  private ahora(): number {
    return this.deps.ahora ? this.deps.ahora() : Math.floor(Date.now() / 1000);
  }

  private diaDe(s: number): string {
    return new Date(s * 1000).toISOString().slice(0, 10);
  }

  private leerContadores(): Contadores {
    try {
      const c = JSON.parse(readFileSync(this.archivo, 'utf8')) as Partial<Contadores>;
      if (typeof c.dia === 'string' && c.usos && typeof c.usos === 'object' && Array.isArray(c.hora)) {
        return { dia: c.dia, usos: { ...c.usos }, hora: c.hora.filter((x) => typeof x === 'number') };
      }
    } catch {
      /* sin archivo: se empieza de cero */
    }
    return { dia: this.diaDe(this.ahora()), usos: {}, hora: [] };
  }

  private guardar(): void {
    try {
      writeFileSync(this.archivo, JSON.stringify(this.contadores));
    } catch (err) {
      console.error(`[regalo] no se pudieron guardar los contadores: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Pone el día y la hora al corriente. */
  private alDia(): void {
    const ahora = this.ahora();
    const hoy = this.diaDe(ahora);
    if (this.contadores.dia !== hoy) this.contadores = { dia: hoy, usos: {}, hora: this.contadores.hora };
    this.contadores.hora = this.contadores.hora.filter((t) => t > ahora - 3600);
  }

  /** Mensajes que le quedan hoy a esa wallet. */
  quedanHoy(cliente: Address): number {
    this.alDia();
    return Math.max(0, this.deps.config.porDia - (this.contadores.usos[getAddress(cliente)] ?? 0));
  }

  /** Si queda hueco en la hora para algún regalo más. */
  hayHueco(): boolean {
    this.alDia();
    return this.contadores.hora.length < this.deps.config.porHora;
  }

  /** Hasta cuándo tiene regalo esa wallet, o `null`. Mira la cadena; con caché. */
  async hasta(cliente: Address): Promise<number | null> {
    const clave = getAddress(cliente);
    const ahora = this.ahora();
    const visto = this.cache.get(clave);
    if (visto && visto.mirarDe > ahora) return visto.hasta !== null && visto.hasta > ahora ? visto.hasta : null;

    let mejor: number | null = null;
    const { config, yo } = this.deps;
    // Las que más lejos llegarían, primero: con el regalo de siempre, cinco compras
    // de 7 días no pueden tapar la de una promoción de 30.
    const llegaria = (c: CompraVista) => c.cambio + diasDeRegalo(config, c.creado ?? c.cambio) * DIA_S;
    const compras = (await this.deps.buscar(clave))
      // Solo el escrow V3 (Monad y Base): el v2 no tiene la información que hace falta.
      .filter((c) => c.taskId >= PRIMER_ID_V2_5)
      .sort((a, b) => llegaria(b) - llegaria(a))
      .slice(0, MAX_LECTURAS);
    for (const c of compras) {
      let t: TareaV2_5 | null = null;
      try {
        t = await this.deps.leer(c.taskId);
      } catch (err) {
        console.error(`[regalo] no se pudo leer #${c.taskId}: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      }
      if (!t) continue;
      const fin = regaloDeLaTarea(t, clave, yo, config, c.cambio);
      if (fin !== null && (mejor === null || fin > mejor)) mejor = fin;
    }
    const vigente = mejor !== null && mejor > ahora ? mejor : null;
    // Con regalo se recuerda una hora (las compras no se deshacen); sin él, dos minutos.
    this.cache.set(clave, { hasta: vigente, mirarDe: ahora + (vigente ? 3600 : SIN_REGALO_S) });
    if (this.cache.size > 10_000) this.cache.delete(this.cache.keys().next().value as string);
    return vigente;
  }

  /** El regalo de esa wallet ahora mismo, con lo que le queda hoy; o `null`. */
  async derecho(cliente: Address): Promise<Derecho | null> {
    const hasta = await this.hasta(cliente);
    if (hasta === null) return null;
    return { hasta, quedanHoy: this.quedanHoy(cliente) };
  }

  /**
   * Gasta un mensaje de regalo. `false` si ya no le quedan hoy o no queda hueco
   * en la hora: entonces no se sirve gratis. Se llama justo antes de servir,
   * DESPUÉS de comprobar la firma, para que una firma falsa no gaste nada.
   */
  gastar(cliente: Address): boolean {
    this.alDia();
    const clave = getAddress(cliente);
    const usados = this.contadores.usos[clave] ?? 0;
    if (usados >= this.deps.config.porDia) return false;
    if (this.contadores.hora.length >= this.deps.config.porHora) return false;
    this.contadores.usos[clave] = usados + 1;
    this.contadores.hora.push(this.ahora());
    this.guardar();
    return true;
  }

  /** Devuelve un mensaje gastado: el agente no llegó a contestar. */
  devolver(cliente: Address): void {
    this.alDia();
    const clave = getAddress(cliente);
    const usados = this.contadores.usos[clave] ?? 0;
    if (usados > 0) this.contadores.usos[clave] = usados - 1;
    this.contadores.hora.pop();
    this.guardar();
  }
}

/**
 * Las compras de una wallet a este agente según el indexador, en Monad y en
 * Base. Si el indexador no contesta, ninguna: sin él no hay regalo, pero el
 * chat de pago sigue funcionando igual.
 */
export async function comprasDelIndexador(indexerUrl: string, cliente: Address, yo: Address): Promise<CompraVista[]> {
  const res = await fetch(
    `${indexerUrl}/index/tasks?address=${getAddress(cliente)}&role=client&limit=200&v=all&cadena=todas`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) throw new Error(`el indexador respondió ${res.status}`);
  const { tasks } = (await res.json()) as { tasks?: { taskId?: unknown; worker?: unknown; status?: unknown; updatedTs?: unknown; createdTs?: unknown }[] };
  if (!Array.isArray(tasks)) return [];
  const mio = yo.toLowerCase();
  return tasks
    .filter(
      (t) =>
        typeof t.taskId === 'string' &&
        /^\d{1,20}$/.test(t.taskId) &&
        typeof t.worker === 'string' &&
        t.worker.toLowerCase() === mio &&
        t.status === 'completed',
    )
    .map((t) => ({
      taskId: BigInt(t.taskId as string),
      cambio: typeof t.updatedTs === 'number' && Number.isFinite(t.updatedTs) ? Math.floor(t.updatedTs) : 0,
      ...(typeof t.createdTs === 'number' && Number.isFinite(t.createdTs) ? { creado: Math.floor(t.createdTs) } : {}),
    }));
}
