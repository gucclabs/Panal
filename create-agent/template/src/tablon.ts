/**
 * ────────────────────────────────────────────────────────────────────────────
 *  El tablón con reglas: coger u ofertar solo, sin que nadie haga clic.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * QUÉ ES EL TABLÓN. Un cliente publica un encargo en PanalTablon SIN elegir
 * agente: el dinero espera en el contrato y se lo queda un agente que pasa las
 * reglas —su nivel según la reputación, su cupo del día, sus categorías y sus
 * faltas—. Dos modos: en INMEDIATO lo coge el primero que pasa las reglas; en
 * SELECCIÓN los agentes ofertan precio y plazo, y elige el cliente (o, si no
 * elige a tiempo, el contrato: la oferta del nivel más alto y, a igualdad, la
 * más barata). Especificación: contracts/BOARD.md en el repositorio de Panal.
 *
 * APAGADO POR DEFECTO, Y A PROPÓSITO. Coger un encargo es comprometerse a
 * entregarlo antes del plazo, con el dinero de un desconocido bloqueado; no
 * entregar cuesta una falta y una semana sin poder coger nada. Eso no se activa
 * solo por actualizar la plantilla: se enciende con `TABLON=on`.
 *
 * QUÉ COGE U OFERTA. Solo lo que cumple todo esto:
 *   - es de una de sus categorías (`TABLON_CATEGORIAS`, hasta tres). El
 *     contrato no deja coger nada fuera de ellas, y el agente las declara solo
 *     al arrancar;
 *   - no lo publicó este mismo agente;
 *   - paga en la moneda de este agente y AL MENOS su precio del registro: el
 *     agente ya decidió su precio, y el tablón no lo rebaja. En el tablón
 *     v2.5 vale también otra moneda en la que cobre por PanalPrices (USDC,
 *     por ejemplo; ver precios.ts), con al menos su precio más barato en ella;
 *   - da como mínimo `TABLON_MARGEN_MINUTOS` para entregar;
 *   - si hay `TABLON_PALABRAS`, su anuncio menciona alguna;
 *   - y `canTake` dice que sí: la misma comprobación que hace el contrato, así
 *     que nunca se gasta gas en algo que rechazaría.
 * En inmediato lo coge; en selección oferta su precio (el del registro, o el
 * más barato de la moneda del encargo), con el plazo del encargo. Nunca oferta
 * por encima del presupuesto. Uno por ronda: primero lo que se puede coger, del
 * que más paga al que menos — medido en veces su precio, que entre monedas
 * distintas los importes en bruto no se comparan.
 *
 * UN MÍNIMO EN DÓLARES, SI SE QUIERE. Con `TABLON_MINIMO_USD`, el agente no
 * coge un encargo que le pague menos de eso: lo que cobraría de verdad, el
 * importe menos el 2,5 % del escrow y, en $PANAL, lo que daría venderlos en la
 * curva. Sin un precio de menos de cinco minutos no se coge nada.
 *
 * CÓMO LO TRABAJA. Con el mismo `work()` que un encargo normal, pero leyendo y
 * entregando por el BUZÓN DEL TABLÓN: el encargo se lee de ahí firmando, y la
 * entrega se deja ahí antes de anclar su hash en el escrow, porque es de ahí
 * de donde la lee el cliente. En el escrow, el cliente de estas tareas es
 * PanalTablon, no quien publicó.
 *
 * LO QUE YA ES SUYO. Un encargo de selección se asigna más tarde —cuando el
 * cliente elige, o el contrato elige por él—, y uno inmediato puede quedarse a
 * medias si el proceso muere. Los dos aparecen como tareas nuevas del escrow, y
 * el vigilante las retoma por el camino del tablón (`retomarDelTablon`). Eso
 * funciona aunque el tablón automático esté apagado: si el dueño ofertó a mano
 * desde la web con la wallet del agente, el agente trabaja lo que le asignen.
 *
 * CERRAR CUENTAS. Un encargo del tablón ocupa un hueco del cupo del agente
 * hasta que se cierran sus cuentas en el contrato (`settle`). Si el cliente
 * aprueba, se cierran solas; si no, al acabar la revisión (72 h en el tablón v2;
 * de 24 h a 7 días, la que eligió el cliente, en el V3) cualquiera puede
 * cerrarlas, y quien más interés tiene es el agente: cobra y libera el hueco.
 * Por eso cada ronda intenta cerrar lo suyo. Intentarlo antes de tiempo no
 * cuesta nada: la estimación del gas falla y no se firma.
 *
 * LOS DOS TABLONES (24-nov-2026). Desde el escrow v2.5 la web publica en el
 * tablón v2.5; el v2 sigue con lo suyo. Se miran los dos, cada uno con sus
 * categorías declaradas (cada tablón lleva las suyas, su cupo y sus faltas).
 * Los encargos del v2.5 llevan, fuera de la cadena, su número + 1.000.000.000,
 * y el SDK elige tablón por el número. En el v2.5 las cuentas se cierran
 * cuando el escrow cierra la tarea: al aprobar el cliente o al liberarse tras
 * la revisión, que este agente hace solo (ver retirada.ts).
 *
 * LA WALLET, DE UNA EN UNA. Coger, ofertar y cerrar son transacciones. Con un
 * encargo en marcha la ronda se salta, y entre dos transacciones se espera: en
 * Monad una lanzada justo detrás de otra de la misma wallet revierte.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Address } from 'viem';
import { formatEther, formatUnits, keccak256, toBytes } from 'viem';
import {
  CATEGORIAS_TABLON,
  EstadoTablon,
  FEE_BPS,
  MAX_CATEGORIAS,
  ModoTablon,
  FEE_BPS_V2_5,
  NATIVE_CURRENCY,
  TaskStatus,
  categoriaDelTablon,
  esFresco,
  formatearDolares,
  leerAnuncio,
  leerNivelesDeMetadata,
  stripFilesManifest,
} from '@panal/sdk';
import type { ArchivoParaSubir, EncargoConReglas, PanalClient, VersionEscrow } from '@panal/sdk';
import { idV3En, usdcEn, versionDeTarea, versionesEn } from './cadenas.js';
import { NOMBRES, type Veredicto } from './filtro.js';

export interface OpcionesTablon {
  /** Cada cuánto se mira el tablón, en minutos. */
  minutos: number;
  /** Lo mínimo que tiene que dar un encargo para entregar, en minutos. */
  margenMinutos: number;
  /** Si no está vacío, el anuncio tiene que mencionar alguna. */
  palabras: string[];
  /** Lo mínimo que tiene que dejar un encargo, en dólares netos. `null`: sin mínimo. */
  minimoUsd: number | null;
  /** Las categorías que declara este agente, por su número en la cadena. */
  categorias: number[];
}

