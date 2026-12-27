/**
 * Panal — lo que el cliente puede hacer con un encargo, sin salir del chat.
 *
 * Ver la entrega, aprobarla con su valoración, abrir una disputa, cancelar un
 * encargo que nadie cogió o cuyo plazo venció y liberar el pago cuando pasa el
 * plazo de revisión. Es lo mismo que ofrece el panel a quien encargó, con las
 * mismas reglas: si mandaba al panel, quien leía la entrega en la conversación
 * tenía que ir a buscar el mismo encargo en una tabla para poder pagarlo.
 *
 * Las del tablón con reglas no salen: su cliente en el escrow es PanalTablon y
 * se llevan en /tablon.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Star } from 'lucide-react';
import { useReadContract } from 'wagmi';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import ResultDialog from '@/components/dashboard/ResultDialog';
import TxProgress from '@/components/dashboard/TxProgress';
import { formatImporte } from '@/components/dashboard/data';
import type { RealTask } from '@/hooks/useMyTasks';
import { useContractAction, type ContractActionRequest } from '@/hooks/useContractAction';
import { useAccesoEnDisputa } from '@/hooks/useAccesoEnDisputa';
import { useAhora } from '@/hooks/useAhora';
import { PANAL_ESCROW_V2_ADDRESS, activeChain, enUnidades } from '@/contracts/config';
import { simboloDeTarea } from '@/lib/cuentasDeTareas';
import { panalEscrowV2Abi } from '@/contracts/abis';
import { etiquetaTarea, llamadaDeEscrow, quePuede } from '@/lib/escrow';
import { hayEntrega } from '@/lib/expedientes';
import { esDelTablon } from '@/lib/tablonReglas';
import { cn } from '@/lib/utils';
import { DIBUJO_DE_ACCION } from '@/components/piezas/dibujos';
import { Dinero } from '@/components/piezas/Pinta';

type Accion = 'result' | 'approve' | 'dispute' | 'cancel' | 'autoRelease';

export interface AccionesDelEncargoProps {
  tarea: RealTask;
  /** Tras minarse una acción: el estado del encargo ha cambiado en la cadena. */
  onCambio: () => void;
  /** En una página y no en un globo del chat: a la izquierda y del tamaño de los demás botones. */
  enPagina?: boolean;
}

