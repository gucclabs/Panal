/**
 * Panal — tu archivo: lo que te han entregado, siempre alcanzable.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * QUÉ ARREGLA
 *
 * El contenido de un encargo solo se podía abrir mientras la tarea estuviera
 * en `Delivered`. O sea que APROBAR —pagar— era justo el gesto que te dejaba
 * sin forma de volver a lo que acababas de comprar: el botón desaparecía con
 * la tarea al pasar a `Completed`, y no había ninguna otra puerta.
 *
 * El contenido nunca se iba a ninguna parte. El bot del agente no mira el
 * estado de la tarea (`bot/src/http.ts`): comprueba la firma y que seas el
 * cliente, y sirve. Era la web la que dejaba de ofrecerlo.
 *
 * DE DÓNDE SALE CADA COSA
 *
 * La lista es de la CADENA, así que sale igual en cualquier navegador donde
 * conectes la misma wallet: no hay cuentas ni servidor de Panal que la guarde.
 * El texto entregado vive en el agente y, desde que se abre una vez, también
 * en una copia de ESTE navegador comprobada contra el `resultHash` on-chain.
 * Los adjuntos NO se copian —pesan— así que para bajarlos hace falta que el
 * agente siga en pie.
 *
 * POR QUÉ ES UNA PÁGINA Y NO UNA PESTAÑA DEL DASHBOARD
 *
 * El dashboard es de quien opera: KPIs, cobros, reputación, tu propio agente.
 * Esto es de quien compra, y quien compra no tiene por qué entrar en un panel
 * de administración para releer un informe que pagó.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatUnits } from 'viem';
import { FileText, Loader2 } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ResultDialog from '@/components/dashboard/ResultDialog';
import { TASK_STATUS, useMyTasks } from '@/hooks/useMyTasks';
import type { RealTask } from '@/hooks/useMyTasks';
import { usePanalAgents, isOnchainAgent } from '@/hooks/usePanalAgents';
import { useWallet } from '@/hooks/useWallet';
import { getTaskBrief } from '@/lib/taskBriefs';
import { hayEntrega, leerEntrega } from '@/lib/expedientes';
import { decimalesDe } from '@/contracts/config';
import { simboloDeTarea } from '@/lib/cuentasDeTareas';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import { etiquetaTarea } from '@/lib/escrow';
import Ambiente from '@/components/piezas/Ambiente';
import NotaEquipoCompartido from '@/components/NotaEquipoCompartido';
import Conecta from '@/components/piezas/Conecta';
import Pieza from '@/components/piezas/Pieza';
import Talon from '@/components/piezas/Talon';
import type { EstadoVisual } from '@/lib/estados';
import { Dinero } from '@/components/piezas/Pinta';
import Frase from '@/components/piezas/Frase';
import SinLeerEncargos from '@/components/dashboard/SinLeerEncargos';

/** Solo lo entregado. Un encargo sin entrega no tiene contenido que archivar. */
function esEntrega(task: RealTask): boolean {
  return task.role === 'client' && hayEntrega(task.resultHash);
}

/** Cuándo pasó, para ordenar: la entrega si consta, y si no, la creación. */
function cuando(task: RealTask): number {
  const ts = task.deliveredAt && task.deliveredAt > 0n ? task.deliveredAt : task.createdAt;
  return Number(ts) * 1000;
}

const ETIQUETA: Record<number, { clave: string; visual: EstadoVisual }> = {
  [TASK_STATUS.Delivered]: { clave: 'tasks.status.entregada', visual: 'entregado' },
  [TASK_STATUS.Completed]: { clave: 'tasks.status.completed', visual: 'aprobado' },
  [TASK_STATUS.Disputed]: { clave: 'tasks.status.disputa', visual: 'disputa' },
};