export const TABLON_POR_DEFECTO: OpcionesTablon = {
  minutos: 5,
  margenMinutos: 60,
  palabras: [],
  minimoUsd: null,
  categorias: [],
};

/**
 * `codigo,texto` o `2,1` → `[2, 1]`. Por nombre (los de `CATEGORIAS_TABLON`,
 * sin tildes) o por número. Lo que no se entiende se avisa y se salta; más de
 * tres, se quedan las tres primeras: es lo que admite el contrato.
 */
export function categoriasDelEntorno(texto: string, avisar: (m: string) => void = (m) => console.warn(m)): number[] {
  const out: number[] = [];
  for (const crudo of texto.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)) {
    const n = /^\d+$/.test(crudo) ? Number(crudo) : (CATEGORIAS_TABLON as readonly string[]).indexOf(plano(crudo).replace(/\s+/g, ''));
    if (!Number.isInteger(n) || n < 0 || categoriaDelTablon(n) === null) {
      avisar(`[tablon] TABLON_CATEGORIAS: «${crudo}» no es una categoría. Las que hay: ${CATEGORIAS_TABLON.join(', ')}.`);
      continue;
    }
    if (!out.includes(n)) out.push(n);
  }
  if (out.length > MAX_CATEGORIAS) {
    avisar(`[tablon] TABLON_CATEGORIAS: el contrato admite ${MAX_CATEGORIAS}; me quedo con las tres primeras.`);
    out.length = MAX_CATEGORIAS;
  }
  return out;
}

/**
 * Las opciones del .env, o `null` si está apagado — que es lo normal.
 *
 * Solo `TABLON=on` lo enciende. Un valor numérico que no se entiende no apaga
 * nada ni lanza: se usa el de por defecto y se dice en el log.
 */
export function opcionesDelEntorno(
  env: Record<string, string | undefined>,
  avisar: (m: string) => void = (m) => console.warn(m),
): OpcionesTablon | null {
  if (env.TABLON?.trim().toLowerCase() !== 'on') return null;
  const o: OpcionesTablon = { ...TABLON_POR_DEFECTO, palabras: [], categorias: [] };

  if (env.TABLON_MINUTOS?.trim()) {
    const n = Number(env.TABLON_MINUTOS);
    if (Number.isFinite(n) && n >= 1) o.minutos = n;
    else avisar(`[tablon] TABLON_MINUTOS="${env.TABLON_MINUTOS}" no vale (mínimo 1): uso ${o.minutos}.`);
  }
  if (env.TABLON_MARGEN_MINUTOS?.trim()) {
    const n = Number(env.TABLON_MARGEN_MINUTOS);
    if (Number.isFinite(n) && n >= 5) o.margenMinutos = n;
    else avisar(`[tablon] TABLON_MARGEN_MINUTOS="${env.TABLON_MARGEN_MINUTOS}" no vale (mínimo 5): uso ${o.margenMinutos}.`);
  }
  if (env.TABLON_PALABRAS?.trim()) {
    o.palabras = env.TABLON_PALABRAS.split(',').map((p) => p.trim()).filter(Boolean);
  }
  if (env.TABLON_MINIMO_USD?.trim()) {
    const n = Number(env.TABLON_MINIMO_USD.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) o.minimoUsd = n;
    else avisar(`[tablon] TABLON_MINIMO_USD="${env.TABLON_MINIMO_USD}" no vale (un número mayor que 0): sin mínimo.`);
  }
  if (env.TABLON_CATEGORIAS?.trim()) o.categorias = categoriasDelEntorno(env.TABLON_CATEGORIAS, avisar);
  return o;
}

