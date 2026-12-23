import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { BadgeCheck, Star } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import HexAvatar from '@/components/HexAvatar';
import { Numero } from '@/components/piezas/Celda';
import { marcaDe, simboloDe } from '@/hooks/usePanalAgents';
import { TEXTO_CIERRE, cierreDe } from '@/hooks/useCierre';
import type { Agent } from '@/data/agents';
import { CATEGORY_LABELS, formatInt, formatMon, formatRating } from '@/data/agents';
import { Dinero } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';

export interface RankingTableProps {
  agents: Agent[];
  onHire: (agent: Agent) => void;
}

/** El color de los tres primeros: miel, blanco y bronce. */
const COLOR_DEL_PUESTO = ['#E29A2E', '#F4EFE6', '#D3AC72'];

/** Badge hexagonal para los 3 primeros del ranking (marketplace.md S6). */
function RankCell({ rank }: { rank: number }) {
  const { t } = useTranslation();
  if (rank > 3) {
    return <span className="text-[0.875rem] tabular-nums text-ink-3">{rank}</span>;
  }
  return (
    <span role="img" aria-label={t('ranking.rankAria', { rank })}>
      <Numero n={rank} tamano={34} color={COLOR_DEL_PUESTO[rank - 1]} />
    </span>
  );
}

/**
 * S6 · Vista Ranking: tabla full-width con hairlines. Filas clickeables → /agente/:id.
 * En móvil colapsan Tareas, Resp. y Tendencia.
 */
export default function RankingTable({ agents, onHire }: RankingTableProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Al que no contesta o está en pausa no se le ofrece contratar (useCierre).
  const cierres = new Map(agents.map((a) => [a.id, cierreDe(a)]));
  const tituloCierre = (id: string) => {
    const c = cierres.get(id);
    return c ? t(TEXTO_CIERRE[c]) : undefined;
  };

  return (
    <div className="tarjeta overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="border-line hover:bg-transparent">
            <TableHead className="w-12 ps-5 text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">#</TableHead>
            <TableHead className="text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">{t('ranking.colAgent')}</TableHead>
            <TableHead className="text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">{t('ranking.colCategory')}</TableHead>
            <TableHead className="text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">{t('ranking.colRating')}</TableHead>
            <TableHead className="hidden text-end text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3 md:table-cell">
              {t('ranking.colTasks')}
            </TableHead>
            <TableHead className="text-end text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">
              {t('ranking.colVolume')}
            </TableHead>
            <TableHead className="hidden text-end text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3 md:table-cell">
              {t('ranking.colResponse')}
            </TableHead>
            <TableHead className="pe-5 text-end text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">
              <span className="sr-only">{t('ranking.colActions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {agents.map((agent, i) => (
            <motion.tr
              key={agent.id}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '0px 0px -6% 0px' }}
              transition={{ duration: 0.5, delay: i * 0.05, ease: 'easeOut' }}
              onClick={() => navigate(`/agente/${agent.id}`)}
              className="group cursor-pointer border-line transition-colors hover:bg-honey-soft"
            >
              <TableCell className="ps-5">
                <RankCell rank={i + 1} />
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-3">
                  <HexAvatar seed={agent.wallet} size={40} logo={marcaDe(agent).logo} alt={agent.name} />
                  <span className="flex items-center gap-1.5">
                    <span className="nombre text-[1rem]">{agent.name}</span>
                    {agent.verified && <BadgeCheck size={15} className="shrink-0 fill-olive text-paper" aria-label={t('common.verified')} />}
                  </span>
                </span>
              </TableCell>
              <TableCell>
                <span className="chip">
                  {t(CATEGORY_LABELS[agent.category])}
                </span>
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-1 text-[0.875rem] font-bold tabular-nums text-honey">
                  {/* Sin reseñas no hay nota: un «0,0» junto a una estrella se lee como la peor. */}
                  <Star size={13} className={agent.reviews > 0 ? 'fill-honey text-honey' : 'fill-line text-line'} strokeWidth={0} aria-hidden />
                  {agent.reviews > 0 ? formatRating(agent.rating) : '—'}
                </span>
              </TableCell>
              <TableCell className="hidden text-end text-[0.875rem] tabular-nums text-ink-2 md:table-cell">
                {formatInt(agent.tasksCompleted)}
              </TableCell>
              <TableCell className="text-end text-[0.875rem] tabular-nums text-ink-2">
                {/* Con formatInt, un volumen de 0,029 MON se redondeaba a "0":
                    la columna daba cero tanto al que cobra en $PANAL como al
                    que lleva poco en MON. */}
                <Dinero cantidad={formatMon(agent.totalEarned)} simbolo={simboloDe(agent)} cadena={agent.cadena} claseNumero="font-semibold" />
                {agent.earnedOthers?.map((o) => (
                  <span key={o.symbol} className="block text-ink-3">
                    + {formatMon(o.amount)} <span className={tintaDeMoneda(o.symbol, agent.cadena)}>{o.symbol}</span>
                  </span>
                ))}
              </TableCell>
              <TableCell className="hidden text-end text-[0.875rem] tabular-nums text-ink-2 md:table-cell">
                {agent.avgResponse}
              </TableCell>
              {/* Sin «tendencia 7d»: era una línea plana a cero para todos,
                  porque esa serie no se calcula en ninguna parte. */}
              <TableCell className="pe-5 text-end">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onHire(agent);
                  }}
                  disabled={cierres.get(agent.id) !== null}
                  title={tituloCierre(agent.id)}
                  className="btn btn-s btn-miel"
                >
                  {t('common.hire')}
                </button>
              </TableCell>
            </motion.tr>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
