/**
 * Pagar un trato aceptado: el mismo encargo del escrow V3 que se hace al
 * contratar a cualquiera, con los términos del trato en vez de los de una ficha.
 *
 * Los pasos, en este orden y sin saltarse ninguno:
 *
 *   1. El encargo se cifra para las dos partes. Quien cobra tiene que haber
 *      publicado su clave (lo hace al registrarse desde el trato); sin ella no
 *      se paga, porque mandarlo en claro sería lo contrario de lo que el trato
 *      promete. Quien paga publica la suya si no lo había hecho.
 *   2. Con token (USDC o $PANAL), `approve` primero si no alcanza lo aprobado.
 *   3. `createTask` con quien cobra, el importe y la moneda acordados.
 *   4. El encargo al buzón de quien cobra (firmado, como siempre).
 *   5. El número del encargo al trato, que el buzón comprueba en la cadena.
 *   6. Los archivos que quien paga adjuntó, si hay: cifrados para los dos y
 *      anunciados en el encargo del paso 1, así que el pago los cubre. Los
 *      grandes (hasta 300 MB) se prepararon al elegirlos (`useAdjuntosDelEncargo`)
 *      y suben cifrados igual a R2.
 *
 * Se paga en la cadena que dice el trato (Monad o Base), con su escrow, sus
 * monedas y su numeración: un encargo de Base lleva fuera de la cadena su
 * número más dos mil millones. En Base, además, el escrow tiene topes hasta la
 * auditoría (por encargo y en total); se miran antes de pedir ninguna firma.
 *
 * Desde que la wallet devuelve el hash del paso 3, el pago se da por ENVIADO:
 * se apunta (`pagosEnCurso.ts`) y se espera a la cadena sin rendirse
 * (`esperarRecibo.ts`). Un RPC que falla o un bloque lento no son «no se pudo
 * pagar», y mientras esté apuntado `pagarTrato` se niega a firmar otro. Si la
 * página se cierra, `retomarPago` sigue desde ahí.
 *
 * Si algo falla DESPUÉS de pagar, el dinero está en el escrow y no se pierde:
 * quien pagó puede reenviar el encargo desde su panel, y cancelar si quien
 * cobra no lo acepta a tiempo. Por eso los pasos 4 a 6 no lanzan: devuelven
 * si salieron bien, y la página lo dice (y deja reintentar los archivos).
 */

