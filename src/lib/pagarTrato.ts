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
 *
 * Si algo falla DESPUÉS de pagar, el dinero está en el escrow y no se pierde:
 * quien pagó puede reenviar el encargo desde su panel, y cancelar si quien
 * cobra no lo acepta a tiempo. Por eso los pasos 4 y 5 no lanzan: devuelven
 * si salieron bien, y la página lo dice.
 */

import { erc20Abi, keccak256, parseEventLogs, toBytes, type Address, type Hex } from 'viem';
import {
  REVISION_DE_TRATO_HORAS,
  briefDeTrato,
  cifrarTexto,
  esDelV2_5,
  falloDelPago,
  idDelV2_5,
  idEnLaCadena,
  importeDeTrato,
  panalEscrowV2_5Abi,
  tareaV2_5DeLaCadena,
  type ContenidoDeOferta,
  type FalloDelPago,
  type MonedaDeTrato,
  type OfertaDeTrato,
  type Trato,
} from '@panal/sdk';
import {
  NATIVE_CURRENCY,
  PANAL_ESCROW_V2_5_ADDRESS,
  activeChain,
  direccionDeMoneda,
  publicClient,
} from '@/contracts/config';
import { clavePublicaDe, publicarMiClave } from '@/lib/cifrado';
import { briefSignMessage, buildBriefUrl, enviarBriefConReintento, urlDeBuzon } from '@/lib/botEndpoint';
import { saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import { tiemposDeEncargo } from '@/lib/monedasDeContratacion';
import { apuntarEncargo } from '@/lib/tratos';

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
  return falloDelPago(t, tareaV2_5DeLaCadena(id, fila as unknown as Record<string, unknown>), monedasDeTrato());
}

export type PasoDePago = 'cifrando' | 'aprobando' | 'pagando' | 'enviando' | 'apuntando';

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

export async function pagarTrato(p: {
  id: string;
  oferta: OfertaDeTrato;
  contenido: ContenidoDeOferta;
  yo: Address;
  cobra: Address;
  escribir: Escribir;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: PasoDePago) => void;
}): Promise<{ taskId: bigint; tx: Hex; enviado: boolean; apuntado: boolean }> {
  const { terminos } = p.oferta;
  const importe = importeDeTrato(terminos);
  const moneda = direccionDeMoneda(terminos.moneda);
  const esToken = moneda.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();

  /* 1. cifrar */
  p.alAvanzar('cifrando');
  const suClave = await clavePublicaDe(p.cobra);
  if (!suClave) throw new SinClaveDeQuienCobra();
  const mia = (await publicarMiClave(p.yo, p.firmar)).clave.publica;
  const enClaro = briefDeTrato(p.id, terminos, p.contenido);
  const brief = cifrarTexto(enClaro, [
    { cuenta: p.cobra, clave: suClave },
    { cuenta: p.yo, clave: mia },
  ]);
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
  try {
    const firma = await p.firmar(briefSignMessage(taskId));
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

  return { taskId, tx, enviado, apuntado };
}
