/**
 * Panal — Página /token: tokenomics del token oficial $PANAL.
 * Regla de oro: TODOS los datos numéricos se leen on-chain en tiempo real
 * (totalSupply, name, symbol, decimals, balanceOf) vía wagmi useReadContract.
 * El precio sale de la curva de nad.fun y de Pyth, leídos en la cadena (ver
 * sdk/src/precios.ts), y solo se enseña si tiene menos de cinco minutos. Sin
 * market cap: con casi todo el suministro en la curva, sería un número que no
 * significa nada.
 * La distribución inicial NO es verificable on-chain sin indexador: se muestra
 * solo el supply y una nota honesta (sin gráfico inventado).
 */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ArrowUpRight, Check, Copy, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useReadContract, useWatchAsset } from 'wagmi';
import { formatUnits } from 'viem';
import { esFresco, formatearDolares } from '@panal/sdk';
import { useAhora } from '@/hooks/useAhora';
import { usePrecios } from '@/hooks/usePrecios';
import Reveal, { WordReveal } from '@/components/home/Reveal';
import StatBlock from '@/components/StatBlock';
import { panalTokenAbi } from '@/contracts/abis';
import {
  EXPLORER_ADDRESS,
  IS_MAINNET,
  PANAL_TOKEN_ADDRESS,
  activeChain,
} from '@/contracts/config';
import { useWallet } from '@/hooks/useWallet';
import { compacto, numero } from '@/lib/numeros';
import { cn } from '@/lib/utils';
import SectionHeader from '@/components/SectionHeader';
import Cifra from '@/components/piezas/Cifra';
import Ambiente from '@/components/piezas/Ambiente';
import Cartel from '@/components/piezas/Cartel';
import Frase from '@/components/piezas/Frase';
import Losa, { NombreDeCifra } from '@/components/piezas/Losa';
import { Dinero } from '@/components/piezas/Pinta';

const DECIMALS_FALLBACK = 18;

/** Lecturas on-chain compartidas por las secciones de la página. */
function usePanalToken() {
  const { address } = useWallet();
  const addr = (address ?? null) as `0x${string}` | null;
  const base = { address: PANAL_TOKEN_ADDRESS, abi: panalTokenAbi, chainId: activeChain.id } as const;
  const staticOpts = { enabled: IS_MAINNET, staleTime: 300_000, retry: 1 } as const;

  const { data: supply } = useReadContract({ ...base, functionName: 'totalSupply', query: staticOpts });
  const { data: name } = useReadContract({ ...base, functionName: 'name', query: staticOpts });
  const { data: symbol } = useReadContract({ ...base, functionName: 'symbol', query: staticOpts });
  const { data: decimals } = useReadContract({ ...base, functionName: 'decimals', query: staticOpts });
  const { data: balance } = useReadContract({
    ...base,
    functionName: 'balanceOf',
    args: addr ? [addr] : undefined,
    query: { enabled: IS_MAINNET && !!addr, refetchInterval: 15_000, retry: 1 },
  });

  const dec = decimals ?? DECIMALS_FALLBACK;
  return {
    name,
    symbol,
    decimals: dec,
    supply: supply !== undefined ? Number(formatUnits(supply, dec)) : undefined,
    balance: balance !== undefined ? Number(formatUnits(balance, dec)) : undefined,
  };
}

/* ============================================================
 * S1 · Hero : identidad del token + datos on-chain
 * ============================================================ */
