/**
 * Panal — Gráficas del dashboard alimentadas con datos reales.
 * EarningsAreaChart (serie acumulada de gasto del cliente a partir de
 * createdAt on-chain) y WalletSparkline (retiros reales del usuario).
 */

import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { EarningsPoint } from './data';
import { formatImporte } from './data';

/* Miel, como el resto de la web. */
const TRAZO = '#E9A53A';
const RELLENO = '#E29A2E';
const LINE = 'rgba(183,168,252,.13)';
const INK_3 = '#948DAE';

const AXIS_STYLE = { fontFamily: 'Inter, system-ui, sans-serif', fontSize: 12, fill: INK_3 } as const;

/* ---------- Tooltip personalizado (paper, hairline, mono) ---------- */

interface TooltipPayloadItem {
  value?: number | string;
  payload?: Record<string, unknown>;
}

function HiveTooltip({ active, payload, label, unit }: { active?: boolean; payload?: TooltipPayloadItem[]; label?: string; unit?: string }) {
  const { t, i18n } = useTranslation();
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as { mon?: number; tareas?: number } | undefined;
  return (
    <div dir={i18n.dir()} className="hoja rounded-xl px-3 py-2">
      {label && <p className="mb-0.5 text-[0.75rem] text-ink-3">{label}</p>}
      {point?.mon !== undefined && (
        <p className="text-[0.875rem] font-semibold tabular-nums text-ink">
          {formatImporte(point.mon)} {unit ?? 'MON'}
          {!!point.tareas && <span className="text-ink-3"> · {point.tareas} {t('swarm.tasks')}</span>}
        </p>
      )}
    </div>
  );
}

/* ---------- Hueco de una grafica sin datos ---------- */

/* ---------- Área acumulada de gasto (cliente, real) ---------- */

export function EarningsAreaChart({ data, rangeKey, unit }: { data: EarningsPoint[]; rangeKey: string; unit?: string }) {
  const gid = useId();
  const { i18n } = useTranslation();
  // «10 mil» en vez de «10000»: con la cifra entera, la primera se cortaba.
  const corto = new Intl.NumberFormat(i18n.language, { notation: 'compact', maximumSignificantDigits: 3 });
  // Cada rótulo guarda su orden: en árabe el número va a la derecha de su palabra.
  const rotulo = (texto: string) => (i18n.dir() === 'rtl' ? `\u2067${texto}\u2069` : texto);
  return (
    // De izquierda a derecha también en árabe y urdu: heredando la dirección, las
    // cifras del eje se anclaban al revés y caían dentro de la gráfica.
    <motion.div
      dir="ltr"
      initial={{ scaleX: 0, opacity: 0.4 }}
      animate={{ scaleX: 1, opacity: 1 }}
      transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
      style={{ transformOrigin: 'left center' }}
      className="h-[280px] w-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={RELLENO} stopOpacity={0.42} />
              <stop offset="100%" stopColor={RELLENO} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={LINE} strokeDasharray="0" vertical={false} />
          <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={{ stroke: LINE }} interval="preserveStartEnd" minTickGap={36} tickMargin={8} tickFormatter={rotulo} />
          <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => rotulo(corto.format(v))} />
          <Tooltip content={<HiveTooltip unit={unit} />} cursor={{ stroke: TRAZO, strokeDasharray: '3 3' }} />
          <Area
            key={rangeKey}
            type="monotone"
            dataKey="mon"
            stroke={TRAZO}
            strokeWidth={2}
            fill={`url(#${gid})`}
            isAnimationActive
            animationDuration={900}
            activeDot={{ r: 4, fill: TRAZO, stroke: '#F2EFFA', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </motion.div>
  );
}

/* ---------- Sparkline de saldo (se dibuja, dashoffset 1s) ---------- */

export function WalletSparkline({
  data,
  width = 220,
  height = 64,
  className,
}: {
  data: number[];
  width?: number;
  height?: number;
  /** clases extra (p. ej. ancho fluido en móvil); el viewBox mantiene la proporción */
  className?: string;
}) {
  const { t } = useTranslation();
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const step = width / (data.length - 1);
  const points = data.map((v, i) => `${(i * step).toFixed(1)},${(height - 6 - ((v - min) / span) * (height - 14)).toFixed(1)}`);
  const path = `M${points.join(' L')}`;
  const area = `${path} L${width},${height} L0,${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={['overflow-visible', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={t('wallet.chartAria')}
    >
      <path d={area} fill={RELLENO} opacity={0.18} />
      <motion.path
        d={path}
        fill="none"
        stroke={TRAZO}
        strokeWidth={2}
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        whileInView={{ pathLength: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1, ease: 'easeOut' }}
      />
      <circle cx={width} cy={points[points.length - 1].split(',')[1]} r={3.5} fill={TRAZO} stroke="#EFEAF8" strokeWidth={1.5} />
    </svg>
  );
}
