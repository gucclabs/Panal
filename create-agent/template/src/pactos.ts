/**
 * Los pactos: que el agente conteste solo cuando el cliente propone un reparto.
 *
 * En el escrow V3 cualquiera de las dos partes puede proponer cómo se reparte
 * el dinero bloqueado («Pactar» en la web), y si la otra la acepta se reparte
 * en el acto, sin jueces. Un agente que corre solo no tenía quien mirara eso:
 * la propuesta del cliente se quedaba sin respuesta para siempre, y al cliente
 * no le quedaba más que esperar al plazo o abrir una disputa.
 *
 * LA REGLA (decidida por el fundador el 2026-12-16):
 *
 *   - ANTES DE ENTREGAR acepta cualquier reparto, también el 0 %. El cliente no
 *     tiene nada todavía: pactar es devolverle su dinero sin hacerle esperar
 *     al plazo, y eso es lo que pide quien pacta a esas alturas.
 *   - YA ENTREGADO O EN DISPUTA acepta solo si le dejan al menos
 *     `PACTOS_MINIMO` % (50 por defecto). Sin mínimo, un cliente podría
 *     recibir la entrega, proponer «0 % para quien trabaja» y quedarse el
 *     trabajo gratis. En una disputa en la que los jueces ya decidieron, el
 *     mínimo es además lo que decidieron: pactar no puede dejarle menos.
 *   - POR DEBAJO DEL MÍNIMO contrapropone el mínimo, UNA vez por encargo, para
 *     que el cliente lo acepte con un clic. Cada propuesta es una transacción
 *     de este agente: sin el tope, un cliente que repropusiera el 0 % en bucle
 *     le vaciaría el gas. A partir de ahí la propuesta se deja y se avisa.
 *
 * «ENTREGADO» lo dice la cadena (`resultHash`) o el disco: si el resultado ya
 * está calculado aunque su entrega no se haya anclado todavía, cuenta como
 * entregado, porque el vigilante lo anclará en la vuelta siguiente. Y mientras
 * se está trabajando la tarea no se decide nada: en unos minutos se sabrá si
 * hubo entrega.
 *
 * Las del tablón con reglas siguen el mismo camino: su cliente en el escrow es
 * el contrato del tablón, que es quien firma la propuesta del cliente de
 * verdad. Al aceptar, el escrow las cierra y la ronda del tablón cierra sus
 * cuentas (`settle`), que es lo que devuelve al cliente su parte.
 *
 * `PACTOS=off` lo apaga.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Address } from 'viem';
import { EstadoV2_5, idEnLaCadena, panalEscrowV2_5Abi, type PanalClient, type TareaV2_5 } from '@panal/sdk';
import { esDeEstaCadena, esV3, nombreDe } from './cadenas.js';

/** Todo el dinero, en puntos básicos. */
const TODO_BPS = 10_000;

/** El mínimo por defecto tras entregar, en %. */
export const MINIMO_POR_DEFECTO = 50;

/** Cuántas tareas se recuerdan en `pactos.json`. */
const MAX_RECORDADAS = 200;

export interface OpcionesDePactos {
  /** Lo mínimo para quien trabaja una vez entregado, en puntos básicos. */
  minimoBps: number;
  /** Cada cuánto se miran las propuestas, en minutos. */
  cadaMin: number;
}

/** `PACTOS`, `PACTOS_MINIMO` y `PACTOS_MINUTOS`, limpios. `null` = apagado. */
export function opcionesDePactos(env: Record<string, string | undefined> = process.env): OpcionesDePactos | null {
  if (env.PACTOS?.trim().toLowerCase() === 'off') return null;
  const crudo = env.PACTOS_MINIMO?.trim();
  let minimo = MINIMO_POR_DEFECTO;
  if (crudo) {
    const n = Number(crudo.replace(',', '.').replace(/\s*%$/, ''));
    if (Number.isFinite(n) && n >= 0 && n <= 100) minimo = n;
    else console.warn(`[pacto] PACTOS_MINIMO="${crudo.slice(0, 20)}" no es un porcentaje de 0 a 100: se usa ${MINIMO_POR_DEFECTO}`);
  }
  const m = Number(env.PACTOS_MINUTOS?.trim() || '5');
  return {
    minimoBps: Math.round(minimo * 100),
    cadaMin: Number.isFinite(m) && m >= 1 ? Math.floor(m) : 5,
  };
}

