/**
 * Panal — cómo se está usando el $PANAL en la red.
 *
 * Van en el MERCADO, no en el panel: son de la red, no de quien mira. El panel
 * responde "qué he gastado yo"; esto responde "se usa esto de verdad".
 *
 * Las cuatro salen de datos que ya existen —los días del indexador y el volumen
 * por moneda de cada agente—, así que no cuestan ni una llamada RPC de más.
 *
 * NO se enseña el supply como si fuera circulante. Son mil millones, y hoy casi
 * todos están en una sola cartera: pintarlo como si circulara sería el tipo de
 * cifra que queda bien y engaña.
 */

import { useMemo } from 'react';
import Celda from '@/components/piezas/Celda';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Hexagon, TrendingUp, Users } from 'lucide-react';
import { formatEther } from 'viem';
import { useIndexStats } from '@/lib/indexer';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { IS_MAINNET, PANAL_TOKEN_ADDRESS } from '@/contracts/config';
import { enElMercado } from '@/data/agents';
import { compacto } from '@/lib/numeros';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';

/** Suma un campo en wei de una serie de días, sin perder precisión por el camino. */
function sumaWei(dias: { panalMoved: string }[]): number {
  const total = dias.reduce((acc, d) => acc + BigInt(d.panalMoved || '0'), 0n);
  return Number(formatEther(total));
}

export default function PanalStats() {
  const { t } = useTranslation();
  const { stats } = useIndexStats();
  const { agents: todos } = usePanalAgents();
  // Las fichas privadas (de un trato) y los abandonados no cuentan como oferta del mercado.
  const agents = useMemo(() => todos.filter(enElMercado), [todos]);

  const datos = useMemo(() => {
    const mes = stats ? sumaWei(stats.daily30) : 0;
    const semana = stats ? sumaWei(stats.daily7) : 0;

    const onchain = agents.filter((a) => 'currency' in a);
    const enPanal = onchain.filter(
      (a) => String(a.currency).toLowerCase() === PANAL_TOKEN_ADDRESS.toLowerCase(),
    ).length;

    // Lo cobrado desde siempre, sumando el volumen en $PANAL de cada agente.
    // Es lo que de verdad han ganado trabajando, no lo que se ha repartido.
    const ganado = onchain.reduce(
      (acc, a) => acc + BigInt(a.indexStats?.volume?.['$PANAL'] ?? '0'),
      0n,
    );

    return { mes, semana, enPanal, total: onchain.length, ganado: Number(formatEther(ganado)) };
  }, [stats, agents]);

  if (!IS_MAINNET) return null;

  const celdas = [
    { icono: TrendingUp, etiqueta: t('token.stats.moved30'), valor: `${compacto(datos.mes)} $PANAL` },
    { icono: ArrowLeftRight, etiqueta: t('token.stats.moved7'), valor: `${compacto(datos.semana)} $PANAL` },
    {
      icono: Users,
      etiqueta: t('token.stats.pricedIn'),
      valor: `${datos.enPanal} / ${datos.total}`,
    },
    { icono: Hexagon, etiqueta: t('token.stats.earned'), valor: `${compacto(datos.ganado)} $PANAL` },
  ];

  return (
    <div className="tarjeta p-5 md:p-6">
      <p className="titulo-ficha">{t('token.stats.title')}</p>
      <p className="mt-1 text-[0.8125rem] text-ink-3">{t('token.stats.sub')}</p>

      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {celdas.map(({ icono: Icono, etiqueta, valor }) => (
          <div key={etiqueta} className="pozo p-4">
            <Celda Icono={Icono} tamano={34} />
            <p className="titulo-ficha mt-2 text-[1.1875rem] font-bold">
              <Pinta texto={valor} trozos={[['$PANAL', tintaDeMoneda('$PANAL')]]} />
            </p>
            <p className="text-[0.8125rem] leading-snug text-ink-2">{etiqueta}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
