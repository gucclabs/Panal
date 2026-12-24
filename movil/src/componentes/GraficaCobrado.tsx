import { useMemo, useRef, useState } from 'react';
import Segmentos from '~/componentes/Segmentos';
import { montoCuadro } from '~/lib/formato';
import { PERIODOS_GRAFICA, barraEn, enTramos, periodoInicial, techoDe, totalDe, tramosDe, ultimoCobro } from '~/lib/grafica';
import type { BarraTramo, PeriodoGrafica } from '~/lib/grafica';
import type { Cuentas } from '~/lib/cuentas';
import { NOMBRE_DE_RED, type Red } from '~/lib/informe';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import Columna, { Pauta } from '~/componentes/Columna';
import { OpcionMoneda } from '~/componentes/Opciones';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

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
  faltan = [],
}: {
  cuentas: Cuentas[] | undefined;
  cargando: boolean;
  error: boolean;
  /** Las redes que no se pudieron leer: a la gráfica le falta esa parte, y se dice. */
  faltan?: Red[];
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
  /** Lo que va en grande: la columna tocada o, sin tocar nada, el total. */
  const resumen = sel ?? total;
  /** Con treinta días cada columna mide diez píxeles: van lisas y juntas. */
  const fina = periodo === '30d';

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
    <div className="tarjeta shrink-0 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="titulo-tarjeta">{T.grafica.titulo}</h2>
        {mayor > 0n && (
          <p className="shrink-0 text-[12.5px] tabular-nums text-ink-3">
            {T.grafica.maximo(`${montoCuadro(mayor, simbolo)} ${simbolo}`)}
          </p>
        )}
      </div>

      <Segmentos
        className="mt-3.5"
        etiqueta={T.grafica.titulo}
        valor={periodo}
        onElegir={cambiarPeriodo}
        opciones={PERIODOS_GRAFICA.map((p) => ({ valor: p, texto: nombrePeriodo(p, T) }))}
      />
      {lista.length > 1 && (
        <div role="radiogroup" aria-label={T.grafica.titulo} className="mt-3 flex flex-wrap gap-2">
          {lista.map((x) => (
            <OpcionMoneda
              key={x.moneda}
              simbolo={x.moneda}
              puesta={x.moneda === simbolo}
              onElegir={() => {
                setMoneda(x.moneda);
                setElegida(null);
              }}
            />
          ))}
        </div>
      )}

      {!error && faltan.length > 0 && (
        <p role="alert" className="mt-3 text-[12px] leading-[1.55] text-terra">
          {faltan.map((red) => T.informe.faltaRed(NOMBRE_DE_RED[red])).join(' ')}
        </p>
      )}

      {cargando && !cuentas ? (
        <>
          <span className="esqueleto mt-4 block h-4 w-40 rounded" />
          <span className="esqueleto mt-3 block h-[142px] rounded-[12px]" />
          <span className="sr-only">{T.grafica.leyendo}</span>
        </>
      ) : error && !cuentas ? (
        <p className="mt-3.5 text-[12px] leading-[1.55] text-terra">{T.grafica.caido}</p>
      ) : (
        <>
          {/* Lo de la barra tocada o el total: siempre una línea, para que la
              gráfica no salte al tocar. */}
          <div className="mt-4 flex min-h-[58px] items-start justify-between gap-2" aria-live="polite">
            {resumen.cuantos > 0 || sel ? (
              <div className="min-w-0">
                <p className="cifra text-[30px] leading-none">
                  {montoCuadro(resumen.neto, simbolo)}{' '}
                  <span className="unidad" style={{ color: colorDeMoneda(simbolo) }}>
                    {simbolo}
                  </span>
                </p>
                <p className="mt-1.5 text-[13px] text-ink-2">
                  {sel ? `${fechaDe(sel, true)} · ` : ''}
                  {T.informe.encargosLiquidados(resumen.cuantos)}
                </p>
              </div>
            ) : (
              <p className="min-w-0 text-[14px] font-medium leading-[1.45]">
                {ultimo !== null
                  ? T.grafica.nadaDesde(new Date(ultimo * 1000).toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'short', year: 'numeric' }))
                  : T.grafica.nada}
              </p>
            )}
            {sel && (
              <button type="button" onClick={() => setElegida(null)} className="pulsable tocable shrink-0 text-[13px] font-semibold text-honey-clara">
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
            className="relative mt-2 h-[142px] cursor-pointer select-none"
            style={{ touchAction: 'pan-y' }}
            role="img"
            aria-label={
              total.cuantos > 0
                ? T.grafica.total(`${montoCuadro(total.neto, simbolo)} ${simbolo}`, total.cuantos)
                : T.grafica.nada
            }
          >
            <Pauta />
            <div className={`relative flex h-full items-end pt-[12px] ${fina ? 'gap-[3px]' : 'gap-2'}`}>
              {barras.map((b, i) => (
                <div key={`${periodo}-${b.clave}`} className="flex h-full grow basis-0 flex-col justify-end">
                  <Columna
                    alto={b.neto > 0n ? b.alto : 0}
                    fina={fina}
                    elegida={elegida === i}
                    apagada={elegida !== null && elegida !== i}
                    espera={Math.min(i, 12) * 25}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className={`mt-2 flex ${fina ? 'gap-[3px]' : 'gap-2'}`}>
            {barras.map((b, i) => (
              <p
                key={b.clave}
                className={`grow basis-0 overflow-visible whitespace-nowrap text-center text-[11.5px] ${
                  elegida === i ? 'font-semibold text-honey-clara' : 'text-ink-3'
                }`}
              >
                {rotulo(b, i, barras.length, periodo)}
              </p>
            ))}
          </div>

          <p className="mt-3 text-[12px] leading-[1.5] text-ink-3">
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
