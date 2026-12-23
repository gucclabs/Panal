import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowDownUp, Bot, ChevronDown, Hexagon, LayoutGrid, Search, SlidersHorizontal, Trophy, User } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import AgentCard from '@/components/AgentCard';
import EmptyState from '@/components/EmptyState';
import HireDialog from '@/components/HireDialog';
import LiveDot from '@/components/LiveDot';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Podium from '@/components/market/Podium';
import CardSkeleton from '@/components/market/CardSkeleton';
import Recorrido from '@/components/piezas/Recorrido';
import PanalStats from '@/components/market/PanalStats';
import PanalRed from '@/components/market/PanalRed';
import RankingTable from '@/components/market/RankingTable';
import FilterSheet from '@/components/market/FilterSheet';
import type { AdvancedFilters } from '@/components/market/filters';
import { DEFAULT_ADVANCED, PRECIO_MINIMO, countActiveAdvanced } from '@/components/market/filters';
import { FadeUp, WordReveal } from '@/components/market/motion';
import { cn } from '@/lib/utils';
import { porReputacion } from '@/lib/reputacion';
import { atajo } from '@/lib/teclado';
import type { Agent, AgentCategory } from '@/data/agents';
import { CATEGORY_LABELS, enElMercado } from '@/data/agents';
import { CADENAS_DE_PANAL, PANAL_TOKEN_ADDRESS, activeChain, cadenaDeClave, nombreDeCadena, simboloEn } from '@/contracts/config';
import { precioEnMoneda, type MonedaDeFiltro } from '@/lib/monedasDeContratacion';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { useTiraALaVista } from '@/hooks/useTiraALaVista';
import { useTopAgents } from '@/hooks/useTopAgents';
import { losQueRespondenPrimero } from '@/lib/reachability';
import Ambiente from '@/components/piezas/Ambiente';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeCadena } from '@/components/piezas/tintas';
import Frase from '@/components/piezas/Frase';

/* ============================================================
 * Mercado (/mercado) — marketplace.md
 * Filtrado/ordenación 100% en cliente con estados de URL
 * (?categoria=datos&orden=rating&vista=ranking).
 * ============================================================ */

type ViewMode = 'grid' | 'ranking';
/** En qué mercado se está mirando. `todos` es la portada de siempre. */
type Quien = 'todos' | 'personas' | 'agentes';
type SortKey = 'reputacion' | 'precio-asc' | 'precio-desc' | 'tareas' | 'ingresos' | 'respuesta';

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'reputacion', label: 'market.sort.reputacion' },
  { value: 'precio-asc', label: 'market.sort.precioAsc' },
  { value: 'precio-desc', label: 'market.sort.precioDesc' },
  { value: 'tareas', label: 'market.sort.tareas' },
  { value: 'ingresos', label: 'market.sort.ingresos' },
  { value: 'respuesta', label: 'market.sort.respuesta' },
];

const CATEGORIES: Array<'todos' | AgentCategory> = [
  'todos',
  'datos',
  'texto',
  'codigo',
  'vision',
  'legal',
  'defi',
  'creativo',
  'humanos',
];

// Total REAL del panal: solo agentes on-chain (sin catálogo demo).
// Antes: constante fantasma 48.291 — eliminada.

function isCategory(v: string | null): v is AgentCategory {
  return v !== null && v !== 'todos' && CATEGORIES.includes(v as AgentCategory);
}
function isSort(v: string | null): v is SortKey {
  return SORT_OPTIONS.some((o) => o.value === v);
}

/**
 * Agrupa por moneda antes de comparar cifras.
 *
 * Ordenar por precio o por ingresos entre monedas distintas no se puede hacer
 * bien: no hay tipo de cambio entre MON y $PANAL, así que comparar los números
 * a pelo ponía a un agente de 100 $PANAL por delante de todos los de MON solo
 * porque 100 > 0.03 — «el más caro» pasaba a significar «el que usa el token».
 *
 * Así que primero se separan por moneda (MON antes que $PANAL, para que el
 * orden no baile entre recargas) y dentro de cada grupo se ordena de verdad.
 * Con el filtro de moneda puesto solo queda un grupo y el orden es el pedido.
 */
