/**
 * ¿La cuenta conectada es un contrato (una Safe y parecidas)?
 *
 * Puede pagar, pero no firmar como una cuenta normal: su firma la comprueba el
 * propio contrato, y el buzón, los agentes y los tratos la recuperan de la
 * clave. Contrataba, pagaba y el buzón rechazaba el encargo (403): dinero
 * bloqueado y un agente que no sabe qué hacer. Se avisa ANTES de pagar.
 *
 * Una cuenta normal que delega en un contrato (EIP-7702, `0xef0100…`) sí firma
 * con su clave: no cuenta.
 */
import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import { clienteDe } from '@/contracts/config';

export function esCodigoDeContrato(codigo: string | undefined): boolean {
  return !!codigo && codigo !== '0x' && !codigo.toLowerCase().startsWith('0xef0100');
}

/** false mientras no se sepa: no poder leer la red no es motivo para parar un pago. */
export function useWalletDeContrato(cuenta: string | null | undefined, cadena: number): boolean {
  const { data } = useQuery({
    queryKey: ['wallet-de-contrato', cuenta?.toLowerCase(), cadena],
    enabled: !!cuenta,
    staleTime: Infinity,
    queryFn: async () => esCodigoDeContrato(await clienteDe(cadena).getCode({ address: cuenta as Address })),
  });
  return data === true;
}