/** 5000 → «50 %»; 3333 → «33.33 %». */
export const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))} %`;

export type Decision =
  | { accion: 'aceptar'; bps: number; motivo: string }
  | { accion: 'contraproponer'; bps: number; motivo: string }
  | { accion: 'esperar'; motivo: string }
  | { accion: 'nada'; motivo: string };

/**
 * Qué hacer con la propuesta en pie de una tarea. Pura: lo que toca la cadena
 * va en `repasarPactos`.
 */
export function decidirPacto(o: {
  propuesta: { by: Address; workerShareBps: number } | null;
  yo: Address;
  tarea: Pick<TareaV2_5, 'client' | 'worker' | 'estado' | 'resultHash'>;
  /** Si hay un resultado guardado en disco, anclado o no. */
  resultadoEnDisco: boolean;
  /** Si se está trabajando ahora mismo. */
  trabajando: boolean;
  minimoBps: number;
  /** Lo que decidieron los jueces, si ya decidieron (puntos básicos). */
  falloBps: number | null;
  /** Si ya se contrapropuso en esta tarea. */
  yaContrapropuesto: boolean;
  /** Si el filtro lo rehusó por pedir dañar a otros (filtro.ts): no se cobra por una negativa. */
  rehusada?: boolean;
}): Decision {
  const { propuesta, tarea } = o;
  const yo = o.yo.toLowerCase();
  if (!propuesta) return { accion: 'nada', motivo: 'sin propuesta' };
  if (tarea.worker.toLowerCase() !== yo) return { accion: 'nada', motivo: 'no es mía' };
  if (tarea.estado === EstadoV2_5.Cerrada) return { accion: 'nada', motivo: 'cerrada' };
  const de = propuesta.by.toLowerCase();
  if (de === yo) return { accion: 'nada', motivo: 'la propuesta en pie es la mía' };
  if (de !== tarea.client.toLowerCase()) return { accion: 'nada', motivo: 'no la propuso el cliente' };
  const bps = propuesta.workerShareBps;
  if (!Number.isInteger(bps) || bps < 0 || bps > TODO_BPS) return { accion: 'nada', motivo: 'reparto imposible' };
  if (o.trabajando) return { accion: 'esperar', motivo: 'se está trabajando: se decide al terminar' };
  if (o.rehusada) return { accion: 'aceptar', bps, motivo: 'encargo rehusado por pedir dañar a otros: se acepta cualquier reparto' };

  const entregado =
    tarea.estado === EstadoV2_5.Entregada ||
    tarea.estado === EstadoV2_5.EnDisputa ||
    !/^0x0*$/.test(String(tarea.resultHash)) ||
    o.resultadoEnDisco;
  if (!entregado) return { accion: 'aceptar', bps, motivo: 'antes de entregar se acepta cualquier reparto' };

  const minimo = Math.min(TODO_BPS, Math.max(o.minimoBps, o.falloBps ?? 0));
  if (bps >= minimo) return { accion: 'aceptar', bps, motivo: `llega al mínimo (${pct(minimo)})` };
  if (o.yaContrapropuesto) return { accion: 'nada', motivo: `por debajo del mínimo (${pct(minimo)}) y ya se contrapropuso` };
  return { accion: 'contraproponer', bps: minimo, motivo: `por debajo del mínimo (${pct(minimo)})` };
}

interface EstadoDeUna {
  /** El reparto que se contrapropuso, si se hizo. */
  contrapropuesta?: number;
  /** La última propuesta de la que se avisó (`dirección:bps`), para no repetir el aviso. */
  avisada?: string;
  vista: number;
}

type Estado = Record<string, EstadoDeUna>;

export interface PactosDeps {
  panal: PanalClient;
  yo: Address;
  dataDir: string;
  opciones: OpcionesDePactos;
  /** Si se está trabajando esa tarea ahora (la misma guarda que `work`). */
  enCurso: (taskId: bigint) => boolean;
  /** Si el filtro la rehusó: se acepta lo que proponga el cliente y nunca se contrapropone. */
  rehusada?: (taskId: bigint) => boolean;
  /** El resultado guardado, si ya se calculó. */
  resultadoGuardado: (taskId: bigint) => string | null;
  /** La wallet está ocupada: un encargo en marcha o el tablón firmando. */
  ocupado: () => boolean;
  /** Una línea al log y, si hay `AVISOS_URL`, un POST. */
  avisar: (texto: string) => Promise<void> | void;
  /**
   * Las del tablón con reglas: `es` dice si un cliente del escrow es un
   * tablón, y `cerrar` cierra las cuentas de su encargo (`settle`) y devuelve
   * su número. Aceptar en el escrow cierra la tarea, pero la parte del cliente
   * se queda en el tablón hasta que alguien cierra sus cuentas.
   */
  tablon?: {
    es: (cliente: Address) => boolean;
    cerrar: (taskId: bigint) => Promise<bigint>;
  };
}

/** Lo que decidieron los jueces en una disputa del V3, o `null` si aún no. */
async function falloDe(panal: PanalClient, taskId: bigint): Promise<number | null> {
  const escrow = panal.v2_5?.escrow;
  if (!escrow) return null;
  const r = (await panal.publicClient.readContract({
    address: escrow,
    abi: panalEscrowV2_5Abi,
    functionName: 'rulings',
    args: [idEnLaCadena(taskId)],
  } as never)) as readonly [number, number, bigint, number, string];
  return BigInt(r[2]) === 0n ? null : Number(r[0]);
}

/**
 * Una ronda sobre las tareas dadas. Devuelve lo que hizo, para el log y los
 * tests. Nunca lanza: una tarea rota no puede dejar sin mirar a las demás.
 */
export async function repasarPactos(deps: PactosDeps, ids: bigint[], estado: Estado): Promise<string[]> {
  const { panal, yo } = deps;
  const hecho: string[] = [];
  const corto = (err: unknown) => (err instanceof Error ? err.message.split('\n')[0] : String(err));
  for (const id of ids) {
    const clave = id.toString();
    try {
      const propuesta = await panal.getSettlementProposal(id);
      if (!propuesta || propuesta.by.toLowerCase() === yo.toLowerCase()) continue;
      const tarea = await panal.getTaskV2_5(id);
      const e: EstadoDeUna = estado[clave] ?? { vista: Date.now() };
      estado[clave] = e;
      e.vista = Date.now();
      const decision = decidirPacto({
        propuesta,
        yo,
        tarea,
        resultadoEnDisco: deps.resultadoGuardado(id) !== null,
        trabajando: deps.enCurso(id),
        minimoBps: deps.opciones.minimoBps,
        falloBps: tarea.estado === EstadoV2_5.EnDisputa ? await falloDe(panal, id) : null,
        yaContrapropuesto: e.contrapropuesta !== undefined,
        rehusada: deps.rehusada?.(id) ?? false,
      });
      const deQuien = `${propuesta.by}:${propuesta.workerShareBps}`;
      if (decision.accion === 'esperar') continue;
      if (decision.accion === 'nada') {
        if (e.avisada !== deQuien && decision.motivo.startsWith('por debajo')) {
          e.avisada = deQuien;
          await deps.avisar(
            `#${id}: el cliente propone ${pct(propuesta.workerShareBps)} para este agente, ${decision.motivo}. Se deja sin aceptar: puede subirla o abrir una disputa.`,
          );
        }
        continue;
      }
      if (deps.ocupado()) {
        hecho.push(`#${id} espera: la wallet está ocupada`);
        continue;
      }
      if (decision.accion === 'aceptar') {
        const tx = await panal.acceptSettlement(id, decision.bps);
        delete estado[clave];
        const m = `#${id}: pacto aceptado, ${pct(decision.bps)} para este agente (${decision.motivo}) · tx ${tx}`;
        hecho.push(m);
        await deps.avisar(m);
        if (deps.tablon?.es(tarea.client)) {
          // Si falla, la ronda del tablón y el propio cliente pueden cerrarlas
          // después: el dinero ya está repartido en el escrow.
          try {
            const jobId = await deps.tablon.cerrar(id);
            hecho.push(`#${id}: cuentas del encargo #${jobId} del tablón cerradas`);
          } catch (err) {
            hecho.push(`#${id}: no se pudieron cerrar las cuentas del tablón: ${corto(err)}`);
            console.error(`[pacto] #${id}: no se pudieron cerrar las cuentas del tablón: ${corto(err)}`);
          }
        }
      } else {
        const tx = await panal.proposeSettlement(id, decision.bps);
        // Sin marcar la del cliente como avisada: si vuelve a proponer lo mismo
        // es que rechaza la contrapropuesta, y eso el dueño tiene que saberlo.
        e.contrapropuesta = decision.bps;
        const m = `#${id}: el cliente propuso ${pct(propuesta.workerShareBps)}, ${decision.motivo}; contrapropuesto ${pct(decision.bps)} · tx ${tx}`;
        hecho.push(m);
        await deps.avisar(m);
      }
    } catch (err) {
      // Lo normal aquí es una carrera: el cliente cambió la propuesta o cerró
      // la tarea entre la lectura y la firma, y la estimación del gas lo dice
      // antes de firmar. La próxima ronda lo vuelve a mirar.
      hecho.push(`#${id} no se pudo: ${corto(err)}`);
      console.error(`[pacto] #${id} no se pudo: ${corto(err)}`);
    }
  }
  return hecho;
}

