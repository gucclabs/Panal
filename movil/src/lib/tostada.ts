/**
 * Panal — el aviso corto de abajo: «Confirmado en la cadena · Ver».
 *
 * Una sola tostada a la vez, sin librería: un almacén de diez líneas que lee
 * `<Tostadas/>` con useSyncExternalStore. Se llama desde donde se confirme una
 * firma, con el hash, para que siempre haya un enlace al explorador.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { vibrar } from '~/lib/tacto';
import { useTextos } from '~/i18n/idiomas';
import { sinNombresInternos } from '@/lib/nombresDeContratos';

export interface Tostada {
  id: number;
  texto: string;
  hash?: `0x${string}`;
  /** La cadena del hash, para el enlace al explorador: sin ella, Monad. */
  cadena?: number;
  tipo: 'exito' | 'error';
}

let actual: Tostada | null = null;
const oyentes = new Set<() => void>();
let siguiente = 1;

function avisarOyentes(): void {
  for (const o of oyentes) o();
}

export function tostar(t: Omit<Tostada, 'id'>): void {
  // Un error de un contrato llega con su nombre interno («PanalEscrowV2_5: …»).
  actual = { ...t, texto: sinNombresInternos(t.texto), id: siguiente++ };
  vibrar(t.tipo);
  avisarOyentes();
}

export function quitarTostada(id: number): void {
  if (actual?.id !== id) return;
  actual = null;
  avisarOyentes();
}

export function useTostada(): Tostada | null {
  return useSyncExternalStore(
    (o) => {
      oyentes.add(o);
      return () => oyentes.delete(o);
    },
    () => actual,
  );
}

/**
 * Tuesta una vez cuando el recibo de wagmi se confirma (o falla). Va al lado
 * de cada `useWaitForTransactionReceipt({ hash })` de la app.
 */
export function useAvisoDeRecibo(
  recibo: { isSuccess: boolean; isError: boolean },
  hash: `0x${string}` | undefined,
  /** La cadena de la firma (Base en los encargos de tratos de Base). */
  cadena?: number,
): void {
  const T = useTextos();
  const avisado = useRef<string | null>(null);
  useEffect(() => {
    if (!hash || avisado.current === hash) return;
    if (recibo.isSuccess) {
      avisado.current = hash;
      tostar({ texto: T.comun.confirmado, hash, cadena, tipo: 'exito' });
    } else if (recibo.isError) {
      avisado.current = hash;
      tostar({ texto: T.comun.noSeConfirmo, hash, cadena, tipo: 'error' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess, recibo.isError, hash]);
}
