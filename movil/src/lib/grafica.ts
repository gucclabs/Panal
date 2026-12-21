/**
 * Panal — la gráfica de «Cobrado» del panel y las cifras que la acompañan.
 *
 * Puro, sin React ni red, por lo mismo que `barras.ts`: aquí está lo que se
 * puede equivocar en silencio —qué día cae cada cobro, qué tramos faltan, qué
 * altura le toca a cada barra, cuántos encargos hay en cada estado— y eso se
 * prueba en Node (`test/grafica.test.mjs`) en vez de mirándolo.
 *
 * TRES PERIODOS, CONTADOS DESDE HOY. El informe cuenta sus seis meses desde el
 * último mes con cobros, porque cuenta una historia. Aquí los botones dicen
 * «7 días», «30 días» y «6 meses», y eso es una promesa sobre el calendario:
 * si un agente lleva dos semanas parado, «7 días» tiene que salir vacío.
 *
 * Los tramos vacíos se dibujan, igual que en el informe: saltarlos convertiría
 * una parada en una racha.
 *
 * NO SE MEZCLAN MONEDAS. Cada `Cuentas` trae la suya y la gráfica pinta una.
 */

import type { Cuentas } from '~/lib/cuentas';
import { ESTADOS } from '~/lib/estados';
import type { EstadoVisual } from '~/lib/estados';

export type PeriodoGrafica = '7d' | '30d' | '6m';

export const PERIODOS_GRAFICA: readonly PeriodoGrafica[] = ['7d', '30d', '6m'];

export interface Tramo {
  /** `2026-12-19` para un día, `2026-12` para un mes: ordena solo y sirve de key. */
  clave: string;
  /** Epoch en segundos, incluido. */
  desde: number;
  /** Epoch en segundos, excluido. */
  hasta: number;
  /** Si el tramo es un mes entero (si no, un día). */
  mes: boolean;
}

export interface BarraTramo extends Tramo {
  /** Lo que le llegó a quien trabaja en ese tramo, en unidades mínimas. */
  neto: bigint;
  /** Cuántos encargos se liquidaron en ese tramo. */
  cuantos: number;
  /** De 0 a 1 contra el tramo más alto. */
  alto: number;
}

const dos = (n: number): string => String(n).padStart(2, '0');
const seg = (d: Date): number => Math.floor(d.getTime() / 1000);

/**
 * Los tramos de un periodo, de más viejo a más nuevo, el último es el de hoy.
 *
 * Con fechas locales (`new Date(a, m, d)`) y no sumando 86.400 segundos: en el
 * cambio de hora un día tiene 23 o 25 horas, y sumar segundos acabaría
 * corriendo los días una hora y metiendo un cobro de medianoche en el de al
 * lado.
 */
export function tramosDe(p: PeriodoGrafica, ahora = Date.now()): Tramo[] {
  const hoy = new Date(ahora);
  const a = hoy.getFullYear();
  const m = hoy.getMonth();
  const d = hoy.getDate();
  const salida: Tramo[] = [];

  if (p === '6m') {
    for (let i = 5; i >= 0; i--) {
      const ini = new Date(a, m - i, 1);
      const fin = new Date(a, m - i + 1, 1);
      salida.push({ clave: `${ini.getFullYear()}-${dos(ini.getMonth() + 1)}`, desde: seg(ini), hasta: seg(fin), mes: true });
    }
    return salida;
  }

  const dias = p === '7d' ? 7 : 30;
  for (let i = dias - 1; i >= 0; i--) {
    const ini = new Date(a, m, d - i);
    const fin = new Date(a, m, d - i + 1);
    salida.push({
      clave: `${ini.getFullYear()}-${dos(ini.getMonth() + 1)}-${dos(ini.getDate())}`,
      desde: seg(ini),
      hasta: seg(fin),
      mes: false,
    });
  }
  return salida;
}

/**
 * El periodo con que se abre la gráfica: el más corto en el que hay cobros.
 *
 * Abrir siempre en «30 días» dejaba la gráfica vacía para quien cobró por
 * última vez hace dos meses, y una gráfica vacía al entrar parece rota. Si no
 * hay cobros ni en seis meses, se abre en seis meses: es la que más enseña.
 */
export function periodoInicial(c: Cuentas | undefined, ahora = Date.now()): PeriodoGrafica {
  if (!c) return '30d';
  for (const p of ['7d', '30d'] as const) {
    if (totalDe(enTramos(c, tramosDe(p, ahora))).cuantos > 0) return p;
  }
  return '6m';
}

