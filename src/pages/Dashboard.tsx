/**
 * Panal — Dashboard (`/dashboard`), 100% datos on-chain.
 * Sin mocks: header con la wallet real, KPIs calculados de PanalEscrow +
 * PanalReputation, serie acumulada real de gasto (cliente) a partir de
 * createdAt de las tareas, agente propio real (PanalRegistry), tareas,
 * disputa, pagos y reputación reales. Sin wallet conectada muestra el
 * estado "conecta tu wallet". Conserva el flip de perspectiva.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Check, Copy, Handshake, Plus, Wallet } from 'lucide-react';
import { CADENA_BASE, leerTipo } from '@panal/sdk';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { formatUnits } from 'viem';
import type { Address } from 'viem';
import HexAvatar from '@/components/HexAvatar';
import SectionHeader from '@/components/SectionHeader';
import StatBlock from '@/components/StatBlock';
import { useWallet } from '@/hooks/useWallet';
import { cn } from '@/lib/utils';
import WalletCard from '@/components/dashboard/WalletCard';
import TokenCard from '@/components/dashboard/TokenCard';
import RegisterAgentDialog from '@/components/dashboard/RegisterAgentDialog';
import OwnAgentCard from '@/components/dashboard/OwnAgentCard';
import MisTratos from '@/components/tratos/MisTratos';
import BandejaDeTratos from '@/components/tratos/BandejaDeTratos';
import { encargoDelPanel } from '@/lib/rutasDelPanel';
import { tratosGuardados } from '@/lib/tratos';
import TasksSection from '@/components/dashboard/TasksSection';
import DisputeCard from '@/components/dashboard/DisputeCard';
import PaymentsSection from '@/components/dashboard/PaymentsSection';
import AdminCard from '@/components/dashboard/AdminCard';
import ArbitrationCard from '@/components/dashboard/ArbitrationCard';
import ReputationSection from '@/components/dashboard/ReputationSection';
import { EarningsAreaChart, SinGrafica } from '@/components/dashboard/charts';
import type { EarningsPoint, Perspective } from '@/components/dashboard/data';
import { formatImporte } from '@/components/dashboard/data';
import { formatRating } from '@/data/agents';
import { TASK_STATUS, useMyTasks } from '@/hooks/useMyTasks';
import type { RealTask } from '@/hooks/useMyTasks';
import { avgRating, sumarReputaciones, useMyAgentProfile } from '@/hooks/useMyAgentProfile';
import { ORDEN_MONEDAS, cobradoDe, gastoDe, simboloDeTarea, sumaPorMoneda } from '@/lib/cuentasDeTareas';
import {
  CADENA_PRINCIPAL,
  NATIVE_CURRENCY,
  activeChain,
  currencySymbol,
  decimalesDeSimbolo,
} from '@/contracts/config';
import Ambiente from '@/components/piezas/Ambiente';
import Frase from '@/components/piezas/Frase';
import Losa, { NombreDeCifra } from '@/components/piezas/Losa';
import type { NombreDePieza } from '@/components/piezas/Pieza';

type RangeKey = '7' | '30' | '90';

const RANGE_LABELS: { key: RangeKey; label: string }[] = [
  { key: '7', label: '7D' },
  { key: '30', label: '30D' },
  { key: '90', label: '90D' },
];

const RANGE_DAYS: Record<RangeKey, number> = { '7': 7, '30': 30, '90': 90 };

/* Flip al cambiar de perspectiva (dashboard.md S1 · Interacción clave) */
const flipContainer = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
};
/** El dibujo de cada cifra. */
const DIBUJO_DE_CIFRA: Record<string, NombreDePieza> = {
  ingresos: 'pago',
  gastado: 'pago',
  activas: 'agente',
  encurso: 'agente',
  rating: 'reputacion',
  pedidas: 'entrega',
  completadas: 'revision',
};
const flipItem = {
  hidden: { opacity: 0, rotateX: 8, y: 24 },
  show: {
    opacity: 1,
    rotateX: 0,
    y: 0,
    transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  },
};

