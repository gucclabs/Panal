/**
 * Piezas pequeñas que repiten las tres pestañas del tablón con reglas.
 */

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import type { Address } from 'viem';
import { categoriaDelTablon, type EncargoConReglas } from '@panal/sdk';
import Dolares from '@/components/Dolares';
import { simboloDe } from '@/lib/tablonReglas';
import type { TareaDelTablon } from '@/lib/tablonReglas';
import { activeChain } from '@/contracts/config';
import { cn } from '@/lib/utils';
import { PASOS_DEL_TABLON, cantidad, estadoEnElCamino } from './util';
import CaminoDelEncargo from '@/components/piezas/CaminoDelEncargo';
import Sello from '@/components/piezas/Sello';
import { claveDelEscrow, estadoDelEscrow } from '@/lib/estados';
import { hayEntrega } from '@/lib/expedientes';

/** «1.5 MON ≈ $0.05», con el símbolo que toca. */
export function Importe({
  wei,
  moneda,
  className,
  enLinea,
  cadena = activeChain.id,
}: {
  wei: bigint;
  moneda: Address;
  className?: string;
  enLinea?: boolean;
  /** La cadena del encargo: la nativa es MON en Monad y ETH en Base. */
  cadena?: number;
}) {
  const simbolo = simboloDe(moneda, cadena);
  return (
    <span className={cn('font-display tabular-nums text-ink', className)}>
      {/* Aislado: en árabe y urdu, «0.3 MON» salía como «MON 0.3». */}
      <bdi>
        {cantidad(wei, moneda)} {simbolo}
      </bdi>
      <Dolares cantidad={wei} moneda={simbolo} className={cn('font-sans text-[0.75rem] font-normal', enLinea ? 'ms-1.5' : 'block')} />
    </span>
  );
}

export function Chip({ children, tono = 'neutro' }: { children: ReactNode; tono?: 'neutro' | 'violeta' | 'oliva' | 'terra' }) {
  return (
    <span
      className={cn(
        'chip',
        tono === 'violeta' && 'bg-monad/20 text-monad-mist',
        tono === 'oliva' && 'bg-olive/15 text-olive',
        tono === 'terra' && 'bg-terra/15 text-terra',
      )}
    >
      {children}
    </span>
  );
}

/** El sello y el camino de un encargo del tablón. */
export function PuntoDelEncargo({ job, tarea }: { job: EncargoConReglas; tarea?: TareaDelTablon }) {
  const { t } = useTranslation();
  const { estado, aceptada } = estadoEnElCamino(job, tarea);
  return (
    <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
      <Sello estado={estadoDelEscrow(estado, aceptada)}>{t(claveDelEscrow(estado, aceptada))}</Sello>
      <CaminoDelEncargo
        id={job.escrowTaskId}
        camino={PASOS_DEL_TABLON}
        estado={estado}
        aceptada={aceptada}
        entregado={tarea !== undefined && hayEntrega(tarea.resultHash)}
        compacto
        className="min-w-0 max-w-xl flex-1"
      />
    </div>
  );
}

/** El nombre de una categoría por su número. Una fuera de la lista sale como «#n». */
export function NombreDeCategoria({ numero }: { numero: number }) {
  const { t } = useTranslation();
  const clave = categoriaDelTablon(numero);
  return <>{clave ? t(`tablon.cat.${clave}`) : `#${numero}`}</>;
}

export function Girando({ size = 13 }: { size?: number }) {
  return <Loader2 size={size} className="animate-spin" aria-hidden />;
}
