/**
 * El camino de un trato en cinco pasos, arriba de su página: propuesta →
 * acordado → pagado → entregado → cobrado. Lo hecho va en miel (en verde si
 * terminó), el paso en el que está late, y lo que se salió del camino
 * (cancelado, disputa, dinero devuelto…) se dice debajo con su color.
 *
 * El cálculo es el de la app (`caminoDelTrato`): las dos pintan lo mismo.
 */
import { useTranslation } from 'react-i18next';
import { Check, Scale } from 'lucide-react';
import { PASOS_DEL_TRATO, type CaminoDelTrato as Camino } from '@/lib/caminoDelTrato';
import { cn } from '@/lib/utils';

const MIEL = '#E29A2E';
const OLIVA = '#92A268';
const TERRA = '#C9653B';
const GRIS = '#948DAE';

export default function CaminoDelTrato({ camino, className }: { camino: Camino; className?: string }) {
  const { t } = useTranslation();
  const { hechos, siguiente, desvio } = camino;
  const terminado = hechos === PASOS_DEL_TRATO.length && desvio === null;
  const apagado = desvio === 'cancelado' || desvio === 'caducado' || desvio === 'devuelto';
  const color = terminado ? OLIVA : apagado ? GRIS : MIEL;
  const nota = desvio
    ? t(`trato.camino.desvio.${desvio}`)
    : terminado
      ? t('trato.camino.terminado')
      : siguiente
        ? t(`trato.camino.siguiente.${siguiente}`)
        : null;

  return (
    <section className={cn('rounded-2xl border border-line bg-cream px-4 pb-4 pt-3.5 sm:px-6', className)} aria-label={t('trato.camino.titulo')}>
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3">{t('trato.camino.titulo')}</p>
      <ol className="mt-3.5 grid grid-cols-5">
        {PASOS_DEL_TRATO.map((paso, i) => {
          const hecho = i < hechos;
          const actual = !hecho && paso === siguiente && !apagado;
          const enDisputa = desvio === 'disputa' && i === hechos - 1;
          const relleno = enDisputa ? TERRA : hecho ? color : null;
          return (
            <li key={paso} className="relative flex min-w-0 flex-col items-center" aria-current={actual ? 'step' : undefined}>
              {i < PASOS_DEL_TRATO.length - 1 && (
                <span
                  aria-hidden
                  className="absolute left-1/2 top-[15px] h-[3px] w-full rounded-full"
                  style={{ background: i < hechos - 1 ? color : 'rgba(148,141,174,.22)' }}
                />
              )}
              <span
                className={cn('relative z-[1] flex h-8 w-8 items-center justify-center rounded-full border-2', actual && 'animate-pulse')}
                style={{
                  background: relleno ?? '#121019',
                  borderColor: relleno ?? (actual ? MIEL : 'rgba(148,141,174,.35)'),
                }}
              >
                {enDisputa ? (
                  <Scale size={15} color="#121019" strokeWidth={2.4} aria-hidden />
                ) : hecho ? (
                  <Check size={16} color="#121019" strokeWidth={3} aria-hidden />
                ) : (
                  <span className={cn('text-[0.75rem] font-semibold', actual ? 'text-honey' : 'text-ink-3')}>{i + 1}</span>
                )}
              </span>
              <span
                className={cn(
                  'mt-1.5 w-full truncate px-0.5 text-center text-[0.75rem] leading-tight',
                  hecho ? 'font-semibold text-ink' : actual ? 'font-semibold text-honey' : 'text-ink-3',
                )}
              >
                {t(`trato.camino.pasos.${paso}`)}
              </span>
            </li>
          );
        })}
      </ol>
      {nota && (
        <p
          className={cn(
            'mt-3.5 rounded-xl border px-3.5 py-2.5 text-[0.8125rem] leading-relaxed',
            desvio === 'disputa' || desvio === 'devuelto'
              ? 'border-terra/40 bg-terra/10 text-terra'
              : terminado
                ? 'border-olive/40 bg-olive/10 text-olive'
                : desvio
                  ? 'border-line bg-sand text-ink-2'
                  : 'border-honey/40 bg-honey-soft text-honey',
          )}
        >
          {nota}
        </p>
      )}
    </section>
  );
}
