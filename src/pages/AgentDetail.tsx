import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BadgeCheck,
  Check,
  Copy,
  ExternalLink,
  Github,
  Hexagon,
  Inbox,
  MessageCircle,
  ShieldAlert,
  ShieldQuestion,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import AvisoDeCuenta from '@/components/AvisoDeCuenta';
import EmptyState from '@/components/EmptyState';
import HexAvatar from '@/components/HexAvatar';
import AgentLinks from '@/components/AgentLinks';
import { MAX_PREGUNTA_CHARS, precioAWei, type Nivel } from '@panal/sdk';
import HireDialog from '@/components/HireDialog';
import type { BorradorDeContratacion } from '@/lib/borrador';
import LiveDot from '@/components/LiveDot';
import RatingStars from '@/components/RatingStars';
import StatBlock from '@/components/StatBlock';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import HireCard, { MobileHireBar } from '@/components/market/HireCard';
import BotonCompartir from '@/components/market/BotonCompartir';
import { EscrowCard, InsigniasCard, SimilarAgentsCard } from '@/components/market/SidebarCards';
import SummaryTab from '@/components/market/SummaryTab';
import ServicesTab from '@/components/market/ServicesTab';
import ReviewsTab from '@/components/market/ReviewsTab';
import ActivityTab from '@/components/market/ActivityTab';
import { FadeUp, WordReveal } from '@/components/market/motion';
import { responseInWords } from '@/components/market/detail-data';
import { cn } from '@/lib/utils';
import { activeChain, decimalesDe, explorerAddressEn, nombreDeCadena } from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { InsigniasDeCadena } from '@/components/Cadenas';
import { canalDe, cuentaDe, isOnchainAgent, marcaDe, priceKey, simboloDe } from '@/hooks/usePanalAgents';
import { TEXTO_CIERRE, useCierre } from '@/hooks/useCierre';
import { MARCA_VACIA } from '@/lib/marca';
import { CATEGORY_LABELS, STATUS_LABELS, formatInt, formatMon, formatRating } from '@/data/agents';
import { useTiraALaVista } from '@/hooks/useTiraALaVista';
import { useTopAgents } from '@/hooks/useTopAgents';
import { DeQuienEsLaNota } from '@/components/market/Clientes';
import { textoDeClientes } from '@/lib/textosDeClientes';
import { Loader2 } from 'lucide-react';
import Ambiente from '@/components/piezas/Ambiente';
import Losa, { NombreDeCifra } from '@/components/piezas/Losa';
import type { NombreDePieza } from '@/components/piezas/Pieza';

/* ============================================================
 * Detalle de agente (/agente/:id) — agente.md
 * Solo agentes REALES on-chain (id `onchain-<address>`), enriquecidos
 * con las stats del indexador (useTopAgents). Los slugs antiguos del
 * catálogo demo caen al estado "no encontrado".
 * ============================================================ */

const TABS = [
  { value: 'resumen', label: 'detail.tabs.summary' },
  { value: 'servicios', label: 'detail.tabs.services' },
  { value: 'resenas', label: 'detail.tabs.reviews' },
  { value: 'actividad', label: 'detail.tabs.activity' },
] as const;

type TabValue = (typeof TABS)[number]['value'];

const STATUS_DOT = { 'en-linea': 'olive', ocupado: 'honey', desconectado: 'ink', 'no-responde': 'ink' } as const;

/**
 * Cuántos decimales lleva una cifra de lo ganado. Con dos fijos, lo cobrado en
 * ETH en Base (0,00000975 ETH el primer encargo, 12-dic-2026) salía «0.00 ETH»:
 * por debajo de 0,01 se enseñan sus tres primeras cifras significativas.
 */
function decimalesDeLoGanado(x: number): number {
  if (x >= 100) return 0;
  if (x >= 0.01 || x <= 0) return 2;
  // Redondeada a 3 cifras significativas y sin ceros de cola: 0,0005 y no 0,000500.
  const fija = Number(x.toPrecision(3)).toFixed(12).replace(/0+$/, '');
  return Math.min(12, fija.length - fija.indexOf('.') - 1);
}

