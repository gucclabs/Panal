import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, X } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import Pieza from '@/components/piezas/Pieza';
import { CATEGORY_LABELS, enElMercado, formatInt, formatMon } from '@/data/agents';
import type { LiveEvent } from '@/data/events';
import { enUnidades, publicClient, type SimboloMoneda } from '@/contracts/config';
import { simboloDe, usePanalAgents } from '@/hooks/usePanalAgents';
import { useIndexAgents, type AgentStats } from '@/lib/indexer';
import { EVENT_META } from './meta';
import type { StreamEntry } from './useLiveStream';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { Dinero } from '@/components/piezas/Pinta';

/* ------------------------------------------------------------------ */
/* Modelo                                                              */
/* ------------------------------------------------------------------ */

interface NodeSpec {
  key: string;
  name: string;
  /** Su dirección en minúsculas: por ella se sabe de quién es cada evento. */
  direccion?: string;
  category: string;
  volume24h: number;
  /**
   * Símbolo del volumen: cada agente cobra en su moneda, no todos en MON.
   * Opcional porque el nodo central del escrow no es un agente: agrega las dos
   * monedas y solo usa el volumen para su tamaño, nunca lo muestra.
   */
  volumeSymbol?: SimboloMoneda | 'ETH';
  tasks24h: number;
  agentId?: string;
  /** El logo de su ficha, para la ficha flotante. Sin él, el hexágono generado. */
  logo?: string;
  verified?: boolean;
  top3?: boolean;
  /** De 0 a 1: su volumen frente al del que más ha movido. Decide el tamaño. */
  peso: number;
}

interface SwarmNode extends NodeSpec {
  isEscrow?: boolean;
  r: number;
  /** Su sitio en el panal: se mece alrededor y siempre vuelve. */
  casaX: number;
  casaY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornDelay: number;
  glowUntil: number;
  highlight: boolean;
}

interface Arc {
  a: SwarmNode;
  b: SwarmNode;
  start: number;
  dur: number;
  color: string;
}

interface Pulse {
  node: SwarmNode;
  start: number;
  color: string;
}

const MAX_ARCS = 6; // cola de arcos simultáneos (en-vivo.md S2c)

/**
 * Nodos = agentes REALES on-chain (usePanalAgents), con volumen y tareas
 * del indexador cuando están disponibles (0 si aún no tienen actividad).
 * Sin agentes registrados: solo el nodo central PanalEscrow + arcos de
 * eventos reales.
 */
