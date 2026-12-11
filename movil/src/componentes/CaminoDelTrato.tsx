/**
 * El camino de un trato en cinco pasos, arriba de su pantalla: propuesta →
 * acordado → pagado → entregado → cobrado. Lo hecho va en miel (en verde si
 * terminó), el paso en el que está late, y lo que se salió del camino
 * (cancelado, disputa, dinero devuelto…) se dice debajo con su color.
 *
 * El cálculo es el de la web (`caminoDelTrato`): las dos pintan lo mismo.
 */
import { PASOS_DEL_TRATO, type CaminoDelTrato as Camino } from '@/lib/caminoDelTrato';
import Icono from '~/componentes/Icono';
import type { Textos } from '~/i18n/idiomas';

const MIEL = '#E29A2E';
const OLIVA = '#92A268';
const TERRA = '#C9653B';

export default function CaminoDelTrato({ camino, T }: { camino: Camino; T: Textos }): React.ReactElement {
  const { hechos, siguiente, desvio } = camino;
  const terminado = hechos === PASOS_DEL_TRATO.length && desvio === null;
  const apagado = desvio === 'cancelado' || desvio === 'caducado' || desvio === 'devuelto';
  const color = terminado ? OLIVA : apagado ? '#948DAE' : MIEL;
  const nota = desvio
    ? T.trato.camino.desvio[desvio]
    : terminado
      ? T.trato.camino.terminado
      : siguiente
        ? T.trato.camino.siguiente[siguiente]
        : null;
  const tonoNota =
    desvio === 'disputa' || desvio === 'devuelto'
      ? 'border-terra/40 bg-terra/10 text-terra'
      : terminado
        ? 'border-[rgba(146,162,104,.4)] bg-[rgba(146,162,104,.12)] text-olive'
        : desvio
          ? 'border-line bg-sand text-ink-2'
          : 'border-honey-line bg-honey-soft text-honey';

  return (
    <section className="shrink-0 rounded-[16px] border border-line bg-cream px-3 pb-3.5 pt-3" aria-label={T.trato.camino.titulo}>
      <p className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">{T.trato.camino.titulo}</p>
      <ol className="mt-3 grid grid-cols-5">
        {PASOS_DEL_TRATO.map((paso, i) => {
          const hecho = i < hechos;
          const actual = !hecho && paso === siguiente && !apagado;
          const enDisputa = desvio === 'disputa' && i === hechos - 1;
          const circulo = enDisputa ? TERRA : hecho ? color : 'transparent';
          return (
            <li key={paso} className="relative flex min-w-0 flex-col items-center" aria-current={actual ? 'step' : undefined}>
              {/* La línea hasta el paso siguiente, por detrás del círculo. */}
              {i < PASOS_DEL_TRATO.length - 1 && (
                <span
                  aria-hidden
                  className="absolute left-1/2 top-[13px] h-[3px] w-full rounded-full"
                  style={{ background: i < hechos - 1 ? color : 'rgba(148,141,174,.22)' }}
                />
              )}
              <span
                className={`relative z-[1] flex h-[28px] w-[28px] items-center justify-center rounded-full border-2 ${actual ? 'animate-pulse' : ''}`}
                style={{
                  background: circulo === 'transparent' ? '#14111E' : circulo,
                  borderColor: hecho || enDisputa ? circulo : actual ? MIEL : 'rgba(148,141,174,.35)',
                }}
              >
                {enDisputa ? (
                  <Icono nombre="escudo" tamano={14} color="#14111E" grosor={2.4} />
                ) : hecho ? (
                  <Icono nombre="check" tamano={14} color="#14111E" grosor={2.8} />
                ) : (
                  <span className={`text-[11px] font-semibold ${actual ? 'text-honey' : 'text-ink-3'}`}>{i + 1}</span>
                )}
              </span>
              <span
                className={`mt-1.5 w-full truncate px-0.5 text-center text-[10.5px] leading-tight ${
                  hecho ? 'font-semibold text-ink' : actual ? 'font-semibold text-honey' : 'text-ink-3'
                }`}
              >
                {T.trato.camino.pasos[paso]}
              </span>
            </li>
          );
        })}
      </ol>
      {nota && <p className={`mt-3 rounded-[11px] border px-3 py-2 text-[12px] leading-[1.5] ${tonoNota}`}>{nota}</p>}
    </section>
  );
}
