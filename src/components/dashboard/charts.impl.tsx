/**
 * Panal — Gráficas del dashboard alimentadas con datos reales.
 * EarningsAreaChart: serie acumulada de gasto del cliente a partir de
 * createdAt on-chain.
 */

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

/* Una superficie maciza del amarillo del logo, con el borde un punto más claro. */
const TRAZO = '#F6BF63';
const RELLENO = '#E29A2E';
const LINE = '#2d2941';
const INK_3 = '#A3998C';

const AXIS_STYLE = { fontFamily: 'var(--letra-texto)', fontSize: 12, fill: INK_3 } as const;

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

/* ---------- Área acumulada de gasto (cliente, real) ---------- */

export function EarningsAreaChart({ data, rangeKey, unit }: { data: EarningsPoint[]; rangeKey: string; unit?: string }) {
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
          <CartesianGrid stroke={LINE} strokeDasharray="0" vertical={false} />
          <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={{ stroke: LINE }} interval="preserveStartEnd" minTickGap={36} tickMargin={8} tickFormatter={rotulo} />
          <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => rotulo(corto.format(v))} />
          <Tooltip content={<HiveTooltip unit={unit} />} cursor={{ stroke: '#F6F2EB', strokeWidth: 2 }} />
          <Area
            key={rangeKey}
            // A escalones: entre dos encargos no se gasta nada, y una curva decía que sí.
            // Cada día centrado en su fecha, para que el último también tenga ancho.
            type="step"
            dataKey="mon"
            stroke={TRAZO}
            strokeWidth={3}
            fill={RELLENO}
            fillOpacity={1}
            isAnimationActive
            animationDuration={900}
            activeDot={{ r: 6, fill: TRAZO, stroke: '#17110A', strokeWidth: 3 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </motion.div>
  );
}