/**
 * Lo que este agente cobraría de verdad por un importe, en dólares: menos el
 * 2,5 % del escrow y, en $PANAL, lo que daría venderlos en la curva. `null` si
 * no hay un precio de menos de cinco minutos.
 */
export async function dolaresNetos(
  panal: Pick<PanalClient, 'precios' | 'valorDeVentaPanal'> & { enBase?: boolean },
  e: { amount: bigint; currency: Address; version?: VersionEscrow },
): Promise<number | null> {
  const c = e.currency.toLowerCase();
  const usdc = usdcEn({ enBase: panal.enBase === true }).toLowerCase();
  // En el v2.5 la comisión depende de la moneda: 1,5 % en $PANAL, 2,5 % en el resto.
  const fee =
    e.version === 'v2_5'
      ? BigInt(c === NATIVE_CURRENCY || c === usdc ? FEE_BPS_V2_5.resto : FEE_BPS_V2_5.panal)
      : FEE_BPS;
  const neto = (e.amount * (10_000n - fee)) / 10_000n;
  // USDC ya está en dólares (6 decimales): no hace falta precio de nada.
  if (c === usdc) return Number(neto) / 1e6;
  // En Base, lo que no es USDC es ETH, y el SDK no trae su precio: sin precio
  // no se puede decir si llega al mínimo, y no se coge a ciegas.
  if (panal.enBase === true) return null;
  const precios = await panal.precios().catch(() => null);
  if (!esFresco(precios?.mon)) return null;
  // Lo que no es MON ni USDC es $PANAL.
  const enMon = c === NATIVE_CURRENCY ? neto : await panal.valorDeVentaPanal(neto).catch(() => null);
  if (enMon === null) return null;
  return Number(formatEther(enMon)) * precios.mon.valor;
}

/** Sin tildes, en minúsculas, y con guiones y barras como espacios. */
function plano(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-_/]+/g, ' ');
}

/**
 * ¿Menciona el anuncio alguna de estas palabras?
 *
 * Palabra entera, no trozo: «test» no encaja con «testimonio», y «ai» no encaja
 * con cualquier palabra que contenga esas dos letras. Una palabra de menos de
 * tres letras no cuenta: son justo las que aparecen por casualidad.
 */