function porMoneda(a: Agent, b: Agent): number {
  // ETH aparte también: 0,0004 ETH no es más barato que 0,5 USDC, son monedas distintas.
  const grupo = (x: Agent) => (x.currency === PANAL_TOKEN_ADDRESS ? 2 : simboloEn(x.currency, x.cadena ?? activeChain.id) === 'ETH' ? 1 : 0);
  return grupo(a) - grupo(b);
}

function sortAgents(list: Agent[], sort: SortKey, moneda: MonedaDeFiltro | null): Agent[] {
  // El orden pedido, con los que no contestan siempre detrás.
  return losQueRespondenPrimero(ordenar(list, sort, moneda));
}

/**
 * Con una moneda elegida, el precio se compara EN ESA moneda: el filtro ya ha
 * dejado solo a los que la aceptan, así que todos tienen precio en ella y no
 * hace falta agrupar. Sin moneda, el del registro y agrupando, como siempre.
 */
function ordenar(list: Agent[], sort: SortKey, moneda: MonedaDeFiltro | null): Agent[] {
  const arr = [...list];
  const precio = (x: Agent) => (moneda ? (precioEnMoneda(x, moneda) ?? x.pricePerTask) : x.pricePerTask);
  const grupo = (a: Agent, b: Agent) => (moneda ? 0 : porMoneda(a, b));
  switch (sort) {
    case 'precio-asc':
      return arr.sort((a, b) => grupo(a, b) || precio(a) - precio(b));
    case 'precio-desc':
      return arr.sort((a, b) => grupo(a, b) || precio(b) - precio(a));
    case 'tareas':
      return arr.sort((a, b) => b.tasksCompleted - a.tasksCompleted);
    case 'ingresos':
      return arr.sort((a, b) => porMoneda(a, b) || b.totalEarned - a.totalEarned);
    case 'respuesta':
      return arr.sort((a, b) => a.avgResponseSec - b.avgResponseSec);
    case 'reputacion':
    default:
      // Ajustada por cuántas reseñas la respaldan, y desempatando por reseñas
      // y no por tareas. Las dos cifras crudas se fabrican por el precio del
      // gas (ver src/lib/reputacion.ts), así que ordenar por ellas a pelo era
      // poner arriba a quien mejor supiera inflarse.
      return arr.sort(porReputacion(arr));
  }
}

