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
import { movimientosDe, type Movimiento } from '@/lib/ficha-historial';
import { useHistorialDeAgente } from '@/lib/indexer';
import { Dinero } from '@/components/piezas/Pinta';

type ActivityStatus = 'completada' | 'en-curso' | 'disputa' | 'cancelada';

const STATUS_STYLES: Record<ActivityStatus, { label: string; estado: EstadoVisual }> = {
  completada: { label: 'activity.status.completada', estado: 'aprobado' },
  'en-curso': { label: 'activity.status.enCurso', estado: 'enCurso' },
  disputa: { label: 'activity.status.disputa', estado: 'disputa' },
  cancelada: { label: 'tasks.status.cancelled', estado: 'cancelado' },
};

/** Cuántos se enseñan de entrada, y de cuántos en cuántos se piden más. */
const DE_UNA_VEZ = 30;

/**
 * El estado de la fila: cómo está HOY el encargo del que habla. Con el del paso
 * suelto, un encargo cobrado hace un mes seguía «En curso» en la fila de su
 * entrega. Lo que no es de un encargo (un precio, un retiro) ya está hecho.
 */
function statusOf(m: Movimiento): ActivityStatus {
  switch (m.situacion) {
    case 'enCurso':
      return 'en-curso';
    case 'disputa':
      return 'disputa';
    case 'cancelado':
      return 'cancelada';
    default:
      return 'completada';
  }
}

/** Evento indexado → etiqueta i18n de la columna "servicio". */
function eventLabel(m: Movimiento): string {
  switch (m.evento) {
    case 'TaskCreated':
    case 'TaskClaimed':
      return 'live.events.contratacion';
    case 'TaskDelivered':
      return 'live.events.entrega';
    case 'TaskCompleted':
      return 'live.events.pago';
    case 'Withdrawal':
      return 'payments.withdrawalRow';
    case 'TaskDisputed':
      return 'live.events.disputa';
    case 'DisputeResolved':
      return 'pasos.clave.resuelto';
    case 'AgentRegistered':
      return 'live.events.registro';
    case 'TaskAccepted':
      return 'pasos.clave.aceptado';
    case 'TaskCancelled':
      return 'pasos.clave.cancelado';
    case 'TaskClosed':
      // El V3 cierra todo con el mismo evento: el que paga es el cobro.
      return m.sinEntrega ? 'pasos.clave.cancelado' : m.importe && m.importe.cuanto > 0n ? 'live.events.pago' : 'pasos.clave.cerrado';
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
      return m.evento;
  }
}

/** El importe con su moneda ("0.15 MON"), o null si el movimiento no mueve dinero. */
function amountOf(m: Movimiento): string | null {
  if (!m.importe) return null;
  const { cuanto, moneda } = m.importe;
  return `${formatMon(enUnidades(cuanto, moneda), 5)} ${simboloEn(moneda, cadenaDeClave(m.cadena))}`;
}

interface ActivityRow {
  id: string;
  tx: string;
  cadena: number;
  client: string;
  service: string;
  amount: string | null;
  status: ActivityStatus;
  ago: string;
}

/**
 * Tab Actividad on-chain (agente.md S3): los movimientos REALES del agente
 * según el índice (contratación → cobro, retiros y cambios de su ficha), con su
 * TxHash, el estado de cada encargo y exportación CSV de los mismos datos.
 */
export default function ActivityTab({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const { historial, loading, error } = useHistorialDeAgente(agent.wallet);
  // Sello de carga del componente para el "hace X" (evita impurezas en render).
  const [now] = useState(() => Date.now());
  const [aLaVista, setALaVista] = useState(DE_UNA_VEZ);

  const rows = useMemo<ActivityRow[]>(
    () =>
      (historial ? movimientosDe(historial.eventos, historial.tareas) : []).map((m) => ({
        id: m.id,
        tx: m.tx,
        cadena: cadenaDeClave(m.cadena),
        client: m.cliente ? truncateHash(m.cliente) : '—',
        service: eventLabel(m),
        amount: amountOf(m),
        status: statusOf(m),
        ago: timeAgo(Math.max(0, Math.floor(now / 1000) - m.ts), t),
      })),
    [historial, now, t],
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
        {t(error ? 'live.error' : 'detail.activity.empty')}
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
            {rows.slice(0, aLaVista).map((r, i) => {
              const st = STATUS_STYLES[r.status];
              return (
                <motion.tr
                  key={r.id}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '0px 0px -4% 0px' }}
                  transition={{ duration: 0.4, delay: Math.min(i % DE_UNA_VEZ, 10) * 0.04, ease: 'easeOut' }}
                  onClick={() => copyRowHash(r.tx)}
                  className="cursor-pointer border-line transition-colors hover:bg-honey-soft"
                  title={t('activity.copyHashTitle')}
                >
                  <TableCell className="ps-5" onClick={(e) => e.stopPropagation()}>
                    <TxHash hash={r.tx} cadena={r.cadena} />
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
      {rows.length > aLaVista && (
        <div className="mt-4 flex justify-center">
          <button type="button" onClick={() => setALaVista((n) => n + DE_UNA_VEZ)} className="btn btn-s btn-linea">
            {t('activity.more')}
          </button>
        </div>
      )}

      <p className="mt-4 text-[0.8125rem] text-ink-3">
        {t('activity.offchainNote')}
      </p>
    </div>
  );
}