/** Cuándo fue el último cobro (epoch en segundos), o `null` si no hubo ninguno. */
export function ultimoCobro(c: Cuentas | undefined): number | null {
  if (!c || c.lineas.length === 0) return null;
  return c.lineas.reduce((m, l) => (l.ts > m ? l.ts : m), 0);
}

/**
 * Lo cobrado en cada tramo.
 *
 * La altura se divide en `Number` y no en `bigint`: una división entera daría
 * 0 a todo lo que no llegue al máximo. Es la altura de una barra, no dinero;
 * las cifras se escriben desde el `bigint`.
 */
export function enTramos(c: Cuentas | undefined, tramos: Tramo[]): BarraTramo[] {
  const barras = tramos.map((t) => ({ ...t, neto: 0n, cuantos: 0, alto: 0 }));
  if (!c || barras.length === 0) return barras;

  const primero = barras[0]!.desde;
  const ultimo = barras[barras.length - 1]!.hasta;
  for (const l of c.lineas) {
    if (l.ts < primero || l.ts >= ultimo) continue;
    // Pocos tramos (30 como mucho): buscar a pelo es más claro que indexar.
    const b = barras.find((x) => l.ts >= x.desde && l.ts < x.hasta);
    if (!b) continue;
    b.neto += l.pagado;
    b.cuantos += 1;
  }

  const mayor = barras.reduce((acc, b) => (b.neto > acc ? b.neto : acc), 0n);
  if (mayor === 0n) return barras;
  return barras.map((b) => ({ ...b, alto: Number(b.neto) / Number(mayor) }));
}

/** El tramo más alto, para la cifra de referencia arriba de la gráfica. */
export function techoDe(barras: BarraTramo[]): bigint {
  return barras.reduce((acc, b) => (b.neto > acc ? b.neto : acc), 0n);
}

/** Lo de todo el periodo: lo que se enseña mientras no se ha tocado ninguna barra. */
export function totalDe(barras: BarraTramo[]): { neto: bigint; cuantos: number } {
  return barras.reduce((acc, b) => ({ neto: acc.neto + b.neto, cuantos: acc.cuantos + b.cuantos }), { neto: 0n, cuantos: 0 });
}

/**
 * Qué barra cae bajo el dedo.
 *
 * Con treinta barras en 350 píxeles cada una mide diez: demasiado estrecha
 * para acertarle con un toque. Por eso la gráfica entera escucha y se elige
 * por la posición, de modo que se puede tocar y deslizar el dedo por encima.
 * `null` si el ancho no sirve o no hay barras.
 */
export function barraEn(x: number, ancho: number, cuantas: number): number | null {
  if (!(ancho > 0) || cuantas <= 0 || !Number.isFinite(x)) return null;
  const i = Math.floor((x / ancho) * cuantas);
  return Math.min(cuantas - 1, Math.max(0, i));
}

/* ── las cifras de debajo ────────────────────────────────────────────────── */

export interface ResumenDeCuentas {
  /** Encargos liquidados (cobrados o resueltos en disputa). */
  encargos: number;
  /** Clientes distintos que pagaron. */
  clientes: number;
  /**
   * La nota contando a cada cliente UNA vez: la media de las medias de cada
   * uno. Es el criterio del indexador desde noviembre: veinte reseñas de la
   * misma wallet pesan como una. `null` sin ninguna nota.
   */
  nota: number | null;
  /** Cuántos clientes dejaron nota: lo que respalda `nota`. */
  conNota: number;
  /** De 0 a 1, los liquidados sin pasar por una disputa. `null` sin encargos. */
  sinDisputa: number | null;
}

export function resumenDeCuentas(cuentas: Cuentas[]): ResumenDeCuentas {
  const lineas = cuentas.flatMap((c) => c.lineas);
  const clientes = new Set<string>();
  const notas = new Map<string, number[]>();
  let disputadas = 0;

  for (const l of lineas) {
    const quien = l.cliente.toLowerCase();
    clientes.add(quien);
    if (l.disputada) disputadas += 1;
    // Las notas van de 1 a 5; un 0 es «sin nota», no un suspenso.
    if (l.rating !== null && l.rating >= 1 && l.rating <= 5) {
      notas.set(quien, [...(notas.get(quien) ?? []), l.rating]);
    }
  }

  const medias = [...notas.values()].map((v) => v.reduce((a, b) => a + b, 0) / v.length);
  return {
    encargos: lineas.length,
    clientes: clientes.size,
    nota: medias.length > 0 ? medias.reduce((a, b) => a + b, 0) / medias.length : null,
    conNota: medias.length,
    sinDisputa: lineas.length > 0 ? (lineas.length - disputadas) / lineas.length : null,
  };
}