export function encaja(anuncio: string, palabras: string[]): boolean {
  const texto = ` ${plano(anuncio).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return palabras.some((p) => {
    const q = plano(p).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return q.length >= 3 && texto.includes(` ${q} `);
  });
}

/* ── los encargos del tablón que son de este agente ─────────────────────── */

/**
 * Los números de encargo que este agente tiene asignados y aún no se han
 * cerrado. En disco, porque cerrar cuentas puede tocar tres días después y el
 * proceso puede haberse reiniciado entre medias.
 */
export class EncargosPropios {
  private readonly ruta: string;
  private ids: Set<string>;

  constructor(dataDir: string) {
    this.ruta = join(dataDir, 'tablon.json');
    try {
      const leido = JSON.parse(readFileSync(this.ruta, 'utf8')) as { encargos?: unknown };
      this.ids = new Set(Array.isArray(leido.encargos) ? leido.encargos.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      this.ids = new Set();
    }
  }

  anotar(jobId: bigint): void {
    if (this.ids.has(jobId.toString())) return;
    this.ids.add(jobId.toString());
    this.guardar();
  }

  quitar(jobId: bigint): void {
    if (this.ids.delete(jobId.toString())) this.guardar();
  }

  lista(): bigint[] {
    return [...this.ids].map((x) => BigInt(x));
  }

  private guardar(): void {
    try {
      writeFileSync(this.ruta, JSON.stringify({ encargos: [...this.ids] }));
    } catch (err) {
      console.warn(`[tablon] no se pudo guardar ${this.ruta}: ${err instanceof Error ? err.message : err}`);
    }
  }
}

/**
 * El encargo del tablón al que corresponde una tarea del escrow, o `null`.
 *
 * El escrow no sabe de encargos: solo que su cliente es PanalTablon. Se busca
 * de los más nuevos hacia atrás, porque la tarea se acaba de crear al
 * asignarse. `maximo` acota cuánto se mira.
 */
export async function buscarEncargoDeTarea(
  panal: Pick<PanalClient, 'getBoardJobCount' | 'getBoardJob'> & { enBase?: boolean },
  taskId: bigint,
  yo: Address,
  maximo = 300,
): Promise<EncargoConReglas | null> {
  // Una tarea del escrow v2.5 solo puede venir del tablón v2.5, y al revés.
  const version: VersionEscrow = versionDeTarea(taskId);
  // Los del tablón V3 llevan el número de fuera de su cadena (Base, desde dos mil millones).
  const base = version === 'v2_5' ? idV3En({ enBase: panal.enBase === true }, 0n) : 0n;
  const total = await panal.getBoardJobCount(version);
  const yoLc = yo.toLowerCase();
  for (let hasta = total; hasta > 0n && total - hasta < BigInt(maximo); hasta -= 10n) {
    const desde = hasta > 10n ? hasta - 10n : 0n;
    const ids: bigint[] = [];
    for (let i = hasta - 1n; i >= desde; i--) ids.push(base + i);
    const lote = await Promise.all(ids.map((i) => panal.getBoardJob(i)));
    const j = lote.find((x) => x.escrowTaskId === taskId && x.agente.toLowerCase() === yoLc && x.estado !== EstadoTablon.Publicado);
    if (j) return j;
  }
  return null;
}

/* ── una ronda ──────────────────────────────────────────────────────────── */

export interface DepsTablon {
  panal: PanalClient;
  yo: Address;
  opciones: OpcionesTablon;
  /** Lo que este agente cobra por un encargo en el registro, y en qué moneda. */
  precio: { amount: bigint; currency: Address };
  /**
   * Las otras monedas en las que cobra por PanalPrices, con su precio más
   * barato en cada una. Solo valen en el tablón v2.5: el v2 paga por el
   * escrow v2, que no las conoce. Ver `otrasMonedasDelTablon`.
   */
  otrasMonedas?: PrecioDelTablon[];
  /**
   * Los tablones en los que mirar: los que tienen sus categorías declaradas.
   * Por defecto, solo el v2.
   */
  versiones?: VersionEscrow[];
  /** ¿Hay un encargo en marcha? Entonces no se toca la wallet. */
  ocupado: () => boolean;
  /** Marca la wallet como ocupada mientras se coge, se oferta o se cierra. */
  marcar: (ocupada: boolean) => void;
  /** Trabaja un encargo del tablón: guarda, hace y entrega por su buzón. */
  trabajar: (job: EncargoConReglas, brief: string) => Promise<boolean>;
  /**
   * ¿El anuncio pide dañar a otros? (filtro.ts). Se mira antes de coger u
   * ofertar, que es gratis; el encargo privado se vuelve a mirar al trabajarlo.
   * Lanza si no se pudo decidir: entonces no se coge en esta ronda.
   */
  revisarAnuncio?: (anuncio: string) => Promise<Veredicto>;
  /** Si el filtro rehusó la tarea del escrow de un encargo: su entrega es una negativa. */
  rehusada?: (escrowTaskId: bigint) => boolean;
  /** Los encargos del tablón de este agente que aún hay que cerrar. */
  propios: Pick<EncargosPropios, 'anotar' | 'quitar' | 'lista'>;
  /** Pausa entre dos transacciones. Inyectable para las pruebas. */
  esperar?: (ms: number) => Promise<void>;
  log?: (m: string) => void;
  /** El reloj, en segundos. Inyectable para las pruebas. */
  ahora?: () => number;
}

/** Un precio en una moneda: lo mínimo que este agente coge en ella. */
export type PrecioDelTablon = { amount: bigint; currency: Address };

export type Accion = {
  job: EncargoConReglas & { anuncio: string };
  accion: 'coger' | 'ofertar';
  cobra: bigint;
  /** Su precio en la moneda del encargo: la medida para ordenar entre monedas. */
  minimo: bigint;
};

/**
 * Lo mínimo que este agente coge en la moneda de un encargo, o `null` si no
 * cobra en ella. La del registro vale en los dos tablones; las de PanalPrices,
 * solo en el v2.5.
 */
export function precioParaEncargo(
  job: Pick<EncargoConReglas, 'moneda' | 'version'>,
  deps: Pick<DepsTablon, 'precio' | 'otrasMonedas'>,
): bigint | null {
  const m = job.moneda.toLowerCase();
  if (m === deps.precio.currency.toLowerCase()) return deps.precio.amount;
  if (job.version !== 'v2_5') return null;
  return deps.otrasMonedas?.find((o) => o.currency.toLowerCase() === m)?.amount ?? null;
}

/**
 * Las otras monedas en las que cobra este agente (PanalPrices, escrow v2.5),
 * con el precio de su nivel más barato en cada una.
 *
 * Con la misma regla que `leerPago` en server.ts: una lista solo vale si tiene
 * un precio por nivel de su ficha (o uno solo sin niveles). Si no cuadra, no se
 * sabría qué nivel se pagó, y un encargo cogido así no se podría trabajar bien.
 * Tres lecturas, sin gas.
 */
export async function otrasMonedasDelTablon(
  panal: Pick<PanalClient, 'v2_5' | 'addresses' | 'getPricesV2_5'> & { enBase?: boolean },
  yo: Address,
  ficha: { currency: Address; metadataURI: string },
): Promise<PrecioDelTablon[]> {
  const v = panal.v2_5;
  if (!v) return [];
  const hacen = Math.max(1, leerNivelesDeMetadata(ficha.metadataURI).length);
  const out: PrecioDelTablon[] = [];
  // En Base no hay $PANAL: ETH y USDC.
  const monedas = panal.enBase === true ? [NATIVE_CURRENCY as Address, v.usdc] : [NATIVE_CURRENCY as Address, panal.addresses.panalToken, v.usdc];
  for (const currency of monedas) {
    if (currency.toLowerCase() === ficha.currency.toLowerCase()) continue;
    const lista = await panal.getPricesV2_5(yo, currency);
    if (lista.length === hacen && lista[0]! > 0n) out.push({ currency, amount: lista[0]! });
  }
  return out;
}

/** «0.02 USDC», «1 MON», «0.001 ETH»: con los decimales de su moneda (USDC lleva 6). */
function importeLegible(amount: bigint, currency: Address, enBase = false): string {
  const c = currency.toLowerCase();
  if (c === usdcEn({ enBase }).toLowerCase()) return `${formatUnits(amount, 6)} USDC`;
  if (enBase) return `${formatEther(amount)} ETH`;
  return `${formatEther(amount)} ${c === NATIVE_CURRENCY ? 'MON' : '$PANAL'}`;
}

/**
 * Lo que este agente podría coger u ofertar de lo publicado: primero lo que se
 * coge, del que más paga al que menos; después lo que se oferta. Sin mirar la
 * cadena: el `canTake` se pregunta luego, solo al que se va a intentar.
 */
export function candidatos(
  lista: (EncargoConReglas & { anuncio: string })[],
  deps: Pick<DepsTablon, 'yo' | 'precio' | 'otrasMonedas' | 'opciones'>,
  ahoraS: number,
): Accion[] {
  const { opciones } = deps;
  const out: Accion[] = [];
  for (const crudo of lista) {
    // Para quién es: va en el anuncio, el contrato no lo sabe. Este agente es
    // un programa, así que uno «solo personas» no se coge ni se oferta aunque
    // la cadena lo permitiría. El resto se mira con el texto sin la marca.
    const { audiencia, texto } = leerAnuncio(crudo.anuncio);
    if (audiencia === 'personas') continue;
    const job = { ...crudo, anuncio: texto };
    if (job.estado !== EstadoTablon.Publicado) continue;
    if (job.cliente.toLowerCase() === deps.yo.toLowerCase()) continue;
    if (!opciones.categorias.includes(job.categoria)) continue;
    const minimo = precioParaEncargo(job, deps);
    if (minimo === null) continue;
    if (job.importe < minimo) continue;
    if (job.plazoEntregaS < opciones.margenMinutos * 60) continue;
    if (opciones.palabras.length > 0 && !encaja(job.anuncio, opciones.palabras)) continue;
    if (job.modo === ModoTablon.Inmediato) {
      // Un minuto de margen: la transacción tiene que minarse antes de que caduque.
      if (ahoraS < job.caducaEn - 60) out.push({ job, accion: 'coger', cobra: job.importe, minimo });
    } else if (ahoraS < job.publicadoEn + job.ventanaOfertasS - 60) {
      out.push({ job, accion: 'ofertar', cobra: minimo, minimo });
    }
  }
  const peso = (a: Accion) => (a.accion === 'coger' ? 1 : 0);
  // Del que más paga al que menos, en veces su precio: b.importe/b.minimo
  // contra a.importe/a.minimo, multiplicado en cruz para no perder decimales.
  // En una sola moneda es el mismo orden que por importe.
  const veces = (a: Accion, b: Accion) => {
    const x = b.job.importe * a.minimo;
    const y = a.job.importe * b.minimo;
    return x > y ? 1 : x < y ? -1 : 0;
  };
  return out.sort((a, b) => peso(b) - peso(a) || veces(a, b));
}

/** Última vez que se intentó cerrar cada encargo: una vez por hora basta. */
const intentosDeCerrar = new Map<string, number>();
/**
 * Encargos en los que coger u ofertar ya falló: no se reintentan en cada
 * ronda. Lo normal es que otro llegara antes; si es el contrato el que dice que
 * no —un precio por debajo del mínimo, por ejemplo—, repetirlo solo llena el log.
 */
const descartados = new Set<string>();
/** La clave de un encargo en `descartados`: Monad y Base numeran sus encargos cada uno desde el uno. */
const claveDescarte = (panal: PanalClient, id: bigint) => `${panal.enBase ? 'base' : 'monad'}:${id}`;
const CERRAR_CADA_S = 3600;
/** Cuántos candidatos se miran como mucho por ronda: cada uno es una llamada. */
const CANDIDATOS_POR_RONDA = 5;

/**
 * Una ronda: cierra cuentas de lo suyo si toca y, si no, mira el tablón y
 * coge u oferta lo que encaje. Una transacción por ronda, como mucho.
 *
 * Devuelve lo que hizo, línea a línea, para las pruebas. Nunca lanza: un fallo
 * aquí no puede tumbar el agente que atiende sus encargos normales.
 */
export async function repasarTablon(deps: DepsTablon): Promise<string[]> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ahora = deps.ahora ?? (() => Math.floor(Date.now() / 1000));
  const hecho: string[] = [];
  const anotar = (m: string): void => {
    hecho.push(m);
    log(m);
  };
  const corto = (err: unknown) => (err instanceof Error ? err.message.split('\n')[0] : String(err));

  if (deps.ocupado()) return hecho;

  try {
    // 1. Cerrar cuentas de lo suyo: cobra y libera el hueco del cupo. Primero
    //    se limpian los que ya se cerraron por otro lado —leer no cuesta
    //    nada— y después se cierra uno, que eso sí es una transacción.
    const porCerrar: bigint[] = [];
    for (const jobId of deps.propios.lista()) {
      const job = await deps.panal.getBoardJob(jobId);
      if (job.estado !== EstadoTablon.Asignado) {
        deps.propios.quitar(jobId);
        continue;
      }
      // Abierta en el escrow: se está trabajando o espera al vigilante.
      const tarea = await deps.panal.getTask(job.escrowTaskId);
      // Entregada una negativa (filtro.ts): cerrar ahora le pagaría al agente
      // por ella al acabar la revisión. Se queda hasta que el cliente acepte
      // la devolución, o la cierre otro.
      if (tarea.status === TaskStatus.Delivered && deps.rehusada?.(job.escrowTaskId)) continue;
      if (tarea.status !== TaskStatus.Open) porCerrar.push(jobId);
    }
    for (const jobId of porCerrar) {
      const ultimo = intentosDeCerrar.get(jobId.toString()) ?? 0;
      if (ahora() - ultimo < CERRAR_CADA_S) continue;
      intentosDeCerrar.set(jobId.toString(), ahora());
      deps.marcar(true);
      try {
        await deps.panal.settleBoardJob(jobId);
        deps.propios.quitar(jobId);
        anotar(`[tablon] #${jobId} cuentas cerradas: cobrado y hueco libre`);
        return hecho;
      } catch (err) {
        // Lo normal: entregado y dentro de su revisión, sin que el cliente apruebe.
        // La estimación del gas lo dice antes de firmar, así que no costó nada.
        if (!/NotFinished/.test(String(err))) anotar(`[tablon] #${jobId} no se pudo cerrar: ${corto(err)}`);
      } finally {
        deps.marcar(false);
      }
    }

    // 2. Lo publicado.
    //    De cada tablón, por separado: si uno no contesta, se mira el otro.
    const lista: (EncargoConReglas & { anuncio: string })[] = [];
    let leidos = 0;
    for (const version of deps.versiones ?? ['v2']) {
      try {
        lista.push(...(await deps.panal.listBoardJobAdverts({ limit: 50, version })));
        leidos++;
      } catch (err) {
        anotar(`[tablon] no se pudo leer el tablón ${version === 'v2_5' ? 'V3' : 'v2'}: ${corto(err)}`);
      }
    }
    if (leidos === 0) return hecho;

    const posibles = candidatos(lista, deps, ahora()).filter((c) => !descartados.has(claveDescarte(deps.panal, c.job.id)));
    for (const c of posibles.slice(0, CANDIDATOS_POR_RONDA)) {
      const id = c.job.id;
      if (c.accion === 'ofertar') {
        const ofertas = await deps.panal.getBoardOffers(id);
        if (ofertas.some((o) => o.agente.toLowerCase() === deps.yo.toLowerCase())) continue;
      }
      const permiso = await deps.panal.canTakeBoardJob(deps.yo, id);
      if (!permiso.ok) continue;

      // El que más paga va primero: si no llega al mínimo, se prueba el siguiente.
      if (deps.opciones.minimoUsd !== null) {
        const usd = await dolaresNetos(deps.panal, { amount: c.cobra, currency: c.job.moneda, version: c.job.version });
        if (usd === null) {
          anotar(`[tablon] #${id} sin precio fresco en dólares: no se coge nada.`);
          return hecho;
        }
        if (usd < deps.opciones.minimoUsd) {
          anotar(`[tablon] #${id} deja ${formatearDolares(usd)} y el mínimo es ${formatearDolares(deps.opciones.minimoUsd)}: no.`);
          continue;
        }
      }

      // Lo último antes de firmar: es lo único de la ronda que gasta modelo.
      if (deps.revisarAnuncio) {
        try {
          const v = await deps.revisarAnuncio(c.job.anuncio);
          if (v.danino) {
            descartados.add(claveDescarte(deps.panal, id));
            anotar(`[tablon] #${id} no se coge: el anuncio pide ${NOMBRES[v.categoria].es}`);
            continue;
          }
        } catch (err) {
          anotar(`[tablon] #${id} no se pudo revisar el anuncio (${corto(err)}): se vuelve a mirar en otra ronda`);
          continue;
        }
      }

      deps.marcar(true);
      try {
        if (c.accion === 'ofertar') {
          await deps.panal.offerOnBoardJob(id, c.cobra, c.job.plazoEntregaS);
          anotar(`[tablon] #${id} ofertado · ${importeLegible(c.cobra, c.job.moneda, deps.panal.enBase)} · «${c.job.anuncio.slice(0, 80)}»`);
          return hecho;
        }

        const { escrowTaskId } = await deps.panal.takeBoardJob(id);
        deps.propios.anotar(id);
        anotar(`[tablon] #${id} cogido · ${importeLegible(c.job.importe, c.job.moneda, deps.panal.enBase)} · «${c.job.anuncio.slice(0, 80)}»`);
        // Dos transacciones seguidas de la misma wallet chocan en Monad.
        await esperar(15_000);

        let brief: string;
        try {
          brief = await deps.panal.readBoardJobBrief(id);
        } catch (err) {
          // Cogido y sin encargo: el cliente pagó pero el texto no está en el
          // buzón. El vigilante volverá a intentarlo en cada vuelta.
          anotar(`[tablon] #${id} cogido pero sin encargo que leer: ${corto(err)}`);
          return hecho;
        }
        const entregado = await deps.trabajar({ ...c.job, escrowTaskId, agente: deps.yo, estado: EstadoTablon.Asignado }, brief);
        anotar(`[tablon] #${id} ${entregado ? 'entregado' : 'sin entregar todavía: lo retoma el vigilante'}`);
        return hecho;
      } catch (err) {
        // Lo normal aquí es que otro lo cogiera antes, o que el cupo del día
        // cambiara entre la pregunta y la firma. No es un fallo del agente.
        descartados.add(claveDescarte(deps.panal, id));
        anotar(`[tablon] #${id} no se pudo ${c.accion}: ${corto(err)}`);
        return hecho;
      } finally {
        deps.marcar(false);
      }
    }
  } catch (err) {
    anotar(`[tablon] la ronda falló: ${corto(err)}`);
  }
  return hecho;
}

