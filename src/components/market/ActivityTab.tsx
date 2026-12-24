import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Check, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import TxHash from '@/components/TxHash';
import Sello from '@/components/piezas/Sello';
import type { EstadoVisual } from '@/lib/estados';
import { cn } from '@/lib/utils';
import type { Agent } from '@/data/agents';
import { formatMon } from '@/data/agents';
import { timeAgo, truncateHash } from '@/data/events';
import { cadenaDeClave, enUnidades, simboloEn } from '@/contracts/config';
import { useIndexAgentEvents, type IndexedEvent } from '@/lib/indexer';
import { Dinero } from '@/components/piezas/Pinta';

type ActivityStatus = 'completada' | 'en-curso' | 'disputa';

const STATUS_STYLES: Record<ActivityStatus, { label: string; estado: EstadoVisual }> = {
  completada: { label: 'activity.status.completada', estado: 'aprobado' },
  'en-curso': { label: 'activity.status.enCurso', estado: 'enCurso' },
  disputa: { label: 'activity.status.disputa', estado: 'disputa' },
};

/** Evento indexado → estado de la fila. */
function statusOf(ev: IndexedEvent): ActivityStatus {
  switch (ev.event) {
    case 'TaskCreated':
    case 'TaskClaimed':
    case 'TaskDelivered':
      return 'en-curso';
    case 'TaskDisputed':
    case 'DisputeResolved':
    case 'TaskCancelled':
      return 'disputa';
    default:
      return 'completada';
  }
}

/** Evento indexado → etiqueta i18n de la columna "servicio". */
function eventLabel(ev: IndexedEvent): string {
  switch (ev.event) {
    case 'TaskCreated':
    case 'TaskClaimed':
      return 'live.events.contratacion';
    case 'TaskDelivered':
      return 'live.events.entrega';
    case 'TaskCompleted':
    case 'Withdrawal':
      return 'live.events.pago';
    case 'TaskDisputed':
    case 'DisputeResolved':
      return 'live.events.disputa';
    case 'AgentRegistered':
      return 'live.events.registro';
    case 'TaskAccepted':
      return 'pasos.clave.aceptado';
    case 'TaskCancelled':
      return 'pasos.clave.cancelado';
    case 'TaskClosed':
      return 'pasos.clave.cerrado';
    case 'RefundPending':
      return 'pasos.clave.devolucion';
    // Lo que el dueño cambia de su agente: precios, categorías, datos, encendido.
    case 'PriceUpdated':
    case 'PricesSet':
    case 'CategoriesSet':
    case 'MetadataUpdated':
    case 'ActiveUpdated':
      return 'activity.perfil';
    default:
      // Uno que esta web no conoce: su nombre en el contrato, tal cual.
      return ev.event;
  }
}

/** Monto del evento formateado ("0.15 MON"), o '—' si el evento no lleva monto. */
function amountOf(ev: IndexedEvent): string | null {
  const wei = ev.args['workerPaid'] ?? ev.args['amount'];
  if (wei === undefined) return null;
  const currency = String(ev.args['currency'] ?? ev.args['token'] ?? '');
  try {
    return `${formatMon(enUnidades(BigInt(String(wei)), currency || null), 5)} ${simboloEn(currency || null, cadenaDeClave(ev.cadena ?? 'monad'))}`;
  } catch {
    return null;
  }
}

interface ActivityRow {
  id: string;
  tx: string;
  client: string;
  service: string;
  amount: string | null;
  status: ActivityStatus;
  ago: string;
}

/**
 * Tab Actividad on-chain (agente.md S3): eventos REALES del agente desde el
 * indexador (TaskCreated → Withdrawal), con TxHash, badges de estado y
 * exportación CSV de los mismos datos. Sin eventos → empty state.
 */