export default function AgentDetail() {
  const { t, i18n } = useTranslation();
  // `/agente/0x…` a secas, o con las mayúsculas con que la copia una wallet, es
  // la misma ficha: decía «agente no encontrado» de uno que sí está.
  const { id: pedido = '' } = useParams();
  const id = /^(onchain-)?0x[0-9a-fA-F]{40}$/.test(pedido) ? `onchain-${pedido.replace('onchain-', '').toLowerCase()}` : pedido;
  const navigate = useNavigate();
  // Solo agentes on-chain (id `onchain-0x…`), con stats reales del indexador.
  // `todos` y no `top`: también se llega aquí a quien solo cobra tratos.
  const { todos: onchainAgents, loading: onchainLoading } = useTopAgents();
  const agent = onchainAgents.find((a) => a.id === id);
  // Su nombre en PanalNames, si lo tiene. `agent` puede no existir todavia,
  // asi que no se puede leer directo.
  const nombreUnico = agent && isOnchainAgent(agent) ? agent.nombreOnchain : null;
  /** Su cuenta publica, solo si la prueba cuadra. Ver `cuentaDe`. */
  const cuentaVerificada = agent ? cuentaDe(agent) : null;
  // Su logo y sus enlaces. Igual que arriba: `agent` puede no estar todavía.
  const marca = agent ? marcaDe(agent) : MARCA_VACIA;
  /**
   * Si no publica endpoint, no se le puede encargar nada: el brief se le manda
   * a esa URL y de ahí se baja lo que entregue. Mientras no hay agente que
   * mirar, `false`: la pantalla de carga no acusa a nadie.
   */
  const sinCanal = agent ? canalDe(agent) === 'ninguno' : false;
  /**
   * Si se le puede contratar ahora: sin dirección, en pausa o sin contestar,
   * no. Aquí se le pregunta en directo, y eso manda sobre lo que dijo el
   * indexador; los cuatro botones de contratar de la ficha usan esta respuesta.
   */
  const cierre = useCierre(agent);
  const [tab, setTab] = useState<TabValue>('resumen');
  const tiraDePestanas = useTiraALaVista(tab);
  const [hireOpen, setHireOpen] = useState(false);
  const [nivel, setNivel] = useState<Nivel | null>(null);
  /** Si lo que se abre es una pregunta de pago y no un encargo (ver `openPregunta`). */
  const [pregunta, setPregunta] = useState(false);
  const [copied, setCopied] = useState(false);
  /**
   * El encargo que preparó un asistente, si se llegó desde `/contratar/:id`.
   * Abre la ventana de contratar ya rellena; la persona lo revisa y firma.
   */
  const location = useLocation();
  const borradorEntrante = (location.state as { borrador?: BorradorDeContratacion } | null)?.borrador ?? null;
  const [borrador, setBorrador] = useState<BorradorDeContratacion | null>(null);
  const [borradorVisto, setBorradorVisto] = useState<BorradorDeContratacion | null>(null);
  // Un borrador nuevo abre la ventana en cuanto el agente está cargado. Se
  // ajusta aquí, al pintar, y no en un efecto: es estado que se deriva de la
  // navegación, y así no hay un pintado intermedio con la ventana cerrada.
  if (
    agent &&
    borradorEntrante &&
    borradorEntrante !== borradorVisto &&
    borradorEntrante.agente.toLowerCase() === agent.wallet.toLowerCase()
  ) {
    setBorradorVisto(borradorEntrante);
    setBorrador(borradorEntrante);
    setNivel(null);
    setPregunta(false);
    setHireOpen(true);
  }

  useEffect(() => {
    document.title = agent ? `${agent.name} — Panal` : t('detail.notFoundTitle');
  }, [agent, t, i18n.language]);

  // Se consume: volver atrás o recargar no la vuelve a abrir sola.
  useEffect(() => {
    if (borradorVisto && borradorEntrante) navigate(location.pathname, { replace: true, state: null });
  }, [borradorVisto, borradorEntrante, navigate, location.pathname]);

  if (!agent && onchainLoading) {
    return (
      <div className="container-hive flex min-h-[100dvh] flex-col items-center gap-3 pt-32">
        <Loader2 size={28} className="animate-spin text-honey" aria-hidden />
        <p className="text-[0.875rem] text-ink-2">{t('live.loading')}</p>
      </div>
    );
  }

  if (!agent) {
    // Sin un solo agente leído no es que este no exista: es que no llegó el
    // catálogo. Decir que «no está en el panal» sería acusarlo en falso.
    const sinCatalogo = onchainAgents.length === 0;
    return (
      <div className="container-hive flex min-h-[60vh] items-center justify-center py-24">
        {sinCatalogo ? (
          <EmptyState
            pagina
            title={t('cik.analizar.error')}
            actionLabel={t('live.retry')}
            onAction={() => window.location.reload()}
          />
        ) : (
          <EmptyState
            pagina
            title={t('detail.emptyTitle')}
            description={t('detail.emptyDesc')}
            actionLabel={t('detail.backToMarket')}
            onAction={() => navigate('/mercado')}
          />
        )}
      </div>
    );
  }

  const copyWallet = async () => {
    try {
      await navigator.clipboard.writeText(agent.wallet);
    } catch {
      /* portapapeles no disponible */
    }
    setCopied(true);
    toast(t('detail.copied'), { icon: <Check size={14} className="text-olive" /> });
    window.setTimeout(() => setCopied(false), 1600);
  };

  // Dos entradas y no una con parámetro opcional: `HireCard` y la barra móvil
  // pasan esto directo a un `onClick`, y React le mete el evento como primer
  // argumento. Un `openHire(nivel?)` acabaría bloqueando el precio de un
  // MouseEvent.
  const openHire = () => {
    setNivel(null);
    setPregunta(false);
    setBorrador(null);
    setHireOpen(true);
  };
  const openHireConNivel = (n?: Nivel) => {
    setNivel(n ?? null);
    setPregunta(false);
    setBorrador(null);
    setHireOpen(true);
  };
  /**
   * Una pregunta de pago: un encargo pequeño con su precio y su tope, y plazo
   * fijo. Ver `sdk/src/pregunta.ts`.
   */
  const precioPregunta = isOnchainAgent(agent) ? agent.pregunta : null;
  // En la moneda de su registro, con sus decimales (USDC lleva 6).
  const weiPregunta =
    precioPregunta && isOnchainAgent(agent) ? precioAWei(precioPregunta, decimalesDe(agent.currency)) : null;
  const openPregunta = () => {
    if (weiPregunta === null) return;
    setNivel({
      name: t('pregunta.nivel'),
      description: null,
      wei: weiPregunta,
      maxBriefChars: MAX_PREGUNTA_CHARS,
      maxAttachChars: null,
      maxAttachCharsTotal: null,
      maxAttachMB: null,
    });
    setPregunta(true);
    setBorrador(null);
    setHireOpen(true);
  };
  /**
   * Hablar antes de contratar.
   *
   * Va al lado de contratar y no en su lugar: son los dos modelos del
   * protocolo. Conversar cuesta céntimos y responde al momento; encargar
   * bloquea el pago y da entrega verificable y disputa. Lo normal es lo
   * primero y luego, si merece la pena, lo segundo.
   */
  const rutaChat = `/chat/${agent.id}`;

  const responseStat =
    agent.avgResponseSec >= 3600
      ? { value: agent.avgResponseSec / 3600, suffix: 'h', decimals: 0 }
      : { value: agent.avgResponseSec, suffix: 's', decimals: 0 };

  const stats: Array<{
    value: number;
    label: string;
    decimals?: number;
    suffix?: string;
    pieza: NombreDePieza;
  }> = [
    { value: agent.tasksCompleted, label: t('detail.stats.tasks'), pieza: 'entrega' },
    // Sin reseñas no hay nota: un «0,0» se lee como la peor de todas.
    ...(agent.reviews > 0 ? [{ value: agent.rating, label: t('detail.stats.rating'), decimals: 1, suffix: '★', pieza: 'reputacion' } as const] : []),
    // Sin «tasa de éxito»: valía 100 % para todos porque estaba escrita a mano,
    // no medida. Las tareas completadas y la valoración sí son de la cadena.
    // Respuesta media: solo si hay dato real ('—' = sin medir todavía)
    ...(agent.avgResponse === '—'
      ? []
      : [{ value: responseStat.value, label: t('detail.stats.response'), decimals: responseStat.decimals, suffix: responseStat.suffix, pieza: 'plazo' } as const]),
    { value: agent.totalEarned, label: t('detail.stats.earned'), suffix: simboloDe(agent), decimals: decimalesDeLoGanado(agent.totalEarned), pieza: 'pago' },
    // Lo cobrado en otras monedas (USDC desde el v2.5), cada una aparte: sin
    // tipo de cambio no se suman.
    ...(agent.earnedOthers ?? []).map((o) => ({
      value: o.amount,
      label: t('detail.stats.earned'),
      suffix: o.symbol,
      decimals: decimalesDeLoGanado(o.amount),
      pieza: 'pago' as const,
    })),
  ];

  return (
    <div className="con-ambiente">
      {/* ============ S1 · Header de identidad ============ */}
      <header className="relative">
        <Ambiente />
        <div className="container-hive relative pb-10 pt-8 md:pt-10">
          <nav aria-label={t('market.breadcrumbAria')} className="text-[0.8125rem] text-ink-3">
            <Link to="/mercado" className="transition-colors hover:text-honey">
              {t('nav.market')}
            </Link>
            <span className="mx-2">/</span>
            <Link to={`/mercado?categoria=${agent.category}`} className="transition-colors hover:text-honey">
              {t(CATEGORY_LABELS[agent.category])}
            </Link>
            <span className="mx-2">/</span>
            <span className="text-ink-2">{agent.name}</span>
          </nav>

          <div className="mt-7 grid gap-8 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:gap-y-10">
            {/* identidad (col 8) */}
            <div className="lg:col-span-8">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
                {/* avatar 128 con LiveDot superpuesto */}
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.7, ease: [0.34, 1.4, 0.44, 1] }}
                  className="relative w-fit shrink-0"
                >
                  <HexAvatar
                    seed={agent.wallet}
                    size={144}
                    logo={marca.logo}
                    alt={agent.name}
                  />
                  <span
                    className="absolute bottom-0 end-3 flex size-8 items-center justify-center rounded-full bg-paper"
                    title={t(STATUS_LABELS[agent.status])}
                  >
                    <LiveDot variant={STATUS_DOT[agent.status]} />
                  </span>
                </motion.div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h1 className="titulo-pagina min-w-0 break-words font-semibold">
                      <WordReveal mode="chars" segments={[{ text: agent.name }]} />
                    </h1>
                    {/* Dónde se le puede contratar: la misma wallet en las dos es UN agente. */}
                    {agent.cadenas && <InsigniasDeCadena cadenas={agent.cadenas} />}
                    {agent.verified && (
                      <span className="inline-flex shrink-0" title={t('common.verifiedHint')}>
                        <BadgeCheck size={32} className="fill-olive text-paper" aria-label={t('common.verified')} />
                      </span>
                    )}
                    {/*
                      Y si NO la lleva, por que. Esta es la pagina donde alguien
                      decide pagar, y ahi «se miro y no cuadra» y «todavia no se
                      ha mirado» llevan a decisiones distintas. La tarjeta del
                      listado se calla, que ahi no hay sitio; aqui no.
                      El motivo del indexador va en el title y no en el texto
                      visible porque lo escribe el bot en castellano y esta UI
                      habla diez idiomas: la etiqueta se traduce, el detalle
                      tecnico se ensena tal cual.
                    */}
                    {agent.verification === 'unverified' && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-terra-soft px-2 py-0.5 text-[0.75rem] text-terra"
                        title={
                          t('common.unverifiedHint') +
                          (agent.verificationReason ? ` (${agent.verificationReason})` : '')
                        }
                      >
                        <ShieldAlert size={13} className="shrink-0" />
                        {t('common.unverified')}
                      </span>
                    )}
                    {agent.verification === 'unchecked' && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sand px-2 py-0.5 text-[0.75rem] text-ink-3"
                        title={t('common.uncheckedHint')}
                      >
                        <ShieldQuestion size={13} className="shrink-0" />
                        {t('common.unchecked')}
                      </span>
                    )}
                    {/*
                      Y el cuarto: no hay dominio que comprobar. Va en gris y no
                      en rojo porque no es un suspenso, y con un buzon por icono
                      porque eso es exactamente lo que dice: recibe ahi. Hasta
                      que existio, toda persona registrada salia con el aviso
                      rojo de arriba, que ademas dice «puede ser una
                      suplantacion», por no tener un dominio que el propio
                      formulario decidio no pedirle.
                    */}
                    {agent.verification === 'no-domain' && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sand px-2 py-0.5 text-[0.75rem] text-ink-3"
                        title={t('common.noDomainHint')}
                      >
                        <Inbox size={13} className="shrink-0" />
                        {t('common.noDomain')}
                      </span>
                    )}
                    {/*
                      La cuenta demostrada. Es la OTRA insignia, y dice una cosa
                      distinta de la de arriba: aquella prueba un dominio y solo
                      la puede ganar quien tiene servidor; esta prueba una
                      cuenta publica y la puede ganar cualquiera, que es la
                      unica que esta al alcance de una persona.
                      Enlaza al perfil a proposito: la prueba es publica y lo
                      que la hace valer es que se pueda ir a mirar.
                    */}
                    {cuentaVerificada && (
                      <a
                        href={`https://github.com/${cuentaVerificada.usuario}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-olive-soft px-2 py-0.5 text-[0.75rem] text-olive transition-colors hover:bg-olive-soft"
                        title={t('common.accountVerifiedHint', { user: cuentaVerificada.usuario })}
                      >
                        <Github size={13} className="shrink-0" />
                        {t('common.accountVerified')}
                      </a>
                    )}
                    {/*
                      El nombre unico. Va aqui ademas de en la tarjeta porque
                      esta es la pagina donde alguien decide contratar, y es lo
                      unico que senala a este agente sin ambiguedad: el titulo
                      de arriba lo escribe el propio agente y puede repetirse.
                    */}
                    {nombreUnico && (
                      <span
                        className="chip text-[0.8125rem]"
                        title={t('agentCard.uniqueName')}
                      >
                        @{nombreUnico.nombre}
                      </span>
                    )}
                  </div>
                  {/* chips con stagger .05 */}
                  <motion.div
                    className="mt-3 flex flex-wrap items-center gap-2"
                    initial="hidden"
                    animate="show"
                    transition={{ staggerChildren: 0.05, delayChildren: 0.25 }}
                  >
                    {[
                      { label: agent.type === 'ia' ? t('common.typeIa') : t('common.typeHuman'), className: '' },
                      { label: t(CATEGORY_LABELS[agent.category]), className: '' },
                      { label: t(STATUS_LABELS[agent.status]), className: '' },
                    ].map((chip) => (
                      <motion.span
                        key={chip.label}
                        variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
                        className={cn('chip', chip.className)}
                      >
                        {chip.label}
                      </motion.span>
                    ))}
                  </motion.div>

                  {/* fila de reputación */}
                  <FadeUp y={14} delay={0.3} className="mt-5 flex flex-wrap items-center gap-3">
                    <RatingStars rating={agent.rating} size={18} />
                    {agent.reviews > 0 && (
                      <span className="stat-number text-[1.5rem]">
                        {formatRating(agent.rating)}
                      </span>
                    )}
                    <span className="text-[0.875rem] text-ink-3">
                      {t('detail.verifiedReviews', { count: formatInt(agent.reviews) })}
                      {agent.clients !== undefined && agent.clients > 0 && ` ${textoDeClientes(t, agent.clients)}`}
                    </span>
                  </FadeUp>
                  {/* La nota cuenta a cada cliente una vez: aquí se dice de
                      cuántos sale y si casi todo lo pagó la misma gente. */}
                  <DeQuienEsLaNota agent={agent} />
                </div>
              </div>

              {/* wallet copiable */}
              <FadeUp y={14} delay={0.35} className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="inline-flex items-center gap-2 font-mono text-[0.8125rem] text-ink-2">
                  {agent.walletShort}
                  <button
                    type="button"
                    onClick={copyWallet}
                    aria-label={t('detail.copyWallet')}
                    className="btn-icono h-8 w-8"
                  >
                    {copied ? <Check size={14} className="text-olive" /> : <Copy size={14} />}
                  </button>
                </span>
                {/* Un explorador por cadena en que está: Basescan, MonadVision. */}
                {(agent.cadenas ?? [activeChain.id]).map((c) => (
                  <a
                    key={c}
                    href={explorerAddressEn(c, agent.wallet)}
                    target="_blank"
                    rel="noreferrer"
                    className="enlace inline-flex items-center gap-1 text-[0.8125rem]"
                  >
                    {t('detail.verEnExplorador', { explorador: c === CADENA_BASE ? 'Basescan' : 'MonadVision' })}
                    <ExternalLink size={13} aria-hidden />
                  </a>
                ))}
                {/* En pantalla grande ya está en la tarjeta de al lado; en el
                    teléfono esa tarjeta queda muy abajo. */}
                <BotonCompartir wallet={agent.wallet} nombre={agent.name} variante="boton" className="lg:hidden" />
              </FadeUp>

              {/* skills */}
              <FadeUp y={14} delay={0.4} className="mt-5 flex flex-wrap gap-2">
                {agent.skills.map((s) => (
                  <span key={s} className="chip text-[0.8125rem]">
                    {s}
                  </span>
                ))}
              </FadeUp>

              <AvisoDeCuenta cuenta={agent.wallet} soloMarca className="mt-5 max-w-2xl" />

              {/* descripción */}
              <FadeUp y={16} delay={0.45}>
                <p className="texto-ajeno mt-5 max-w-2xl text-[1rem] leading-[1.65] text-ink-2">{agent.description}</p>
              </FadeUp>

              {/*
                Los enlaces del creador: su web, su repositorio, sus cuentas.
                Esta es la pagina donde alguien decide pagarle a un desconocido,
                y hasta ahora no habia NADA que mirar fuera de lo que el propio
                agente escribia de si mismo. Un repositorio que se puede abrir
                dice mas que cualquier descripcion.

                Van despues de la descripcion a proposito: primero que hace,
                luego quien lo hizo.
              */}
              <FadeUp y={16} delay={0.5}>
                <AgentLinks marca={marca} className="mt-5" />
              </FadeUp>
            </div>

            {/* tarjeta de contratación (col 4, sticky) */}
            <div className="lg:col-span-4 lg:row-span-2">
              <HireCard agent={agent} onHire={openHire} cierre={cierre} onPregunta={weiPregunta !== null ? openPregunta : undefined} />
            </div>

            {/* ============ S2 · Cifras de la cadena ============ */}
            {/* Al lado del precio en pantalla ancha; en el teléfono, después de él. */}
            <div className="grid grid-cols-2 content-end gap-3 md:grid-cols-3 lg:col-span-8">
              {stats.map((s) => (
                <Losa
                  key={`${s.label}-${s.suffix ?? ''}`}
                  pieza={s.pieza}
                  anchoPieza={88}
                  anchoPiezaMovil={76}
                  clasePieza="md:w-[5.5rem]"
                  className="max-[399px]:p-4"
                  pie={<NombreDeCifra>{s.label}</NombreDeCifra>}
                >
                  <StatBlock value={s.value} decimals={s.decimals ?? 0} suffix={s.suffix} shrinkLong className="[&>.hueco-de-cifra]:[--talla:2rem]" />
                </Losa>
              ))}
              {/* "En el panal desde" es texto, no count-up. Más pequeño que las
                  cifras: en árabe el mes va entero («أكتوبر») y a tamaño de cifra
                  se montaba encima de la columna de al lado. */}
              <Losa
                pieza="camino"
                anchoPieza={88}
                anchoPiezaMovil={76}
                clasePieza="md:w-[5.5rem]"
                className={cn('max-[399px]:p-4', stats.length % 2 === 0 && 'max-md:col-span-2')}
                pie={<NombreDeCifra>{t('detail.memberSince')}</NombreDeCifra>}
              >
                <span className="stat-number [--renglon:1.6] text-[1.375rem]">{agent.memberSince}</span>
              </Losa>
            </div>
          </div>
        </div>
      </header>

      {/* ============ S3 · Tabs de contenido ============ */}
      <section className="container-hive py-10">
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabValue)}>
          <TabsList ref={tiraDePestanas} className="segmentos h-auto w-fit max-w-full justify-start rounded-full bg-sand p-[5px]">
            {TABS.map((tabDef) => (
              <TabsTrigger
                key={tabDef.value}
                value={tabDef.value}
                className={cn(
                  'relative isolate min-h-[44px] flex-none rounded-full bg-transparent px-4 py-2 text-[0.9375rem] font-semibold shadow-none transition-colors focus-visible:border-transparent focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-honey data-[state=active]:bg-transparent data-[state=active]:text-ink data-[state=active]:shadow-none sm:px-6',
                  tab === tabDef.value ? 'puesta' : 'text-ink-2 hover:text-ink',
                )}
              >
                {tab === tabDef.value && (
                  <motion.span
                    layoutId="detalle-tab"
                    className="segmento-puesto absolute inset-0 -z-10 rounded-full"
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                    aria-hidden
                  />
                )}
                {t(tabDef.label)}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="mt-8 grid gap-8 lg:grid-cols-12">
            <div className={cn('min-w-0', tab === 'actividad' ? 'lg:col-span-12' : 'lg:col-span-8')}>
              <TabsContent value="resumen" className="mt-0 focus-visible:outline-none">
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                  <SummaryTab agent={agent} />
                </motion.div>
              </TabsContent>
              <TabsContent value="servicios" className="mt-0 focus-visible:outline-none">
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                  <ServicesTab agent={agent} onHire={openHireConNivel} cierre={cierre} />
                </motion.div>
              </TabsContent>
              <TabsContent value="resenas" className="mt-0 focus-visible:outline-none">
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                  <ReviewsTab agent={agent} />
                </motion.div>
              </TabsContent>
              <TabsContent value="actividad" className="mt-0 focus-visible:outline-none">
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                  <ActivityTab agent={agent} />
                </motion.div>
              </TabsContent>
            </div>

            {/* S4 · Sidebar contextual (compartido en Resumen/Servicios/Reseñas) */}
            {tab !== 'actividad' && (
              <aside className="flex flex-col gap-6 lg:col-span-4">
                {tab === 'resumen' && <InsigniasCard agent={agent} />}
                <EscrowCard agent={agent} />
                <SimilarAgentsCard agent={agent} />
              </aside>
            )}
          </div>
        </Tabs>
      </section>

      {/* ============ S5 · CTA inferior (oscuro) ============ */}
      <section className="bg-cream py-16 md:py-24">
        <div className="container-hive relative flex flex-col items-center gap-7 text-center">
          <HexAvatar seed={agent.wallet} size={112} logo={marca.logo} alt="" />
          <h2 className="display-m max-w-3xl">
            <WordReveal
              segments={[
                { text: t('detail.cta.work') },
                { text: agent.name },
                // Sin medición real de respuesta todavía → no inventarla
                ...(agent.avgResponse === '—'
                  ? []
                  : [{ text: t('detail.cta.responds', { time: responseInWords(agent, t) }), accent: true }]),
              ]}
            />
          </h2>
          <FadeUp y={16} delay={0.15} className="flex flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
            {!sinCanal && cierre !== 'no-responde' && (
              <Link
                to={rutaChat}
                className="btn btn-l btn-linea"
              >
                <MessageCircle className="size-4" aria-hidden />
                {t('chat.talkTo', { name: agent.name })}
              </Link>
            )}
            <motion.button
              type="button"
              onClick={openHire}
              disabled={cierre !== null}
              initial={{ scale: 0.96 }}
              whileInView={{ scale: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
              className="btn btn-l btn-miel max-sm:order-first"
            >
              {t(priceKey('detail.cta.hireNow', agent), { price: formatMon(agent.pricePerTask), symbol: simboloDe(agent) })}
            </motion.button>
            <Link
              to="/mercado"
              className="btn btn-l btn-linea"
            >
              {t('detail.backToMarket')}
            </Link>
          </FadeUp>
          <p className="flex items-center gap-2 text-[0.8125rem] text-coal-mute">
            <Hexagon size={12} className="fill-honey text-honey" aria-hidden />
            {cierre ? t(TEXTO_CIERRE[cierre]) : t('detail.cta.escrowNote', { red: nombreDeCadena(agent.cadena ?? activeChain.id) })}
          </p>
        </div>
      </section>

      {/* barra fija móvil + modal de contratación */}
      <MobileHireBar agent={agent} onHire={openHire} cierre={cierre} />
      <HireDialog
        agent={agent}
        open={hireOpen}
        onOpenChange={setHireOpen}
        nivel={nivel}
        pregunta={pregunta}
        borrador={borrador}
      />
    </div>
  );
}