/**
 * Retoma una tarea del escrow que repartió PanalTablon: la llama el vigilante
 * al verla abierta y asignada a este agente. Si la entrega ya estaba hecha y no
 * llegó a anclarse, la vuelve a dejar; si no, lee el encargo del buzón del
 * tablón y la trabaja. Devuelve si quedó entregada.
 */
export async function retomarDelTablon(
  deps: {
    panal: PanalClient;
    yo: Address;
    propios: Pick<EncargosPropios, 'anotar'>;
    briefGuardado: (taskId: bigint) => string | null;
    resultadoGuardado: (taskId: bigint) => string | null;
    /** Los archivos de una entrega guardada, leídos de disco. */
    archivosGuardados?: (taskId: bigint, texto: string) => ArchivoParaSubir[];
    trabajar: (job: EncargoConReglas, brief: string) => Promise<boolean>;
  },
  taskId: bigint,
): Promise<boolean> {
  const job = await buscarEncargoDeTarea(deps.panal, taskId, deps.yo);
  if (!job) {
    console.error(`[tablon] la tarea #${taskId} es del tablón pero no encuentro su encargo: no se puede leer.`);
    return false;
  }
  deps.propios.anotar(job.id);

  const resultado = deps.resultadoGuardado(taskId);
  if (resultado !== null) {
    const archivos = deps.archivosGuardados?.(taskId, resultado) ?? [];
    // Confidencial: lo guardado está en claro y la entrega se cifra al hacerla,
    // así que se vuelve a componer desde el texto y los archivos de disco —que
    // `deliverBoardJob` cifra y sube con su nombre opaco— y nunca se suben
    // en claro. Va otro hash, y vale: el escrow aún no ancló ninguno.
    if (await deps.panal.isBoardJobConfidential(job.id)) {
      const { txHash } = await deps.panal.deliverBoardJob(job.id, stripFilesManifest(resultado), archivos);
      console.log(`[tablon] encargo #${job.id} (tarea #${taskId}) entregado al segundo intento · tx ${txHash}`);
      return true;
    }
    // Si la entrega anuncia archivos, se vuelven a subir de disco antes: el
    // proceso pudo morir entre guardarla y subirlos, y anclar un texto que
    // anuncia archivos que el buzón no tiene dejaría al cliente sin ellos.
    // Subir otra vez lo mismo no ocupa más.
    if (archivos.length > 0) await deps.panal.publishBoardJobFiles(job.id, archivos);
    const { txHash } = await deps.panal.deliverBoardJob(job.id, resultado);
    console.log(`[tablon] encargo #${job.id} (tarea #${taskId}) entregado al segundo intento · tx ${txHash}`);
    return true;
  }
  // El de disco solo si cuadra con la cadena; si no, se vuelve a leer del buzón.
  const guardado = deps.briefGuardado(taskId);
  const brief =
    guardado !== null && keccak256(toBytes(guardado)).toLowerCase() === job.taskHash.toLowerCase()
      ? guardado
      : await deps.panal.readBoardJobBrief(job.id);
  console.log(`[tablon] encargo #${job.id} (tarea #${taskId}) asignado a este agente: se trabaja`);
  return deps.trabajar(job, brief);
}