import { erc20Abi, isAddressEqual, keccak256, parseEventLogs, toBytes, type Address, type Hex } from 'viem';
import {
  CADENA_BASE,
  REVISION_DE_TRATO_HORAS,
  briefDeTrato,
  cadenaDeTerminos,
  cifrarArchivo,
  cifrarTexto,
  esDeBase,
  esDelV2_5,
  falloDeTopes,
  falloDelPago,
  idDeBase,
  idDelV2_5,
  idEnLaCadena,
  panalEscrowBaseTopesAbi,
  importeDeTrato,
  panalEscrowV2_5Abi,
  tareaV2_5DeLaCadena,
  type ContenidoDeOferta,
  type Destinatario,
  type FalloDelPago,
  type MonedaDeTrato,
  type OfertaDeTrato,
  type Trato,
  comprobarTrato,
  comprobarTratoConClave,
  descifrarOferta,
  estadoDeTrato,
  partesDe,
} from '@panal/sdk';
import { BASE_ENABLED, NATIVE_CURRENCY, activeChain, clienteDe, escrowV3De, monedaEn } from '@/contracts/config';
import { clavePublicaDe, nombreEnBuzon, publicarMiClave } from '@/lib/cifrado';
import { briefSignMessage, buildBriefUrl, enviarBriefConReintento, urlDeBuzon } from '@/lib/botEndpoint';
import { marcarBriefRecibido } from '@/lib/briefRecibido';
import { appendAttachmentsManifest, type Adjunto } from '@/lib/adjuntos';
import { claveDePara, subirAdjuntosGrandes, type AdjuntoGrande, type ProgresoDeArchivoGrande } from '@/lib/archivosGrandes';
import { subirAdjuntos } from '@/lib/subidaDeAdjuntos';
import { getTaskBrief, getTaskSobre, saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import { guardarPendientes, leerPendientes, marcarSubido, olvidarPendientes } from '@/lib/adjuntosPendientes';
import { esperarRecibo, oLaQuizaEnviada } from '@/lib/esperarRecibo';
import { apuntarEnCurso, claveDePagoDeTrato, leerEnCurso, olvidarEnCurso } from '@/lib/pagosEnCurso';
import { tiemposDeEncargo } from '@/lib/monedasDeContratacion';
import { TratoManipulado, apuntarEncargo } from '@/lib/tratos';

/**
 * Lo que tiene quien paga para revisar la entrega antes de que se libere sola.
 * El buzón no da por pagado un trato con más (`falloDelPago`).
 */
export const HORAS_DE_REVISION_DE_TRATO = REVISION_DE_TRATO_HORAS;

/** La dirección de cada moneda de un trato en el escrow V3 de una cadena. */
export function monedasDeTrato(cadena: number = activeChain.id): Partial<Record<MonedaDeTrato, Address>> {
  return cadena === CADENA_BASE
    ? { ETH: monedaEn(cadena, 'ETH'), USDC: monedaEn(cadena, 'USDC') }
    : { MON: monedaEn(cadena, 'MON'), $PANAL: monedaEn(cadena, '$PANAL'), USDC: monedaEn(cadena, 'USDC') };
}

/** Si en esta web se pueden pagar tratos de una cadena: Monad siempre, Base en mainnet. */
export function cadenaDePago(cadena: number): boolean {
  return cadena === activeChain.id || (cadena === CADENA_BASE && BASE_ENABLED);
}

/** El número de fuera de la cadena de un encargo del V3 de una cadena. */
function idDeTrato(cadena: number, enLaCadena: bigint): bigint {
  return cadena === CADENA_BASE ? idDeBase(enLaCadena) : idDelV2_5(enLaCadena);
}

/** Un importe que el escrow de Base no admite ahora: por encima del tope por encargo o del total. */
export class FueraDeLosTopes extends Error {
  readonly tope: 'encargo' | 'total';
  /** Lo que admite: el tope por encargo, o lo que queda hasta el total. */
  readonly cabe: bigint;
  /** En qué moneda (la del trato). */
  readonly moneda: MonedaDeTrato;
  constructor(tope: 'encargo' | 'total', cabe: bigint, moneda: MonedaDeTrato) {
    super(`por encima del tope (${tope})`);
    this.tope = tope;
    this.cabe = cabe;
    this.moneda = moneda;
  }
}

/**
 * Los topes del escrow de Base para una moneda, y lo que admite ahora: null
 * si cabe, o por qué no. En Monad no hay topes.
 */
export async function comprobarTopes(
  cadena: number,
  moneda: Address,
  importe: bigint,
  simbolo: MonedaDeTrato = 'USDC',
): Promise<FueraDeLosTopes | null> {
  if (cadena !== CADENA_BASE) return null;
  const cliente = clienteDe(cadena);
  const escrow = escrowV3De(cadena);
  const [limites, bloqueado] = await Promise.all([
    cliente.readContract({ address: escrow, abi: panalEscrowBaseTopesAbi, functionName: 'limits', args: [moneda] }),
    cliente.readContract({ address: escrow, abi: panalEscrowBaseTopesAbi, functionName: 'held', args: [moneda] }),
  ]);
  const topes = { maxPerTask: limites[0], maxHeld: limites[1] };
  const fallo = falloDeTopes(importe, topes, bloqueado);
  if (!fallo) return null;
  const queda = topes.maxHeld > bloqueado ? topes.maxHeld - bloqueado : 0n;
  return new FueraDeLosTopes(fallo, fallo === 'encargo' ? topes.maxPerTask : queda, simbolo);
}

/**
 * Si el encargo que el buzón apuntó paga de verdad lo acordado, leído de la
 * cadena por cuenta propia: un buzón que mintiera —o al que le hubieran
 * colado un encargo— no puede decirle a nadie que empiece a trabajar. null si
 * todo cuadra.
 */
export async function comprobarPagoDeTrato(t: Trato): Promise<FalloDelPago | null> {
  if (!t.tarea || !/^\d{1,20}$/.test(t.tarea.taskId)) return 'sin-acuerdo';
  const id = BigInt(t.tarea.taskId);
  const acordada = t.aceptado ? t.ofertas.find((o) => o.n === t.aceptado!.n) : undefined;
  if (!acordada) return 'sin-acuerdo';
  // Se lee en la cadena acordada y en su escrow V3, y en ningún otro: un
  // número de otro escrow (o de la otra cadena) no es su pago.
  const cadena = cadenaDeTerminos(acordada.terminos);
  if (!cadenaDePago(cadena)) return 'cadena';
  if (cadena === CADENA_BASE ? !esDeBase(id) : !esDelV2_5(id)) return 'cadena';
  const fila = await clienteDe(cadena).readContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'getTask',
    args: [idEnLaCadena(id)],
  });
  return falloDelPago(t, tareaV2_5DeLaCadena(id, fila as unknown as Record<string, unknown>), monedasDeTrato(cadena), cadena);
}

