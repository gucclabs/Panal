import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMon, type Agent } from '@/data/agents';
import { cn } from '@/lib/utils';
import { activeChain, nombreDeCadena } from '@/contracts/config';
import { tintaDeMoneda } from '@/components/piezas/tintas';

/**
 * «También acepta: desde 0,01 USDC».
 *
 * Las monedas que el agente publica en PanalPrices además de la de su registro
 * (escrow v2.5). Sin esto, la tarjeta de Lint decía solo su precio en MON
 * aunque se le pudiera pagar en USDC, y eso solo se descubría al abrir el
 * diálogo de contratar.
 *
 * «desde» porque es el más barato de sus niveles: el de cada tamaño se elige
 * al contratar, como en la moneda del registro.
 */
export default function OtrasMonedas({
  agent,
  variante = 'linea',
  className,
}: {
  agent: Agent;
  /** `linea` para la tarjeta del mercado; `chips` para la ficha del agente. */
  variante?: 'linea' | 'chips';
  className?: string;
}) {
  const { t } = useTranslation();
  const otras = agent.otrasMonedas ?? [];
  if (otras.length === 0) return null;
  const suya = agent.cadena ?? activeChain.id;
  const precios = otras.map((o) => {
    // USDC con hasta 6 decimales: 0,0125 no puede salir como 0,013. ETH, con
    // 6 también: un encargo de 0,0004 ETH no puede salir como 0.
    const price = formatMon(o.desde, o.symbol === 'USDC' || o.symbol === 'ETH' ? 6 : 3);
    const otraCadena = o.cadena !== undefined && o.cadena !== suya;
    return {
      clave: `${o.symbol}-${o.cadena ?? suya}`,
      // En el color de su red: de un vistazo, dónde se paga cada una.
      tinta: tintaDeMoneda(o.symbol, o.cadena ?? suya),
      // El de la otra cadena dice cuál: «0,5 USDC en Monad» no es lo mismo que en Base.
      texto: otraCadena
        ? t('otrasMonedas.desdeEn', { price, symbol: o.symbol, red: nombreDeCadena(o.cadena!) })
        : t('otrasMonedas.desde', { price, symbol: o.symbol }),
    };
  });

  if (variante === 'chips') {
    return (
      <div className={cn('flex flex-wrap items-center gap-2', className)}>
        <span className="text-[0.8125rem] text-ink-3">{t('otrasMonedas.tambien')}</span>
        {precios.map((p) => (
          <span key={p.clave} className={cn('chip', p.tinta)}>
            {p.texto}
          </span>
        ))}
      </div>
    );
  }
  return (
    <p className={cn('text-[0.75rem] leading-snug text-ink-2', className)}>
      <span className="text-ink-3">{t('otrasMonedas.tambien')}:</span> {precios.map((p, i) => (
        <Fragment key={p.clave}>
          {i > 0 && ' · '}
          <span className={p.tinta}>{p.texto}</span>
        </Fragment>
      ))}
    </p>
  );
}
