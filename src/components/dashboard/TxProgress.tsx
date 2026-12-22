/**
 * Panal — cómo va una transacción dentro de un diálogo: firmando, esperando a
 * que se mine y, al final, si salió o si la cadena la deshizo.
 *
 * Lo usan el panel, la tarjeta de encargo del chat y los diálogos del agente
 * propio, que firman lo mismo.
 *
 * La deshecha va aparte a propósito: se mina igual que una buena, pero `mined`
 * no llega nunca a ponerse, y sin su rama la ventana se quedaba girando en
 * «Confirmando…» para siempre. De ahí se vuelve al formulario, no se cierra: no
 * ha cambiado nada y lo normal es corregir y repetir.
 */

import { useTranslation } from 'react-i18next';
import { Check, ExternalLink, Loader2, TriangleAlert } from 'lucide-react';
import Celda from '@/components/piezas/Celda';
import { explorerTxEn, nombreDeCadena } from '@/contracts/config';
import type { ContractAction } from '@/hooks/useContractAction';
import { ESTADOS } from '@/lib/estados';
import { cn } from '@/lib/utils';

/** Vista de progreso/éxito de tx dentro de los diálogos. */
export default function TxProgress({
  action,
  onClose,
  cerrar,
  className,
}: {
  action: ContractAction;
  onClose: () => void;
  /** El texto del botón de cuando ha salido bien. Sin él, «Cerrar». */
  cerrar?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const enlace = action.txHash && (
    <a
      href={explorerTxEn(action.cadena, action.txHash)}
      target="_blank"
      rel="noreferrer"
      className="btn btn-s btn-linea"
    >
      {t('hire.step3.viewTx')}
      <ExternalLink size={13} />
    </a>
  );
  if (action.txHash && (action.mined || action.reverted)) {
    return (
      <div role="status" className={cn('flex flex-col items-center gap-4 py-4 text-center', className)}>
        {action.mined ? (
          <Celda Icono={Check} color={ESTADOS.aprobado.color} tamano={60} llena className="aparecer" />
        ) : (
          <Celda Icono={TriangleAlert} color={ESTADOS.disputa.color} tamano={60} className="aparecer" />
        )}
        <p className="titulo-ficha">
          {action.mined
            ? t('dashReal.txConfirmed', { red: nombreDeCadena(action.cadena) })
            : t('dashReal.txReverted')}
        </p>
        {enlace}
        <button type="button" onClick={action.mined ? onClose : action.reset} className="btn btn-linea w-full">
          {action.mined ? (cerrar ?? t('common.close')) : t('common.back')}
        </button>
      </div>
    );
  }
  return (
    <div role="status" className={cn('flex flex-col items-center gap-3 py-6 text-center', className)}>
      <Loader2 size={28} className="animate-spin text-monad-mist" aria-hidden />
      <p className="text-[0.875rem] font-medium text-ink">
        {action.signing ? t('hire.step3.signing') : t('hire.step3.confirming')}
      </p>
      {enlace}
    </div>
  );
}
