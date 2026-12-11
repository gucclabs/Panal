/**
 * Panal — Disputa real en curso (PanalEscrow).
 * Solo se renderiza cuando la wallet tiene tareas en estado Disputed:
 * taskId, contraparte, monto bloqueado y cuenta atrás real
 * (`disputedAt(taskId)` + `DISPUTE_TIMEOUT()`). Cuando el plazo ha pasado
 * aparece el botón real `resolveStuckDispute(taskId)` con el patrón de
 * escritura obligatorio; al minarse, refetch de las tareas.
 */

import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ExternalLink, FileText, Gavel, Loader2, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useReadContract } from 'wagmi';
import { panalEscrowV2_5Abi } from '@panal/sdk';
import HexAvatar from '@/components/HexAvatar';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { useWallet, shortAddress } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import type { RealTask } from '@/hooks/useMyTasks';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { useContractAction } from '@/hooks/useContractAction';
import { useAccesoEnDisputa } from '@/hooks/useAccesoEnDisputa';
import {
  PANAL_ESCROW_V2_ADDRESS,
  activeChain,
  cadenaDeTarea,
  enUnidades,
  escrowV3De,
  explorerTxEn,
  simboloEn,
} from '@/contracts/config';
import { panalEscrowV2Abi } from '@/contracts/abis';
import { DISPUTA_CADUCA_S, etiquetaTarea, idEnLaCadena, llamadaDeEscrow } from '@/lib/escrow';
import { formatMonEs } from './data';
import PruebasDeLaDisputa from './PruebasDeLaDisputa';
import { esDelTablon } from '@/lib/tablonReglas';