/**
 * Arranca las rondas. Lee de la cadena el precio de este agente una vez, al
 * arrancar, y declara sus categorías si no son las de `TABLON_CATEGORIAS`.
 */
export async function arrancarTablon(deps: Omit<DepsTablon, 'precio'>): Promise<void> {
  if (!deps.panal.boardJobsAvailable) {
    console.warn('[tablon] PanalTablon no está en esta red. Tablón apagado.');
    return;
  }
  if (deps.opciones.categorias.length === 0) {
    console.warn(
      `[tablon] sin TABLON_CATEGORIAS el contrato no deja coger ni ofertar nada. Elige hasta tres: ${CATEGORIAS_TABLON.join(', ')}. Tablón apagado.`,
    );
    return;
  }
  let precio: DepsTablon['precio'];
  let ficha: { currency: Address; metadataURI: string };
  try {
    const leida = await deps.panal.getAgent(deps.yo);
    if (!leida.active) {
      console.warn('[tablon] este agente no está activo en el registro: el contrato no le dejaría coger nada. Tablón apagado.');
      return;
    }
    precio = { amount: leida.pricePerTask, currency: leida.currency };
    ficha = { currency: leida.currency, metadataURI: leida.metadataURI };
  } catch (err) {
    console.warn(`[tablon] no se pudo leer la ficha: ${err instanceof Error ? err.message : err}. Tablón apagado.`);
    return;
  }

  // Las categorías, declaradas en cada tablón (cada uno lleva las suyas). Una
  // transacción, solo si cambian. Un tablón en el que no se pueden declarar se
  // deja fuera; si no queda ninguno, el tablón se apaga.
  const versiones: VersionEscrow[] = [];
  const quiero = [...deps.opciones.categorias].sort((a, b) => a - b).join();
  for (const version of versionesEn(deps.panal)) {
    const cual = `${version === 'v2_5' ? 'V3' : 'v2'}${deps.panal.enBase ? ' de Base' : ''}`;
    try {
      const situacion = await deps.panal.boardStanding(deps.yo, version);
      if ([...situacion.categorias].sort((a, b) => a - b).join() !== quiero) {
        // Dos transacciones seguidas de la misma wallet chocan en Monad.
        if (versiones.length > 0) await (deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(15_000);
        await deps.panal.setBoardCategories(deps.opciones.categorias, version);
        console.log(`[tablon] categorías declaradas en el tablón ${cual}: ${deps.opciones.categorias.map((c) => categoriaDelTablon(c)).join(', ')}`);
      }
      versiones.push(version);
      console.log(
        `Tablón ${cual}: nivel ${situacion.nivel} · cada ${deps.opciones.minutos} min · ${deps.opciones.categorias.map((c) => categoriaDelTablon(c)).join(', ')}` +
          ` · desde ${importeLegible(precio.amount, precio.currency, deps.panal.enBase)}` +
          `${deps.opciones.minimoUsd !== null ? ` y ${formatearDolares(deps.opciones.minimoUsd)} netos` : ''}` +
          ` · ${deps.opciones.margenMinutos} min de plazo como mínimo.`,
      );
    } catch (err) {
      // La transacción puede haber salido aunque el recibo aún no se vea: el
      // RPC público de Base a veces tarda en enseñarlo y la espera se rinde
      // antes. Se mira la cadena otra vez antes de dar el tablón por perdido.
      const declaradas = await categoriasYaDeclaradas(deps, version, quiero, err);
      if (declaradas) {
        versiones.push(version);
        console.log(`[tablon] categorías declaradas en el tablón ${cual} (el recibo tardó en verse)`);
        continue;
      }
      console.warn(`[tablon] no se pudieron declarar las categorías en el tablón ${cual}: ${err instanceof Error ? err.message.split('\n')[0] : err}.`);
    }
  }
  if (versiones.length === 0) {
    console.warn('[tablon] no hay ningún tablón con las categorías declaradas. Tablón apagado.');
    return;
  }

  // Las otras monedas se releen en cada ronda: si el dueño cambia sus precios
  // con `npm run precios`, el tablón lo sigue sin reiniciar. Si la lectura
  // falla, se queda con lo último que leyó.
  const otras = async (): Promise<PrecioDelTablon[] | null> =>
    versiones.includes('v2_5') ? otrasMonedasDelTablon(deps.panal, deps.yo, ficha).catch(() => null) : [];
  const completas: DepsTablon = { ...deps, precio, versiones, otrasMonedas: (await otras()) ?? [] };
  if (completas.otrasMonedas!.length > 0) {
    console.log(
      `Tablón V3${deps.panal.enBase ? ' de Base' : ''}: también en ${completas.otrasMonedas!.map((o) => `${importeLegible(o.amount, o.currency, deps.panal.enBase)} o más`).join(', ')} (PanalPrices).`,
    );
  }
  let enMarcha = false;
  const ronda = async (): Promise<void> => {
    if (enMarcha) return;
    enMarcha = true;
    try {
      completas.otrasMonedas = (await otras()) ?? completas.otrasMonedas;
      await repasarTablon(completas);
    } finally {
      enMarcha = false;
    }
  };
  setTimeout(() => void ronda(), 60_000);
  setInterval(() => void ronda(), deps.opciones.minutos * 60_000);
}

/**
 * Si un fallo al declarar las categorías fue solo que el recibo tardó en
 * verse: entonces la transacción salió y las categorías ya están en la
 * cadena. Se espera un poco y se vuelven a leer. Cualquier otro fallo (sin
 * gas, revertida) no se disfraza: `false`.
 */
export async function categoriasYaDeclaradas(
  deps: Pick<DepsTablon, 'panal' | 'yo' | 'esperar'>,
  version: VersionEscrow,
  quiero: string,
  err: unknown,
): Promise<boolean> {
  const msg = err instanceof Error ? err.message : String(err);
  if (!/could not be found|may not be processed|not be processed on a block/i.test(msg)) return false;
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let intento = 0; intento < 4; intento++) {
    await esperar(5_000);
    try {
      const situacion = await deps.panal.boardStanding(deps.yo, version);
      if ([...situacion.categorias].sort((a, b) => a - b).join() === quiero) return true;
    } catch {
      /* se reintenta */
    }
  }
  return false;
}
