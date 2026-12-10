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
 * Si algo falla DESPUÉS de pagar, el dinero está en el escrow y no se pierde:
 * quien pagó puede reenviar el encargo desde su panel, y cancelar si quien
 * cobra no lo acepta a tiempo. Por eso los pasos 4 a 6 no lanzan: devuelven
 * si salieron bien, y la página lo dice (y deja reintentar los archivos).
 */

import { erc20Abi, isAddressEqual, keccak256, parseEventLogs, toBytes, type Address, type Hex } from 'viem';
import {
  REVISION_DE_TRATO_HORAS,
  briefDeTrato,
  cadenaDeTerminos,
  cifrarArchivo,
  cifrarTexto,
  esDelV2_5,
  falloDelPago,
  idDelV2_5,
  idEnLaCadena,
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
import {
  NATIVE_CURRENCY,
  PANAL_ESCROW_V2_5_ADDRESS,
  activeChain,
  direccionDeMoneda,
  publicClient,
} from '@/contracts/config';
import { clavePublicaDe, nombreEnBuzon, publicarMiClave } from '@/lib/cifrado';
import { briefSignMessage, buildBriefUrl, buildUploadUrl, enviarBriefConReintento, urlDeBuzon } from '@/lib/botEndpoint';
import { appendAttachmentsManifest, type Adjunto } from '@/lib/adjuntos';
import { claveDePara, subirAdjuntosGrandes, type AdjuntoGrande, type ProgresoDeArchivoGrande } from '@/lib/archivosGrandes';
import { saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import { tiemposDeEncargo } from '@/lib/monedasDeContratacion';
import { TratoManipulado, apuntarEncargo } from '@/lib/tratos';

/**
 * Lo que tiene quien paga para revisar la entrega antes de que se libere sola.
 * El buzón no da por pagado un trato con más (`falloDelPago`).
 */
export const HORAS_DE_REVISION_DE_TRATO = REVISION_DE_TRATO_HORAS;

/** La dirección de cada moneda de un trato en el escrow V3. */
export function monedasDeTrato(): Record<MonedaDeTrato, Address> {
  return { MON: direccionDeMoneda('MON'), $PANAL: direccionDeMoneda('$PANAL'), USDC: direccionDeMoneda('USDC') };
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
  // Los tratos solo se pagan en el V3; un número de otro escrow no es su pago.
  if (!esDelV2_5(id)) return 'partes';
  const fila = await publicClient.readContract({
    address: PANAL_ESCROW_V2_5_ADDRESS,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTask',
    args: [idEnLaCadena(id)],
  });
  return falloDelPago(
    t,
    tareaV2_5DeLaCadena(id, fila as unknown as Record<string, unknown>),
    monedasDeTrato(),
    activeChain.id,
  );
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
  for (const a of o.pequenos) {
    if (o.hechos.has(a.name)) continue;
    o.alSubir?.({ nombre: a.name, fase: 'subiendo', parte: 0 });
    const res = await fetch(buildUploadUrl(o.base, o.taskId), {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-panal-address': o.yo,
        'x-panal-signature': o.firma,
        'x-panal-filename': encodeURIComponent(a.name),
      },
      body: new Blob([a.bytes]),
    }).catch(() => null);
    if (res?.ok) o.hechos.add(a.name);
    // Con el 503 va el porqué: el antivirus del buzón no contesta (`esAntivirusCaido`).
    else fallo ??= new Error(res ? `HTTP ${res.status}${res.status === 503 ? `: ${(await res.text().catch(() => '')).slice(0, 200)}` : ''}` : 'red');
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
  // Se paga en la cadena acordada y en ninguna otra: lo que aquí se crea es un
  // encargo de esta cadena, y en otra no pagaría el trato.
  if (cadenaDeTerminos(t1) !== activeChain.id) throw new TratoManipulado('formato');
  const abierto = descifrarOferta(acordada.sobre, p.clave, t.id);
  if (!abierto || abierto.descripcion !== p.contenido.descripcion || abierto.nombre !== p.contenido.nombre) {
    throw new TratoManipulado('sobre');
  }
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
  /** Lo que quien paga adjunta: los pequeños en claro (se cifran aquí) y los grandes ya preparados. */
  adjuntos?: Adjunto[];
  grandes?: AdjuntoGrande[];
  alSubir?: AlSubir;
}): Promise<{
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
}> {
  if (p.trato.id !== p.id) throw new TratoManipulado('id');
  await comprobarAntesDePagar(p);
  const { terminos } = p.oferta;
  const importe = importeDeTrato(terminos);
  const moneda = direccionDeMoneda(terminos.moneda);
  const esToken = moneda.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();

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
    const aprobado = (await publicClient.readContract({
      address: moneda,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [p.yo, PANAL_ESCROW_V2_5_ADDRESS],
    })) as bigint;
    if (aprobado < importe) {
      p.alAvanzar('aprobando');
      const tx = await p.escribir({
        address: moneda,
        abi: erc20Abi,
        functionName: 'approve',
        args: [PANAL_ESCROW_V2_5_ADDRESS, importe],
        chainId: activeChain.id,
      });
      const r = await publicClient.waitForTransactionReceipt({ hash: tx });
      if (r.status !== 'success') throw new Error('approve revertido');
    }
  }

  /* 3. pagar */
  p.alAvanzar('pagando');
  const tiempos = tiemposDeEncargo(Date.now() / 1000, terminos.plazoDias * 24, HORAS_DE_REVISION_DE_TRATO);
  const tx = await p.escribir({
    address: PANAL_ESCROW_V2_5_ADDRESS,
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
    chainId: activeChain.id,
  });
  const recibo = await publicClient.waitForTransactionReceipt({ hash: tx });
  if (recibo.status !== 'success') throw new Error('createTask revertido');
  const enLaCadena = parseEventLogs({ abi: panalEscrowV2_5Abi, eventName: 'TaskCreated', logs: recibo.logs })[0]?.args
    ?.taskId;
  if (enLaCadena === undefined) throw new Error('el recibo no trae TaskCreated');
  const taskId = idDelV2_5(enLaCadena);

  /* 4. el encargo, al buzón de quien cobra */
  p.alAvanzar('enviando');
  let enviado = false;
  let firma: Hex | null = null;
  try {
    firma = await p.firmar(briefSignMessage(taskId));
    const res = await enviarBriefConReintento(buildBriefUrl(urlDeBuzon(p.cobra), taskId), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief, address: p.yo, signature: firma }),
    });
    enviado = res.ok;
  } catch {
    enviado = false;
  }

  /* 5. el número, al trato */
  p.alAvanzar('apuntando');
  let apuntado = false;
  try {
    await apuntarEncargo(p.id, taskId);
    apuntado = true;
  } catch {
    apuntado = false;
  }

  /* 6. los archivos, con la misma firma que el encargo */
  const hechos = new Set<string>();
  const subir = async (): Promise<unknown> => {
    if (pequenos.length + grandes.length === 0) return null;
    try {
      firma ??= await p.firmar(briefSignMessage(taskId));
      return await subirAdjuntosDelTrato({ base: urlDeBuzon(p.cobra), taskId, yo: p.yo, firma, pequenos, grandes, hechos, alSubir: p.alSubir });
    } catch (err) {
      return err;
    }
  };
  let falloDeAdjuntos: unknown = null;
  if (pequenos.length + grandes.length > 0) {
    p.alAvanzar('subiendo');
    falloDeAdjuntos = await subir();
  }

  return { taskId, tx, enviado, apuntado, adjuntosSubidos: falloDeAdjuntos === null, falloDeAdjuntos, reintentarAdjuntos: subir };
}
