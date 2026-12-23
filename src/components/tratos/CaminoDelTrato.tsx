/**
 * El camino de un trato en cinco pasos, arriba de su página: propuesta →
 * acordado → pagado → entregado → cobrado. Lo hecho va en amarillo (en verde si
 * terminó), el paso en el que está late, y lo que se salió del camino
 * (cancelado, disputa, dinero devuelto…) tiñe la cabecera entera.
 *
 * El cálculo es el de la app (`caminoDelTrato`): las dos pintan lo mismo.
 */
import { useTranslation } from 'react-i18next';
import Camino from '@/components/piezas/Camino';
import Pieza from '@/components/piezas/Pieza';
import { PASOS_DEL_TRATO, type CaminoDelTrato as Calculo } from '@/lib/caminoDelTrato';
import { dibujoDelTrato, estadoDelTrato } from '@/lib/estadoDelTrato';
import { ESTADOS } from '@/lib/estados';
import { useTextoDelTrato } from '@/hooks/useTextoDelTrato';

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

/**
 * La cabecera de un trato: una banda entera del color de su estado, con lo que
 * falta para seguir en una frase, y el camino montado sobre su borde. Quien
 * abre el enlace sabe en qué punto está antes de leer la oferta.
 */
export default function CabeceraDelTrato({ camino, titulo }: { camino: Calculo; titulo: string }) {
  const { t } = useTranslation();
  const { siguiente, desvio } = camino;
  const { terminado, color, estadoDe } = dibujo(camino);
  const { fondo, tinta } = ESTADOS[estadoDelTrato(camino)];
  const palabra = useTextoDelTrato(camino);
  const nota = desvio
    ? t(`trato.camino.desvio.${desvio}`)
    : terminado
      ? t('trato.camino.terminado')
      : siguiente
        ? t(`trato.camino.siguiente.${siguiente}`)
        : null;

  return (
    <>
      <header className="transition-colors duration-500" style={{ background: fondo, color: tinta }}>
        <div className="container-hive flex max-w-5xl items-center justify-between gap-4 pb-20 pt-7 md:pb-24 md:pt-10">
          <div className="min-w-0">
            <h1>
              <span className="rotulo">{titulo}</span>
              <span className="display-l mt-4 block" style={{ color: tinta }}>{palabra}</span>
            </h1>
            {nota && <p className="mt-3 max-w-lg text-[1.0625rem] font-medium leading-[1.45] md:text-[1.1875rem]">{nota}</p>}
          </div>
          <Pieza nombre={dibujoDelTrato(camino)} ancho={260} urgente className="aparecer w-28 shrink-0 max-[379px]:w-24 max-[359px]:w-20 sm:w-44 md:w-60" />
        </div>
      </header>
      <div className="container-hive max-w-5xl">
        <section className="tarjeta relative -mt-12 px-3 py-6 sm:px-6 md:-mt-14 md:py-7" aria-label={t('trato.camino.titulo')}>
          <Camino
            etiqueta={t('trato.camino.titulo')}
            color={color}
            pasos={PASOS_DEL_TRATO.map((paso, i) => ({ clave: paso, texto: t(`trato.camino.pasos.${paso}`), estado: estadoDe(i) }))}
          />
        </section>
      </div>
    </>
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
            className="h-1.5 w-6 rounded-full"
            style={{ background: e === 'problema' ? ESTADOS.disputa.color : e === 'hecho' ? color : '#3D352A' }}
          />
        );
      })}
    </span>
  );
}
