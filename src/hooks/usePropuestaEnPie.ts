/**
 * La propuesta de pacto que sigue viva en el escrow V3 de un encargo.
 *
 * No caduca: vale después de entregar y después de disputar, y solo se anula
 * proponiendo otra. Quien propuso el 30 % antes de empezar y luego lo entregó
 * todo puede cobrar ese 30 % si el otro lo acepta. Por eso se enseña justo
 * antes de entregar y de disputar, no solo dentro de «Pactar».
 */
import { useReadContract } from 'wagmi';
import { zeroAddress, type Address } from 'viem';
import { panalEscrowV2_5Abi } from '@panal/sdk';
import { cadenaDeTarea, escrowV3De } from '@/contracts/config';
import { idEnLaCadena, versionDeTarea } from '@/lib/escrow';

export interface PropuestaEnPie {
  /** La parte de quien hace el trabajo, en tanto por ciento. */
  pct: number;
  /** Si la hizo quien mira. */
  mia: boolean;
}

export function usePropuestaEnPie(tareaId: bigint, yo: string | null | undefined, activa = true): PropuestaEnPie | null {
  const cadena = cadenaDeTarea(tareaId);
  const deV3 = versionDeTarea(tareaId) === 'v2_5';
  const { data } = useReadContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'proposals',
    args: [deV3 ? idEnLaCadena(tareaId) : 0n],
    chainId: cadena,
    query: { enabled: activa && deV3 && !!yo },
  });
  const d = data as readonly [Address, number] | undefined;
  if (!d || !yo || d[0].toLowerCase() === zeroAddress) return null;
  return { pct: Number(d[1]) / 100, mia: d[0].toLowerCase() === yo.toLowerCase() };
}