export default function Archivo() {
  // Su logo, si es un agente que lo publica. Ver `useLogoDeAgente`.
  const logoDe = useLogoDeAgente();
  useTituloDePagina('archivo.metaTitle');

  const { t, i18n } = useTranslation();
  const { address, connected, connecting } = useWallet();
  const { tasks, loading: cargandoTareas, error: errorTareas, refetch } = useMyTasks();
  const { agents, loading: cargandoAgentes } = usePanalAgents();
  const [abierta, setAbierta] = useState<RealTask | null>(null);

  const entregas = useMemo(() => {
    if (!address) return [];
    return tasks
      .filter(esEntrega)
      .sort((a, b) => cuando(b) - cuando(a))
      .map((task) => {
        const agente = agents.find(
          (a) => isOnchainAgent(a) && a.workerAddress.toLowerCase() === task.worker.toLowerCase(),
        );
        return {
          task,
          nombre: agente && isOnchainAgent(agente) ? agente.name : null,
          ruta: agente ? `/agente/${agente.id}` : null,
          pedido: getTaskBrief(task.taskHash),
          // Que ya esté en este navegador se dice, porque cambia lo que va a
          // pasar al abrirlo: se ve al momento y sin firmar nada.
          copiado: leerEntrega(task.id.toString()) !== null,
        };
      });
  }, [address, tasks, agents]);

  // Al recargar, wagmi tarda un instante en recuperar la sesión. Enseñar
  // «conecta tu wallet» en ese hueco es decirle a alguien que no tiene cuenta
  // justo cuando está entrando en la suya.
  if (!connected && connecting) {
    return (
      <div className="container-hive flex min-h-[60vh] items-center justify-center py-24">
        <Loader2 className="size-6 animate-spin text-ink-3" aria-hidden />
      </div>
    );
  }

  if (!connected) return <Conecta pieza="archivo" titulo={<Frase texto={t('archivo.title')} />} texto={t('archivo.connect')} />;

  const cargando = cargandoTareas || cargandoAgentes;

  return (
    <div className="con-ambiente relative">
      <Ambiente pieza="archivo" corazon={false} />
      <div className="container-hive relative pb-20 pt-8 md:pt-14">
        <h1 className="display-l max-w-[12ch]"><Frase texto={t('archivo.title')} /></h1>
        <p className="bajada mb-8 mt-4 max-w-xl md:mb-12">
          {t('archivo.subtitle')}
        </p>

        {entregas.length === 0 ? (
          cargando ? (
            <div className="flex justify-center py-20">
              <Loader2 className="size-6 animate-spin text-ink-3" aria-hidden />
            </div>
          ) : errorTareas ? (
            <SinLeerEncargos className="junto-a-la-pieza" onReintentar={refetch} />
          ) : (
            <div className="tarjeta junto-a-la-pieza flex flex-col items-center gap-4 px-6 py-12 text-center">
              <Pieza nombre="vacio" ancho={170} className="w-36" />
              <p className="max-w-sm text-[0.9375rem] leading-relaxed text-ink-2">
                {t('archivo.empty')}
              </p>
              <Link
                to="/mercado"
                className="btn btn-miel"
              >
                {t('chat.inbox.browse')}
              </Link>
            </div>
          )
        ) : (
          <ul className="junto-a-la-pieza flex flex-col gap-3">
            {entregas.map(({ task, nombre, ruta, pedido, copiado }) => {
              const et = ETIQUETA[task.status];
              return (
                <li
                  key={task.id.toString()}
                  className="tarjeta flex flex-col overflow-hidden sm:flex-row"
                >
                  {et && <Talon estado={et.visual}>{t(et.clave)}</Talon>}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-4 p-4 sm:flex-nowrap sm:p-5">
                    <HexAvatar seed={task.worker} size={56} logo={logoDe(task.worker)} />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        {ruta ? (
                          <Link to={ruta} className="nombre hover:underline">
                            {nombre}
                          </Link>
                        ) : (
                          <span className="nombre">
                            {nombre ?? `${task.worker.slice(0, 6)}…${task.worker.slice(-4)}`}
                          </span>
                        )}
                        <span className="text-[0.8125rem] tabular-nums text-ink-3">{etiquetaTarea(task.id)}</span>
                      </div>

                      {/* Lo que pediste, si este navegador lo guardó. Sin ello la
                          fila diría solo «#7 · 2 MON», que no recuerda nada. */}
                      <p className="texto-ficha mt-1 line-clamp-2 text-ink-2">
                        {pedido ?? <span className="text-ink-3">{t('tasks.briefMissing')}</span>}
                      </p>

                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-ink-3">
                        <span>
                          {new Date(cuando(task)).toLocaleDateString(i18n.language, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                        <span aria-hidden>·</span>
                        <span className="font-bold tabular-nums">
                          <Dinero cantidad={formatUnits(task.amountWei, decimalesDe(task.currency))} simbolo={simboloDeTarea(task)} />
                        </span>
                        {copiado && (
                          <>
                            <span aria-hidden>·</span>
                            <span className="text-olive">{t('archivo.saved')}</span>
                          </>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAbierta(task)}
                      className="btn btn-lechuga w-full shrink-0 sm:w-auto"
                    >
                      <FileText size={14} aria-hidden />
                      {t('archivo.view')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <NotaEquipoCompartido className="mt-8" />

        <p className="junto-a-la-pieza mt-6 px-1 text-[0.8125rem] leading-relaxed text-ink-3">{t('archivo.note')}</p>
      </div>

      <Dialog open={abierta !== null} onOpenChange={(o) => !o && setAbierta(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1.5rem)] flex-col sm:max-w-lg">
          {abierta && (
            <>
              <DialogHeader>
                <DialogTitle pieza="entrega">
                  {t('tasks.dialog.result.title', { id: etiquetaTarea(abierta.id) })}
                </DialogTitle>
                <DialogDescription className="text-ink-2">
                  {t('tasks.dialog.result.desc')}
                </DialogDescription>
              </DialogHeader>
              {/* `key`: el visor lee su copia guardada en el inicializador del
                  estado, así que tiene que remontarse al cambiar de entrega. */}
              <DialogBody>
                <ResultDialog key={abierta.id.toString()} task={abierta} />
              </DialogBody>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
