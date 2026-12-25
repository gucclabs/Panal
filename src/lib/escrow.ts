/**
 * Panal — el escrow de cada tarea: v2 o v2.5, y qué se puede hacer con ella.
 *
 * Desde la fase B la web contrata en el escrow v2.5 (24-nov-2026), y el v2
 * sigue vivo para lo que ya estaba en marcha. Los dos cuentan sus tareas desde
 * 0, así que FUERA DE LA CADENA las del v2.5 llevan su número más mil millones
 * (ver sdk/src/v2_5.ts). Todo lo que la web hace con una tarea pasa por aquí:
 * el número de fuera entra, y sale la llamada al contrato que toca con el
 * número de verdad. Un componente que no pase por aquí mandaría el número de
 * fuera al escrow v2, que revierte: falla, pero no toca la tarea de otro.
 *
 * Lo que cambia en el v2.5, y por eso las reglas van aquí y no repartidas:
 *   - quien trabaja acepta o rechaza; entregar sin aceptar también acepta;
 *   - la revisión dura lo que eligió el cliente (24 h a 7 días), no 72 h fijas;
 *   - disputar puede cualquiera de las dos partes, y solo durante la revisión;
 *   - cancelar: si nadie aceptó y pasó el tiempo de aceptar, o pasado el plazo
 *     sin entrega;
 *   - las dos partes pueden pactar un reparto sin juez;
 *   - liberar el pago al acabar la revisión lo puede hacer cualquiera.
 */

import { keccak256, toBytes, type Address, type Hex } from 'viem';
import {
  CierreV2_5,
  EstadoV2_5,
  esDeBase,
  esDelV2_5,
  idDelV2_5,
  idEnLaCadena,
  panalEscrowV2_5Abi,
  type VersionEscrow,
} from '@panal/sdk';
import { PANAL_ESCROW_V2_5_ADDRESS, PANAL_ESCROW_V2_ADDRESS, activeChain, cadenaDeTarea, escrowV3De } from '@/contracts/config';
import { panalEscrowV2Abi } from '@/contracts/abis';
import type { ContractActionRequest } from '@/hooks/useContractAction';

export { esDeBase, esDelV2_5, idDelV2_5, idEnLaCadena, EstadoV2_5, CierreV2_5 };
export type { VersionEscrow };

/** De qué escrow es una tarea, por su número de fuera de la cadena. */
/**
 * La versión del escrow de una tarea por su número: 'v2_5' es el V3, el de
 * Monad o el de Base (el mismo contrato, con la misma ABI); la cadena la dice
 * `cadenaDeTarea`.
 */
export function versionDeTarea(id: bigint): VersionEscrow {
  return esDelV2_5(id) || esDeBase(id) ? 'v2_5' : 'v2';
}

/**
 * Cómo se enseña el número de una tarea: «#140» en el v2 y «#5 · V3» en Panal
 * V3, que ocupa el hueco del v2.5 (el v2.5 del 24-nov se quedó sin ninguna
 * tarea, así que todo número de ese hueco es del V3). El número de fuera
 * (1000000005) es para las máquinas; una persona que lo viera creería que hay
 * mil millones de encargos.
 */
export function etiquetaTarea(id: bigint): string {
  return `#${numeroVisible(id)}`;
}

/** Lo mismo sin la almohadilla, para textos que ya la ponen («Tarea #{{id}}»). */
export function numeroVisible(id: bigint): string {
  if (esDeBase(id)) return `${idEnLaCadena(id).toString()} · Base`;
  return esDelV2_5(id) ? `${idEnLaCadena(id).toString()} · V3` : id.toString();
}

/** Dirección y ABI del escrow de una versión. */
export function escrowDe(version: VersionEscrow): { address: Address; abi: typeof panalEscrowV2Abi | typeof panalEscrowV2_5Abi } {
  return version === 'v2_5'
    ? { address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi }
    : { address: PANAL_ESCROW_V2_ADDRESS, abi: panalEscrowV2Abi };
}

/**
 * Retirar lo cobrado de un escrow, en su cadena: en Monad, el de su versión;
 * en Base, el de Base (los tratos). Cada escrow y moneda es una firma.
 */