export type PasoDePago = 'cifrando' | 'aprobando' | 'pagando' | 'enviando' | 'apuntando' | 'subiendo';

/** El `writeContractAsync` de wagmi, con lo justo para no arrastrar sus tipos. */
type Escribir = (llamada: {
  address: Address;
  abi: unknown;
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
  chainId: number;
}) => Promise<Hex>;

export class SinClaveDeQuienCobra extends Error {
  constructor() {
    super('quien cobra no ha publicado su clave');
  }
}

/**
 * Para quién va cifrado el encargo de un trato: quien cobra y quien paga, que
 * publica su clave si aún no lo había hecho (dos firmas, una vez). Lo usa el
 * pago y, antes, quien adjunta un archivo grande: se cifra al elegirlo.
 */
export async function destinatariosDelTrato(
  cobra: Address,
  yo: Address,
  firmar: (mensaje: string) => Promise<Hex>,
): Promise<Destinatario[]> {
  const suClave = await clavePublicaDe(cobra);
  if (!suClave) throw new SinClaveDeQuienCobra();
  return [{ ...suClave, cuenta: cobra }, (await publicarMiClave(yo, firmar)).yo];
}

/** Los grandes que se prepararon para otros destinatarios (otra cuenta conectada, otra clave). */
export class AdjuntosParaOtros extends Error {
  constructor() {
    super('los archivos grandes se prepararon para otra cuenta');
  }
}

/** Ya hay un pago de este trato firmado y sin confirmar: no se firma otro. */
export class PagoEnMarcha extends Error {
  constructor() {
    super('ya hay un pago de este trato en marcha');
  }
}

/**
 * La cadena contestó y este encargo NO se pagó: la transacción revirtió, o en
 * la wallet se cambió por otra (cancelada). Es lo único que se llama «no se
 * pudo pagar» después de firmar.
 */
export class PagoNoHecho extends Error {
  readonly motivo: 'revertido' | 'cancelado';
  constructor(motivo: 'revertido' | 'cancelado') {
    super(`el pago no se hizo (${motivo})`);
    this.motivo = motivo;
  }
}

type AlSubir = (p: { nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number }) => void;

/**
 * Sube los adjuntos del encargo `taskId` al buzón de quien cobra, con la
 * firma con que se dejó el encargo. Los que ya subieron no se repiten.
 * Devuelve `null` si subieron todos, o por qué no.
 */
