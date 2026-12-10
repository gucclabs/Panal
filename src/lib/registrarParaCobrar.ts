/**
 * El alta de quien cobra un trato: una ficha privada en el registro V3.
 *
 * El escrow V3 solo paga a cuentas activas del registro, así que quien cobra
 * tiene que estar ahí. Pero no ha venido a ofrecerse a nadie: su ficha lleva
 * su nombre y su foto, recibe en el buzón de Panal, dice que es una persona y
 * lleva `privado`, que la aparta del mercado (ver `sdk/src/privado.ts`).
 *
 * Y publica su clave de cifrado: sin ella, quien paga no puede cifrarle el
 * encargo, y el trato no se paga en claro.
 *
 * El precio del registro es el del trato, en su moneda: la ficha no se enseña
 * en ningún mercado, así que no anuncia nada, y es un precio que el registro
 * acepta seguro (los mínimos son los mismos que los del escrow).
 */

import type { Address, Hex } from 'viem';
import { importeDeTrato, type TerminosDeTrato } from '@panal/sdk';
import {
  PANAL_REGISTRY_V3_ADDRESS,
  activeChain,
  direccionDeMoneda,
  publicClient,
} from '@/contracts/config';
import { panalRegistryV2Abi } from '@/contracts/abis';
import { composeAgentMetadata } from '@/lib/agentMetadata';
import { esBuzon, extractBotUrl, urlDeBuzon } from '@/lib/botEndpoint';
import { clavePublicaDe, publicarMiClave } from '@/lib/cifrado';
import { reservaParaContrato, type Reserva } from '@/lib/reservaDeGas';

/** Lo que manda quien paga a quien cobra para el gas: alta con foto, aceptar, entregar y retirar. */
export const REGALO_DE_GAS_MON = '0.5';

/** Por debajo de esto, a quien cobra le vendría bien el regalo. */
export const SALDO_JUSTO_WEI = 10n ** 17n; // 0,1 MON

export function fichaParaCobrar(yo: Address, nombre: string, descripcion: string, logo: string): string {
  return composeAgentMetadata({
    name: nombre,
    description: descripcion,
    skills: [],
    botUrl: urlDeBuzon(yo),
    marca: logo ? { logo } : {},
    tipo: 'persona',
    privado: true,
  });
}

/** Si una cuenta puede cobrar ya: activa en el registro V3 y con su clave publicada. */
export async function puedeCobrar(cuenta: Address): Promise<{ registrada: boolean; clave: boolean }> {
  const [registrada, clave] = await Promise.all([
    publicClient
      .readContract({
        address: PANAL_REGISTRY_V3_ADDRESS,
        abi: panalRegistryV2Abi,
        functionName: 'isActiveAgent',
        args: [cuenta],
      })
      .then((v) => v === true)
      .catch(() => false),
    clavePublicaDe(cuenta).then((c) => c !== null),
  ]);
  return { registrada, clave };
}

/**
 * El buzón donde se habla del encargo de un trato ya pagado, o null.
 *
 * Quien cobra se da de alta con el buzón (`fichaParaCobrar`), pero se mira en
 * el REGISTRO, como en el resto de Panal, y no se da por hecho: si su ficha apunta
 * a un servidor propio, ahí nadie lee la conversación, y abrirla sería escribir
 * a nadie. Con el registro inalcanzable también es null: el botón no sale y el
 * panel sigue ahí.
 */
export async function buzonParaConversar(cobra: Address): Promise<string | null> {
  try {
    const ficha = (await publicClient.readContract({
      address: PANAL_REGISTRY_V3_ADDRESS,
      abi: panalRegistryV2Abi,
      functionName: 'getAgent',
      args: [cobra],
    })) as { metadataURI?: string; active?: boolean };
    // Su buzón, el de SU dirección: una ficha que apunte al buzón de otro no
    // desvía la conversación (y el buzón la rechazaría: no es su encargo).
    return ficha.active !== false && esBuzon(extractBotUrl(ficha.metadataURI)) ? urlDeBuzon(cobra) : null;
  } catch {
    return null;
  }
}

function llamadaDeAlta(ficha: string, terminos: TerminosDeTrato) {
  return {
    address: PANAL_REGISTRY_V3_ADDRESS,
    abi: panalRegistryV2Abi,
    functionName: 'registerAgent' as const,
    args: [ficha, importeDeTrato(terminos), direccionDeMoneda(terminos.moneda)] as const,
  };
}

/** Cuánto reservará el alta y cuánto le falta a la wallet. null si no se puede estimar. */
export async function reservaDeAlta(yo: Address, ficha: string, terminos: TerminosDeTrato): Promise<Reserva | null> {
  return reservaParaContrato(publicClient as never, { account: yo, ...llamadaDeAlta(ficha, terminos) } as never);
}

export async function registrarParaCobrar(p: {
  yo: Address;
  ficha: string;
  terminos: TerminosDeTrato;
  /** Si ya está registrada (con otra ficha, o de antes): solo falta la clave. */
  yaRegistrada: boolean;
  escribir: (llamada: {
    address: Address;
    abi: unknown;
    functionName: string;
    args: readonly unknown[];
    chainId: number;
  }) => Promise<Hex>;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: 'registrando' | 'clave') => void;
}): Promise<void> {
  if (!p.yaRegistrada) {
    p.alAvanzar('registrando');
    const tx = await p.escribir({ ...llamadaDeAlta(p.ficha, p.terminos), chainId: activeChain.id });
    const r = await publicClient.waitForTransactionReceipt({ hash: tx });
    if (r.status !== 'success') throw new Error('registerAgent revertido');
  }
  p.alAvanzar('clave');
  await publicarMiClave(p.yo, p.firmar);
}
