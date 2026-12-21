/**
 * Piezas pequeñas del tablón en la app: la cantidad con sus dólares, una
 * etiqueta y la categoría por su nombre.
 */

import type { ReactNode } from 'react';
import type { Address } from 'viem';
import { categoriaDelTablon } from '@panal/sdk';
import { simboloDe } from '@/lib/tablonReglas';
import Dolares from '~/componentes/Dolares';
import { useCadenaDelTablon } from '~/lib/cadenaDelTablon';
import { monto } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';

export function Importe({
  wei,
  moneda,
  alineado = 'derecha',
  grande = false,
  cadena,
}: {
  wei: bigint;
  moneda: Address;
  alineado?: 'derecha' | 'izquierda';
  /** La cifra de la tarjeta, no la de una fila. */
  grande?: boolean;
  /** La del encargo; sin ella, la del tablón que se mira. La nativa es MON en Monad y ETH en Base. */
  cadena?: number;
}) {
  const delTablon = useCadenaDelTablon();
  const simbolo = simboloDe(moneda, cadena ?? delTablon);
  return (
    <span className={`flex shrink-0 flex-col ${alineado === 'derecha' ? 'items-end' : 'items-start'}`}>
      <bdi className={`font-display font-semibold text-ink ${grande ? 'text-[24px] leading-none -tracking-[0.02em]' : 'text-[15px]'}`}>
        {monto(wei, simbolo)} <span className={grande ? 'text-[15px] tracking-normal text-ink-2' : ''}>{simbolo}</span>
      </bdi>
      <Dolares wei={wei} simbolo={simbolo} />
    </span>
  );
}

export function Etiqueta({ children, tono = 'gris' }: { children: ReactNode; tono?: 'gris' | 'miel' | 'oliva' }) {
  const estilo =
    tono === 'miel'
      ? 'border-monad/45 bg-monad/15 text-monad-mist'
      : tono === 'oliva'
        ? 'border-olive/35 bg-olive/10 text-olive'
        : 'border-[rgba(183,168,252,.16)] bg-[rgba(183,168,252,.07)] text-ink-2';
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[12px] font-medium leading-none ${estilo}`}>{children}</span>;
}

export function Categoria({ numero }: { numero: number }) {
  const T = useTextos();
  const clave = categoriaDelTablon(numero);
  return <Etiqueta tono="miel">{clave ? T.tablon.cat[clave] : `#${numero}`}</Etiqueta>;
}

/** Un botón pequeño de las tarjetas. Las acciones con dinero van en hojas, con `Boton`. */
export function Accion({
  children,
  onClick,
  disabled,
  tono = 'linea',
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tono?: 'linea' | 'miel' | 'peligro';
}) {
  const estilo =
    tono === 'miel' ? 'boton-miel' : tono === 'peligro' ? 'boton-peligro-linea' : 'boton-linea';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`pulsable boton !min-h-[40px] !px-4 !text-[13px] ${estilo}`}
    >
      {children}
    </button>
  );
}