function buildSpecs(
  agents: ReturnType<typeof usePanalAgents>['agents'],
  byAddress: Map<string, AgentStats>,
): NodeSpec[] {
  const specs: NodeSpec[] = agents.map((a) => {
    const st = byAddress.get(a.workerAddress.toLowerCase()) ?? null;
    return {
      key: a.id,
      name: a.name,
      direccion: a.workerAddress.toLowerCase(),
      category: CATEGORY_LABELS[a.category],
      // El volumen se lee en la moneda del agente: coger siempre el de MON
      // dejaba a los que cobran en $PANAL con volumen cero, y el tamaño del
      // nodo en el enjambre sale de aquí.
      volume24h: st ? enUnidades(BigInt(st.volume[simboloDe(a)] ?? '0'), a.currency) : 0,
      volumeSymbol: simboloDe(a),
      tasks24h: st?.tasks ?? 0,
      agentId: a.id,
      logo: a.marca.logo || undefined,
      verified: a.verified,
      peso: 0,
    };
  });
  const maxV = Math.max(1e-9, ...specs.map((s) => s.volume24h));
  const top3Names = new Set(
    [...specs].sort((x, y) => y.volume24h - x.volume24h).slice(0, 3).map((s) => s.name),
  );
  return (
    specs
      .map((s) => ({ ...s, top3: top3Names.has(s.name), peso: Math.sqrt(s.volume24h / maxV) }))
      // Los que más han movido, más cerca del escrow.
      .sort((x, y) => y.peso - x.peso)
  );
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cuánto mide un agente: el lienzo de la portada, el de un teléfono y el de pantalla completa no son iguales. */
function radioBase(cuantos: number, w: number, h: number): number {
  return Math.max(13, Math.min(29, Math.sqrt((w * h) / (cuantos + 6)) * 0.17));
}

/**
 * El escrow en el centro y los agentes en espiral de ángulo áureo hasta los
 * bordes, sea el lienzo ancho o alto. Antes del primer dibujo se separan los
 * que se pisan, así que también sirve quieto (`prefers-reduced-motion`).
 */
function layoutNodes(specs: NodeSpec[], w: number, h: number): SwarmNode[] {
  const rng = mulberry32(77);
  const base = radioBase(specs.length, w, h);
  const cx = w / 2;
  // Abajo van el nombre del último y la leyenda.
  const arriba = base * 1.6 + 8;
  const abajo = base * 1.6 + 48;
  const ry = Math.max(40, (h - arriba - abajo) / 2);
  const rx = Math.max(40, w / 2 - base * 1.6 - 14);
  const cy = arriba + ry;
  const nodes: SwarmNode[] = specs.map((s, i) => {
    const angle = i * 2.399963 + 0.7;
    const lejos = 0.45 + 0.55 * Math.sqrt(i / Math.max(1, specs.length - 1));
    const x = cx + Math.cos(angle) * lejos * rx;
    const y = cy + Math.sin(angle) * lejos * ry;
    return {
      ...s,
      r: base * (0.8 + 0.6 * s.peso),
      casaX: x,
      casaY: y,
      x,
      y,
      vx: 0,
      vy: 0,
      bornDelay: rng() * 750,
      glowUntil: 0,
      highlight: false,
    };
  });
  nodes.push({
    key: 'escrow',
    name: 'PanalEscrow',
    category: 'Escrow',
    volume24h: 0,
    tasks24h: 0,
    peso: 1,
    isEscrow: true,
    r: base * 2,
    casaX: cx,
    casaY: cy,
    x: cx,
    y: cy,
    vx: 0,
    vy: 0,
    bornDelay: 0,
    glowUntil: 0,
    highlight: false,
  });
  for (let k = 0; k < 260; k++) stepPhysics(nodes, w, h, 1, 0);
  return nodes;
}

/* ------------------------------------------------------------------ */
/* Dibujo                                                              */
/* ------------------------------------------------------------------ */

function hexPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k;
    const px = x + r * Math.cos(a);
    const py = y + r * Math.sin(a);
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

interface Pt {
  x: number;
  y: number;
}

function arcControl(a: Pt, b: Pt, side: number): Pt {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const off = Math.min(90, d * 0.25) * side;
  return { x: mx - (dy / d) * off, y: my + (dx / d) * off };
}

function quadPoint(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  };
}