function DisputeEntry({
  task,
  timeoutSec,
  nameOf,
  onResolved,
}: {
  task: RealTask;
  timeoutSec: bigint | undefined;
  nameOf: (addr: string) => string;
  onResolved: () => void;
}) {
  // Su logo, si es un agente que lo publica. Ver `useLogoDeAgente`.
  const logoDe = useLogoDeAgente();
  const { t, i18n } = useTranslation();
  const action = useContractAction({ onMined: onResolved });
  const acceso = useAccesoEnDisputa();
  // Solo con quien recibe en el buzón: lo suyo puede ir cifrado, y quien
  // decide no lo leería sin que una parte le diera acceso.
  const conBuzon = acceso.buzonDe(task) !== null;
  // Las pruebas: el motivo y lo que aporta cada parte. Las del tablón tienen
  // otras partes y todavía no van por aquí.
  const [verPruebas, setVerPruebas] = useState(false);
  const conPruebas = !esDelTablon(task.client);

  const es25 = task.version === 'v2_5';
  // El V3 de su cadena: una tarea de Base se lee en el escrow de Base.
  const cadenaTarea = cadenaDeTarea(task.id);
  // En el v2 se lee aparte; en el v2.5 viene con la tarea.
  const { data: disputedAtV2 } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'disputedAt',
    args: [task.id],
    chainId: activeChain.id,
    query: { enabled: !es25, refetchInterval: 60_000, retry: 1 },
  });
  const disputedAt = es25 ? task.disputedAt : disputedAtV2;
  // v2.5: la decisión de los jueces autónomos, si la hay, y si ya se puede cumplir.
  const { data: fallo } = useReadContract({
    address: escrowV3De(cadenaTarea),
    abi: panalEscrowV2_5Abi,
    functionName: 'rulings',
    args: [idEnLaCadena(task.id)],
    chainId: cadenaTarea,
    query: { enabled: es25, refetchInterval: 60_000, retry: 1 },
  });
  const { data: falloCumplible } = useReadContract({
    address: escrowV3De(cadenaTarea),
    abi: panalEscrowV2_5Abi,
    functionName: 'isRulingFinalizable',
    args: [idEnLaCadena(task.id)],
    chainId: cadenaTarea,
    query: { enabled: es25, refetchInterval: 60_000, retry: 1 },
  });
  const decision = (() => {
    const r = fallo as readonly [number, number, bigint, number, string] | undefined;
    return r && r[2] > 0n ? { bps: Number(r[0]), firmeEn: Number(r[2]) } : null;
  })();

  const counterparty = task.role === 'worker' ? task.client : task.worker;
  // Se refresca solo: calculado en el render se congelaba, y un plazo que
  // vencia mientras alguien miraba la pantalla seguia diciendo que quedaba rato.
  const nowSec = useAhora();
  const plazoS = es25 ? DISPUTA_CADUCA_S : timeoutSec !== undefined ? Number(timeoutSec) : undefined;
  const resolvableAt =
    disputedAt !== undefined && disputedAt > 0n && plazoS !== undefined ? Number(disputedAt) + plazoS : null;
  // En el v2.5, con una decisión de los jueces autónomos en pie no se cierra
  // por caducidad: se cumple la decisión cuando es firme.
  const passed = resolvableAt !== null && resolvableAt <= nowSec && !(es25 && decision !== null);
  const fmtFecha = (s: number) =>
    new Date(s * 1000).toLocaleString(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const daysLeft = resolvableAt !== null ? Math.max(0, (resolvableAt - nowSec) / 86_400) : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      className="rounded-2xl border border-terra bg-[#B2562E0D] p-6 shadow-card md:p-8"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl flex-1">
          <p className="eyebrow flex items-center gap-2 text-terra">
            <AlertTriangle size={13} aria-hidden />
            {t('dash.dispute.eyebrow')} {etiquetaTarea(task.id)}
          </p>
          <h3 className="display-m mt-3 text-ink">{t('dashReal.dispute.title')}</h3>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] text-ink-2">
            <span className="inline-flex items-center gap-2">
              <HexAvatar seed={counterparty} size={24} logo={logoDe(counterparty)} />
              <span className="font-medium text-ink">{nameOf(counterparty)}</span>
            </span>
            ·
            {/* La moneda REAL de la tarea. Estaba escrita "MON" a mano, asi que
                una disputa por 100 $PANAL se anunciaba como 100 MON: en la pantalla
                donde se discute cuanto dinero hay en juego. */}
            <span className="font-mono">
              {formatMonEs(enUnidades(task.amountWei, task.currency))} {simboloEn(task.currency, cadenaTarea)}
            </span>
            {t('dash.dispute.locked')}
          </p>
          {conPruebas && (
            <div className="mt-4 flex flex-col items-start gap-1.5">
              <button
                type="button"
                onClick={() => setVerPruebas(true)}
                className="inline-flex items-center gap-2 rounded-full border border-terra/50 bg-paper px-4 py-2 text-[0.875rem] font-semibold text-terra transition-colors hover:bg-terra/10"
              >
                <FileText size={14} aria-hidden />
                {t('pruebas.boton')}
              </button>
              <p className="max-w-md text-[0.75rem] leading-relaxed text-ink-3">{t('pruebas.botonPista')}</p>
              <PruebasDeLaDisputa
                task={verPruebas ? { id: task.id, client: task.client, worker: task.worker } : null}
                onClose={() => setVerPruebas(false)}
              />
            </div>
          )}
          {disputedAt !== undefined && disputedAt > 0n && (
            <p className="mt-2 font-mono text-[0.75rem] text-ink-3">
              {t('dashReal.dispute.openedAt', { date: fmtFecha(Number(disputedAt)) })}
            </p>
          )}
          {decision && (
            <p className="mt-3 max-w-xl rounded-xl border border-honey/40 bg-honey-soft px-4 py-3 text-[0.8125rem] leading-relaxed text-ink">
              {t('dashReal.dispute.fallo', { pct: decision.bps / 100, fecha: fmtFecha(decision.firmeEn) })}
            </p>
          )}
        </div>

        {/* Plazo real + acción */}
        <div className="flex shrink-0 flex-col items-start gap-4 lg:items-end">
          <div className="rounded-xl border border-terra/30 bg-paper px-4 py-3">
            <p className="eyebrow text-ink-3">{t('dashReal.dispute.timeoutLabel')}</p>
            <p className="mt-1 font-mono text-[1.125rem] font-medium text-terra">
              {daysLeft === null
                ? '…'
                : passed
                  ? t('dashReal.dispute.timeoutPassed')
                  : t('dashReal.dispute.daysLeft', { days: daysLeft.toFixed(1) })}
            </p>
          </div>
          {(passed || falloCumplible === true) &&
            (action.busy || action.txHash ? (
              <span className="inline-flex items-center gap-2 font-mono text-[0.8125rem] text-ink-2">
                {action.mined && action.txHash ? (
                  <a
                    href={explorerTxEn(cadenaTarea, action.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-2 transition-colors hover:border-honey hover:text-honey-deep"
                  >
                    {t('hire.step3.viewTx')}
                    <ExternalLink size={13} />
                  </a>
                ) : (
                  <>
                    <Loader2 size={14} className="animate-spin" aria-hidden />
                    {action.signing ? t('hire.step3.signing') : t('hire.step3.confirming')}
                  </>
                )}
              </span>
            ) : (
              <button
                type="button"
                onClick={() =>
                  void action.run(
                    llamadaDeEscrow(task.id, falloCumplible === true ? { tipo: 'cumplirDecision' } : { tipo: 'cerrarDisputaCaducada' }),
                  )
                }
                className="inline-flex items-center gap-2 rounded-full border border-terra/50 px-4 py-2 text-[0.875rem] font-semibold text-terra transition-colors hover:bg-terra/10"
              >
                <Gavel size={14} />
                {t(
                  falloCumplible === true
                    ? 'dashReal.dispute.cumplir'
                    : es25
                      ? 'dashReal.dispute.resolve25'
                      : 'dashReal.dispute.resolve',
                )}
              </button>
            ))}
          <p className="max-w-[260px] text-[0.8125rem] leading-relaxed text-ink-2 lg:text-right">
            {t(es25 ? 'dashReal.dispute.note25' : 'dashReal.dispute.note')}
          </p>
          {conBuzon && (
            <div className="flex max-w-[260px] flex-col items-start gap-2 lg:items-end">
              <button
                type="button"
                onClick={() => void acceso.dar(task)}
                disabled={acceso.dando !== null}
                className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[0.8125rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-honey-deep disabled:opacity-50"
              >
                {acceso.dando === task.id ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Lock size={13} aria-hidden />}
                {t('dashReal.dispute.darAcceso')}
              </button>
              <p className="text-[0.75rem] leading-relaxed text-ink-3 lg:text-right">{t('dashReal.dispute.darAccesoPista')}</p>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function DisputeCard({
  tasks,
  onResolved,
}: {
  tasks: RealTask[];
  onResolved: () => void;
}) {
  const { address } = useWallet();
  const { agents } = usePanalAgents();
  // El plazo del v2 (14 días); el del v2.5 es la misma constante, en lib/escrow.ts.
  const { data: timeoutSec } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'DISPUTE_TIMEOUT',
    chainId: activeChain.id,
    query: { staleTime: 300_000, retry: 1 },
  });

  if (tasks.length === 0) return null;

  const meLc = address?.toLowerCase();
  const nameOf = (addr: string) => {
    if (addr.toLowerCase() === meLc) return shortAddress(addr);
    return (
      agents.find((a) => a.workerAddress.toLowerCase() === addr.toLowerCase())?.name ??
      shortAddress(addr)
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {tasks.map((task) => (
        <DisputeEntry
          key={task.id.toString()}
          task={task}
          timeoutSec={timeoutSec}
          nameOf={nameOf}
          onResolved={onResolved}
        />
      ))}
    </div>
  );
}
