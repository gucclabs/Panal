/**
 * El estado de un trato en una pastilla: la misma en la página del trato y en
 * la lista de «Tus tratos en este navegador».
 */

import { useTranslation } from 'react-i18next';
import type { EstadoDeTrato } from '@panal/sdk';
import { cn } from '@/lib/utils';

export default function EtiquetaDeEstado({ estado, className }: { estado: EstadoDeTrato; className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[0.75rem] font-semibold',
        estado === 'pagado' && 'bg-emerald-100 text-emerald-800',
        estado === 'aceptado' && 'bg-honey/20 text-ink',
        estado === 'negociando' && 'bg-cream text-ink-2',
        (estado === 'cancelado' || estado === 'caducado') && 'bg-line text-ink-3',
        className,
      )}
    >
      {t(`trato.estado.${estado}`)}
    </span>
  );
}
