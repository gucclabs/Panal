/**
 * El camino de un trato en cinco pasos, arriba de su pantalla: propuesta →
 * acordado → pagado → entregado → cobrado. Lo hecho lleva su dibujo, el paso en
 * el que está late, y lo que se salió del camino
 * (cancelado, disputa, dinero devuelto…) se dice debajo con su color.
 *
 * El cálculo es el de la web (`caminoDelTrato`): las dos pintan lo mismo.
 */
import { PASOS_DEL_TRATO, type CaminoDelTrato as Camino, type PasoDelTrato } from '@/lib/caminoDelTrato';
import CaminoPanal from '~/componentes/CaminoPanal';
import { ESTADOS } from '~/lib/estados';
import { estadoDelTrato } from '~/lib/estadoDelTrato';
import Sello from '~/componentes/Sello';
import type { Textos } from '~/i18n/idiomas';
import type { NombrePieza } from '~/componentes/Pieza';

/** El dibujo de cada paso. */
const DIBUJO: Record<PasoDelTrato, NombrePieza> = {
  propuesto: 'avion',
  acordado: 'trato',
  pagado: 'garantia',
  entregado: 'entrega',
  cobrado: 'pago',
};

export default function CaminoDelTrato({ camino, T }: { camino: Camino; T: Textos }): React.ReactElement {
  const { hechos, siguiente, desvio } = camino;
  const terminado = hechos === PASOS_DEL_TRATO.length && desvio === null;
  const apagado = desvio === 'cancelado' || desvio === 'caducado' || desvio === 'devuelto';
  const color = terminado ? ESTADOS.aprobado.color : apagado ? ESTADOS.cancelado.color : ESTADOS.enCurso.color;
  const nota = desvio
    ? T.trato.camino.desvio[desvio]
    : terminado
      ? T.trato.camino.terminado
      : siguiente
        ? T.trato.camino.siguiente[siguiente]
        : null;
  const tonoNota =
    desvio === 'disputa' || desvio === 'devuelto' ? 'text-terra' : terminado ? 'text-olive' : desvio ? 'text-ink-2' : 'text-honey-clara';

  return (
    <section className="tarjeta shrink-0 px-2.5 pb-4 pt-4" aria-label={T.trato.camino.titulo}>
      <CaminoPanal
        etiqueta={T.trato.camino.titulo}
        color={color}
        pasos={PASOS_DEL_TRATO.map((paso, i) => ({
          clave: paso,
          pieza: DIBUJO[paso],
          texto: T.trato.camino.pasos[paso],
          estado:
            desvio === 'disputa' && i === hechos - 1
              ? 'problema'
              : i < hechos
                ? 'hecho'
                : paso === siguiente && !apagado
                  ? 'actual'
                  : 'falta',
        }))}
      />
      {nota && <p className={`mt-3 px-2 text-center text-[13.5px] font-semibold leading-[1.45] ${tonoNota}`}>{nota}</p>}
    </section>
  );
}

/** El sello de un trato: el mismo en su pantalla y en la lista. */
export function SelloDelTrato({ camino, T }: { camino: Camino; T: Textos }): React.ReactElement {
  return (
    <Sello estado={estadoDelTrato(camino)}>
      {camino.desvio
        ? T.trato.camino.corto[camino.desvio]
        : T.trato.camino.pasos[PASOS_DEL_TRATO[Math.max(0, camino.hechos - 1)]!]}
    </Sello>
  );
}