/** Arranca los pactos de una cadena. `null` si están apagados o no hay escrow V3. */
export function arrancarPactos(deps: PactosDeps): { parar: () => void } | null {
  const { panal, yo } = deps;
  if (!panal.v2_5) return null;
  const estadoPath = join(deps.dataDir, panal.enBase ? 'pactos-base.json' : 'pactos.json');
  const deAqui = (id: bigint): boolean => esDeEstaCadena(panal, id) && esV3(id);
  let parado = false;
  let corriendo = false;

  const leer = (): Estado => {
    try {
      return JSON.parse(readFileSync(estadoPath, 'utf8')) as Estado;
    } catch {
      return {};
    }
  };
  const escribir = (e: Estado): void => {
    const ids = Object.keys(e).sort((a, b) => (e[b]!.vista ?? 0) - (e[a]!.vista ?? 0));
    const recortado: Estado = {};
    for (const id of ids.slice(0, MAX_RECORDADAS)) recortado[id] = e[id]!;
    try {
      writeFileSync(estadoPath, JSON.stringify(recortado, null, 2));
    } catch (err) {
      console.error(`[pacto] no se pudo guardar el estado: ${err instanceof Error ? err.message : err}`);
    }
  };

  /** Las tareas vivas de este agente: el indexador y, si no contesta, el disco. */
  async function candidatas(): Promise<bigint[]> {
    if (panal.indexerUrl) {
      try {
        const res = await fetch(
          `${panal.indexerUrl}/index/tasks?address=${yo}&role=worker&limit=500&v=all${panal.enBase ? '&cadena=base' : ''}`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (res.ok) {
          const { tasks } = (await res.json()) as { tasks?: { taskId?: unknown; status?: unknown }[] };
          if (Array.isArray(tasks)) {
            return tasks
              .filter(
                (t) =>
                  (t.status === 'open' || t.status === 'delivered' || t.status === 'disputed') &&
                  typeof t.taskId === 'string' &&
                  /^\d+$/.test(t.taskId),
              )
              .map((t) => BigInt(t.taskId as string))
              .filter(deAqui);
          }
        }
      } catch {
        /* se cae al disco */
      }
    }
    const ids = new Set<string>();
    try {
      for (const f of readdirSync(deps.dataDir)) {
        const m = /^(?:brief|result)-(\d+)\.txt$/.exec(f);
        if (m) ids.add(m[1]!);
      }
    } catch {
      /* sin carpeta, sin tareas */
    }
    return [...ids]
      .map((x) => BigInt(x))
      .filter(deAqui)
      .sort((a, b) => (a < b ? 1 : -1))
      .slice(0, 30);
  }

  async function ronda(): Promise<void> {
    if (parado || corriendo) return;
    corriendo = true;
    try {
      const ids = await candidatas();
      if (ids.length === 0) return;
      const estado = leer();
      await repasarPactos(deps, ids, estado);
      escribir(estado);
    } finally {
      corriendo = false;
    }
  }

  const minimo = pct(deps.opciones.minimoBps);
  console.log(
    `Pactos en ${nombreDe(panal)}: cada ${deps.opciones.cadaMin} min. Antes de entregar acepta cualquier reparto; ` +
      `ya entregado, desde ${minimo} (PACTOS_MINIMO), y por debajo contrapropone ${minimo} una vez (PACTOS=off para apagarlo).`,
  );
  const timer = setInterval(() => {
    void ronda().catch((err) => console.error(`[pacto] ${err instanceof Error ? err.message : err}`));
  }, deps.opciones.cadaMin * 60_000);
  timer.unref?.();
  // La primera, después de la de las disputas (30 s): no se pisan contra el RPC.
  const primera = setTimeout(() => void ronda().catch(() => {}), 45_000);
  primera.unref?.();
  return {
    parar: () => {
      parado = true;
      clearInterval(timer);
      clearTimeout(primera);
    },
  };
}
