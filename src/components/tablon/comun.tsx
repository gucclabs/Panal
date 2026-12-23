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
import Talon from '@/components/piezas/Talon';
import { claveDelEscrow, estadoDelEscrow } from '@/lib/estados';
import { hayEntrega } from '@/lib/expedientes';

/** «1.5 MON ≈ $0.05», con el símbolo que toca. */
export function Importe({
  wei,
  moneda,
  className,
  enLinea,
  oro,
  cadena = activeChain.id,
}: {
  wei: bigint;
  moneda: Address;
  className?: string;
  enLinea?: boolean;
  /** La cantidad en dorado, como las cifras; lo que vale en dólares, aparte. */
  oro?: boolean;
  /** La cadena del encargo: la nativa es MON en Monad y ETH en Base. */
  cadena?: number;
}) {
  const simbolo = simboloDe(moneda, cadena);
  return (
    <span className={cn('font-display tabular-nums text-ink', className)}>
      {/* Aislado: en árabe y urdu, «0.3 MON» salía como «MON 0.3». */}
      <bdi className={oro ? 'letra-oro inline-block' : undefined}>
        {cantidad(wei, moneda)} {simbolo}
      </bdi>
      <Dolares cantidad={wei} moneda={simbolo} className={cn('font-sans text-[0.75rem] font-normal', enLinea ? 'ms-1.5' : 'block')} />
    </span>
  );
}

export function Chip({ children, tono = 'neutro' }: { children: ReactNode; tono?: 'neutro' | 'miel' | 'oliva' | 'terra' }) {
  return (
    <span
      className={cn(
        'chip',
        tono === 'miel' && 'bg-honey-soft text-honey',
        tono === 'oliva' && 'bg-olive-soft text-olive',
        tono === 'terra' && 'bg-terra-soft text-terra',
      )}
    >
      {children}
    </span>
  );
}

/** El talón de un encargo del tablón: su estado, a todo color, en el canto de la tarjeta. */
export function TalonDelTablon({ job, tarea, persona }: { job: EncargoConReglas; tarea?: TareaDelTablon; persona?: boolean }) {
  const { t } = useTranslation();
  const { estado, aceptada } = estadoEnElCamino(job, tarea);
  const visto = estadoDelEscrow(estado, aceptada);
  return (
    <Talon estado={visto} pieza={persona && visto === 'enCurso' ? 'persona' : undefined}>
      {t(claveDelEscrow(estado, aceptada))}
    </Talon>
  );
}

/** El camino de un encargo del tablón, del pago a cobrarlo. */
export function PuntoDelEncargo({ job, tarea }: { job: EncargoConReglas; tarea?: TareaDelTablon }) {
  const { estado, aceptada } = estadoEnElCamino(job, tarea);
  return (
    <CaminoDelEncargo
      id={job.escrowTaskId}
      camino={PASOS_DEL_TABLON}
      estado={estado}
      aceptada={aceptada}
      entregado={tarea !== undefined && hayEntrega(tarea.resultHash)}
      compacto
      className="-mx-2 mt-5 max-w-xl"
    />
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