export default function AccionesDelEncargo({ tarea, onCambio, enPagina = false }: AccionesDelEncargoProps) {
  const { t } = useTranslation();
  const action = useContractAction({ onMined: onCambio });
  const accesoEnDisputa = useAccesoEnDisputa();
  const disputaConAcceso = useRef(false);
  const ahora = useAhora();
  const [abierta, setAbierta] = useState<Accion | null>(null);
  const [valoracion, setValoracion] = useState(5);

  // La revisión del v2 (72 h); la del v2.5 la trae cada encargo.
  const { data: autoReleaseSec } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'AUTO_RELEASE',
    chainId: activeChain.id,
    query: { staleTime: 300_000, retry: 1 },
  });

  /**
   * Abierta la disputa, que quien decide pueda leerla: si el encargo o la
   * entrega iban cifrados, se le da acceso en el mismo paso, como en el panel.
   */
  useEffect(() => {
    if (abierta !== 'dispute' || !action.mined || disputaConAcceso.current) return;
    disputaConAcceso.current = true;
    void accesoEnDisputa.dar(tarea, { soloSiCifrado: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por disputa minada
  }, [abierta, action.mined]);

  if (esDelTablon(tarea.client)) return null;

  // Las mismas reglas que el panel (TasksSection, `actionsFor`) para quien
  // encargó, sean del escrow v2 o del v2.5 (lib/escrow.ts).
  const puede = quePuede(tarea, ahora, autoReleaseSec !== undefined ? Number(autoReleaseSec) : undefined);
  const acciones: { clase: Accion; texto: string; estilo: string }[] = [];
  // «Ver resultado» en cuanto hay entrega, y ya para siempre: aprobar no puede
  // dejarte sin lo que acabas de pagar.
  if (hayEntrega(tarea.resultHash)) {
    // En verde, como en el panel: el amarillo queda para «Aprobar».
    acciones.push({ clase: 'result', texto: t('tasks.viewResult'), estilo: 'btn-lechuga' });
  }
  if (puede.aprobar) {
    acciones.push({ clase: 'approve', texto: t('tasks.approve'), estilo: 'btn-miel' });
  }
  if (puede.disputarComoCliente) {
    acciones.push({ clase: 'dispute', texto: t('tasks.openDispute'), estilo: 'btn-peligro-linea' });
  }
  if (puede.liberar) {
    acciones.push({ clase: 'autoRelease', texto: t('tasks.autoReleaseBtn'), estilo: 'btn-miel' });
  }
  if (puede.cancelar) {
    acciones.push({ clase: 'cancel', texto: t('tasks.cancelTask'), estilo: 'btn-peligro-linea' });
  }
  if (acciones.length === 0) return null;

  const peticion = (clase: Exclude<Accion, 'result'>): ContractActionRequest => {
    switch (clase) {
      case 'approve':
        return llamadaDeEscrow(tarea.id, { tipo: 'aprobar', nota: valoracion });
      case 'dispute':
        return llamadaDeEscrow(tarea.id, { tipo: 'disputar' });
      case 'cancel':
        return llamadaDeEscrow(tarea.id, { tipo: 'cancelar' });
      case 'autoRelease':
        return llamadaDeEscrow(tarea.id, { tipo: 'liberar' });
    }
  };

  const abrir = (clase: Accion) => {
    action.reset();
    setValoracion(5);
    disputaConAcceso.current = false;
    setAbierta(clase);
  };
  const cerrar = () => {
    setAbierta(null);
    action.reset();
  };

  const id = etiquetaTarea(tarea.id);
  const negativa = abierta === 'dispute' || abierta === 'cancel';

  return (
    <>
      <div className={cn('flex flex-wrap', enPagina ? 'gap-3' : 'justify-end gap-1.5')}>
        {acciones.map((a) => (
          <button
            key={a.clase}
            type="button"
            onClick={() => abrir(a.clase)}
            className={cn('btn', !enPagina && 'btn-s', a.estilo)}
          >
            {a.texto}
          </button>
        ))}
      </div>

      <Dialog open={abierta !== null} onOpenChange={(o) => !o && !action.busy && cerrar()}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1.5rem)] flex-col sm:max-w-lg">
          {abierta && (
            <>
              <DialogHeader>
                <DialogTitle pieza={DIBUJO_DE_ACCION[abierta]}>{t(`tasks.dialog.${abierta}.title`, { id })}</DialogTitle>
                <DialogDescription className="text-ink-2">
                  {t(
                    abierta === 'autoRelease' && tarea.version === 'v2_5'
                      ? 'tasks.dialog.autoRelease.desc25'
                      : `tasks.dialog.${abierta}.desc`,
                  )}
                </DialogDescription>
              </DialogHeader>

              <DialogBody>
                {abierta === 'result' ? (
                  // `key`: el visor lee su copia guardada al montarse.
                  <ResultDialog key={tarea.id.toString()} task={tarea} />
                ) : action.busy || action.txHash ? (
                  <TxProgress action={action} onClose={cerrar} />
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="pozo p-4 text-[0.875rem] tabular-nums text-ink-2">
                      {t('tasks.escrowAmount')}:{' '}
                      <span className="font-semibold">
                        <Dinero cantidad={formatImporte(enUnidades(tarea.amountWei, tarea.currency))} simbolo={simboloDeTarea(tarea)} />
                      </span>
                    </div>

                    {abierta === 'approve' && (
                      <div className="flex flex-col gap-2">
                        <span className="text-[0.8125rem] font-medium text-ink-2">{t('tasks.dialog.approve.ratingLabel')}</span>
                        <div className="flex gap-1" role="radiogroup" aria-label={t('tasks.dialog.approve.ratingLabel')}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              role="radio"
                              aria-checked={valoracion === n}
                              aria-label={String(n)}
                              onClick={() => setValoracion(n)}
                              className="rounded-full p-1 transition-transform hover:scale-110"
                            >
                              <Star
                                size={26}
                                className={n <= valoracion ? 'fill-honey text-honey' : 'fill-line text-line'}
                                strokeWidth={0}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={cerrar}
                        className="btn btn-linea flex-1"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void action.run(peticion(abierta))}
                        className={cn('btn flex-1', negativa ? 'btn-peligro' : 'btn-miel')}
                      >
                        {t(`tasks.dialog.${abierta}.confirm`)}
                      </button>
                    </div>
                  </div>
                )}
              </DialogBody>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
