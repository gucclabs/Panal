/**
 * Donde se escribe: un texto y un precio.
 *
 * El alta, la ficha y el precio de un agente los dibujaban cada uno a su
 * manera. Aquí van con su etiqueta de verdad —tocarla lleva al campo— y con el
 * fallo pegado a lo que está mal, no al final de la pantalla.
 */

import { useId } from 'react';
import type { ReactNode } from 'react';
import Segmentos from '~/componentes/Segmentos';
import LecturaDeImporte from '@/components/LecturaDeImporte';

export function CampoTexto({
  etiqueta,
  valor,
  onCambio,
  onSalir,
  marcador,
  mono = false,
  fallo,
  pie,
  modo,
  largo,
  className = '',
}: {
  /** Sin ella, el campo lo nombra el marcador: solo en una lista de iguales. */
  etiqueta?: string;
  valor: string;
  onCambio: (v: string) => void;
  onSalir?: () => void;
  marcador?: string;
  mono?: boolean;
  /** Qué está mal. Tiñe el campo y sustituye al pie. */
  fallo?: ReactNode;
  pie?: ReactNode;
  modo?: 'text' | 'url' | 'decimal';
  largo?: number;
  className?: string;
}): React.ReactElement {
  const id = useId();
  return (
    <div className={`shrink-0 ${className}`}>
      {etiqueta && (
        <label htmlFor={id} className="etiqueta mb-2">
          {etiqueta}
        </label>
      )}
      <input
        id={id}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        onBlur={onSalir}
        placeholder={marcador}
        aria-label={etiqueta ? undefined : marcador}
        aria-invalid={!!fallo}
        aria-describedby={fallo || pie ? `${id}-pie` : undefined}
        inputMode={modo}
        maxLength={largo}
        spellCheck={false}
        autoCapitalize="none"
        className={`campo w-full px-3.5 py-3 text-ink ${mono ? 'font-mono text-[14px] placeholder:font-sans' : 'text-[15px]'} ${
          fallo ? '!border-terra' : ''
        }`}
      />
      {(fallo || pie) && (
        <p id={`${id}-pie`} className={`mt-1.5 text-[12px] leading-[1.45] ${fallo ? 'text-[#F0A081]' : 'text-ink-3'}`}>
          {fallo || pie}
        </p>
      )}
    </div>
  );
}

/** Cuánto y en qué moneda. La cifra, grande: es lo que se firma. */
export function CampoPrecio<M extends string>({
  etiqueta,
  valor,
  onCambio,
  monedas,
  moneda,
  onMoneda,
  fallo,
  className = '',
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  monedas: readonly M[];
  moneda: M;
  onMoneda: (m: M) => void;
  fallo?: ReactNode;
  className?: string;
}): React.ReactElement {
  const id = useId();
  return (
    <div className={`shrink-0 ${className}`}>
      <div className={`campo px-4 pb-3 pt-3.5 ${fallo ? '!border-terra' : ''}`}>
        <label htmlFor={id} className="sr-only">
          {etiqueta}
        </label>
        <span className="flex items-baseline gap-2">
          <input
            id={id}
            value={valor}
            onChange={(e) => onCambio(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            aria-invalid={!!fallo}
            className="min-w-0 grow bg-transparent font-display text-[34px] font-semibold leading-tight -tracking-[0.03em] text-ink outline-none"
          />
          <span className="shrink-0 font-display text-[17px] font-semibold text-ink-2">{moneda}</span>
        </span>
        {monedas.length > 1 && (
          <Segmentos
            etiqueta={etiqueta}
            valor={moneda}
            onElegir={onMoneda}
            opciones={monedas.map((m) => ({ valor: m, texto: m }))}
            className="mt-3"
          />
        )}
      </div>
      {fallo ? (
        <p className="mt-1.5 text-[12px] leading-[1.45] text-[#F0A081]">{fallo}</p>
      ) : (
        <LecturaDeImporte texto={valor} simbolo={moneda} className="mt-1.5 px-1 text-[12.5px] tabular-nums text-ink-3" />
      )}
    </div>
  );
}
