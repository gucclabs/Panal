import { useMemo, useRef, useState } from 'react';
import { montoCuadro } from '~/lib/formato';
import { PERIODOS_GRAFICA, barraEn, enTramos, periodoInicial, techoDe, totalDe, tramosDe, ultimoCobro } from '~/lib/grafica';
import type { BarraTramo, PeriodoGrafica } from '~/lib/grafica';
import type { Cuentas } from '~/lib/cuentas';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

/**
 * Lo cobrado, en el panel: 7 días, 30 días o 6 meses.
 *
 * Como `Barras` (el informe), SVG no: divs y CSS, sin librería de gráficos. La
 * diferencia es que esta se toca. La gráfica entera escucha el dedo y elige la
 * barra por la posición: con treinta barras cada una mide diez píxeles y
 * acertarle a una con un toque es imposible, pero tocar y deslizar sí.
 *
 * Mientras no se toca nada, arriba va el total del periodo; al tocar, lo de esa
 * barra (fecha, importe y encargos). «Ver el total» vuelve a lo primero.
 *
 * `touch-action: pan-y`: el dedo en horizontal es de la gráfica y en vertical
 * sigue desplazando la pantalla, que es lo que se espera al pasar por encima.
 *
 * Una moneda cada vez. Con cobros en dos, unos botones eligen cuál: sumar USDC
 * con MON daría una barra que no significa nada.
 */
