/**
 * El estado de un trato en el sello de siempre, cuando solo se sabe lo que
 * dice el buzón: en la bandeja, antes de abrirlo.
 */

import { useTranslation } from 'react-i18next';
import type { EstadoDeTrato } from '@panal/sdk';
import Sello from '@/components/piezas/Sello';
import type { EstadoVisual } from '@/lib/estados';

const VISTO: Record<EstadoDeTrato, EstadoVisual> = {
  negociando: 'pendiente',
  aceptado: 'enCurso',
  pagado: 'enCurso',
  cancelado: 'cancelado',
  caducado: 'cancelado',
};

export default function EtiquetaDeEstado({ estado, grande }: { estado: EstadoDeTrato; grande?: boolean }) {
  const { t } = useTranslation();
  return (
    <Sello estado={VISTO[estado]} grande={grande}>
      {t(`trato.estado.${estado}`)}
    </Sello>
  );
}