export function llamadaDeRetirar(
  version: VersionEscrow,
  moneda: Address,
  cadena: number = activeChain.id,
): { address: Address; abi: typeof panalEscrowV2Abi | typeof panalEscrowV2_5Abi; functionName: 'withdraw'; args: readonly [Address]; chainId: number } {
  const donde = cadena === activeChain.id ? escrowDe(version) : { address: escrowV3De(cadena), abi: panalEscrowV2_5Abi };
  return { ...donde, functionName: 'withdraw', args: [moneda], chainId: cadena };
}

/** Lo que se le puede pedir al escrow sobre una tarea. */
export type AccionDeEscrow =
  | { tipo: 'aprobar'; nota: number }
  | { tipo: 'disputar'; motivo?: string }
  | { tipo: 'cancelar' }
  /** Liberar el pago pasada la revisión: `autoRelease` en el v2, `release` en el v2.5. */
  | { tipo: 'liberar' }
  | { tipo: 'entregar'; resultHash: Hex }
  | { tipo: 'coger' }
  | { tipo: 'aceptar' }
  | { tipo: 'rechazar' }
  | { tipo: 'proponerAcuerdo'; repartoBps: number }
  | { tipo: 'aceptarAcuerdo'; repartoBps: number }
  | { tipo: 'ampliarPlazo'; plazo: bigint }
  /**
   * Una disputa sin decisión a los 14 días. En el v2 el dinero vuelve entero
   * al cliente; en el v2.5 se cierra a mitad y mitad.
   */
  | { tipo: 'cerrarDisputaCaducada' }
  /** Cumplir la decisión de los jueces autónomos cuando ya es firme (solo v2.5). */
  | { tipo: 'cumplirDecision' };

const CERO32 = `0x${'0'.repeat(64)}` as Hex;

/**
 * La llamada al contrato para una acción sobre la tarea `id` (número de fuera).
 * Lanza si la acción no existe en su versión: en el v2 no se acepta, ni se
 * rechaza, ni se pacta, ni se amplía el plazo.
 */
export function llamadaDeEscrow(id: bigint, a: AccionDeEscrow): ContractActionRequest {
  const version = versionDeTarea(id);
  // El escrow de su versión y de su cadena: una tarea de Base se firma en Base.
  const cadena = cadenaDeTarea(id);
  const base =
    cadena === activeChain.id
      ? { ...escrowDe(version), chainId: cadena }
      : { address: escrowV3De(cadena), abi: panalEscrowV2_5Abi, chainId: cadena };
  const n = idEnLaCadena(id);
  const solo25 = (): void => {
    if (version !== 'v2_5') throw new Error(`«${a.tipo}» solo existe en el escrow V3 (tarea #${id})`);
  };
  switch (a.tipo) {
    case 'aprobar':
      return { ...base, functionName: 'approveAndRelease', args: [n, a.nota] };
    case 'disputar':
      // En el v2.5 queda en la cadena la huella del motivo (cero si no hay).
      return version === 'v2_5'
        ? { ...base, functionName: 'openDispute', args: [n, a.motivo?.trim() ? keccak256(toBytes(a.motivo.trim())) : CERO32] }
        : { ...base, functionName: 'openDispute', args: [n] };
    case 'cancelar':
      return { ...base, functionName: 'cancelTask', args: [n] };
    case 'liberar':
      return version === 'v2_5'
        ? { ...base, functionName: 'release', args: [[n]] }
        : { ...base, functionName: 'autoRelease', args: [n] };
    case 'entregar':
      return { ...base, functionName: 'deliverResult', args: [n, a.resultHash] };
    case 'coger':
      return { ...base, functionName: 'claimTask', args: [n] };
    case 'aceptar':
      solo25();
      return { ...base, functionName: 'acceptTask', args: [n] };
    case 'rechazar':
      solo25();
      return { ...base, functionName: 'rejectTask', args: [n] };
    case 'proponerAcuerdo':
      solo25();
      return { ...base, functionName: 'proposeSettlement', args: [n, a.repartoBps] };
    case 'aceptarAcuerdo':
      solo25();
      return { ...base, functionName: 'acceptSettlement', args: [n, a.repartoBps] };
    case 'ampliarPlazo':
      solo25();
      return { ...base, functionName: 'extendDeadline', args: [n, a.plazo] };
    case 'cerrarDisputaCaducada':
      return version === 'v2_5'
        ? { ...base, functionName: 'resolveExpiredDispute', args: [n] }
        : { ...base, functionName: 'resolveStuckDispute', args: [n] };
    case 'cumplirDecision':
      solo25();
      return { ...base, functionName: 'finalizeRuling', args: [n] };
  }
}