async function subirAdjuntosDelTrato(o: {
  base: string;
  taskId: bigint;
  yo: Address;
  firma: Hex;
  pequenos: { name: string; bytes: Uint8Array<ArrayBuffer> }[];
  grandes: AdjuntoGrande[];
  hechos: Set<string>;
  alSubir?: AlSubir;
}): Promise<unknown> {
  let fallo: unknown = null;
  // Con su progreso y sus reintentos, como al contratar a un agente: con
  // internet lento un archivo de 20 MB son minutos, y la conexión se corta.
  const pequenos = o.pequenos.filter((a) => !o.hechos.has(a.name));
  if (pequenos.length > 0) {
    const r = await subirAdjuntos({
      botUrl: o.base,
      taskId: o.taskId,
      quien: o.yo,
      firma: o.firma,
      archivos: pequenos,
      alProgresar: (p) => o.alSubir?.({ nombre: p.nombre, fase: 'subiendo', parte: p.total > 0 ? p.enviados / p.total : 0 }),
      alSubir: (nombre) => o.hechos.add(nombre),
    });
    const f = r.fallidos[0];
    // Con el 503 va el porqué: el antivirus del buzón no contesta (`esAntivirusCaido`).
    if (f) fallo = new Error(f.status ? `HTTP ${f.status}${f.detalle ? `: ${f.detalle}` : ''}` : 'red');
  }
  if (o.grandes.length > 0) {
    const r = await subirAdjuntosGrandes({
      base: o.base,
      taskId: o.taskId,
      grandes: o.grandes,
      cabeceras: async () => ({ 'x-panal-address': o.yo, 'x-panal-signature': o.firma }),
      yaSubidos: o.hechos,
      alProgresar: o.alSubir,
    });
    for (const h of r.subidos) o.hechos.add(h);
    if (r.fallo) fallo = r.fallo;
  }
  return fallo;
}

/**
 * Lo último antes de mover dinero, aunque la página ya lo haya mirado: el trato
 * entero otra vez (firmas, papeles, turnos), lo que necesita la clave (cada
 * sobre se abre con ella y quien aceptó sin ofertar trae su prueba), que está
 * aceptado y sin pagar, que quien paga es esta cuenta, que quien cobra es la
 * cuenta que firmó como tal y que lo que se paga es lo aceptado, ni una coma
 * distinta. Si algo no cuadra, lanza y no se pide ninguna firma.
 *
 * Es lo que impide que un buzón comprometido —o un fallo de la página— haga
 * pagar a una cuenta que no es la de la otra persona.
 */
export async function comprobarAntesDePagar(p: {
  trato: Trato;
  clave: string;
  yo: Address;
  cobra: Address;
  oferta: OfertaDeTrato;
  contenido: ContenidoDeOferta;
}): Promise<void> {
  const t = p.trato;
  const motivo = (await comprobarTrato(t, t.id)) ?? comprobarTratoConClave(t, p.clave);
  if (motivo) throw new TratoManipulado(motivo);
  if (estadoDeTrato(t) !== 'aceptado' || !t.aceptado) throw new TratoManipulado('aceptado');
  const partes = partesDe(t);
  if (!partes.paga || !partes.cobra || !isAddressEqual(partes.paga, p.yo) || !isAddressEqual(partes.cobra, p.cobra)) {
    throw new TratoManipulado('otra');
  }
  const acordada = t.ofertas[t.aceptado.n - 1];
  if (!acordada || acordada.n !== p.oferta.n || acordada.firma !== p.oferta.firma || acordada.sobre !== p.oferta.sobre) {
    throw new TratoManipulado('aceptado');
  }
  const t1 = acordada.terminos;
  const t2 = p.oferta.terminos;
  if (t1.precio !== t2.precio || t1.moneda !== t2.moneda || t1.plazoDias !== t2.plazoDias || t1.cadena !== t2.cadena) {
    throw new TratoManipulado('aceptado');
  }
  // Se paga en la cadena acordada y en ninguna otra, y tiene que ser una donde
  // esta web sabe pagar: lo que se crea es un encargo de ESA cadena.
  if (!cadenaDePago(cadenaDeTerminos(t1))) throw new TratoManipulado('formato');
  const abierto = descifrarOferta(acordada.sobre, p.clave, t.id);
  if (!abierto || abierto.descripcion !== p.contenido.descripcion || abierto.nombre !== p.contenido.nombre) {
    throw new TratoManipulado('sobre');
  }
}