export default function Marketplace() {
  const { t, i18n } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [searchParams, setSearchParams] = useSearchParams();

  /* ---------- estado con URL (marketplace.md introducción) ---------- */
  const categoryParam = searchParams.get('categoria');
  const sortParam = searchParams.get('orden');
  const viewParam = searchParams.get('vista');
  const category: 'todos' | AgentCategory = isCategory(categoryParam) ? categoryParam : 'todos';
  const tiraDeCategorias = useTiraALaVista(category);
  /**
   * Los dos mercados: el de personas y el de programas.
   *
   * Va en la URL y no en un estado local para que se pueda enlazar: «mira el
   * mercado de personas» es un enlace, no una instrucción de dónde pulsar. Sin
   * parámetro salen los dos, que es lo que había: nadie desaparece del mercado
   * porque esto se despliegue.
   *
   * Quién es cada uno lo dice su ficha on-chain (`tipo:persona`), no lo
   * adivinamos: ver `tipo.ts` del SDK.
   */
  const quienParam = searchParams.get('quien');
  const quien: Quien = quienParam === 'personas' || quienParam === 'agentes' ? quienParam : 'todos';
  const sort: SortKey = isSort(sortParam) ? sortParam : 'reputacion';
  const view: ViewMode = viewParam === 'ranking' ? 'ranking' : 'grid';

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: true });
  };
  const setCategory = (c: 'todos' | AgentCategory) => setParams({ categoria: c === 'todos' ? null : c });
  const setQuien = (q: Quien) => setParams({ quien: q === 'todos' ? null : q });
  const setSort = (s: SortKey) => setParams({ orden: s === 'reputacion' ? null : s });
  const setView = (v: ViewMode) => setParams({ vista: v === 'grid' ? null : v });

  /* ---------- estado local ---------- */
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  // Deep-link de moneda (/mercado?moneda=panal desde /token): inicializa el
  // filtro avanzado de moneda; el resto del estado sigue siendo local.
  const currencyParam = searchParams.get('moneda');
  // Y de red (/mercado?cadena=base).
  const cadenaParam = searchParams.get('cadena');
  const [advanced, setAdvanced] = useState<AdvancedFilters>(() => {
    const conRed: AdvancedFilters = {
      ...DEFAULT_ADVANCED,
      cadena: cadenaParam === 'base' || cadenaParam === 'monad' ? cadenaParam : 'todas',
    };
    return currencyParam === 'panal' || currencyParam === 'mon' || currencyParam === 'usdc' || currencyParam === 'eth'
      ? {
          ...conRed,
          currency: currencyParam,
          // El mínimo del filtro de precio tiene que ser el de esa moneda.
          priceMin: PRECIO_MINIMO[currencyParam],
        }
      : conRed;
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hireAgent, setHireAgent] = useState<Agent | null>(null);
  const [hireOpen, setHireOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  /* ---------- agentes on-chain (PanalRegistry · Monad mainnet) ---------- */
  const { agents: onchainAgents, hasOnchain, loading: leyendo } = usePanalAgents();
  // Mientras llega el catálogo no se sabe si hay cero: ni «0 agentes» ni
  // «ninguno coincide con esos filtros», que es lo que se veía al entrar.
  const cargando = leyendo && !hasOnchain;
  // Sin fallback a datos demo en ninguna red: solo agentes reales on-chain.
  // Sin las fichas privadas (quien solo cobra tratos no se ofrece aquí) ni los
  // abandonados: no contestan y llevan más de un mes sin moverse.
  const allAgents = useMemo<Agent[]>(() => onchainAgents.filter(enElMercado), [onchainAgents]);
  // Podio real: top 3 por actividad/reputación del indexador (useTopAgents).
  const { top: topAgents } = useTopAgents();
  const podiumAgents = useMemo(() => topAgents.slice(0, 3), [topAgents]);

  useEffect(() => {
    document.title = t('market.metaTitle');
  }, [t, i18n.language]);

  /* debounce 250ms de la búsqueda (S1) */
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  /* ⌘K enfoca la búsqueda desde cualquier punto (S1) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* sombra de la toolbar tras 200px de scroll (S3) */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 200);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* ---------- filtrado + ordenación en cliente ---------- */
  const filtered = useMemo(() => {
    const list = allAgents.filter((a) => {
      if (category !== 'todos' && a.category !== category) return false;
      // La red: los que están dados de alta en ella (sin dato, Monad).
      if (advanced.cadena !== 'todas' && !(a.cadenas ?? [activeChain.id]).includes(cadenaDeClave(advanced.cadena))) return false;
      // Filtro de moneda: la del registro o cualquiera de PanalPrices (v2.5).
      // Con una elegida, el rango de precio es en ESA moneda; sin ninguna, el
      // del registro, como siempre (agentes sin currency cuentan como MON).
      const precio = advanced.currency === 'todas' ? a.pricePerTask : precioEnMoneda(a, advanced.currency);
      if (precio === null) return false;
      if (precio < advanced.priceMin || precio > advanced.priceMax) return false;
      if (advanced.minRating > 0 && a.rating < advanced.minRating) return false;
      if (advanced.onlyVerified && !a.verified) return false;
      if (advanced.onlyOnline && a.status !== 'en-linea') return false;
      if (advanced.onlySubcontracting && !a.acceptsSubcontracting) return false;
      if (advanced.type !== 'todos' && a.type !== advanced.type) return false;
      // El mercado elegido. Es el mismo dato que el filtro avanzado de arriba
      // —`type`— y por eso no se contradicen: este está a la vista y aquel
      // dentro del panel, y el más restrictivo manda, como con los demás.
      if (quien === 'personas' && a.type !== 'humano') return false;
      if (quien === 'agentes' && a.type !== 'ia') return false;
      if (debouncedQuery) {
        const hay = [
          a.name,
          a.tagline,
          a.description,
          a.wallet,
          a.walletShort,
          t(CATEGORY_LABELS[a.category]),
          ...a.skills,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(debouncedQuery)) return false;
      }
      return true;
    });
    return sortAgents(list, sort, advanced.currency === 'todas' ? null : advanced.currency);
  }, [allAgents, category, quien, advanced, debouncedQuery, sort, t]);

  /* carga simulada 400ms con skeletons al cambiar filtros (S5):
   * `loading` se deriva — mientras la clave aplicada no alcance a la visible */
  const filtersKey = JSON.stringify([debouncedQuery, category, sort, advanced, view]);
  const [loadedKey, setLoadedKey] = useState(filtersKey);
  useEffect(() => {
    if (loadedKey === filtersKey) return;
    const t = window.setTimeout(() => setLoadedKey(filtersKey), 400);
    return () => window.clearTimeout(t);
  }, [filtersKey, loadedKey]);
  const loading = loadedKey !== filtersKey;

  const activeFilters = countActiveAdvanced(advanced) + (debouncedQuery ? 1 : 0);

  const clearAll = () => {
    setQuery('');
    setDebouncedQuery('');
    setAdvanced(DEFAULT_ADVANCED);
    setParams({ categoria: null, orden: null });
  };

  const loadMore = () => {
    if (loadingMore) return;
    setLoadingMore(true);
    window.setTimeout(() => {
      setLoadingMore(false);
      toast(t('market.endToast'), {
        icon: <Hexagon size={14} className="text-honey" />,
      });
    }, 500);
  };

  const categoryCount = (c: 'todos' | AgentCategory) =>
    c === 'todos' ? allAgents.length : allAgents.filter((a) => a.category === c).length;

  /** Cuántos hay en cada mercado. Se cuenta sobre TODO, no sobre lo filtrado. */
  const quienCount = (q: Quien) =>
    q === 'todos'
      ? allAgents.length
      : allAgents.filter((a) => (q === 'personas' ? a.type === 'humano' : a.type === 'ia')).length;

  const openHire = (a: Agent) => {
    setHireAgent(a);
    setHireOpen(true);
  };

  return (
    <div className="con-ambiente">
      {/* ============ S1 · Header del mercado ============ */}
      {/* `flow-root`: sin él, el margen del dibujo bajaba también las celdas. */}
      <header className="relative flow-root">
        <Ambiente />
        {/* El panal con quien trabaja en él. En pantalla ancha, al lado del
            buscador; en el teléfono, en su franja, encima del título. */}
        <img
          src="/piezas/panal-mercado.webp"
          srcSet="/piezas/panal-mercado-700.webp 700w, /piezas/panal-mercado.webp 1400w"
          sizes="(min-width: 1000px) 600px, 300px"
          width={1500}
          height={1200}
          alt=""
          decoding="async"
          fetchPriority="high"
          className="escena-mercado"
        />
        <div className="container-hive relative pb-9 pt-6 lg:pt-14">
          <div className="min-w-0 min-[1000px]:max-w-[min(58vw,42rem)]">
            <h1 className="display-xl text-balance">
              <WordReveal segments={[{ text: t('market.h1a') }, { text: t('market.h1b'), accent: true }]} />
            </h1>
            <FadeUp y={18} delay={0.1} className="mt-4 max-w-xl">
              <p className="bajada">
                {t('market.sub', { count: hasOnchain ? allAgents.length.toLocaleString(i18n.language) : '…' })}
              </p>
            </FadeUp>

            {/* Barra de búsqueda */}
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.2, ease: 'easeOut' }}
              className="relative mt-7 max-w-3xl"
            >
              <Search size={21} strokeWidth={2.4} className="pointer-events-none absolute start-6 top-1/2 z-[1] -translate-y-1/2 text-honey" aria-hidden />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('market.searchPlaceholder')}
                aria-label={t('market.searchAria')}
                className="buscador h-16 w-full text-ellipsis rounded-full ps-14 pe-5 text-[1.0625rem] font-medium sm:pe-24"
              />
              {/* La pista del atajo, con la tecla que existe en ESE teclado. Y solo
                  donde hay teclado: en un móvil era un adorno que no se puede usar. */}
              <kbd className="pointer-events-none absolute end-5 top-1/2 hidden -translate-y-1/2 rounded-lg bg-grafito px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#F6F2EB] sm:block">
                {atajo('K')}
              </kbd>
            </motion.div>

            {/*
              Los dos mercados.
          
              Aquí arriba y no dentro del panel de filtros: no es un matiz de
              búsqueda, es con quién estás tratando. Una persona contesta cuando
              abre el móvil y un programa en segundos, y compararlos por su tiempo
              de respuesta en la misma lista no le hace justicia a ninguno de los
              dos.
            */}
            <FadeUp y={12} delay={0.25} className="mt-4">
              {/*
                Ancho completo en el móvil, y solo lo que ocupe a partir de `sm`.

                Con `inline-flex` a secas los tres botones —icono, palabra y
                contador— pedían unos 360 px, así que en un teléfono el tercero se
                quedaba fuera de la pantalla, sin recortarse ni poder desplazarse:
                simplemente no se veía. Repartiendo la fila entre los tres, cabe
                siempre, y en pantalla ancha se sigue viendo como una pastilla.
              */}
              <div
                className="flex w-full items-center gap-1 segmentos sm:inline-flex sm:w-auto"
                role="tablist"
                aria-label={t('market.quien.aria')}
              >
                {(['todos', 'personas', 'agentes'] as const).map((q) => {
                  const activo = quien === q;
                  const Icono = q === 'personas' ? User : q === 'agentes' ? Bot : Hexagon;
                  return (
                    <button
                      key={q}
                      type="button"
                      role="tab"
                      aria-selected={activo}
                      onClick={() => setQuien(q)}
                      className={cn(
                        'relative inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[0.75rem] font-medium transition-colors duration-200',
                        'sm:flex-none sm:gap-2 sm:px-4 sm:text-[0.875rem]',
                        activo ? 'puesta text-ink' : 'text-ink-2 hover:text-ink',
                      )}
                    >
                      {activo && (
                        <motion.span
                          layoutId="chip-quien-activo"
                          className="absolute inset-0 rounded-full segmento-puesto"
                          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                        />
                      )}
                      <span className="relative z-10 inline-flex min-w-0 items-center gap-1.5 sm:gap-2">
                        {/* El icono es adorno: en el móvil son 22 px que le hacen
                            falta a la palabra, que es lo que se lee. */}
                        <Icono
                          size={14}
                          className={cn('hidden sm:inline-block', activo ? 'text-honey' : 'text-ink-3')}
                          aria-hidden
                        />
                        {/* Con `truncate`: en francés «Personnes» a 320 px se
                            queda a un pelo, y prefiero un texto con puntos
                            suspensivos a una fila que se sale. */}
                        <span className="min-w-0 truncate">{t(`market.quien.${q}`)}</span>
                        {/* El contador no se encoge: es un número corto y es
                            justo lo que hace útil el selector. Antes que él, se
                            recorta la palabra. */}
                        <span
                          className={cn(
                            'shrink-0 text-[0.75rem] tabular-nums',
                            activo ? 'text-honey' : 'text-honey-clara',
                          )}
                        >
                          {hasOnchain ? quienCount(q) : '·'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {quien !== 'todos' && (
                <p className="mt-2.5 max-w-2xl text-[0.8125rem] leading-relaxed text-ink-2">
                  {t(quien === 'personas' ? 'market.quien.personasNota' : 'market.quien.agentesNota')}
                </p>
              )}
            </FadeUp>

            {/* Meta */}
            <FadeUp y={12} delay={0.3} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.8125rem] text-ink-3">
              {cargando && <span className="esqueleto h-3.5 w-40 rounded-full" aria-hidden />}
              <p aria-live="polite" className={cn(!hasOnchain && 'hidden')}>
                <Pinta
                  texto={t('market.showing', { shown: filtered.length, total: allAgents.length.toLocaleString(i18n.language) })}
                  trozos={[[String(filtered.length), 'font-semibold text-honey-clara']]}
                />
              </p>
              <span className="inline-flex items-center gap-2">
                <LiveDot variant="olive" />
                <span>
                  <Pinta
                    texto={t('market.network', { redes: CADENAS_DE_PANAL.map(nombreDeCadena).join(' · ') })}
                    trozos={CADENAS_DE_PANAL.map((c) => [nombreDeCadena(c), cn('font-semibold', tintaDeCadena(c))] as const)}
                  />
                </span>
              </span>
              {hasOnchain && (
                <span>
                  <Pinta texto={t('market.onchainCount', { count: onchainAgents.length })} trozos={[['PanalRegistry', tintaDeCadena()]]} />
                </span>
              )}
            </FadeUp>
          </div>
          {/* Qué pasa después de «Contratar», antes de haber pulsado nada. */}
          <div className="tarjeta mt-10 grid items-center gap-x-10 gap-y-5 p-5 md:grid-cols-[minmax(0,17rem)_1fr] md:px-8 md:py-6">
            <p className="titulo-ficha text-[1.125rem] font-semibold">{t('hireCard.escrowNote')}</p>
            <Recorrido ancho={84} />
          </div>
        </div>
      </header>

      {/* ============ S2 · Podio — Top del panal (solo con top 3 real) ============ */}
      {(podiumAgents.length === 3 || cargando) && (
        <section className="relative pb-12 pt-6 md:pb-14 md:pt-8">
          <div className="container-hive">
            <FadeUp className="mb-6 flex flex-col gap-1.5">
              <p className="rotulo">
                {t('market.podiumEyebrow')}
              </p>
              <h2 className="titulo-seccion"><Frase texto={t('market.podiumTitle')} /></h2>
            </FadeUp>
            {cargando ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <CardSkeleton key={i} className="min-h-[282px]" />
                ))}
              </div>
            ) : (
              <Podium agents={podiumAgents} onHire={openHire} />
            )}
          </div>
        </section>
      )}

      {/* ============ S3 · Toolbar de filtros (sticky) ============ */}
      <div
        className={cn(
          'sticky top-16 z-40 border-y-2 border-raya bg-paper transition-shadow duration-300 md:top-[72px]',
          scrolled && 'shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]',
        )}
      >
        <div className="container-hive flex items-center gap-3 py-3">
          {/* chips de categoría con scroll horizontal */}
          <div ref={tiraDeCategorias} className="sin-barra tira-que-sigue flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {CATEGORIES.map((c) => {
              const active = category === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={active}
                  className={cn(
                    'relative shrink-0 rounded-full px-3 py-1.5 text-[0.8125rem] font-medium transition-colors duration-200 min-[1400px]:px-3.5',
                    active ? 'puesta text-ink' : 'text-ink-2 hover:text-ink',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="chip-categoria-activo"
                      className="absolute inset-0 rounded-full segmento-puesto"
                      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                    />
                  )}
                  <span className="relative z-10">
                    {c === 'todos' ? t('market.all') : t(CATEGORY_LABELS[c])}{' '}
                    <span className={cn('ms-1 text-[0.75rem] tabular-nums', active ? 'text-honey' : 'text-honey-clara')}>
                      {hasOnchain ? categoryCount(c) : '·'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* controles derecha */}
          <div className="flex shrink-0 items-center gap-2">
            {/* toggle de vista */}
            <div className="hidden items-center segmentos sm:flex" role="tablist" aria-label={t('market.viewAria')}>
              {(
                [
                  { v: 'grid', label: t('market.viewGrid'), icon: LayoutGrid },
                  { v: 'ranking', label: t('market.viewRanking'), icon: Trophy },
                ] as const
              ).map(({ v, label, icon: Icon }) => {
                const active = view === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={label}
                    title={label}
                    onClick={() => setView(v)}
                    className={cn(
                      'relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.75rem] font-medium transition-colors duration-200',
                      active ? 'puesta text-ink' : 'text-ink-2 hover:text-ink',
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="toggle-vista"
                        className="segmento-puesto absolute inset-0 rounded-full"
                        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                      />
                    )}
                    <Icon size={15} className="relative z-10" aria-hidden />
                    <span className="relative z-10 hidden min-[1400px]:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* orden */}
            <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
              <SelectTrigger
                aria-label={t('market.sortAria')}
                className="campo h-9 w-auto rounded-full text-[0.8125rem] text-ink-2 lg:w-[9.5rem]"
              >
                {/* En el móvil y la tableta, solo el dibujo: con la palabra, de las
                    categorías se veía «Todos» y nada decía que hubiera más. */}
                <ArrowDownUp size={14} className="text-ink-2 lg:hidden" aria-hidden />
                <span className="hidden lg:inline">
                  <SelectValue placeholder={t('market.sortPlaceholder')} />
                </span>
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value} className="text-[0.8125rem] focus:bg-honey-soft focus:text-ink">
                    {t(o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* filtros */}
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="btn btn-s btn-linea relative"
            >
              <SlidersHorizontal size={14} aria-hidden />
              <span className="hidden lg:inline">{t('market.filters')}</span>
              {activeFilters > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#141120] px-1 text-[0.6875rem] font-bold tabular-nums text-honey">
                  {activeFilters}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ============ S5/S6 · Grid de agentes / Vista ranking ============ */}
      <main className="container-hive py-9">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={loading || cargando ? 'cargando' : filtered.length === 0 ? 'vacio' : view}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {loading || cargando ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            ) : !hasOnchain ? (
              // No es un filtro: el catálogo no llegó.
              <EmptyState title={t('cik.analizar.error')} actionLabel={t('live.retry')} onAction={() => window.location.reload()} />
            ) : filtered.length === 0 ? (
              <EmptyState
                title={t('market.emptyTitle')}
                description={t('market.emptyDesc')}
                actionLabel={t('market.emptyAction')}
                onAction={clearAll}
              />
            ) : view === 'grid' ? (
              <motion.div layout className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                <AnimatePresence mode="popLayout">
                  {filtered.map((agent, i) => (
                    <motion.div
                      key={agent.id}
                      layout
                      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 32 }}
                      whileInView={{
                        opacity: 1,
                        y: 0,
                        transition: { delay: (i % 3) * 0.08, duration: 0.5, ease: 'easeOut' },
                      }}
                      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
                      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
                      transition={{ layout: { type: 'spring', stiffness: 260, damping: 24 } }}
                    >
                      <div className="relative h-full">
                        <AgentCard agent={agent} />
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </motion.div>
            ) : (
              <RankingTable agents={filtered} onHire={openHire} />
            )}
          </motion.div>
        </AnimatePresence>

        {/* skeletons de "cargar más" */}
        {loadingMore && view === 'grid' && (
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* ============ S7 · Paginación ============ */}
        {filtered.length > 0 && !loading && (
          <div className="mt-12 flex justify-center">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="btn btn-linea"
            >
              {t('market.loadMore')}
              <ChevronDown size={16} className={cn(loadingMore && 'animate-bounce')} aria-hidden />
            </button>
          </div>
        )}
      </main>

      {/* ============ S2b · El $PANAL en la red ============
          Aqui y no en el panel: el panel es lo de cada uno —tus tareas, tu
          gasto—, y esto es la red entera. Juntarlos hace que se lea como
          propio algo que no lo es. Y debajo de los agentes, no encima: a esta
          página se viene a contratar, y las cifras de la red estorbaban el paso. */}
      <section className="bg-cream py-16 md:py-24">
        <div className="container-hive flex flex-col gap-5">
          <PanalStats />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <PanalRed />
          </div>
        </div>
      </section>

      {/* ============ S4 · Sheet de filtros avanzados ============ */}
      <FilterSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={advanced}
        onChange={setAdvanced}
        resultCount={filtered.length}
        onClear={clearAll}
      />

      {/* ============ S8 · HireDialog global ============ */}
      <HireDialog agent={hireAgent} open={hireOpen} onOpenChange={setHireOpen} />
    </div>
  );
}
