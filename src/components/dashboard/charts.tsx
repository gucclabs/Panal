/**
 * Panal — la fachada de las gráficas.
 *
 * POR QUÉ HAY DOS ARCHIVOS. `recharts` pesa 512 kB y arrastra `lodash` entero,
 * otros 187: setecientos kilobytes que estaban en el paquete inicial de TODO el
 * sitio, portada incluida, para dibujar dos gráficas que solo existen en el
 * panel y en una tarjeta del mercado.
 *
 * Aquí se quedan la envoltura, `EmptyChart` y `SinGrafica`, que no tocan recharts. Lo pesado
 * vive en `charts.impl.tsx` y se descarga cuando de verdad hay una gráfica que
 * pintar. Quien las usa no cambia ni un import: sigue pidiéndolas a este
 * archivo.
 *
 * El `fallback` tiene la ALTURA EXACTA de la gráfica que sustituye. Si no, la
 * página da un salto cuando llega el trozo, y ese salto es peor que la espera:
 * mueve lo que alguien estaba leyendo.
 */

import { Suspense, lazy } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import Celda from '@/components/piezas/Celda';
import type { EarningsPoint } from './data';

/**
 * Se enseña en vez de una linea plana en cero.
 *
 * Vivia dentro de Dashboard.tsx, y salio de ahi al hacer el grafico de $PANAL:
 * una pagina no deberia ser de donde otros componentes importan sus piezas.
 */
export function EmptyChart({ title, text }: { title: string; text: string }) {
  return (
    <div className="tarjeta-hueco flex h-[220px] flex-col items-center justify-center gap-3 px-6 text-center">
      <Celda Icono={ChartNoAxesColumn} color="#A39CBD" tamano={48} />
      <p className="font-display text-[1rem] font-semibold text-ink">{title}</p>
      <p className="max-w-sm text-[0.8125rem] leading-relaxed text-ink-3">{text}</p>
    </div>
  );
}

/**
 * Una gráfica que la cadena no permite hacer, dicha en una fila: qué sería y
 * por qué no está. Va dentro de una lista (`<ul>`).
 */
export function SinGrafica({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <li className="flex items-start gap-3.5 px-5 py-4">
      <Celda Icono={ChartNoAxesColumn} color="#A39CBD" tamano={38} />
      <div className="min-w-0">
        <h3 className="titulo-ficha">{titulo}</h3>
        <p className="mt-0.5 max-w-3xl text-[0.875rem] leading-relaxed text-ink-3">{texto}</p>
      </div>
    </li>
  );
}

/* ---------- Lo pesado, a demanda ---------- */

const AreaReal = lazy(() =>
  import('./charts.impl').then((m) => ({ default: m.EarningsAreaChart })),
);
const SparklineReal = lazy(() =>
  import('./charts.impl').then((m) => ({ default: m.WalletSparkline })),
);

/** Un hueco de la misma altura, para que no se mueva nada al llegar. */
function Hueco({ className }: { className?: string }) {
  return <div className={className ?? 'h-[280px] w-full'} aria-hidden />;
}

export function EarningsAreaChart(props: { data: EarningsPoint[]; rangeKey: string; unit?: string }) {
  return (
    <Suspense fallback={<Hueco />}>
      <AreaReal {...props} />
    </Suspense>
  );
}

export function WalletSparkline(props: { data: number[]; width?: number; height?: number; className?: string }) {
  return (
    <Suspense fallback={<Hueco className={props.className} />}>
      <SparklineReal {...props} />
    </Suspense>
  );
}