/** Cómo quedó un pago hecho. */
export interface PagoHecho {
  taskId: bigint;
  tx: Hex;
  enviado: boolean;
  apuntado: boolean;
  /** Si los archivos adjuntos subieron todos (`true` si no había ninguno). */
  adjuntosSubidos: boolean;
  /** Por qué no subieron, si no subieron (`claveDelFalloAlSubirAdjunto`). */
  falloDeAdjuntos: unknown;
  /** Vuelve a intentar subir los que faltan; `null` si ya subieron todos. */
  reintentarAdjuntos: () => Promise<unknown>;
}

export async function pagarTrato(p: {
  id: string;
  /** El trato entero y su clave: se vuelve a comprobar todo antes de pagar (`comprobarAntesDePagar`). */
  trato: Trato;
  clave: string;
  oferta: OfertaDeTrato;
  contenido: ContenidoDeOferta;
  yo: Address;
  cobra: Address;
  escribir: Escribir;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: PasoDePago) => void;
  /** En cuanto el pago está firmado y mandado, con su hash: ya no se ofrece otro. */
  alEnviar?: (tx: Hex) => void;
  /** Lo que quien paga adjunta: los pequeños en claro (se cifran aquí) y los grandes ya preparados. */
  adjuntos?: Adjunto[];
  grandes?: AdjuntoGrande[];
  alSubir?: AlSubir;
}): Promise<PagoHecho> {
  if (p.trato.id !== p.id) throw new TratoManipulado('id');
  const enCurso = claveDePagoDeTrato(p.id, p.yo);
  if (leerEnCurso(enCurso)) throw new PagoEnMarcha();
  await comprobarAntesDePagar(p);
  const { terminos } = p.oferta;
  const importe = importeDeTrato(terminos);
  const cadena = cadenaDeTerminos(terminos);
  const cliente = clienteDe(cadena);
  const escrow = escrowV3De(cadena);
  const moneda = monedaEn(cadena, terminos.moneda);
  const esToken = moneda.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();
  // Los topes de Base, antes de cifrar ni firmar nada: el escrow lo revertiría.
  const topes = await comprobarTopes(cadena, moneda, importe, terminos.moneda);
  if (topes) throw topes;

  /* 1. cifrar */
  p.alAvanzar('cifrando');
  const para = await destinatariosDelTrato(p.cobra, p.yo, p.firmar);
  const grandes = p.grandes ?? [];
  if (grandes.some((g) => g.para !== claveDePara(para))) throw new AdjuntosParaOtros();
  // Los pequeños se cifran ahora, como al contratar: su hash anunciado es el
  // de los bytes cifrados, que son los que guarda el buzón con nombre opaco.
  const cifrados = (p.adjuntos ?? []).map((a) => {
    const bytes = new Uint8Array(cifrarArchivo(a.bytes, para));
    return { ...a, bytes, hash: keccak256(bytes), size: bytes.byteLength };
  });
  const pequenos = cifrados.map((c) => ({ name: nombreEnBuzon(c.hash), bytes: c.bytes }));
  const enClaro = appendAttachmentsManifest(briefDeTrato(p.id, terminos, p.contenido), [...cifrados, ...grandes]);
  const brief = cifrarTexto(enClaro, para);
  const taskHash = keccak256(toBytes(brief));
  // Caché local, como al contratar: quien pagó ve qué pidió sin descifrar nada.
  saveTaskBrief(taskHash, enClaro);
  saveTaskSobre(taskHash, brief);

  /* 2. approve, si hace falta */
  if (esToken) {
    const aprobado = (await cliente.readContract({
      address: moneda,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [p.yo, escrow],
    })) as bigint;
    if (aprobado < importe) {
      p.alAvanzar('aprobando');
      const tx = await p.escribir({
        address: moneda,
        abi: erc20Abi,
        functionName: 'approve',
        args: [escrow, importe],
        chainId: cadena,
      }).catch(oLaQuizaEnviada);
      const r = await esperarRecibo(cadena, tx);
      if (r.status !== 'success') throw new Error('approve revertido');
    }
  }

  /* 3. pagar */
  p.alAvanzar('pagando');
  const tiempos = tiemposDeEncargo(Date.now() / 1000, terminos.plazoDias * 24, HORAS_DE_REVISION_DE_TRATO);
  // Los archivos pequeños, tal y como se van a subir: si la página se cierra
  // después de pagar, se suben desde esta copia (`retomarPago`, o el panel).
  if (pequenos.length > 0) await guardarPendientes(taskHash, pequenos).catch(() => undefined);
  // Otra vez, justo antes de firmar: el cifrado y el permiso llevan su tiempo,
  // y otra pestaña pudo pagar mientras tanto.
  if (leerEnCurso(enCurso)) throw new PagoEnMarcha();
  const createTask = p.escribir({
    address: escrow,
    abi: panalEscrowV2_5Abi,
    functionName: 'createTask',
    args: [
      {
        worker: p.cobra,
        taskHash,
        deadline: tiempos.deadline,
        acceptWindow: tiempos.acceptWindow,
        reviewWindow: tiempos.reviewWindow,
        currency: moneda,
        amount: importe,
      },
    ],
    value: esToken ? 0n : importe,
    chainId: cadena,
  });
  const tx = await createTask.catch(oLaQuizaEnviada).catch((err: unknown) => {
    void olvidarPendientes(taskHash);
    throw err;
  });
  const ts = Date.now();
  apuntarEnCurso(enCurso, { tx, cadena, ts, taskHash, ...(grandes.length > 0 ? { grandes: grandes.length } : {}) });
  p.alEnviar?.(tx);
  return terminarPago({ ...p, enCurso, cadena, tx, ts, taskHash, brief, pequenos, grandes });
}