/**
 * Serie acumulada de gasto, DE UNA SOLA MONEDA (con su cadena), por el día en
 * que se pagó cada tarea y con lo que de verdad costó (`gastoDe`).
 *
 * El filtro por moneda no es un detalle: antes se sumaban todas las tareas y el
 * total se etiquetaba como MON, así que quien pagara una tarea de 100 $PANAL y
 * otra de 0,01 MON veía «100,01 MON» gastados. Sumar dos monedas distintas no
 * da un número, da una mentira.
 */
function buildCumulativeSeries(tasks: RealTask[], days: number, simbolo: string, idioma: string): EarningsPoint[] {
  const DAY = 86_400;
  const now = Math.floor(Date.now() / 1000);
  const end = now - (now % DAY) + DAY; // final del día actual
  const start = end - days * DAY;
  const amounts = tasks
    .filter((tk) => simboloDeTarea(tk) === simbolo)
    .map((tk) => ({
      t: Number(tk.createdAt),
      mon: Number(formatUnits(gastoDe(tk), decimalesDeSimbolo(simbolo))),
    }));
  const out: EarningsPoint[] = [];
  let acc = amounts.filter((a) => a.t < start).reduce((s, a) => s + a.mon, 0);
  for (let d = 0; d < days; d++) {
    const dayStart = start + d * DAY;
    const dayEnd = dayStart + DAY;
    const dayTasks = amounts.filter((a) => a.t >= dayStart && a.t < dayEnd);
    acc += dayTasks.reduce((s, a) => s + a.mon, 0);
    out.push({
      label: new Date(dayStart * 1000).toLocaleDateString(idioma, { day: 'numeric', month: 'short' }),
      mon: Math.round(acc * 1e6) / 1e6,
      tareas: dayTasks.length,
    });
  }
  return out;
}

/** Las partes del panel a las que se puede llegar por la dirección. */
const SECCIONES = ['encargos', 'tratos', 'pagos', 'estadisticas'];

/** Después de que la página nueva se coloque arriba (Layout), que también es un efecto. */
function irASeccion(id: string): void {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
}

interface KpiCard {
  id: string;
  label: string;
  /** valor numérico (StatBlock con count-up) o texto crudo (p. ej. "—") */
  value?: number;
  rawText?: string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  sub?: string;
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  useEffect(() => {
    document.title = t('dash.metaTitle');
  }, [t, i18n.language]);

  const { address, addressShort, connected, connect } = useWallet();
  /** El lado que ha escogido, si ha escogido (ver `perspective`). */
  const [ladoElegido, setLadoElegido] = useState<Perspective | null>(null);
  const [range, setRange] = useState<RangeKey>('30');
  const [copied, setCopied] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  /** Quién se da de alta: lo decide el botón, y el formulario habla en su voz. */
  const [registerTipo, setRegisterTipo] = useState<'persona' | 'bot'>('persona');
  const abrirAlta = (tipo: 'persona' | 'bot') => {
    setRegisterTipo(tipo);
    setRegisterOpen(true);
  };

  /* ---------- Datos reales on-chain ---------- */
  const { tasks, loading: cargandoTareas, error: errorTareas, refetch: refetchTasks } = useMyTasks();
  /**
   * Las cifras de dinero y de encargos, solo cuando se han leído. Mientras
   * cargaban, o si la red no contestaba, ponía «0 gastado» y «0 pedidas» a
   * quien sí tenía encargos: un cero es un dato, y ese no lo era.
   */
  const sinLeer = cargandoTareas || errorTareas !== null;
  /**
   * Tu ficha en cada red. La de Monad sigue mandando en las cifras de esta
   * página mientras sea la que tiene historia; si solo estás en Base, la de
   * Base. Las dos tarjetas salen abajo, cada una con su red.
   */
  const perfilMonad = useMyAgentProfile(activeChain.id);
  const perfilBase = useMyAgentProfile(CADENA_BASE);
  const profile = perfilMonad.isAgent || !perfilBase.isAgent ? perfilMonad : perfilBase;
  /** Las redes en que tienes ficha; sin ninguna, la principal (para darte de alta). */
  const cadenasConFicha = [
    ...(perfilMonad.isAgent ? [activeChain.id] : []),
    ...(perfilBase.isAgent ? [CADENA_BASE] : []),
  ];
  // Una persona no tiene «agentes»: tiene su perfil. Lo dice su ficha (`tipo: persona`).
  const esPersona = profile.agent ? leerTipo(profile.agent.metadataURI) === 'persona' : false;

