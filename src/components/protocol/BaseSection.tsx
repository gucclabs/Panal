/**
 * Base, la segunda red de Panal, en la página del protocolo: qué es igual que
 * en Monad, qué cambia (las monedas y los topes de la beta), quién decide las
 * disputas allí y dónde están sus contratos.
 *
 * Los topes se leen del contrato (`limits` del escrow de Base): los cambia la
 * multisig dueña, y una cifra escrita aquí a mano se quedaría vieja sin avisar.
 * Si la lectura falla, se dice que hay topes sin dar cifras.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatEther, formatUnits } from 'viem';
import { Award, Coins, Hexagon, Layers, Lock, ShieldCheck, Tag, Users } from 'lucide-react';
import { BASE_MAINNET, NATIVE_CURRENCY, panalEscrowBaseTopesAbi } from '@panal/sdk';
import { WordReveal } from '@/components/home/Reveal';
import SectionHeader from '@/components/SectionHeader';
import ContractChip from '@/components/protocol/ContractChip';
import { InsigniaDeCadena } from '@/components/Cadenas';
import Pieza from '@/components/piezas/Pieza';
import { BASE_ENABLED, baseClient } from '@/contracts/config';
import type { ContractInfo } from '@/data/protocol';
import { CADENA_BASE } from '@panal/sdk';

const corta = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const contrato = (id: ContractInfo['id'], name: string, address: string, icon: ContractInfo['icon']): ContractInfo => ({
  id,
  name,
  address,
  addressShort: corta(address),
  icon,
  tagline: '',
});

/** Los de Base, con los mismos nombres que los de Monad. */
const CONTRATOS_BASE: ContractInfo[] = [
  contrato('registry', 'PanalRegistry', BASE_MAINNET.registry, Hexagon),
  contrato('escrow', 'PanalEscrow', BASE_MAINNET.escrow, Lock),
  contrato('reputation', 'PanalReputation', BASE_MAINNET.reputation, Award),
  contrato('multisig', 'PanalMultisig', BASE_MAINNET.arbitrator, Users),
  contrato('tablon', 'PanalTablon', BASE_MAINNET.tablon, Layers),
  contrato('prices', 'PanalPrices', BASE_MAINNET.prices, Tag),
  contrato('currencies', 'PanalCurrencies', BASE_MAINNET.currencies, Coins),
  contrato('names', 'PanalNames', BASE_MAINNET.names, Hexagon),
  contrato('bans', 'PanalBans', BASE_MAINNET.bans, ShieldCheck),
];

const BASESCAN = { nombre: 'Basescan', direccion: (a: string) => `https://basescan.org/address/${a}` };

export default function BaseSection() {
  const { t, i18n } = useTranslation();
  const topes = useQuery({
    queryKey: ['topes-de-base'],
    enabled: BASE_ENABLED,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async () => {
      const leer = (moneda: `0x${string}`) =>
        baseClient.readContract({ address: BASE_MAINNET.escrow, abi: panalEscrowBaseTopesAbi, functionName: 'limits', args: [moneda] });
      const [usdc, eth] = await Promise.all([leer(BASE_MAINNET.usdc), leer(NATIVE_CURRENCY)]);
      return { usdc, eth };
    },
  });
  if (!BASE_ENABLED) return null;
  const n = (x: string) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 4 }).format(Number(x));
  const textoTopes = topes.data
    ? t('protocolPage.base.topes', {
        usdcEncargo: n(formatUnits(topes.data.usdc[0], 6)),
        usdcTotal: n(formatUnits(topes.data.usdc[1], 6)),
        ethEncargo: n(formatEther(topes.data.eth[0])),
        ethTotal: n(formatEther(topes.data.eth[1])),
      })
    : t('protocolPage.base.topesNota');

  const datos = [
    { pieza: 'moneda', titulo: t('protocolPage.base.monedasT'), texto: t('protocolPage.base.monedas') },
    { pieza: 'pago', titulo: t('protocolPage.base.comisionT'), texto: t('protocolPage.base.comision') },
    { pieza: 'candado', titulo: t('protocolPage.base.topesT'), texto: textoTopes },
    { pieza: 'disputa', titulo: t('protocolPage.base.juecesT'), texto: t('protocolPage.base.jueces') },
  ] as const;

  return (
    <section id="base" className="scroll-mt-28 bg-cream py-16 md:py-28">
      <div className="mx-auto max-w-4xl px-6">
        <SectionHeader
          align="center"
          eyebrow={t('protocolPage.base.eyebrow')}
          title={
            <WordReveal>
              {t('protocolPage.base.title')} <em className="acento text-honey">{t('protocolPage.base.titleEm')}</em>
            </WordReveal>
          }
        />
        <p className="mx-auto mt-6 max-w-2xl text-center text-[1.0625rem] leading-[1.65] text-ink-2">{t('protocolPage.base.text')}</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {datos.map((d) => (
            <div key={d.titulo} className="flex items-start gap-4 rounded-[24px] bg-paper p-5">
              <Pieza nombre={d.pieza} ancho={84} className="w-[4.5rem] shrink-0" />
              <div className="min-w-0">
                <p className="titulo-ficha">{d.titulo}</p>
                <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-ink-2">{d.texto}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="bloque-negro mt-4 rounded-[24px] p-5 md:p-6">
          <p className="titulo-ficha">{t('protocolPage.base.igualT')}</p>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t('protocolPage.base.igual')}</p>
        </div>

        <p className="mt-10 flex items-center justify-center gap-2 text-center font-display text-lg font-semibold text-ink">
          <InsigniaDeCadena cadena={CADENA_BASE} />
          {t('protocolPage.base.contratos')}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {CONTRATOS_BASE.map((c) => (
            <ContractChip key={c.id} contract={c} explorador={BASESCAN} />
          ))}
        </div>
      </div>
    </section>
  );
}