/**
 * Sigue un pago que se firmó y del que la página no llegó a ver el final: se
 * cerró, se recargó o la red se fue. No firma ningún pago: espera la cadena,
 * manda el encargo que se guardó al firmar y lo apunta en el trato.
 */
export async function retomarPago(p: {
  id: string;
  yo: Address;
  cobra: Address;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: PasoDePago) => void;
  alSubir?: AlSubir;
}): Promise<PagoHecho | null> {
  const enCurso = claveDePagoDeTrato(p.id, p.yo);
  const e = leerEnCurso(enCurso);
  if (!e) return null;
  p.alAvanzar('pagando');
  const pendientes = await leerPendientes(e.taskHash).catch(() => null);
  return terminarPago({
    ...p,
    enCurso,
    cadena: e.cadena,
    tx: e.tx,
    ts: e.ts,
    taskHash: e.taskHash ?? null,
    brief: getTaskSobre(e.taskHash) ?? getTaskBrief(e.taskHash),
    pequenos: (pendientes?.archivos ?? []).map((a) => ({ name: a.name, bytes: a.bytes })),
    grandes: [],
    grandesPerdidos: e.grandes ?? 0,
  });
}

/** Los archivos grandes no se guardan: tras recargar hay que volver a elegirlos, desde el panel. */
export class GrandesPorElegir extends Error {
  constructor() {
    super('los archivos grandes hay que volver a elegirlos');
  }
}