export default function GraficaCobrado({
  cuentas,
  cargando,
  error,
}: {
  cuentas: Cuentas[] | undefined;
  cargando: boolean;
  error: boolean;
}): React.ReactElement {
  const T = useTextos();
  /** `null` mientras no se elige: entonces, el más corto con cobros. */
  const [elegido, setElegido] = useState<PeriodoGrafica | null>(null);
  const [moneda, setMoneda] = useState<string | null>(null);
  const [elegida, setElegida] = useState<number | null>(null);
  const caja = useRef<HTMLDivElement>(null);

  const lista = cuentas ?? [];
  // La que se eligió, si sigue habiendo cobros en ella; si no, la que más tiene
  // (`armar` las ordena así).
  const c = lista.find((x) => x.moneda === moneda) ?? lista[0];
  const periodo = elegido ?? periodoInicial(c);
  const ultimo = ultimoCobro(c);
  const barras = useMemo(() => enTramos(c, tramosDe(periodo)), [c, periodo]);
  const total = totalDe(barras);
  const mayor = techoDe(barras);
  const sel = elegida !== null ? barras[elegida] : undefined;
  const simbolo = c?.moneda ?? '';

  const tocar = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = caja.current?.getBoundingClientRect();
    if (!r) return;
    const i = barraEn(e.clientX - r.left, r.width, barras.length);
    if (i !== null) setElegida(i);
  };

  const cambiarPeriodo = (p: PeriodoGrafica): void => {
    setElegido(p);
    setElegida(null);
  };

  return (
    <div className="shrink-0 rounded-[18px] border border-line bg-cream p-[18px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold">{T.grafica.titulo}</p>
        {mayor > 0n && (
          <p className="shrink-0 font-mono text-[11.5px] text-ink-3">
            {T.grafica.maximo(`${montoCuadro(mayor, simbolo)} ${simbolo}`)}
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={T.grafica.titulo}>
        {PERIODOS_GRAFICA.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={periodo === p}
            onClick={() => cambiarPeriodo(p)}
            className={`pulsable rounded-full border px-3 py-1.5 text-[12px] ${
              periodo === p ? 'border-honey bg-honey-soft font-semibold text-honey' : 'border-line text-ink-3'
            }`}
          >
            {nombrePeriodo(p, T)}
          </button>
        ))}
        {lista.length > 1 && (
          <span className="ml-auto flex gap-1">
            {lista.map((x) => (
              <button
                key={x.moneda}
                type="button"
                onClick={() => {
                  setMoneda(x.moneda);
                  setElegida(null);
                }}
                className={`pulsable rounded-full border px-2.5 py-1 text-[11px] ${
                  x.moneda === simbolo ? 'border-honey text-honey' : 'border-line text-ink-3'
                }`}
              >
                {x.moneda}
              </button>
            ))}
          </span>
        )}
      </div>

      {cargando && !cuentas ? (
        <>
          <span className="mt-4 block h-4 w-40 animate-pulse rounded bg-sand" />
          <span className="mt-3 block h-[96px] animate-pulse rounded-[10px] bg-sand" />
          <span className="sr-only">{T.grafica.leyendo}</span>
        </>
      ) : error && !cuentas ? (
        <p className="mt-3.5 text-[12px] leading-[1.55] text-terra">{T.grafica.caido}</p>
      ) : (
        <>
          {/* Lo de la barra tocada o el total: siempre una línea, para que la
              gráfica no salte al tocar. */}
          <div className="mt-3.5 flex min-h-[36px] items-start justify-between gap-2" aria-live="polite">
            <p className="min-w-0 text-[12.5px] leading-[1.4] text-ink-2">
              {sel
                ? T.grafica.enTramo(fechaDe(sel, true), `${montoCuadro(sel.neto, simbolo)} ${simbolo}`, sel.cuantos)
                : total.cuantos > 0
                  ? T.grafica.total(`${montoCuadro(total.neto, simbolo)} ${simbolo}`, total.cuantos)
                  : ultimo !== null
                    ? T.grafica.nadaDesde(new Date(ultimo * 1000).toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'short', year: 'numeric' }))
                    : T.grafica.nada}
            </p>
            {sel && (
              <button type="button" onClick={() => setElegida(null)} className="pulsable shrink-0 text-[11.5px] text-honey">
                {T.grafica.verTotal}
              </button>
            )}
          </div>

          <div
            ref={caja}
            onPointerDown={tocar}
            onPointerMove={(e) => {
              // Con ratón, solo arrastrando; con el dedo, siempre que toca.
              if (e.pointerType !== 'mouse' || e.buttons === 1) tocar(e);
            }}
            className="mt-2.5 flex h-[96px] cursor-pointer select-none items-end gap-[3px]"
            style={{ touchAction: 'pan-y' }}
            role="img"
            aria-label={
              total.cuantos > 0
                ? T.grafica.total(`${montoCuadro(total.neto, simbolo)} ${simbolo}`, total.cuantos)
                : T.grafica.nada
            }
          >
            {barras.map((b, i) => (
              <div key={b.clave} className="flex h-full grow basis-0 flex-col justify-end">
                <div
                  className={`w-full rounded-t-[3px] transition-colors ${
                    b.neto === 0n
                      ? elegida === i
                        ? 'bg-ink-3'
                        : 'bg-line'
                      : elegida === null || elegida === i
                        ? 'bg-honey'
                        : 'bg-honey/35'
                  }`}
                  // Un tramo vacío es una raya de 3 px, no un hueco: un hueco
                  // parece que falta el dato.
                  style={{ height: b.neto > 0n ? `${Math.max(6, b.alto * 100)}%` : '3px' }}
                />
              </div>
            ))}
          </div>

          <div className="mt-2 flex gap-[3px]">
            {barras.map((b, i) => (
              <p
                key={b.clave}
                className={`grow basis-0 overflow-visible whitespace-nowrap text-center text-[10px] ${
                  elegida === i ? 'font-semibold text-honey' : 'text-ink-3'
                }`}
              >
                {rotulo(b, i, barras.length, periodo)}
              </p>
            ))}
          </div>

          <p className="mt-3 border-t border-line pt-3 text-[11.5px] leading-[1.5] text-ink-3">
            {simbolo ? T.grafica.pie(simbolo) : T.grafica.sinCobros}
          </p>
        </>
      )}
    </div>
  );
}

function nombrePeriodo(p: PeriodoGrafica, T: Textos): string {
  return p === '7d' ? T.grafica.p7d : p === '30d' ? T.grafica.p30d : T.grafica.p6m;
}

/** «mié 17 dic» o «sept 2026», en el idioma puesto. */
function fechaDe(b: BarraTramo, larga: boolean): string {
  const d = new Date(b.desde * 1000);
  if (b.mes) {
    return d.toLocaleDateString(etiquetaIdioma(), larga ? { month: 'short', year: 'numeric' } : { month: 'short' });
  }
  return d.toLocaleDateString(etiquetaIdioma(), larga ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' });
}

/**
 * El rótulo de debajo de cada barra.
 *
 * Con siete o seis caben todos. Con treinta no: se rotulan el primero, el del
 * medio y el último, y el resto se lee tocando. Treinta fechas en 350 píxeles
 * serían una línea de manchas.
 */
function rotulo(b: BarraTramo, i: number, n: number, p: PeriodoGrafica): string {
  if (p === '30d') return i === 0 || i === n - 1 || i === Math.floor(n / 2) ? fechaDe(b, false) : '';
  if (p === '7d') return new Date(b.desde * 1000).toLocaleDateString(etiquetaIdioma(), { weekday: 'short' });
  return fechaDe(b, false);
}