  const workerTasks = useMemo(() => tasks.filter((tk) => tk.role === 'worker'), [tasks]);
  const clientTasks = useMemo(() => tasks.filter((tk) => tk.role === 'client'), [tasks]);
  /**
   * Por qué lado se abre: quien solo ha encargado, y no trabaja aquí, como
   * cliente. Se abría siempre como proveedor, y con un encargo pagado y abierto
   * lo primero que leía era «Sin tareas activas».
   */
  const soloCliente =
    clientTasks.length > 0 && workerTasks.length === 0 && !perfilMonad.isAgent && !perfilBase.isAgent && !perfilMonad.loading && !perfilBase.loading;
  const perspective: Perspective = ladoElegido ?? (soloCliente ? 'cliente' : 'proveedor');

  /**
   * El encargo que pide la dirección (`rutasDelPanel`): se pone el lado desde el
   * que es tuyo y la lista lo abre. Si no está entre los tuyos, la lista a secas.
   */
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const pedido = useMemo(() => encargoDelPanel(params), [params]);
  const tareaPedida = pedido && !sinLeer ? tasks.find((tk) => tk.id === pedido.id) : undefined;
  const ladoPedido: Perspective | null = tareaPedida ? (tareaPedida.role === 'client' ? 'cliente' : 'proveedor') : null;
  const dejarDePedir = useCallback(() => setParams({}, { replace: true }), [setParams]);
  if (ladoPedido && ladoElegido !== ladoPedido) setLadoElegido(ladoPedido);
  useEffect(() => {
    if (!pedido || sinLeer || !connected || ladoPedido) return;
    irASeccion('encargos');
    dejarDePedir();
  }, [pedido, sinLeer, connected, ladoPedido, dejarDePedir]);

  // `#pagos` y las demás partes, cuando ya hay algo pintado: el enlace llega
  // antes que los datos, y la página se quedaba arriba del todo.
  const parte = hash.slice(1);
  useEffect(() => {
    if (!cargandoTareas && connected && SECCIONES.includes(parte)) irASeccion(parte);
  }, [parte, cargandoTareas, connected]);
  const disputedTasks = useMemo(
    () => tasks.filter((tk) => tk.status === TASK_STATUS.Disputed),
    [tasks],
  );
  /** Los encargos que piden algo ahora (abiertos o entregados), del lado que se mira. */
  const encargosActivos = useMemo(
    () =>
      tasks.filter(
        (tk) =>
          tk.role === (perspective === 'proveedor' ? 'worker' : 'client') &&
          (tk.status === TASK_STATUS.Open || tk.status === TASK_STATUS.Delivered),
      ).length,
    [tasks, perspective],
  );
  /** Los tratos guardados en este navegador (la clave de cada uno vive aquí). */
  const [misTratos] = useState(() => tratosGuardados());
  const isLive = (tk: RealTask) =>
    tk.status === TASK_STATUS.Open || tk.status === TASK_STATUS.Delivered;

  // Con ficha en las dos redes, la reputación de las dos: es la que se enseña abajo y en el mercado.
  const enLasDos = perfilMonad.isAgent && perfilBase.isAgent;
  const rep = useMemo(
    () => (enLasDos ? sumarReputaciones(perfilMonad.reputation, perfilBase.reputation) : profile.reputation),
    [enLasDos, perfilMonad.reputation, perfilBase.reputation, profile.reputation],
  );
  const repLeida = enLasDos ? perfilMonad.reputacionLeida && perfilBase.reputacionLeida : profile.reputacionLeida;
  const rating = avgRating(rep);