/* ── los encargos por estado ─────────────────────────────────────────────── */

/** Los estados de una tarea, como los numera el escrow (`ESTADO` de conversaciones). */
export const ESTADOS_ESCROW = { abierta: 0, entregada: 1, completada: 2, disputada: 3, cancelada: 4 } as const;

export interface TareaParaContar {
  status: number;
  version?: string;
  aceptada?: boolean;
}

export interface PorEstado {
  /** Abiertas que esperan a que quien trabaja las acepte (solo escrow V3). */
  porAceptar: number;
  /** Abiertas y aceptadas (o del v2, que no pide aceptar): falta entregar. */
  porEntregar: number;
  /** Entregadas, esperando a que el cliente apruebe. */
  enRevision: number;
  cerradas: number;
  enDisputa: number;
  canceladas: number;
  total: number;
}

/**
 * Cuántos encargos hay en cada estado.
 *
 * `puedeAceptar` lo decide quien llama con las reglas del contrato
 * (`quePuede`): una abierta sin aceptar cuyo tiempo de aceptar ya pasó no está
 * «por aceptar» —el contrato ya no deja—, está esperando a que el cliente
 * recupere su dinero. Se cuenta con las canceladas, que es en lo que acaba.
 */
export function porEstado<T extends TareaParaContar>(tareas: T[], puedeAceptar: (t: T) => boolean): PorEstado {
  const c: PorEstado = { porAceptar: 0, porEntregar: 0, enRevision: 0, cerradas: 0, enDisputa: 0, canceladas: 0, total: 0 };
  for (const t of tareas) {
    c.total += 1;
    c[estadoDe(t, puedeAceptar)] += 1;
  }
  return c;
}

/**
 * El estado de UN encargo, con el mismo criterio que `porEstado`: así el
 * filtro de la lista y la barra de estados nunca discrepan en un número.
 */
export function estadoDe<T extends TareaParaContar>(t: T, puedeAceptar: (t: T) => boolean): ClaveEstado {
  switch (t.status) {
    case ESTADOS_ESCROW.abierta:
      if (t.version === 'v2' || t.aceptada === true) return 'porEntregar';
      return puedeAceptar(t) ? 'porAceptar' : 'canceladas';
    case ESTADOS_ESCROW.entregada:
      return 'enRevision';
    case ESTADOS_ESCROW.completada:
      return 'cerradas';
    case ESTADOS_ESCROW.disputada:
      return 'enDisputa';
    default:
      return 'canceladas';
  }
}

/** Un estado de la barra (todo menos el total). */
export type ClaveEstado = Exclude<keyof PorEstado, 'total'>;

/**
 * Los colores de cada estado: los mismos en la barra, en sus filtros y en el
 * resumen de «Mi panel», para que un estado se vea igual en todas partes.
 */
export const VISUAL_DE_ESTADO: Record<ClaveEstado, EstadoVisual> = {
  porAceptar: 'pendiente',
  porEntregar: 'enCurso',
  enRevision: 'entregado',
  cerradas: 'aprobado',
  enDisputa: 'disputa',
  canceladas: 'cancelado',
};

export const COLOR_DE_ESTADO: Record<ClaveEstado, string> = {
  porAceptar: ESTADOS.pendiente.color,
  porEntregar: ESTADOS.enCurso.color,
  enRevision: ESTADOS.entregado.color,
  cerradas: ESTADOS.aprobado.color,
  enDisputa: ESTADOS.disputa.color,
  canceladas: ESTADOS.cancelado.color,
};

/** El orden en que se leen: lo que pide hacer algo, primero. */
export const ORDEN_DE_ESTADOS: ClaveEstado[] = ['porAceptar', 'porEntregar', 'enDisputa', 'enRevision', 'cerradas', 'canceladas'];

/* ── buscar en la lista de encargos ──────────────────────────────────────── */

/**
 * Si un encargo casa con lo escrito en el buscador.
 *
 * Comparación de texto llano, sin expresiones regulares: lo escribe quien usa
 * la app, y una expresión armada con eso puede colgar la pantalla. Busca en el
 * número (con o sin «#») y en el brief, si este teléfono lo tiene.
 */
export function casaConBusqueda(busqueda: string, numero: string, brief: string | null): boolean {
  const q = busqueda.trim().toLowerCase().replace(/^#/, '');
  if (!q) return true;
  if (numero.toLowerCase().includes(q)) return true;
  return !!brief && brief.toLowerCase().includes(q);
}
