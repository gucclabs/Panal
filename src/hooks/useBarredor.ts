/**
 * ¿Esta cuenta lleva dentro un barredor?
 *
 * Con EIP-7702, una cuenta normal puede ejecutar el código de otro contrato. Es
 * lo que hacen MetaMask o Coinbase para dar más funciones, y también lo que hace
 * firmar una página de phishing: desde ese momento, un robot se lleva en el acto
 * todo lo que le llega a esa cuenta. Quien la tiene no lo nota hasta que cobra.
 *
 * Lo juzga `CiDelegate`, el contrato de /cik, por `eth_call`: gratis y sin firmar.
 * Está en Monad; lo que se le da es el contrato en el que delega la cuenta, que
 * se lee en la cadena por la que se va a pagar. Solo se dice «barredor», nunca
 * «no lo conozco»: hay wallets legítimas que no están en su lista.
 */
import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import { CADENA_PRINCIPAL, clienteDe } from '@/contracts/config';
import { CIK } from '@/contracts/cik';
import { leerDireccion } from '@/lib/direcciones';

const ABI = [
  {
    type: 'function',
    name: 'inspectDelegate',
    stateMutability: 'view',
    inputs: [{ name: 'target', type: 'address' }],
    outputs: [
      {
        name: 'r',
        type: 'tuple',
        components: [
          { name: 'kind', type: 'uint8' },
          { name: 'delegate', type: 'address' },
          { name: 'verdict', type: 'uint8' },
          { name: 'flags', type: 'uint16' },
          { name: 'codeSize', type: 'uint32' },
        ],
      },
    ],
  },
] as const;

/** El índice de «barredor» en `VEREDICTOS_DELEGACION` (`src/lib/cik.ts`). */
const BARREDOR = 3;

/** El contrato en el que delega una cuenta (`0xef0100` + su dirección), o `null`. */
export function delegadoDe(codigo: string | undefined): Address | null {
  const c = codigo?.toLowerCase();
  return c && c.length === 48 && c.startsWith('0xef0100') ? (`0x${c.slice(8)}` as Address) : null;
}

export async function llevaBarredor(cuenta: Address, cadena: number): Promise<boolean> {
  const delegado = delegadoDe(await clienteDe(cadena).getCode({ address: cuenta }));
  if (!delegado) return false;
  const r = await clienteDe(CADENA_PRINCIPAL).readContract({
    address: CIK.delegate,
    abi: ABI,
    functionName: 'inspectDelegate',
    args: [delegado],
  });
  return r.verdict === BARREDOR;
}

/** false mientras no se sepa: es un aviso, y sin red no se avisa de nada. */
export function useBarredor(cuenta: string | null | undefined, cadena: number): boolean {
  const direccion = cuenta ? leerDireccion(cuenta) : null;
  const { data } = useQuery({
    queryKey: ['barredor', direccion, cadena],
    enabled: !!direccion,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: () => llevaBarredor(direccion!, cadena),
  });
  return data === true;
}
