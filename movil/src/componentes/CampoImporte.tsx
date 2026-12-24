import type { ReactNode } from 'react';
import { Moneda } from '~/componentes/Pieza';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

/**
 * Donde se escribe una cantidad.
 *
 * La moneda delante, la cifra grande y en miel, y su nombre en su color: antes
 * de escribir ya se sabe en qué se está pagando. Es el mismo en un encargo, un
 * trato, una oferta y un envío, así que quien ha puesto un precio una vez sabe
 * ponerlo en todas partes.
 */
export default function CampoImporte({
  id,
  valor,
  onCambiar,
  simbolo,
  etiqueta,
  marcador = '0',
  fallo = false,
  derecha,
  pie,
  className = '',
}: {
  id?: string;
  valor: string;
  onCambiar: (v: string) => void;
  simbolo: string;
  /** Lo que lee el lector de pantalla, si no hay un `label` que lo diga. */
  etiqueta?: string;
  marcador?: string;
  fallo?: boolean;
  /** En vez del nombre de la moneda: un «Todo». */
  derecha?: ReactNode;
  /** Debajo de la cifra, dentro del campo: cuánto hay, cuánto es en dólares. */
  pie?: ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <span className={`campo block px-3.5 py-2 ${fallo ? '!border-terra' : ''} ${className}`}>
      <span className="flex items-center gap-2.5">
        <Moneda simbolo={simbolo} tamano={46} />
        <input
          id={id}
          value={valor}
          onChange={(e) => onCambiar(e.target.value)}
          inputMode="decimal"
          placeholder={marcador}
          aria-label={etiqueta}
          aria-invalid={fallo || undefined}
          className="cifra seleccionable min-w-0 grow bg-transparent text-[33px] leading-tight outline-none"
        />
        {derecha ?? (
          <span className="shrink-0 text-[16px] font-semibold" style={{ color: colorDeMoneda(simbolo) }}>
            {simbolo}
          </span>
        )}
      </span>
      {pie && <span className="mt-0.5 block pl-1 text-[12.5px] leading-[1.4] text-ink-3">{pie}</span>}
    </span>
  );
}
