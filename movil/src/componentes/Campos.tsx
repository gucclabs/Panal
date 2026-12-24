/**
 * Donde se escribe: un texto y un precio.
 *
 * El alta, la ficha y el precio de un agente los dibujaban cada uno a su
 * manera. Aquí van con su etiqueta de verdad —tocarla lleva al campo— y con el
 * fallo pegado a lo que está mal, no al final de la pantalla.
 */

import { useId } from 'react';
import type { ReactNode } from 'react';
import LecturaDeImporte from '@/components/LecturaDeImporte';
import { OpcionMoneda } from '~/componentes/Opciones';
import CampoImporte from '~/componentes/CampoImporte';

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
        className={`campo w-full px-4 py-3 text-ink ${mono ? 'font-mono text-[14px] placeholder:font-sans' : 'text-[15px]'} ${
          fallo ? '!border-terra' : ''
        }`}
      />
      {(fallo || pie) && (
        <p id={`${id}-pie`} className={`mt-1.5 text-[12px] leading-[1.45] ${fallo ? 'text-terra-clara' : 'text-ink-3'}`}>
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
      <label htmlFor={id} className="sr-only">
        {etiqueta}
      </label>
      <CampoImporte id={id} valor={valor} onCambiar={onCambio} simbolo={moneda} fallo={!!fallo} />
      {monedas.length > 1 && (
        <div role="radiogroup" aria-label={etiqueta} className="mt-2.5 flex flex-wrap gap-2">
          {monedas.map((m) => (
            <OpcionMoneda key={m} simbolo={m} puesta={moneda === m} onElegir={() => onMoneda(m)} />
          ))}
        </div>
      )}
      {fallo ? (
        <p className="mt-1.5 text-[12px] leading-[1.45] text-terra-clara">{fallo}</p>
      ) : (
        <LecturaDeImporte texto={valor} simbolo={moneda} className="mt-1.5 px-1 text-[12.5px] tabular-nums text-ink-3" />
      )}
    </div>
  );
}
