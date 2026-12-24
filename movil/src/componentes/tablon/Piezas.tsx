/**
 * Piezas pequeñas del tablón en la app: la cantidad con sus dólares, una
 * etiqueta, y la categoría por su nombre y por su dibujo.
 */

import type { ReactNode } from 'react';
import type { Address } from 'viem';
import { simboloDe } from '@/lib/tablonReglas';
import Dolares from '~/componentes/Dolares';
import { useCadenaDelTablon } from '~/lib/cadenaDelTablon';
import { monto } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { piezaDeCategoria, useNombreDeCategoria } from '~/lib/dibujoDeCategoria';
import { COLOR } from '~/lib/colores';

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
      <bdi className={`cifra ${grande ? 'text-[25px] leading-none' : 'text-[16.5px]'}`}>
        {monto(wei, simbolo)}{' '}
        <span className="unidad" style={{ color: colorDeMoneda(simbolo) }}>
          {simbolo}
        </span>
      </bdi>
      <Dolares wei={wei} simbolo={simbolo} />
    </span>
  );
}

export function Etiqueta({ children, tono = 'gris' }: { children: ReactNode; tono?: 'gris' | 'miel' | 'oliva' }) {
  const estilo =
    tono === 'miel'
      ? 'border-[rgba(240,208,154,.34)] bg-hondo text-honey-clara'
      : tono === 'oliva'
        ? 'border-olive/40 bg-hondo text-olive'
        : 'border-[rgba(183,168,252,.22)] bg-hondo text-ink-2';
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-medium leading-none ${estilo}`}>{children}</span>;
}

/**
 * Lo de arriba de un encargo del tablón, igual en las tres vistas: el dibujo,
 * de qué va y lo que se pide.
 *
 * En «Abiertos» el dibujo es el de su categoría, que es lo que se busca; en
 * los tuyos, el del paso en que está, que es lo que quieres saber.
 */
export function LoQueSePide({
  categoria,
  texto,
  pieza,
  numero,
}: {
  categoria: number;
  /** El anuncio, si el buzón lo tiene. */
  texto: string | undefined;
  pieza?: NombrePieza;
  /** Su número en la cadena. En los tuyos va arriba, junto al estado. */
  numero?: string;
}): React.ReactElement {
  const T = useTextos();
  const nombre = useNombreDeCategoria();
  return (
    <div className="flex items-start gap-3">
      <Pieza nombre={pieza ?? piezaDeCategoria(categoria)} tamano={62} className="-ml-1.5 -mt-1" />
      <div className="min-w-0 grow">
        <p className="flex items-baseline justify-between gap-2 text-[12.5px] font-semibold text-honey-clara">
          <span className="min-w-0 truncate">{nombre(categoria)}</span>
          {numero && <span className="shrink-0 text-[12px] font-medium tabular-nums text-ink-3">{numero}</span>}
        </p>
        <p
          className={`mt-1 min-w-0 break-words text-[15.5px] leading-[1.42] [overflow-wrap:anywhere] ${
            texto ? 'font-semibold text-ink' : 'italic text-ink-3'
          }`}
        >
          {texto ?? T.tablon.sinAnuncio}
        </p>
      </div>
    </div>
  );
}

/** Un dato corto con su icono: cuándo se entrega, cuánto queda para ofertar. */
export function Plazo({ icono, children }: { icono: NombreIcono; children: ReactNode }): React.ReactElement {
  return (
    <p className="flex items-start gap-1.5 text-[12.5px] leading-[1.4] text-ink-2">
      <Icono nombre={icono} tamano={14} color={COLOR.mielClara} grosor={2.1} className="mt-[1.5px] shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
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
  /** `entrega` es el verde: solo abre lo que te entregaron. */
  tono?: 'linea' | 'miel' | 'peligro' | 'entrega';
}) {
  const estilo = { miel: 'boton-miel', peligro: 'boton-peligro-linea', linea: 'boton-linea', entrega: 'boton-lechuga' }[tono];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`pulsable boton !min-h-[44px] grow !px-4 !text-[13.5px] ${estilo}`}
    >
      {children}
    </button>
  );
}
