/**
 * El camino de un trato en cinco pasos, arriba de su página: propuesta →
 * acordado → pagado → entregado → cobrado. Lo hecho va en violeta (en verde si
 * terminó), el paso en el que está late, y lo que se salió del camino
 * (cancelado, disputa, dinero devuelto…) se dice debajo con su color.
 *
 * El cálculo es el de la app (`caminoDelTrato`): las dos pintan lo mismo.
 */
import { useTranslation } from 'react-i18next';
import Camino from '@/components/piezas/Camino';
import Sello from '@/components/piezas/Sello';
import { PASOS_DEL_TRATO, type CaminoDelTrato as Calculo } from '@/lib/caminoDelTrato';
import { estadoDelTrato } from '@/lib/estadoDelTrato';
import { ESTADOS } from '@/lib/estados';
import { cn } from '@/lib/utils';

/** El color y los pasos, a partir de lo que calcula `caminoDelTrato`. */
function dibujo({ hechos, siguiente, desvio }: Calculo) {
  const terminado = hechos === PASOS_DEL_TRATO.length && desvio === null;
  const apagado = desvio === 'cancelado' || desvio === 'caducado' || desvio === 'devuelto';
  return {
    terminado,
    color: terminado ? ESTADOS.aprobado.color : apagado ? ESTADOS.cancelado.color : ESTADOS.enCurso.color,
    estadoDe: (i: number) =>
      desvio === 'disputa' && i === hechos - 1
        ? ('problema' as const)
        : i < hechos
          ? ('hecho' as const)
          : PASOS_DEL_TRATO[i] === siguiente && !apagado
            ? ('actual' as const)
            : ('falta' as const),
  };
}

export default function CaminoDelTrato({ camino, className }: { camino: Calculo; className?: string }) {
  const { t } = useTranslation();
  const { siguiente, desvio } = camino;
  const { terminado, color, estadoDe } = dibujo(camino);
  const nota = desvio
    ? t(`trato.camino.desvio.${desvio}`)
    : terminado
      ? t('trato.camino.terminado')
      : siguiente
        ? t(`trato.camino.siguiente.${siguiente}`)
        : null;

  return (
    <section className={cn('tarjeta px-3 py-5 sm:px-6', className)} aria-label={t('trato.camino.titulo')}>
      <Camino
        etiqueta={t('trato.camino.titulo')}
        color={color}
        pasos={PASOS_DEL_TRATO.map((paso, i) => ({ clave: paso, texto: t(`trato.camino.pasos.${paso}`), estado: estadoDe(i) }))}
      />
      {nota && (
        <p
          className={cn(
            'mt-4 px-2 text-center text-[0.875rem] font-medium leading-relaxed',
            desvio === 'disputa' || desvio === 'devuelto' ? 'text-terra' : terminado ? 'text-olive' : desvio ? 'text-ink-2' : 'text-ink',
          )}
        >
          {nota}
        </p>
      )}
    </section>
  );
}

/** El sello de un trato: el mismo en su página y en la lista. */
export function SelloDelTrato({ camino, grande }: { camino: Calculo; grande?: boolean }) {
  const { t } = useTranslation();
  return (
    <Sello estado={estadoDelTrato(camino)} grande={grande}>
      {camino.desvio
        ? t(`trato.camino.corto.${camino.desvio}`)
        : t(`trato.camino.pasos.${PASOS_DEL_TRATO[Math.max(0, camino.hechos - 1)]}`)}
    </Sello>
  );
}

/** El mismo camino en cinco rayas, para una fila de la lista. */
export function RayasDelTrato({ camino }: { camino: Calculo }) {
  const { color, estadoDe } = dibujo(camino);
  return (
    <span className="flex items-center gap-[3px]" aria-hidden>
      {PASOS_DEL_TRATO.map((p, i) => {
        const e = estadoDe(i);
        return (
          <span
            key={p}
            className="h-1 w-5 rounded-full"
            style={{ background: e === 'problema' ? ESTADOS.disputa.color : e === 'hecho' ? color : 'rgba(183,168,252,.16)' }}
          />
        );
      })}
    </span>
  );
}