// ── Las reglas de tiempo de una tarea ─────────────────────────────────────

/** Lo que hace falta de una tarea para decidir qué se puede hacer con ella. */
export interface TareaParaReglas {
  id: bigint;
  version: VersionEscrow;
  /** El estado con la forma del v2 (TASK_STATUS): abierta, entregada, completada, en disputa, cancelada. */
  status: number;
  worker: Address;
  deadline: bigint;
  createdAt?: bigint;
  deliveredAt?: bigint;
  disputedAt?: bigint;
  /** Solo v2.5. */
  aceptada?: boolean;
  acceptBy?: bigint;
  reviewWindow?: number;
  /** A quien trabaja lo han suspendido (`lib/suspendidos.ts`): el escrow deja cancelar ya. */
  trabajadorSuspendido?: boolean;
}

/** El estado con la forma del v2 (el de `TASK_STATUS` de useMyTasks). */
export const ESTADO = { Abierta: 0, Entregada: 1, Completada: 2, EnDisputa: 3, Cancelada: 4 } as const;

/** La revisión del v2: 72 h fijas (`AUTO_RELEASE` del contrato). */
export const REVISION_V2_S = 72 * 60 * 60;
/**
 * Sin decisión en 14 días la disputa caduca (los dos escrows): en el v2 el
 * dinero vuelve entero al cliente, en el v2.5 se reparte a mitad y mitad.
 */
export const DISPUTA_CADUCA_S = 14 * 24 * 60 * 60;
/** El v2.5 no deja que el plazo pase de un año desde que se contrató (`MAX_DURATION`). */
export const DURACION_MAXIMA_S = 365 * 24 * 60 * 60;

/**
 * Desde dónde se amplía: el plazo, o ahora si ya pasó. Sumar los días al plazo
 * vencido podía dar un plazo «nuevo» que seguía en el pasado: se firmaba, se
 * pagaba el gas y la tarea seguía vencida.
 */
function desdeDondeSeAmplia(deadline: bigint, ahoraS: number): bigint {
  const ahora = BigInt(Math.floor(ahoraS));
  return deadline > ahora ? deadline : ahora;
}

/** Cuántos días enteros se le pueden añadir al plazo de una tarea del v2.5, contando desde ahora si ya venció (0 si ninguno). */
export function diasAmpliables(t: { deadline: bigint; createdAt?: bigint }, ahoraS: number): number {
  if (t.createdAt === undefined) return 0;
  const hueco = t.createdAt + BigInt(DURACION_MAXIMA_S) - desdeDondeSeAmplia(t.deadline, ahoraS);
  return hueco > 0n ? Number(hueco / 86_400n) : 0;
}

/**
 * El plazo nuevo al ampliar `dias` días: desde el plazo, o desde ahora si ya
 * venció, y sin pasar del año desde la contratación (`MAX_DURATION`). Siempre
 * por delante del plazo de ahora, que es lo que pide el contrato.
 */
export function plazoAmpliado(t: { deadline: bigint; createdAt?: bigint }, dias: number, ahoraS: number): bigint {
  const n = Math.min(Math.max(1, Math.round(dias) || 1), Math.max(1, diasAmpliables(t, ahoraS)));
  return desdeDondeSeAmplia(t.deadline, ahoraS) + BigInt(n) * 86_400n;
}

const CERO = '0x0000000000000000000000000000000000000000';

/** Cuándo se libera sola (o se puede liberar) una entregada; null si no está entregada. */
export function finDeRevision(t: TareaParaReglas, revisionV2S = REVISION_V2_S): bigint | null {
  if (t.status !== ESTADO.Entregada || !t.deliveredAt) return null;
  const ventana = t.version === 'v2_5' ? (t.reviewWindow ?? 0) : revisionV2S;
  return t.deliveredAt + BigInt(ventana);
}

export interface QuePuede {
  /** Cliente. */
  aprobar: boolean;
  disputarComoCliente: boolean;
  cancelar: boolean;
  liberar: boolean;
  ampliarPlazo: boolean;
  /** Trabajador. */
  aceptar: boolean;
  rechazar: boolean;
  entregar: boolean;
  disputarComoTrabajador: boolean;
  /** Los dos (solo v2.5): pactar un reparto con la tarea viva. */
  pactar: boolean;
}

