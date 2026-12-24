import Sello from '~/componentes/Sello';
import { COLOR_DE_ESTADO, ORDEN_DE_ESTADOS, VISUAL_DE_ESTADO } from '~/lib/grafica';
import type { ClaveEstado, PorEstado } from '~/lib/grafica';
import { useTextos } from '~/i18n/idiomas';
import Celda from '~/componentes/Celda';
import { ESTADOS } from '~/lib/estados';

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
/** Con más, las celdas llenarían la pantalla y vuelve la barra partida. */
const CELDAS_COMO_MUCHO = 44;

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
    <div className="tarjeta shrink-0 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="titulo-tarjeta">{T.estados.titulo}</h2>
        {(cuenta.total > 0 || !aviso) && <p className="shrink-0 text-[12.5px] tabular-nums text-ink-3">{T.estados.total(cuenta.total)}</p>}
      </div>

      {cuenta.total === 0 ? (
        <p className="mt-2.5 text-[12.5px] leading-[1.5] text-ink-3">{aviso ?? T.estados.nada}</p>
      ) : (
        <>
          <div className="mt-3.5" role="img" aria-label={presentes.map((k) => T.estados[k](cuenta[k])).join(', ')}>
            {cuenta.total <= CELDAS_COMO_MUCHO ? (
              // Una celda por encargo: se cuentan de un vistazo.
              <div className="-ml-0.5 flex flex-wrap gap-y-0.5">
                {presentes.flatMap((k) =>
                  Array.from({ length: cuenta[k] }, (_, i) => (
                    <Celda key={`${k}-${i}`} icono={ESTADOS[VISUAL_DE_ESTADO[k]].icono} color={COLOR_DE_ESTADO[k]} tamano={29} llena />
                  )),
                )}
              </div>
            ) : (
              <div className="flex h-3.5 gap-[3px]">
                {presentes.map((k) => (
                  <span
                    key={k}
                    className="h-full rounded-full transition-all duration-500"
                    style={{ flex: `${cuenta[k]} 1 0%`, minWidth: 12, background: COLOR_DE_ESTADO[k] }}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            {presentes.map((k) => (
              <button key={k} type="button" onClick={() => onElegir(k)} className="pulsable tocable">
                <Sello estado={VISUAL_DE_ESTADO[k]}>{T.estados[k](cuenta[k])}</Sello>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