  const copyAddress = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      /* portapapeles no disponible */
    }
    setCopied(true);
    toast(t('detail.copied'), { icon: <Check size={14} className="text-olive" /> });
    window.setTimeout(() => setCopied(false), 1600);
  };

  /* ---------- KPIs reales (sin deltas inventados) ---------- */
  const kpis: KpiCard[] = useMemo(() => {
    if (perspective === 'proveedor') {
      // Lo cobrado, de las tareas y por moneda. Antes salía de `totalEarned`
      // de la reputación, que no guarda moneda ni decimales: lo cobrado en
      // USDC (6 decimales) se leía como si fuera MON (18) y daba casi cero, y
      // lo de Base no estaba (cada cadena tiene su reputación).
      const cobrado = sumaPorMoneda(workerTasks, cobradoDe);
      const [primera, ...otras] = cobrado;
      return [
        {
          id: 'ingresos',
          label: t('dash.kpi.incomeTotal'),
          ...(sinLeer ? { rawText: '—' } : {}),
          value: primera?.amount ?? 0,
          decimals: 2,
          suffix: primera?.symbol ?? currencySymbol(profile.agent?.currency ?? NATIVE_CURRENCY),
          // La segunda moneda no cabe en el número: va debajo, sin sumarse.
          sub: otras.length > 0 ? otras.map((r) => `+ ${formatImporte(r.amount)} ${r.symbol}`).join(' · ') : undefined,
        },
        {
          id: 'activas',
          label: t('dash.kpi.activeTasks'),
          ...(sinLeer ? { rawText: '—' } : {}),
          value: workerTasks.filter(isLive).length,
        },
        {
          id: 'rating',
          label: t('dash.kpi.avgRating'),
          ...(rating !== null
            ? { value: rating, decimals: 1, suffix: '★' }
            : { rawText: '—' }),
          sub: repLeida ? t('dash.kpi.reviewsCount', { count: Number(rep.ratingCount) }) : undefined,
        },
        {
          id: 'completadas',
          label: t('dash.kpi.completed'),
          ...(repLeida ? {} : { rawText: '—' }),
          value: Number(rep.tasksCompleted),
        },
      ];
    }
    // Antes: clientTasks.reduce((s, tk) => s + tk.amountWei) con sufijo "MON"
    // fijo. Quien contrataba a un agente de $PANAL y a otro de MON veía las dos
    // cifras sumadas y anunciadas como MON. Ahora van separadas.
    const gastos = sumaPorMoneda(clientTasks, gastoDe);
    const [principal, ...resto] = gastos;
    return [
      {
        id: 'gastado',
        label: t('dash.kpi.spentTotal'),
        ...(sinLeer ? { rawText: '—' } : {}),
        value: principal?.amount ?? 0,
        decimals: 2,
        suffix: principal?.symbol ?? currencySymbol(NATIVE_CURRENCY),
        // La segunda moneda no cabe en el número: va debajo, sin sumarse.
        sub: resto.length > 0 ? resto.map((r) => `+ ${formatImporte(r.amount)} ${r.symbol}`).join(' · ') : undefined,
      },
      { id: 'pedidas', label: t('dash.kpi.requested'), ...(sinLeer ? { rawText: '—' } : {}), value: clientTasks.length },
      {
        id: 'encurso',
        label: t('dash.kpi.inProgressNow'),
        ...(sinLeer ? { rawText: '—' } : {}),
        value: clientTasks.filter(isLive).length,
      },
      {
        id: 'completadas',
        label: t('dash.kpi.completed'),
        ...(sinLeer ? { rawText: '—' } : {}),
        value: clientTasks.filter((tk) => tk.status === TASK_STATUS.Completed).length,
      },
    ];
  }, [perspective, rep, repLeida, rating, sinLeer, workerTasks, clientTasks, profile.agent?.currency, t]);

  /* ---------- Serie real de gasto (cliente) ---------- */
  // Una serie por moneda. Se pintan las dos por separado, y la de una moneda
  // en la que no gastaste nada no se pinta: un gráfico plano en cero ocupa lo
  // mismo que uno con datos y no dice nada.
  const seriesPorMoneda = useMemo(() => {
    if (perspective !== 'cliente' || clientTasks.length === 0) return [];
    // Todas las monedas en que se pagó algo, cada una con su cadena: MON y
    // $PANAL en Monad, USDC en las dos, ETH en Base.
    return ORDEN_MONEDAS.map((simbolo) => ({
      moneda: simbolo,
      simbolo,
      datos: buildCumulativeSeries(clientTasks, RANGE_DAYS[range], simbolo, i18n.language),
    })).filter((s) => s.datos.some((p) => p.mon > 0));
  }, [perspective, clientTasks, range, i18n.language]);

  const spendSeries = seriesPorMoneda.length > 0 ? seriesPorMoneda : null;

  const memberSince = profile.agent
    ? new Date(Number(profile.agent.registeredAt) * 1000).toLocaleDateString(i18n.language, {
        month: 'short',
        year: 'numeric',
      })
    : null;

  /* ---------- Estado sin wallet ---------- */
  if (!connected || !address) {
    /** Lo que habrá aquí en cuanto conecte: las cuatro partes del panel. */
    const partes: Array<{ texto: string; pieza: NombreDePieza }> = [
      { texto: t('dash.nav.encargos'), pieza: 'entrega' },
      { texto: t('dash.nav.tratos'), pieza: 'trato' },
      { texto: t('dash.nav.pagos'), pieza: 'pago' },
      { texto: t('dash.nav.estadisticas'), pieza: 'panel' },
    ];
    return (
      <div className="con-ambiente">
        <section className="relative">
          <Ambiente pieza="panel" />
          <div className="container-hive relative pb-16 pt-4 md:pb-24 lg:pt-20">
            <h1 className="display-l max-w-[14ch]"><Frase texto={t('dash.connectTitle')} /></h1>
            <p className="bajada mt-4 max-w-md">{t('dash.connectDesc')}</p>
            <button type="button" onClick={connect} className="btn btn-l btn-miel mt-8">
              <Wallet size={18} aria-hidden />
              {t('nav.connect')}
            </button>
            <ul className="mt-14 grid grid-cols-2 gap-3 md:gap-4 lg:mt-20 lg:grid-cols-4">
              {partes.map((p) => (
                <li key={p.texto} className="contents">
                  <Losa pieza={p.pieza} anchoPieza={128} anchoPiezaMovil={96} clasePieza="w-24 md:w-32" className="max-sm:p-4 md:p-6">
                    <span className="titulo-seccion max-sm:text-[1.0625rem] max-[359px]:text-[0.9375rem] lg:max-xl:text-[1.25rem]">{p.texto}</span>
                  </Losa>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="con-ambiente">
      {/* ── S1 · Header del panel ─────────────────────────────────────────── */}
      {/* Las celdas acaban donde la cabecera (la barra de apartados va debajo), pero
          por arriba siguen detrás del menú. */}
      <section className="relative [clip-path:inset(-6rem_0_0_0)]">
        <Ambiente />
        <div className="container-hive relative flex flex-col gap-6 pb-8 pt-8 md:pt-12 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <HexAvatar seed={address} size={84} className="hidden sm:block" />
            <div>
              {/* H1 word-reveal */}
              <motion.h1
                className="titulo-pagina text-[1.75rem] sm:text-[2rem]"
                initial="hidden"
                animate="show"
                variants={{ hidden: {}, show: { transition: { staggerChildren: 0.09 } } }}
              >
                {[t('dash.hello')].map((w) => (
                  <motion.span
                    key={w}
                    className="me-2.5 inline-block"
                    variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: 'easeOut' } } }}
                  >
                    {w}
                  </motion.span>
                ))}
                <motion.span
                  className="inline-flex items-center gap-2"
                  variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: 'easeOut' } } }}
                >
                  <span className="acento">{addressShort}</span>
                  <button
                    type="button"
                    onClick={copyAddress}
                    aria-label={t('dash.copyAddress')}
                    className="btn-icono h-9 w-9"
                  >
                    {copied ? <Check size={16} className="text-olive" /> : <Copy size={16} />}
                  </button>
                </motion.span>
              </motion.h1>
              {/* Miembro desde / reputación global: solo si la wallet es agente real */}
              {memberSince && (
                <p className="mt-1 text-[0.9375rem] text-ink-2">
                  {t('dash.memberSince', { date: memberSince })}
                  {rating !== null &&
                    ` · ${t('dash.memberRating', {
                      rating: formatRating(rating),
                      count: Number(rep.ratingCount),
                    })}`}
                </p>
              )}
            </div>
          </div>

          {/* Toggle + acciones */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2, ease: 'easeOut' }}
            className="flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center lg:max-w-[58%] lg:shrink-0 lg:justify-end"
          >
            {/* Toggle segmentado con layoutId animado */}
            <div className="segmentos relative flex shrink-0" role="tablist" aria-label={t('dash.perspectiveAria')}>
              {(['proveedor', 'cliente'] as Perspective[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={perspective === p}
                  onClick={() => setLadoElegido(p)}
                  className={cn(
                    'relative z-10 min-h-[40px] whitespace-nowrap rounded-full px-4 py-2 text-[0.8125rem] font-semibold transition-colors',
                    perspective === p ? 'puesta text-ink' : 'text-ink-3 hover:text-ink-2',
                  )}
                >
                  {perspective === p && (
                    <motion.span
                      layoutId="perspective-pill"
                      className="segmento-puesto absolute inset-0 -z-10 rounded-full"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    />
                  )}
                  {p === 'proveedor' ? t('dash.asProvider') : t('dash.asClient')}
                </button>
              ))}
            </div>

            {/* De miel solo para quien aún no tiene ficha: con ella, lo que toca
                en el panel son sus encargos, no darse de alta otra vez. */}
            {/* Dos puertas: una persona que ofrece su trabajo no entra por la de los agentes. */}
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <button
                type="button"
                onClick={() => abrirAlta('persona')}
                className={cn('btn btn-s', memberSince ? 'btn-linea' : 'btn-miel')}
              >
                <Plus size={15} />
                {t('dash.registerPerson')}
              </button>
              <button
                type="button"
                onClick={() => abrirAlta('bot')}
                className="btn btn-s btn-linea"
              >
                <Plus size={15} />
                {t('dash.registerAgent')}
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Atajos · ir a cada parte del panel ─────────────────────────────
          Fijos debajo de la barra de arriba: el panel es largo y los encargos
          quedaban debajo de las gráficas, difíciles de encontrar. */}
      <nav
        aria-label={t('dash.nav.aria')}
        className="sticky top-16 z-40 border-y-2 border-raya bg-paper md:top-[72px]"
      >
        <div className="sin-barra container-hive flex gap-2 overflow-x-auto py-2.5">
          {(
            [
              ['encargos', t('dash.nav.encargos'), encargosActivos],
              ['tratos', t('dash.nav.tratos'), misTratos.length],
              ['pagos', t('dash.nav.pagos'), null],
              ['estadisticas', t('dash.nav.estadisticas'), null],
            ] as const
          ).map(([id, texto, n]) => (
            <button
              key={id}
              type="button"
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="btn btn-s btn-linea shrink-0"
            >
              {texto}
              {n !== null && n > 0 && (
                <span className="min-w-[1.375rem] rounded-full bg-[#141120] px-1.5 py-0.5 text-center text-[0.75rem] font-bold leading-none tabular-nums text-honey">{n}</span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* ── S6 · Disputa en curso (solo si hay alguna real) ─────────────── */}
      {disputedTasks.length > 0 && (
        <section className="container-hive pb-10 pt-6 md:pb-12">
          <SectionHeader
            compacto
            title={<Frase partes={[t('dash.disputeTitle'), t('dash.disputeEm')]} />}
            className="mb-4"
          />
          <DisputeCard tasks={disputedTasks} onResolved={refetchTasks} />
        </section>
      )}

      {/* Contenido que intercambia la perspectiva (flip) */}
      <motion.div
        key={perspective}
        variants={flipContainer}
        initial="hidden"
        animate="show"
        style={{ perspective: 1200 }}
      >
        {/* ── S5 · Tareas reales ─────────────────────────────────────────── */}
        <motion.section variants={flipItem} id="encargos" className="container-hive scroll-mt-32 pb-10 pt-6 md:pb-12">
          <SectionHeader
            compacto
            title={<Frase partes={[t('dash.tasksTitle'), t('dash.tasksEm')]} />}
            sub={t('dash.tasksSubReal')}
            className="mb-4"
          />
          <TasksSection perspective={perspective} pedido={ladoPedido === perspective ? pedido : null} onAbierto={dejarDePedir} />
        </motion.section>

        {/* ── S4 · Mi agente (solo perspectiva proveedor) ────────────────── */}
        {perspective === 'proveedor' && (
          <motion.section variants={flipItem} className="container-hive pb-10 md:pb-12">
            <SectionHeader
              compacto
              title={<Frase partes={esPersona ? [t('dash.myProfileTitle'), t('dash.myProfileEm')] : [t('dash.myAgentsTitle'), t('dash.myAgentsEm')]} />}
              sub={t(esPersona ? 'dash.myProfileSub' : 'dash.myAgentsSub')}
              className="mb-4"
            />
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {(cadenasConFicha.length > 0 ? cadenasConFicha : [CADENA_PRINCIPAL]).map((c) => (
                <OwnAgentCard key={c} cadena={c} onRegister={abrirAlta} />
              ))}
            </div>
          </motion.section>
        )}
      </motion.div>

      {/* ── Tratos · los de este navegador, para abrirlos desde aquí ────── */}
      <section id="tratos" className="container-hive scroll-mt-32 pb-10 md:pb-12">
        <SectionHeader
          compacto
          title={<Frase partes={[t('dash.deals.title'), t('dash.deals.em')]} />}
          sub={t('dash.deals.sub')}
          className="mb-4"
        />
        {address && <BandejaDeTratos cuenta={address as Address} className="mb-4" />}
        {misTratos.length > 0 ? (
          <MisTratos tratos={misTratos} titulo={false} className="" />
        ) : (
          <p className="tarjeta-hueco px-5 py-5 text-[0.875rem] leading-relaxed text-ink-2">
            {t('dash.deals.vacio')}
          </p>
        )}
        <Link
          to="/tratos"
          className="btn btn-s btn-linea mt-4"
        >
          <Handshake size={15} aria-hidden />
          {t('dash.deals.nuevo')}
        </Link>
      </section>

      {/* ── S6b · Administración del protocolo (solo owner/arbitrator) ──── */}
      {/* Casi nadie ve estas dos: sin ellas, la sección no ocupa nada. */}
      <section className="container-hive flex flex-col gap-4 pb-10 empty:hidden md:pb-12">
        <ArbitrationCard />
        <AdminCard />
      </section>

      {/* ── S7 · Pagos reales ───────────────────────────────────────────── */}
      {/* `id="pagos"`: a esta sección apunta el aviso de «aprobada, tu pago
          espera en el escrow» de cada tarea aprobada. */}
      <section id="pagos" className="container-hive scroll-mt-32 pb-10 md:pb-12">
        <SectionHeader
          compacto
          title={<Frase partes={[t('dash.paymentsTitle'), t('dash.paymentsEm')]} />}
          sub={t('dash.paymentsSub')}
          className="mb-4"
        />
        <div className="mb-4 flex flex-col gap-4">
          <WalletCard />
          <TokenCard />
        </div>
        <PaymentsSection />
      </section>

      {/* Las cifras y las gráficas también cambian con la perspectiva. */}
      <motion.div
        key={`${perspective}-estadisticas`}
        variants={flipContainer}
        initial="hidden"
        animate="show"
        style={{ perspective: 1200 }}
      >
        {/* ── Estadísticas · cifras (cream) ────────────────────────────────
            Debajo de los pagos: lo primero que se busca en el panel es qué
            hay que hacer (encargos, tratos) y qué ha entrado, no las gráficas. */}
        <motion.section variants={flipItem} id="estadisticas" className="scroll-mt-32">
          <div className="container-hive pb-6">
            <SectionHeader
              compacto
              title={<Frase partes={[t('dash.stats.title'), t('dash.stats.em')]} />}
              className="mb-4"
            />
            <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
              {kpis.map((kpi) => (
                <Losa
                  key={kpi.id}
                  pieza={DIBUJO_DE_CIFRA[kpi.id]}
                  anchoPieza={112}
                  anchoPiezaMovil={76}
                  clasePieza="md:w-28"
                  className="max-[399px]:p-4 md:p-6"
                  pie={
                    <>
                      <NombreDeCifra>{kpi.label}</NombreDeCifra>
                      {kpi.sub && (
                        <motion.p
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: 0.6, duration: 0.3 }}
                          className="mt-1 text-[0.8125rem] leading-snug text-ink-3"
                        >
                          {kpi.sub}
                        </motion.p>
                      )}
                    </>
                  }
                >
                  {kpi.rawText !== undefined ? (
                    <span className="stat-number">{kpi.rawText}</span>
                  ) : (
                    <StatBlock
                      value={kpi.value ?? 0}
                      decimals={kpi.decimals}
                      prefix={kpi.prefix}
                      suffix={kpi.suffix ? ` ${kpi.suffix}` : undefined}
                      // Suma el de las dos redes: sin el color de ninguna.
                      cadena={null}
                    />
                  )}
                </Losa>
              ))}
            </div>
          </div>
        </motion.section>

        {/* ── S3 · Gráficas (solo series computables de datos reales) ──────
            Lo que la cadena no guarda se dice en una línea. Eran tres tarjetas
            de gráfica vacías, una pantalla entera para decir que no hay datos. */}
        <motion.section variants={flipItem} className="container-hive pb-10 md:pb-12">
          <div className="flex flex-col gap-4">
            {perspective === 'cliente' && spendSeries && (
              <div className="tarjeta p-5 md:p-6">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                  <h3 className="titulo-ficha">{t('dash.spending')}</h3>
                  <div className="segmentos flex gap-1">
                    {RANGE_LABELS.map((r) => (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => setRange(r.key)}
                        className={cn(
                          'min-h-[34px] rounded-full px-3 py-1 text-[0.8125rem] font-semibold transition-colors',
                          range === r.key ? 'segmento-puesto text-ink' : 'text-ink-3 hover:text-ink-2',
                        )}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Una gráfica por moneda. Antes era una sola que sumaba MON y
                    $PANAL en el mismo número y lo etiquetaba como MON. */}
                <div className="flex flex-col gap-8">
                  {spendSeries.map((serie) => (
                    <div key={serie.moneda}>
                      <p className="mb-2 text-[0.8125rem] font-semibold text-ink-3">{serie.simbolo}</p>
                      <EarningsAreaChart
                        data={serie.datos}
                        rangeKey={`cliente-${serie.simbolo}-${range}`}
                        unit={serie.simbolo}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
            <ul className="tarjeta divide-y divide-line">
              {[
                ...(perspective === 'proveedor'
                  ? [{ titulo: t('dash.earnings'), texto: t('dash.chartProviderEmpty') }]
                  : spendSeries
                    ? []
                    : [{ titulo: t('dash.spending'), texto: t('dash.chartClientEmpty') }]),
                {
                  titulo: t(perspective === 'proveedor' ? 'dash.donut.tasksByCategory' : 'dash.donut.spendByCategory'),
                  texto: t('dash.chartDonutEmpty'),
                },
                { titulo: t('dash.reputationOverTime'), texto: t('dash.chartReputationEmpty') },
              ].map((g) => (
                <SinGrafica key={g.titulo} titulo={g.titulo} texto={g.texto} />
              ))}
            </ul>
          </div>
        </motion.section>
      </motion.div>

      {/* ── S8 · Reputación real (cream, cierre) ────────────────────────── */}
      <section>
        <div className="container-hive pb-14 md:pb-20">
          <SectionHeader
            compacto
            title={<Frase partes={[t('dash.reputationTitle'), t('dash.reputationEm')]} />}
            className="mb-4"
          />
          <ReputationSection />
        </div>
      </section>

      {/* Alta on-chain en PanalRegistry */}
      <RegisterAgentDialog open={registerOpen} onOpenChange={setRegisterOpen} tipo={registerTipo} />
    </div>
  );
}
