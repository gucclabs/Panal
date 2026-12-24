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
 *
 * Cada cadena tiene su registro: quien cobra un trato de Base se da de alta en
 * el de Base, y paga el gas en ETH.
 */

import type { Address, Hex } from 'viem';
import { CADENA_BASE, cadenaDeTerminos, importeDeTrato, type TerminosDeTrato } from '@panal/sdk';
import { clienteDe, monedaEn, registroDe } from '@/contracts/config';
import { panalRegistryV2Abi } from '@/contracts/abis';
import { composeAgentMetadata } from '@/lib/agentMetadata';
import { esBuzon, extractBotUrl, urlDeBuzon } from '@/lib/botEndpoint';
import { clavePublicaDe, publicarMiClave } from '@/lib/cifrado';
import { reservaParaContrato, type Reserva } from '@/lib/reservaDeGas';
import { esperarRecibo, oLaQuizaEnviada } from '@/lib/esperarRecibo';

/** Lo que manda quien paga a quien cobra para el gas: alta con foto, aceptar, entregar y retirar. */
export const REGALO_DE_GAS_MON = '0.5';

/** Por debajo de esto, a quien cobra le vendría bien el regalo. */
export const SALDO_JUSTO_WEI = 10n ** 17n; // 0,1 MON

/**
 * Lo mismo en Base, en ETH. El gas de Base es mucho más barato: el alta con
 * foto, aceptar, entregar y retirar no llegan a 0,0001 ETH, y el regalo da
 * para varias veces eso.
 */
export const REGALO_DE_GAS_ETH = '0.0005';
export const SALDO_JUSTO_WEI_BASE = 10n ** 14n; // 0,0001 ETH

/** El regalo de gas en la nativa de una cadena, como texto (para `parseEther`). */
export function regaloDeGas(cadena: number): string {
  return cadena === CADENA_BASE ? REGALO_DE_GAS_ETH : REGALO_DE_GAS_MON;
}

/** Por debajo de cuánto, en la nativa de una cadena, le hace falta el regalo. */
export function saldoJusto(cadena: number): bigint {
  return cadena === CADENA_BASE ? SALDO_JUSTO_WEI_BASE : SALDO_JUSTO_WEI;
}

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

/**
 * Si una cuenta puede cobrar ya en una cadena: activa en el registro de esa
 * cadena y con su clave publicada (la clave es la misma en todas).
 */
export async function puedeCobrar(cuenta: Address, cadena: number): Promise<{ registrada: boolean; clave: boolean }> {
  const [registrada, clave] = await Promise.all([
    clienteDe(cadena)
      .readContract({
        address: registroDe(cadena),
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
export async function buzonParaConversar(cobra: Address, cadena: number): Promise<string | null> {
  try {
    const ficha = (await clienteDe(cadena).readContract({
      address: registroDe(cadena),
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

/** El alta en el registro de la cadena del trato, con su precio en su moneda. */
function llamadaDeAlta(ficha: string, terminos: TerminosDeTrato) {
  const cadena = cadenaDeTerminos(terminos);
  return {
    address: registroDe(cadena),
    abi: panalRegistryV2Abi,
    functionName: 'registerAgent' as const,
    args: [ficha, importeDeTrato(terminos), monedaEn(cadena, terminos.moneda)] as const,
  };
}

/** Cuánto reservará el alta y cuánto le falta a la wallet. null si no se puede estimar. */
export async function reservaDeAlta(yo: Address, ficha: string, terminos: TerminosDeTrato): Promise<Reserva | null> {
  return reservaParaContrato(clienteDe(cadenaDeTerminos(terminos)) as never, { account: yo, ...llamadaDeAlta(ficha, terminos) } as never);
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
    const cadena = cadenaDeTerminos(p.terminos);
    const tx = await p.escribir({ ...llamadaDeAlta(p.ficha, p.terminos), chainId: cadena }).catch(oLaQuizaEnviada);
    const r = await esperarRecibo(cadena, tx);
    if (r.status !== 'success') throw new Error('registerAgent revertido');
  }
  p.alAvanzar('clave');
  await publicarMiClave(p.yo, p.firmar);
}
