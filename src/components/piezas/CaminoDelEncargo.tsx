import { useTranslation } from 'react-i18next';
import Camino from '@/components/piezas/Camino';
import type { EstadoDePaso } from '@/components/piezas/Camino';
import { ESTADO } from '@/lib/conversaciones';
import { ESTADOS } from '@/lib/estados';
import type { ClaveDePaso } from '@/lib/indexer';
import { caminoDelEncargo } from '@/lib/pasosDelEncargo';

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
  camino = caminoDelEncargo(id),
  compacto = false,
  className,
}: {
  id: bigint;
  estado: number;
  /** Quien trabaja ya lo aceptó. */
  aceptada?: boolean;
  /** Si llegó a entregarse: una disputa o una cancelación no lo dicen por sí solas. */
  entregado?: boolean;
  /** Los pasos, si no son los de su escrow: el tablón tiene los suyos. */
  camino?: ClaveDePaso[];
  compacto?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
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
    <Camino
      compacto={compacto}
      className={className}
      color={completado ? ESTADOS.aprobado.color : cancelado ? ESTADOS.cancelado.color : ESTADOS.enCurso.color}
      pasos={camino.map((c, i) => ({
        clave: c,
        texto: t(`pasos.clave.${disputado && i === ultimo ? 'disputa' : c}`),
        estado: de(i),
      }))}
    />
  );
}