/** Del hash en adelante: esperar la cadena, el encargo al buzón, el número al trato y los archivos. */
async function terminarPago(p: {
  id: string;
  yo: Address;
  cobra: Address;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: PasoDePago) => void;
  alSubir?: AlSubir;
  enCurso: string;
  cadena: number;
  tx: Hex;
  ts: number;
  taskHash: Hex | null;
  /** El encargo tal y como se ancló. null si este dispositivo ya no lo tiene. */
  brief: string | null;
  pequenos: { name: string; bytes: Uint8Array<ArrayBuffer> }[];
  grandes: AdjuntoGrande[];
  grandesPerdidos?: number;
}): Promise<PagoHecho> {
  const { cadena, tx, brief, pequenos, grandes } = p;
  const escrow = escrowV3De(cadena).toLowerCase();
  // `TxNoAparece` sale de aquí sin borrar lo apuntado: quien paga decide.
  const recibo = await esperarRecibo(cadena, tx, { desde: p.ts });
  // Solo lo que emitió el escrow, y de este encargo.
  const enLaCadena = parseEventLogs({
    abi: panalEscrowV2_5Abi,
    eventName: 'TaskCreated',
    logs: recibo.logs.filter((l) => l.address.toLowerCase() === escrow),
  })[0]?.args?.taskId;
  if (recibo.status !== 'success' || enLaCadena === undefined) {
    olvidarEnCurso(p.enCurso);
    void olvidarPendientes(p.taskHash);
    throw new PagoNoHecho(recibo.status !== 'success' ? 'revertido' : 'cancelado');
  }
  const taskId = idDeTrato(cadena, enLaCadena);

  /* 4. el encargo, al buzón de quien cobra */
  p.alAvanzar('enviando');
  let enviado = false;
  let firma: Hex | null = null;
  try {
    if (brief === null) throw new Error('sin copia del encargo');
    firma = await p.firmar(briefSignMessage(taskId));
    const res = await enviarBriefConReintento(buildBriefUrl(urlDeBuzon(p.cobra), taskId), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief, address: p.yo, signature: firma }),
    });
    enviado = res.ok;
    if (enviado) marcarBriefRecibido(taskId, keccak256(toBytes(brief)));
  } catch {
    enviado = false;
  }

  /* 5. el número, al trato */
  p.alAvanzar('apuntando');
  let apuntado = false;
  try {
    await apuntarEncargo(p.id, taskId);
    apuntado = true;
    // El trato ya lo sabe: no queda nada que retomar.
    olvidarEnCurso(p.enCurso);
  } catch {
    // Sigue apuntado aquí: al volver a la página se intenta otra vez.
    apuntado = false;
  }

  /* 6. los archivos, con la misma firma que el encargo */
  const hechos = new Set<string>();
  const perdidos = p.grandesPerdidos ?? 0;
  const subir = async (): Promise<unknown> => {
    if (pequenos.length + grandes.length === 0) return perdidos > 0 ? new GrandesPorElegir() : null;
    try {
      firma ??= await p.firmar(briefSignMessage(taskId));
      const fallo = await subirAdjuntosDelTrato({ base: urlDeBuzon(p.cobra), taskId, yo: p.yo, firma, pequenos, grandes, hechos, alSubir: p.alSubir });
      if (p.taskHash) for (const h of hechos) await marcarSubido(p.taskHash, h).catch(() => undefined);
      return fallo ?? (perdidos > 0 ? new GrandesPorElegir() : null);
    } catch (err) {
      return err;
    }
  };
  let falloDeAdjuntos: unknown = null;
  if (pequenos.length + grandes.length + perdidos > 0) {
    p.alAvanzar('subiendo');
    falloDeAdjuntos = await subir();
  }

  return { taskId, tx, enviado, apuntado, adjuntosSubidos: falloDeAdjuntos === null, falloDeAdjuntos, reintentarAdjuntos: subir };
}