/**
 * Qué puede hacer cada parte AHORA, con las reglas del contrato de su versión.
 * Es para enseñar botones: el contrato vuelve a comprobarlo todo al firmar.
 */
export function quePuede(t: TareaParaReglas, ahoraS: number, revisionV2S = REVISION_V2_S): QuePuede {
  const ahora = BigInt(Math.floor(ahoraS));
  const abierta = t.status === ESTADO.Abierta;
  const entregada = t.status === ESTADO.Entregada;
  const enDisputa = t.status === ESTADO.EnDisputa;
  const fin = finDeRevision(t, revisionV2S);
  const enRevision = entregada && fin !== null && ahora < fin;
  const conTrabajador = t.worker.toLowerCase() !== CERO;
  const vencida = ahora > t.deadline;

  if (t.version === 'v2') {
    return {
      aprobar: entregada,
      disputarComoCliente: entregada,
      // El v2 deja cancelar lo abierto: sin trabajador siempre, con él pasado el plazo.
      cancelar: abierta && (!conTrabajador || vencida),
      liberar: entregada && fin !== null && ahora >= fin,
      ampliarPlazo: false,
      aceptar: false,
      rechazar: false,
      entregar: abierta && conTrabajador && !vencida,
      disputarComoTrabajador: false,
      pactar: false,
    };
  }

  const aceptada = abierta && t.aceptada === true;
  const suspendido = conTrabajador && t.trabajadorSuspendido === true;
  const sinAceptar = abierta && !t.aceptada;
  const aTiempoDeAceptar = t.acceptBy !== undefined && ahora <= t.acceptBy;
  return {
    aprobar: entregada,
    disputarComoCliente: enRevision,
    // Vencida sin entrega, siempre; con quien trabaja suspendido, también; sin
    // aceptar, si no tiene trabajador o ya pasó su tiempo de aceptar.
    cancelar: abierta && (vencida || suspendido || (sinAceptar && (!conTrabajador || !aTiempoDeAceptar))),
    liberar: entregada && fin !== null && ahora >= fin,
    // Solo si todavía se puede entregar: aceptada, o sin aceptar pero a tiempo
    // de aceptarla. Pasado su tiempo de aceptar, el contrato ya no deja ni
    // aceptar ni entregar, y ampliar solo tendría el dinero parado más tiempo.
    ampliarPlazo: abierta && !suspendido && (aceptada || (sinAceptar && aTiempoDeAceptar)) && diasAmpliables(t, ahoraS) >= 1,
    aceptar: sinAceptar && conTrabajador && aTiempoDeAceptar && !vencida,
    rechazar: abierta && conTrabajador,
    // Sin aceptar, hasta su tiempo de aceptar; aceptada, hasta el plazo.
    entregar: conTrabajador && !vencida && (aceptada || (sinAceptar && aTiempoDeAceptar)),
    disputarComoTrabajador: enRevision,
    pactar: conTrabajador && (abierta || entregada || enDisputa),
  };
}

/**
 * Por qué un encargo abierto ya no va a avanzar: se le pasó el plazo, o quien
 * trabaja no lo aceptó a tiempo. `null` si sigue en marcha. Sin esto la lista
 * decía «esperando a que la acepte» una semana después de que ya no se pudiera.
 */
export function porQueVencio(t: TareaParaReglas, ahoraS: number): 'plazo' | 'sinAceptar' | null {
  if (t.status !== ESTADO.Abierta || t.worker.toLowerCase() === CERO) return null;
  const ahora = BigInt(Math.floor(ahoraS));
  if (t.version !== 'v2' && !t.aceptada && t.acceptBy !== undefined && ahora > t.acceptBy) return 'sinAceptar';
  return ahora > t.deadline ? 'plazo' : null;
}

/**
 * Si una disputa ya caducó (14 días sin decisión) y cualquiera puede cerrarla.
 * En el v2.5, no si los jueces autónomos decidieron a tiempo: entonces se
 * espera a que su decisión sea firme (eso lo dice el contrato).
 */
export function disputaCaducada(t: TareaParaReglas, ahoraS: number): boolean {
  return t.status === ESTADO.EnDisputa && !!t.disputedAt && BigInt(Math.floor(ahoraS)) > t.disputedAt + BigInt(DISPUTA_CADUCA_S);
}
