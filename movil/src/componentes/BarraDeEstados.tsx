import { COLOR_DE_ESTADO, ORDEN_DE_ESTADOS } from '~/lib/grafica';
import type { ClaveEstado, PorEstado } from '~/lib/grafica';
import { useTextos } from '~/i18n/idiomas';

/**
 * Los encargos por estado: una barra partida y su leyenda.
 *
 * Cada trozo de la leyenda es un botón que lleva a la lista ya filtrada por
 * ese estado: «1 en disputa» es una pregunta («¿cuál?») y la respuesta está a
 * un toque, no a tres.
 *
 * Los colores y el orden salen de `lib/grafica.ts`: los mismos que los
 * filtros de la lista, para que un estado se vea igual en los dos sitios.
 */
export default function BarraDeEstados({
  cuenta,
  aviso,
  onElegir,
}: {
  cuenta: PorEstado;
  /** Mientras se lee, o si la lectura falló: lo que se dice en vez de «no hay encargos». */
  aviso: string | null;
  onElegir: (k: ClaveEstado) => void;
}): React.ReactElement {
  const T = useTextos();
  const presentes = ORDEN_DE_ESTADOS.filter((k) => cuenta[k] > 0);

  return (
    <div className="shrink-0 rounded-[18px] border border-line bg-cream p-[18px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold">{T.estados.titulo}</p>
        {(cuenta.total > 0 || !aviso) && <p className="shrink-0 text-[11.5px] text-ink-3">{T.estados.total(cuenta.total)}</p>}
      </div>

      {cuenta.total === 0 ? (
        <p className="mt-2.5 text-[12.5px] leading-[1.5] text-ink-3">{aviso ?? T.estados.nada}</p>
      ) : (
        <>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-sand" role="img" aria-label={presentes.map((k) => T.estados[k](cuenta[k])).join(', ')}>
            {presentes.map((k) => (
              <span
                key={k}
                className="h-full border-r-2 border-cream last:border-r-0"
                style={{ width: `${(cuenta[k] / cuenta.total) * 100}%`, minWidth: 6, background: COLOR_DE_ESTADO[k] }}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {presentes.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onElegir(k)}
                className="pulsable flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1.5 text-[11.5px] text-ink-2"
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLOR_DE_ESTADO[k] }} />
                {T.estados[k](cuenta[k])}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