export default function ActivityTab({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const { events, loading } = useIndexAgentEvents(agent.wallet);
  // Sello de carga del componente para el "hace X" (evita impurezas en render).
  const [now] = useState(() => Date.now());

  const rows = useMemo<ActivityRow[]>(
    () =>
      events.map((ev) => ({
        id: ev.id,
        tx: ev.txHash,
        client: truncateHash(String(ev.args['client'] ?? ev.args['agent'] ?? ev.args['to'] ?? '')),
        service: eventLabel(ev),
        amount: amountOf(ev),
        status: statusOf(ev),
        ago: timeAgo(Math.max(0, Math.floor(now / 1000) - ev.ts), t),
      })),
    [events, now, t],
  );

  const exportCsv = () => {
    const lines = [
      'tx;cliente;evento;monto;estado;cuando',
      ...rows.map((r) =>
        [r.tx, r.client, `"${r.service.includes('.') ? t(r.service) : r.service}"`, r.amount ?? '', t(STATUS_STYLES[r.status].label), `"${r.ago}"`].join(';'),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `actividad-${agent.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast(t('activity.csvToast'), { icon: <Download size={14} className="text-olive" /> });
  };

  const copyRowHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
    } catch {
      /* portapapeles no disponible */
    }
    toast(t('activity.hashToast'), { icon: <Check size={14} className="text-olive" /> });
  };

  if (!loading && rows.length === 0) {
    return (
      <p className="tarjeta-hueco px-4 py-6 text-center text-[0.875rem] text-ink-3">
        {t('detail.activity.empty')}
      </p>
    );
  }

  return (
    <div>
      {/* header con export */}
      <div className="mb-5 flex items-center justify-between gap-4">
        <p className="text-[0.875rem] text-ink-3">
          {t('activity.lastTasks', { count: rows.length })}
        </p>
        <button
          type="button"
          onClick={exportCsv}
          className="btn btn-s btn-linea shrink-0 whitespace-nowrap"
        >
          <Download size={14} aria-hidden />
          {t('activity.exportCsv')}
        </button>
      </div>

      <div className="overflow-x-auto tarjeta">
        <Table>
          <TableHeader>
            <TableRow className="border-line hover:bg-transparent">
              {[t('activity.colTx'), t('activity.colClient'), t('activity.colService'), t('activity.colAmount'), t('activity.colStatus'), ''].map((h, i) => (
                <TableHead
                  key={h || 'cuando'}
                  className={cn(
                    'text-[0.8125rem] font-semibold text-ink-3',
                    i === 0 && 'ps-5',
                    i === 3 && 'text-end',
                    i === 5 && 'pe-5 text-end',
                  )}
                >
                  {i === 5 ? t('activity.colWhen') : h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => {
              const st = STATUS_STYLES[r.status];
              return (
                <motion.tr
                  key={r.id}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '0px 0px -4% 0px' }}
                  transition={{ duration: 0.4, delay: i * 0.04, ease: 'easeOut' }}
                  onClick={() => copyRowHash(r.tx)}
                  className="cursor-pointer border-line transition-colors hover:bg-honey-soft"
                  title={t('activity.copyHashTitle')}
                >
                  <TableCell className="ps-5" onClick={(e) => e.stopPropagation()}>
                    <TxHash hash={r.tx} />
                  </TableCell>
                  <TableCell className="font-mono text-[0.8125rem] text-ink-2">{r.client}</TableCell>
                  <TableCell className="text-[0.8125rem] text-ink-2">{r.service.includes('.') ? t(r.service) : r.service}</TableCell>
                  <TableCell className="text-end text-[0.8125rem] font-semibold tabular-nums text-ink-2">
                    {r.amount ? <Dinero cantidad={r.amount.split(' ')[0]} simbolo={r.amount.split(' ')[1]} /> : '—'}
                  </TableCell>
                  <TableCell>
                    <Sello estado={st.estado}>{t(st.label)}</Sello>
                  </TableCell>
                  <TableCell className="pe-5 text-end text-[0.8125rem] text-ink-3">{r.ago}</TableCell>
                </motion.tr>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <p className="mt-4 text-[0.8125rem] text-ink-3">
        {t('activity.offchainNote')}
      </p>
    </div>
  );
}
