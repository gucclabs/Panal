import CaminoPanal from '~/componentes/CaminoPanal';
import type { EstadoDePaso } from '~/componentes/CaminoPanal';
import { ESTADO } from '@/lib/conversaciones';
import { caminoDelEncargo } from '@/lib/pasosDelEncargo';
import { ESTADOS } from '~/lib/estados';
import { useTextos } from '~/i18n/idiomas';
import type { NombrePieza } from '~/componentes/Pieza';
import type { ClaveDePaso } from '@/lib/indexer';

/** El dibujo de cada paso, el mismo de sus estados. */
const DIBUJO: Partial<Record<ClaveDePaso, NombrePieza>> = {
  creado: 'garantia',
  aceptado: 'trato',
  entregado: 'entrega',
  completado: 'pago',
};

/**
 * Por dónde va un encargo, con lo que dice la CADENA de su estado.
 *
 * No con los pasos del indexador, que va unos segundos por detrás y no lee
 * Base: al aprobar, el camino se cierra en cuanto el escrow lo sabe.
 */
export default function CaminoDelEncargo({
  id,
  estado,
  aceptada = true,
  entregado = false,
}: {
  id: bigint;
  estado: number;
  /** Quien trabaja ya lo aceptó. */
  aceptada?: boolean;
  /** Si llegó a entregarse: una disputa o una cancelación no lo dicen por sí solas. */
  entregado?: boolean;
}): React.ReactElement {
  const T = useTextos();
  const camino = caminoDelEncargo(id);
  const ultimo = camino.length - 1;
  const iEntrega = camino.indexOf('entregado');
  const completado = estado === ESTADO.Completado;
  const cancelado = estado === ESTADO.Cancelado;
  const disputado = estado === ESTADO.Disputado;
  const hechos = completado
    ? camino.length
    : estado === ESTADO.Entregado || disputado || (cancelado && entregado)
      ? iEntrega + 1
      : aceptada && !cancelado
        ? iEntrega
        : 1;

  const de = (i: number): EstadoDePaso => {
    if (disputado && i === ultimo) return 'problema';
    if (i < hechos) return 'hecho';
    return i === hechos && !cancelado ? 'actual' : 'falta';
  };
  return (
    <CaminoPanal
      color={completado ? ESTADOS.aprobado.color : cancelado ? ESTADOS.cancelado.color : ESTADOS.enCurso.color}
      pasos={camino.map((c, i) => ({
        clave: c,
        pieza: DIBUJO[c],
        texto: disputado && i === ultimo ? T.expediente.disputado : T.pasos.clave[c],
        estado: de(i),
      }))}
    />
  );
}