function TokenHero({ token }: { token: ReturnType<typeof usePanalToken> }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const short = `${PANAL_TOKEN_ADDRESS.slice(0, 8)}…${PANAL_TOKEN_ADDRESS.slice(-6)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(PANAL_TOKEN_ADDRESS);
    } catch {
      /* portapapeles no disponible */
    }
    setCopied(true);
    toast(t('tokenPage.hero.contractCopied'), { icon: <Check size={14} className="text-olive" /> });
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <section className="con-ambiente relative overflow-x-clip pb-16 md:pb-20">
      <Ambiente pieza="moneda" />
      <div className="container-hive relative pt-8 md:pt-16">
        <Reveal>
          <p className="rotulo">{t('tokenPage.hero.eyebrow')}</p>
        </Reveal>

        <Reveal delay={0.05}>
          <h1 className="display-xl mt-5 max-w-[12ch]">
            <span className="block">{t('tokenPage.hero.title1')}</span>
            <span className="acento block">{t('tokenPage.hero.title2')}</span>
          </h1>
        </Reveal>

        <Reveal delay={0.1}>
          <p className="bajada mt-4 max-w-xl">{t('tokenPage.hero.sub')}</p>
        </Reveal>

        {/* Lo que dice el contrato de sí mismo */}
        <Reveal delay={0.15} className="mt-6 flex flex-wrap items-center gap-2">
          <span className="chip">{token.name ?? 'PANAL'} (${token.symbol ?? 'PANAL'})</span>
          <span className="chip">ERC-20</span>
          <span className="chip">
            {t('tokenPage.hero.statDecimals')}: {token.decimals}
          </span>
          <span className="chip text-monad-mist">
            {activeChain.name} · Chain ID {activeChain.id}
          </span>
        </Reveal>

        <Reveal delay={0.2} className="mt-7 flex flex-wrap items-center gap-3">
          <button type="button" onClick={copy} className="btn btn-miel" aria-label={t('token.copy')}>
            <span className="font-mono text-[0.875rem]">{short}</span>
            {copied ? <Check size={17} strokeWidth={2.6} aria-hidden /> : <Copy size={17} aria-hidden />}
          </button>
          <a href={EXPLORER_ADDRESS(PANAL_TOKEN_ADDRESS)} target="_blank" rel="noopener noreferrer" className="btn btn-linea">
            MonadVision
            <ArrowUpRight size={17} aria-hidden />
          </a>
        </Reveal>

        <Reveal delay={0.25} className="mt-10 grid gap-3 md:mt-14 lg:grid-cols-2">
          <Losa pieza="pago" anchoPieza={128} anchoPiezaMovil={88} clasePieza="w-[5.5rem] md:w-32" className="md:p-7" pie={<NombreDeCifra>{t('tokenPage.hero.statSupply')}</NombreDeCifra>}>
            {token.supply !== undefined ? (
              <StatBlock value={token.supply} />
            ) : (
              <span className="stat-number flex h-[1em] items-center">
                <Loader2 size={24} className="animate-spin" aria-hidden />
              </span>
            )}
          </Losa>
          <PrecioDelToken />
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S2 · Tu posición: balance real + añadir a MetaMask
 * ============================================================ */
function PositionSection({ token }: { token: ReturnType<typeof usePanalToken> }) {
  const { t } = useTranslation();
  const { connected, connect, connecting } = useWallet();

  const { watchAsset, isPending: watching } = useWatchAsset({
    mutation: {
      onSuccess: () => toast(t('token.addedToast')),
      onError: (e) =>
        toast.error(
          e.message.includes('User rejected') ? t('hire.step3.rejected') : e.message.split('\n')[0],
        ),
    },
  });

  const addToWallet = () =>
    watchAsset({
      type: 'ERC20',
      options: { address: PANAL_TOKEN_ADDRESS, symbol: 'PANAL', decimals: 18 },
    });

  return (
    <div className="bg-paper pb-16 md:pb-24">
      <Reveal className="container-hive">
        <Cartel
          pieza="wallet"
          titulo={
            connected ? (
              <>
                <span className="block text-[0.42em] font-semibold leading-[1.3] tracking-[-0.01em] text-ink">{t('tokenPage.position.balanceTitle')}</span>
                {token.balance !== undefined ? (
                  <>
                    <Dinero cantidad={compacto(token.balance)} simbolo="$PANAL" />
                  </>
                ) : (
                  '…'
                )}
              </>
            ) : (
              <Frase texto={t('tokenPage.position.title')} />
            )
          }
          texto={connected ? undefined : t('tokenPage.position.connectDesc')}
          nota={IS_MAINNET ? undefined : t('tokenPage.mainnetOnly')}
        >
          {!connected && (
            <button type="button" onClick={connect} disabled={connecting} className="btn btn-l btn-miel">
              {connecting ? t('nav.connecting') : t('nav.connect')}
            </button>
          )}
          <button type="button" onClick={addToWallet} disabled={watching} className={cn('btn btn-l max-sm:px-4 max-sm:text-[0.9375rem]', connected ? 'btn-miel' : 'btn-linea')}>
            {watching ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} aria-hidden />}
            {t('token.addToWallet')}
          </button>
        </Cartel>
      </Reveal>
    </div>
  );
}

/* ============================================================
 * S3 · Utilidad: 3 tarjetas editoriales reales
 * ============================================================ */
function UtilitySection() {
  const { t } = useTranslation();
  const cards = [
    { pieza: 'pago', title: t('tokenPage.utility.pay.title'), desc: t('tokenPage.utility.pay.desc') },
    { pieza: 'agente', title: t('tokenPage.utility.earn.title'), desc: t('tokenPage.utility.earn.desc') },
    { pieza: 'wallet', title: t('tokenPage.utility.withdraw.title'), desc: t('tokenPage.utility.withdraw.desc') },
  ] as const;

  return (
    <section className="bg-paper pb-16 md:pb-28">
      <div className="container-hive">
        <Reveal>
          <SectionHeader
            eyebrow={t('tokenPage.utility.eyebrow')}
            title={
              <WordReveal>
                <Frase partes={[t('tokenPage.utility.title1'), t('tokenPage.utility.title2')]} />
              </WordReveal>
            }
            sub={t('tokenPage.utility.sub')}
          />
        </Reveal>

        <Reveal stagger className="mt-10 grid grid-cols-1 gap-3 md:grid-cols-3">
          {cards.map((c) => (
            <Losa key={c.title} pieza={c.pieza} anchoPieza={176} anchoPiezaMovil={128} clasePieza="w-32 md:w-44" className="p-6 md:p-7">
              <h3 className="titulo-seccion text-[1.25rem]">{c.title}</h3>
              <p className="texto-ficha mt-2 text-ink-2">{c.desc}</p>
            </Losa>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S4 · Supply + nota honesta de distribución
 * ============================================================ */
function SupplySection({ token }: { token: ReturnType<typeof usePanalToken> }) {
  const { t } = useTranslation();

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <Reveal>
          <SectionHeader eyebrow={t('tokenPage.supply.eyebrow')} title={<WordReveal><Frase texto={t('tokenPage.supply.title')} /></WordReveal>} />
        </Reveal>

        <Reveal delay={0.1} className="mt-8 md:mt-10">
          {/* De lado a lado, mida lo que mida la pantalla. */}
          <Cifra className="[--talla:clamp(2rem,8vw,4.75rem)]">{token.supply !== undefined ? numero(Math.round(token.supply)) : '…'}</Cifra>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.9375rem] font-medium text-ink-2">
            {t('tokenPage.supply.totalLabel')}
            <a
              href={EXPLORER_ADDRESS(PANAL_TOKEN_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              className="enlace inline-flex items-center gap-1 text-[0.9375rem]"
            >
              {t('tokenPage.supply.onchainNote')}
              <ArrowUpRight size={15} aria-hidden />
            </a>
          </p>
        </Reveal>

        {/* Distribución: NO verificable en la cadena sin indexador → nota honesta, sin gráfico */}
        <Reveal delay={0.15} className="mt-10 max-w-3xl">
          <div className="tarjeta p-6 md:p-7">
            <h3 className="titulo-ficha">{t('tokenPage.supply.distributionTitle')}</h3>
            <p className="texto-ficha mt-1 text-ink-2">{t('tokenPage.supply.distributionNote')}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S5 · Cómo conseguir $PANAL
 * ============================================================ */
function GetSection() {
  const { t } = useTranslation();
  const cards = [
    {
      title: t('tokenPage.get.hire.title'),
      desc: t('tokenPage.get.hire.desc'),
      cta: t('tokenPage.get.hire.cta'),
      to: '/mercado?moneda=panal',
      pieza: 'mercado',
    },
    {
      title: t('tokenPage.get.earnAgent.title'),
      desc: t('tokenPage.get.earnAgent.desc'),
      cta: t('tokenPage.get.earnAgent.cta'),
      to: '/dashboard',
      pieza: 'agente',
    },
  ] as const;

  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive">
        <Reveal>
          <SectionHeader eyebrow={t('tokenPage.get.eyebrow')} title={<WordReveal><Frase texto={t('tokenPage.get.title')} /></WordReveal>} />
        </Reveal>

        <Reveal stagger className="mt-10 grid grid-cols-1 gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <Link key={c.title} to={c.to} className="group block">
              <Losa
                pieza={c.pieza}
                anchoPieza={208}
                anchoPiezaMovil={128}
                clasePieza="w-32 md:w-44 lg:w-52 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105"
                className="tarjeta-viva h-full p-6 md:p-8"
                pie={
                  <span className="flex h-full items-end text-[1rem] font-bold text-ink md:text-[1.0625rem]">
                    {/* La flecha va pegada a la última palabra, también si baja de línea. */}
                    <span>
                      {c.cta}
                      {'\u00a0'}
                      <ArrowRight size={20} strokeWidth={2.4} className="inline-block align-[-0.25em] transition-transform group-hover:translate-x-1 rtl:-scale-x-100" aria-hidden />
                    </span>
                  </span>
                }
              >
                <h3 className="titulo-seccion max-w-[18ch]">{c.title}</h3>
                <p className="texto-ficha mt-2 max-w-md text-ink-2">{c.desc}</p>
              </Losa>
            </Link>
          ))}
        </Reveal>

        <Reveal delay={0.1} className="mt-6 max-w-3xl">
          <p className="text-[0.9375rem] leading-relaxed text-ink-3">{t('tokenPage.get.dexNote')}</p>
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S6 · CTA final
 * ============================================================ */
function FinalCta() {
  const { t } = useTranslation();
  return (
    <div className="bg-paper pb-16 md:pb-24">
      <Reveal className="container-hive">
        <Cartel
          pieza="moneda"
          titulo={<Frase partes={[t('tokenPage.cta.title1'), t('tokenPage.cta.title2')]} />}
        >
          <Link to="/mercado?moneda=panal" className="btn btn-l btn-miel">
            {t('tokenPage.cta.market')}
          </Link>
          <Link to="/dashboard" className="btn btn-l btn-miel">
            {t('tokenPage.cta.dashboard')}
          </Link>
        </Cartel>
      </Reveal>
    </div>
  );
}

/** El precio de un $PANAL, en dólares y en MON. Nada si no hay precio fresco. */
function PrecioDelToken() {
  const { t } = useTranslation();
  const precios = usePrecios();
  const ahora = useAhora(10_000);
  if (!esFresco(precios?.panal, ahora) || !precios?.panalEnMon) return null;
  return (
    <Losa
      pieza="red"
      anchoPieza={128}
      anchoPiezaMovil={88}
      clasePieza="w-[5.5rem] md:w-32"
      className="md:p-7"
      pie={<NombreDeCifra>{t('tokenPage.hero.statPrice', { mon: precios.panalEnMon.valor.toPrecision(3) })}</NombreDeCifra>}
    >
      <div title={t('dolares.hace', { segundos: Math.max(0, ahora - precios.panal.actualizado), fuente: 'nad.fun · Pyth' })}>
        <Cifra>{formatearDolares(precios.panal.valor)}</Cifra>
      </div>
    </Losa>
  );
}

export default function Token() {
  const { t, i18n } = useTranslation();
  const token = usePanalToken();

  // SEO básico (título + meta description por idioma)
  useEffect(() => {
    const prevTitle = document.title;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDesc = meta?.content ?? null;
    document.title = t('tokenPage.metaTitle');
    meta?.setAttribute('content', t('tokenPage.metaDesc'));
    return () => {
      document.title = prevTitle;
      if (meta && prevDesc !== null) meta.setAttribute('content', prevDesc);
    };
  }, [t, i18n.language]);

  return (
    <>
      <TokenHero token={token} />
      <PositionSection token={token} />
      <UtilitySection />
      <SupplySection token={token} />
      <GetSection />
      <FinalCta />
    </>
  );
}