/** Arco curvo con dash animado (900ms) + paquete viajando por la curva. */
function drawArc(ctx: CanvasRenderingContext2D, arc: Arc, p: number) {
  const side = arc.a.key < arc.b.key ? 1 : -1;
  const c = arcControl(arc.a, arc.b, side);
  ctx.save();
  ctx.strokeStyle = arc.color;
  ctx.globalAlpha = (1 - p) * 0.85;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([7, 7]);
  ctx.lineDashOffset = -p * 36;
  ctx.beginPath();
  ctx.moveTo(arc.a.x, arc.a.y);
  ctx.quadraticCurveTo(c.x, c.y, arc.b.x, arc.b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const pt = quadPoint(arc.a, c, arc.b, p);
  ctx.globalAlpha = (1 - p) * 0.95;
  ctx.fillStyle = arc.color;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Arco persistente mientras se pasa el cursor por un evento del stream. */
function drawHoverArc(ctx: CanvasRenderingContext2D, a: SwarmNode, b: SwarmNode, color: string, now: number) {
  const side = a.key < b.key ? 1 : -1;
  const c = arcControl(a, b, side);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.lineDashOffset = -((now / 40) % 20);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

function drawPulse(ctx: CanvasRenderingContext2D, pulse: Pulse, p: number) {
  ctx.save();
  ctx.strokeStyle = pulse.color;
  ctx.globalAlpha = 1 - p;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  hexPath(ctx, pulse.node.x, pulse.node.y, pulse.node.r + 4 + p * 30);
  ctx.stroke();
  ctx.restore();
}

/** Cuándo empezó a salir cada uno (`brotar`): su borde y su hilo salen con él. */
type Nacidos = Map<string, number>;
const NACE_EN = 420;

/** De 0 (aún no ha salido) a 1. */
function salido(nacidos: Nacidos, n: SwarmNode, now: number): number {
  const p = Math.min(1, Math.max(0, (now - (nacidos.get(n.key) ?? 0)) / NACE_EN));
  return 1 - Math.pow(1 - p, 3);
}

/** De cada agente que ya ha cobrado, un hilo hasta el escrow: por ahí pasó su dinero. */
function drawHilos(ctx: CanvasRenderingContext2D, nodes: SwarmNode[], nacidos: Nacidos, now: number) {
  const escrow = nodes[nodes.length - 1];
  ctx.save();
  ctx.strokeStyle = '#433e5e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const n of nodes) {
    if (n.isEscrow || n.tasks24h === 0) continue;
    const p = salido(nacidos, n, now);
    ctx.moveTo(escrow.x, escrow.y);
    ctx.lineTo(escrow.x + (n.x - escrow.x) * p, escrow.y + (n.y - escrow.y) * p);
  }
  ctx.stroke();
  ctx.restore();
}

/** El canto de cada hexágono. El logo va encima, en el HTML. */
function drawCanto(ctx: CanvasRenderingContext2D, n: SwarmNode, nacidos: Nacidos, now: number, hovered: boolean) {
  const r = n.r * salido(nacidos, n, now);
  if (n.isEscrow || r <= 0) return;
  const vivo = n.highlight || hovered || now < n.glowUntil;
  ctx.save();
  ctx.lineJoin = 'round';
  hexPath(ctx, n.x, n.y, r + (vivo ? 6 : 3));
  ctx.fillStyle = vivo || n.top3 ? '#E29A2E' : '#544e73';
  ctx.fill();
  hexPath(ctx, n.x, n.y, r + 0.5);
  ctx.fillStyle = '#100C20';
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Física: cada uno se mece en su sitio, sin pisar a los demás          */
/* ------------------------------------------------------------------ */

function stepPhysics(nodes: SwarmNode[], w: number, h: number, dt: number, now: number) {
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      // Entre dos hace falta sitio para el canto y el nombre.
      const cerca = a.r + b.r + 30 - d;
      if (cerca <= 0) continue;
      const f = cerca * 0.006 * dt;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      a.vx -= fx;
      a.vy -= fy;
      b.vx += fx;
      b.vy += fy;
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const k = n.isEscrow ? 0.05 : 0.0016;
    n.vx += (n.casaX - n.x) * k * dt;
    n.vy += (n.casaY - n.y) * k * dt;
    if (!n.isEscrow) {
      n.vx += Math.sin(now * 0.00023 + i * 2.17) * 0.012 * dt;
      n.vy += Math.cos(now * 0.00019 + i * 1.31) * 0.012 * dt;
    }
    n.vx *= 0.92;
    n.vy *= 0.92;
    n.x += n.vx * dt;
    n.y += n.vy * dt;
    const m = n.r + 14;
    if (n.x < m) {
      n.x = m;
      n.vx = Math.abs(n.vx) * 0.5;
    } else if (n.x > w - m) {
      n.x = w - m;
      n.vx = -Math.abs(n.vx) * 0.5;
    }
    if (n.y < m) {
      n.y = m;
      n.vy = Math.abs(n.vy) * 0.5;
    } else if (n.y > h - m - 40) {
      n.y = h - m - 40;
      n.vy = -Math.abs(n.vy) * 0.5;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Contador de bloque REAL (watchBlockNumber del publicClient)         */
/* ------------------------------------------------------------------ */

function BlockTicker() {
  const { t } = useTranslation();
  const [block, setBlock] = useState<number | null>(null);
  const [reduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    // Suscripción real a los bloques de la chain activa (cleanup: unwatch).
    const unwatch = publicClient.watchBlockNumber({
      onBlockNumber: (n) => setBlock(Number(n)),
    });
    return () => unwatch();
  }, []);
  if (block === null) return null;
  return (
    <span className="relative inline-flex overflow-hidden rounded px-1 tabular-nums text-[11px] text-monad-mist">
      {!reduced && (
        <motion.span
          key={block}
          className="absolute inset-0 bg-honey-soft"
          initial={{ opacity: 0.8 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
          aria-hidden
        />
      )}
      <span className="relative">{t('swarm.block', { n: formatInt(block) })}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Componente principal                                                */
/* ------------------------------------------------------------------ */

export interface SwarmCanvasProps {
  /** último evento del feed — dispara arco + pulso + brillo */
  latest: StreamEntry | null;
  /** evento bajo el cursor en el stream — halo honey + arco persistente */
  hoverEvent: LiveEvent | null;
  className?: string;
}

export default function SwarmCanvas({ latest, hoverEvent, className }: SwarmCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [hoverTip, setHoverTip] = useState<{ x: number; y: number; node: SwarmNode } | null>(null);
  const [selected, setSelected] = useState<SwarmNode | null>(null);
  const [reduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  // Nodos reales: agentes on-chain + stats del indexador.
  const { agents } = usePanalAgents();
  const { byAddress } = useIndexAgents();

  const specs = useMemo(() => buildSpecs(agents.filter(enElMercado), byAddress), [agents, byAddress]);

  const nodos = useMemo(() => (size ? layoutNodes(specs, size.w, size.h) : []), [specs, size]);

  const nodesRef = useRef<SwarmNode[]>([]);
  const porDireccionRef = useRef<Map<string, SwarmNode>>(new Map());
  const fichasRef = useRef<Map<string, HTMLElement>>(new Map());
  const nacidosRef = useRef<Nacidos>(new Map());
  const arcsRef = useRef<Arc[]>([]);
  const pulsesRef = useRef<Pulse[]>([]);
  const hoverArcRef = useRef<{ a: SwarmNode; b: SwarmNode | null; color: string } | null>(null);
  const hoverNodeRef = useRef<SwarmNode | null>(null);
  const visibleRef = useRef(true);
  const drawOnceRef = useRef<() => void>(() => {});

  /* Tamaño del lienzo vía ResizeObserver */
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      if (r.width > 0 && r.height > 0) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  /* Bucle principal: física + dibujo. Pausa fuera de viewport (IntersectionObserver).
     Antes de pintar, para que al cambiar de tamaño el lienzo no vaya un
     fotograma por detrás de los logos. */
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !size) return;
    const { w, h } = size;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    nodesRef.current = nodos;
    porDireccionRef.current = new Map(nodos.flatMap((n) => (n.direccion ? [[n.direccion, n] as const] : [])));
    const nacidos = nacidosRef.current;
    const ya = performance.now();
    for (const n of nodos) if (!nacidos.has(n.key)) nacidos.set(n.key, reduced ? ya - NACE_EN : ya + n.bornDelay);

    const draw = (now: number) => {
      const nodes = nodesRef.current;
      if (nodes.length === 0) return;
      ctx.clearRect(0, 0, w, h);
      drawHilos(ctx, nodes, nacidos, now);

      const arcs = arcsRef.current;
      for (let i = arcs.length - 1; i >= 0; i--) {
        const p = (now - arcs[i].start) / arcs[i].dur;
        if (p >= 1) {
          arcs.splice(i, 1);
          continue;
        }
        drawArc(ctx, arcs[i], p);
      }

      const ha = hoverArcRef.current;
      if (ha && ha.b && ha.a !== ha.b) drawHoverArc(ctx, ha.a, ha.b, ha.color, now);

      const pulses = pulsesRef.current;
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = (now - pulses[i].start) / 600;
        if (p >= 1) {
          pulses.splice(i, 1);
          continue;
        }
        drawPulse(ctx, pulses[i], p);
      }

      for (const n of nodes) {
        drawCanto(ctx, n, nacidos, now, hoverNodeRef.current === n);
        const ficha = fichasRef.current.get(n.key);
        if (ficha) ficha.style.transform = `translate3d(${n.x.toFixed(1)}px, ${n.y.toFixed(1)}px, 0)`;
      }
    };
    drawOnceRef.current = () => draw(performance.now());
    draw(ya);

    // prefers-reduced-motion: canvas estático (arcos solo en hover, vía efectos)
    if (reduced) return;

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(2.5, (now - last) / 16.67);
      last = now;
      if (visibleRef.current && !document.hidden) {
        stepPhysics(nodesRef.current, w, h, dt, now);
        draw(now);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const io = new IntersectionObserver(
      (entries) => {
        visibleRef.current = entries[0].isIntersecting;
      },
      { threshold: 0.05 },
    );
    io.observe(wrap);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [size, reduced, nodos]);

  /* Nuevo evento del feed → arco (máx. 6, cola) + pulso en origen + brillo en destino */
  useEffect(() => {
    if (!latest || reduced) return;
    const de = (dir?: string) => (dir && porDireccionRef.current.get(dir.toLowerCase())) || null;
    const a = de(latest.ev.fromAddress);
    const b = de(latest.ev.toAddress);
    const now = performance.now();
    const color = EVENT_META[latest.ev.type].hex;
    if (a && b && a !== b) {
      const arcs = arcsRef.current;
      if (arcs.length >= MAX_ARCS) arcs.shift();
      arcs.push({ a, b, start: now, dur: 900, color });
    }
    if (a) {
      const pulses = pulsesRef.current;
      if (pulses.length > 8) pulses.shift();
      pulses.push({ node: a, start: now, color });
    }
    const target = b ?? a;
    if (target) target.glowUntil = now + 1200;
  }, [latest, reduced]);

  /* Hover en el stream → halo honey en los nodos implicados + arco entre ellos */
  useEffect(() => {
    nodesRef.current.forEach((n) => (n.highlight = false));
    if (!hoverEvent) {
      hoverArcRef.current = null;
      if (reduced) drawOnceRef.current();
      return;
    }
    const de = (dir?: string) => (dir && porDireccionRef.current.get(dir.toLowerCase())) || null;
    const a = de(hoverEvent.fromAddress);
    const b = de(hoverEvent.toAddress);
    if (a) a.highlight = true;
    if (b) b.highlight = true;
    hoverArcRef.current = a ? { a, b, color: EVENT_META[hoverEvent.type].hex } : null;
    if (reduced) drawOnceRef.current();
  }, [hoverEvent, reduced]);

  const entra = (n: SwarmNode) => {
    hoverNodeRef.current = n;
    setHoverTip({ x: n.x + n.r, y: n.y, node: n });
    if (reduced) drawOnceRef.current();
  };
  const sale = () => {
    hoverNodeRef.current = null;
    setHoverTip(null);
    if (reduced) drawOnceRef.current();
  };
  const conNombres = (size?.w ?? 0) >= 520;

  const { t } = useTranslation();
  const catLabel = (cat: string) => (cat.includes('.') ? t(cat) : cat);
  const cta = selected?.isEscrow
    ? { to: '/protocolo', label: t('swarm.viewProtocol') }
    : selected?.agentId
      ? { to: `/agente/${selected.agentId}`, label: t('swarm.viewAgent') }
      : { to: '/mercado', label: t('home.hero.ctaMarket') };

  return (
    <motion.div
      ref={wrapRef}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 1 }}
      className={cn('relative h-full w-full overflow-hidden', className)}
    >
      {/* Fondo: las celdas del panal, macizas y apagadas. */}
      <div aria-hidden className="celdas-de-fondo absolute inset-0" />

      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        onClick={() => setSelected(null)}
        role="img"
        aria-label={t('swarm.canvasAria')}
      />

      {/* Los agentes, con su logo de verdad. Fuera del tabulador: son un mapa,
          y la lista con todos está en el mercado. */}
      {nodos.map((n) => (
        <div
          key={n.key}
          ref={(el) => {
            if (el) fichasRef.current.set(n.key, el);
            else fichasRef.current.delete(n.key);
          }}
          className="absolute left-0 top-0 will-change-transform"
          style={{ width: n.r * 2, marginLeft: -n.r, marginTop: -n.r, transform: `translate3d(${n.x}px, ${n.y}px, 0)` }}
          aria-hidden
        >
          <button
            type="button"
            tabIndex={-1}
            onMouseEnter={() => entra(n)}
            onMouseLeave={sale}
            onClick={() => {
              setHoverTip(null);
              setSelected(n);
            }}
            className="brotar relative block"
            style={{ animationDelay: `${Math.round(n.bornDelay)}ms` }}
          >
            {n.isEscrow ? (
              // La celda de miel que guarda el dinero: es la misma en toda la web.
              <Pieza nombre="garantia" ancho={Math.round(n.r * 2.7)} className="-m-[17.5%] w-[135%] max-w-none" />
            ) : (
              <HexAvatar seed={n.name} size={n.r * 2} logo={n.logo} />
            )}
            {conNombres && !n.isEscrow && (
              <span className="absolute left-1/2 top-full mt-1.5 max-w-[7.5rem] -translate-x-1/2 truncate rounded-full bg-hondo px-2.5 py-1 text-[0.75rem] font-semibold leading-none text-ink">
                {n.name}
              </span>
            )}
          </button>
        </div>
      ))}

      {/* Tooltip de nodo */}
      {hoverTip && !selected && (
        <div
          className="pointer-events-none absolute z-10 w-[180px] rounded-xl bg-grafito px-3.5 py-2.5"
          style={{
            left: Math.min(hoverTip.x + 14, (size?.w ?? 400) - 190),
            top: Math.max(hoverTip.y - 12, 8),
          }}
        >
          <p className="truncate text-[0.8125rem] font-semibold text-coal-text">{hoverTip.node.name}</p>
          <p className="text-[11px] text-coal-mute">{catLabel(hoverTip.node.category)}</p>
          {!hoverTip.node.isEscrow && (
            <p className="mt-1 text-[11px] tabular-nums text-honey">
              <Dinero cantidad={formatMon(hoverTip.node.volume24h, 2)} simbolo={hoverTip.node.volumeSymbol ?? 'MON'} />
              {' · '}
              {formatInt(hoverTip.node.tasks24h)} <span className="text-coal-mute">{t('swarm.tasks')}</span>
            </p>
          )}
        </div>
      )}

      {/* Drawer de mini-perfil al hacer click en un nodo */}
      <AnimatePresence>
        {selected && (
          <motion.aside
            key={selected.key}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ duration: 0.22 }}
            className="absolute bottom-11 end-3 z-10 w-64 rounded-[20px] bg-grafito p-5"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full text-coal-mute transition-colors hover:text-coal-text"
              aria-label={t('swarm.closeAria')}
            >
              <X size={14} />
            </button>
            <div className="flex items-center gap-3">
              <HexAvatar seed={selected.name} size={40} logo={selected.logo} alt={selected.name} />
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate font-semibold text-coal-text">
                  {selected.name}
                  {selected.verified && <BadgeCheck size={13} className="shrink-0 text-olive" aria-label={t('common.verified')} />}
                </p>
                <p className="text-[11px] text-coal-mute">{catLabel(selected.category)}</p>
              </div>
            </div>
            {selected.isEscrow ? (
              <p className="mt-3 text-[0.8125rem] leading-snug text-coal-mute">
                {t('swarm.escrowNote')}
              </p>
            ) : (
              <dl className="mt-3 space-y-1.5 tabular-nums text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-coal-mute">{t('swarm.volume24h')}</dt>
                  <dd className="text-honey"><Dinero cantidad={formatMon(selected.volume24h, 2)} simbolo={selected.volumeSymbol ?? 'MON'} /></dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-coal-mute">{t('swarm.tasks24h')}</dt>
                  <dd className="text-coal-text">{formatInt(selected.tasks24h)}</dd>
                </div>
              </dl>
            )}
            <Link
              to={cta.to}
              className="btn btn-s btn-miel mt-4 w-full"
            >
              {cta.label}
            </Link>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Leyenda + contador de bloque */}
      <div className="pointer-events-none absolute inset-x-4 bottom-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-coal-mute">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: EVENT_META.contratacion.hex }} />
          {t('home.live.legendHiring')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: EVENT_META.pago.hex }} />
          {t('live.events.pago').toLowerCase()}
        </span>
        <span className="hidden sm:inline">{t('home.live.legendSize')}</span>
        <span className="pointer-events-auto ms-auto">
          <BlockTicker />
        </span>
      </div>
    </motion.div>
  );
}
