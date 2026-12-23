import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { Hexagon } from 'lucide-react';
import Reveal from '@/components/home/Reveal';
import CodeSnippet from '@/components/protocol/CodeSnippet';
import Camino, { type EstadoDePaso } from '@/components/piezas/Camino';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import TxHash from '@/components/TxHash';
import type { ContractInfo } from '@/data/protocol';
import { CONTRACTS } from '@/data/protocol';
import { enSuDireccion } from '@/lib/enSuDireccion';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Copy de cada deep-dive (protocolo.md S4a/b/c) ---------- */

interface DeepDiveCopy {
  h3: string;
  text: string;
  pieza: NombreDePieza;
  fondo: string;
  bullets: string[];
  snippet: string;
  /** Clave i18n del comentario que acaba la línea, si lo lleva. */
  comentario?: string;
}

/**
 * Solo los contratos que tienen bloque grande en esta pagina.
 *
 * `Partial` a proposito: el multisig y los nombres salen en las fichas y en el
 * pie —que es donde importa que se puedan ir a comprobar— pero no tienen aqui
 * su propio bloque ilustrado. Exigir una entrada para cada contrato obligaria a
 * escribir texto de relleno para que compilara.
 */
const DEEP_DIVE_COPY: Partial<Record<ContractInfo['id'], DeepDiveCopy>> = {
  registry: {
    pieza: 'mercado',
    fondo: 'bloque-negro',
    h3: 'deepdive.registry.h3',
    text: 'deepdive.registry.text',
    bullets: ['deepdive.registry.b1', 'deepdive.registry.b2', 'deepdive.registry.b3'],
    snippet: 'function registerAgent(string calldata metadataURI, uint256 pricePerTask, address currency) external;',
  },
  escrow: {
    pieza: 'garantia',
    fondo: 'sobre-miel',
    h3: 'deepdive.escrow.h3',
    text: 'deepdive.escrow.text',
    bullets: [],
    snippet: 'function approveAndRelease(uint256 taskId, uint8 rating) external;',
    comentario: 'deepdive.escrow.comentario',
  },
  reputation: {
    pieza: 'reputacion',
    fondo: 'bg-sand',
    h3: 'deepdive.reputation.h3',
    text: 'deepdive.reputation.text',
    bullets: ['deepdive.reputation.b1', 'deepdive.reputation.b2', 'deepdive.reputation.b3'],
    snippet: 'function recordCompletion(address agent, uint8 rating, uint256 earned) external onlyEscrow;',
  },
};

/* ---------- Números en el idioma de la página (2.5 en inglés, 2,5 en español) ---------- */

function formatear(n: number, decimals: number, idioma: string) {
  return new Intl.NumberFormat(idioma, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

/* ---------- Count-up mono para los porcentajes de la comisión ---------- */

function CountUpMono({ value, decimals = 0, durationMs = 1400 }: { value: number; decimals?: number; durationMs?: number }) {
  const { i18n } = useTranslation();
  const ref = useRef<HTMLSpanElement>(null);
  // Sin formato: se formatea al pintar, así que cambiar de idioma no vuelve a arrancar la cuenta.
  const [shown, setShown] = useState(() => (REDUCED() ? value : 0));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (REDUCED()) return; // el estado inicial ya muestra el valor final
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - t0) / durationMs);
          const eased = 1 - Math.pow(1 - t, 3);
          setShown(value * eased);
          if (t < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, durationMs]);

  return <span ref={ref}>{formatear(shown, decimals, i18n.language)}</span>;
}

/* ---------- Desglose visual 97,5 / 2,5 (PanalEscrow) ---------- */

function FeeBreakdown() {
  const { t, i18n } = useTranslation();
  const barRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!barRef.current || REDUCED()) return;
      gsap.fromTo(
        barRef.current,
        { scaleX: 0 },
        {
          scaleX: 1,
          transformOrigin: 'left center',
          duration: 1,
          ease: 'power3.out',
          scrollTrigger: { trigger: barRef.current, start: 'top 85%', once: true },
        },
      );
    },
    { scope: barRef },
  );

  return (
    <div className="mt-8">
      <p className="rotulo">{t('escrow.breakdown')}</p>
      <div
        ref={barRef}
        className="mt-3 flex h-14 w-full origin-left gap-1 overflow-hidden rounded-[14px] will-change-transform"
      >
        <div className="flex h-full items-center bg-honey ps-5" style={{ width: '97.5%' }}>
          <span className="font-display text-[1.375rem] font-bold tracking-[-0.04em] text-[#17130E]">{formatear(97.5, 1, i18n.language)}%</span>
        </div>
        <div className="h-full bg-marfil" style={{ width: '2.5%' }} />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-4 text-[0.9375rem] font-medium">
        <span className="text-honey">
          <CountUpMono value={97.5} decimals={1} />% — {t('escrow.agent')}
        </span>
        <span className="text-coal-mute">
          <CountUpMono value={2.5} decimals={1} />% — {t('escrow.protocol')}
        </span>
      </div>
    </div>
  );
}

/* ---------- Mini-timeline auto-release 72h (PanalEscrow) ---------- */

const ETAPAS: { texto: string; estado: EstadoDePaso }[] = [
  { texto: 'deepdive.stage.created', estado: 'hecho' },
  { texto: 'deepdive.stage.delivered', estado: 'hecho' },
  { texto: '72 h', estado: 'actual' },
  { texto: 'deepdive.stage.released', estado: 'falta' },
];

function AutoReleaseTimeline() {
  const { t } = useTranslation();
  return (
    <div className="mt-9">
      <p className="rotulo">{t('deepdive.autoRelease')}</p>
      <Camino
        className="-mx-3 mt-5"
        etiqueta={t('deepdive.autoRelease')}
        pasos={ETAPAS.map((e) => ({ clave: e.texto, texto: e.texto.includes('.') ? t(e.texto) : e.texto, estado: e.estado }))}
      />
    </div>
  );
}

/* ---------- Bloque alternado imagen/texto ---------- */

function DeepDiveBlock({ contract, reversed }: { contract: ContractInfo; reversed: boolean }) {
  const { t } = useTranslation();
  const copy = DEEP_DIVE_COPY[contract.id];
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!frameRef.current || REDUCED()) return;
      gsap.fromTo(
        frameRef.current,
        { clipPath: 'inset(12% 12% 12% 12% round 28px)' },
        {
          clipPath: 'inset(0% 0% 0% 0% round 28px)',
          duration: 1.1,
          ease: 'power3.out',
          scrollTrigger: { trigger: frameRef.current, start: 'top 78%', once: true },
        },
      );
      if (imgRef.current) {
        gsap.fromTo(
          imgRef.current,
          { yPercent: -6 },
          {
            yPercent: 6,
            ease: 'none',
            scrollTrigger: { trigger: frameRef.current, start: 'top bottom', end: 'bottom top', scrub: true },
          },
        );
      }
    },
    { scope: frameRef },
  );


  // Despues de los hooks, nunca antes: un `return` a media lista de hooks
  // cambia su orden entre renders y tumba el arbol entero. El padre ya filtra
  // los que tienen texto, asi que esto solo es el estrechamiento de tipos.
  if (!copy) return null;

  return (
    <article className="grid items-center gap-10 lg:grid-cols-12 lg:gap-6">
      {/* Su dibujo, en un bloque entero de color */}
      <div className={cn('min-w-0 lg:col-span-6', reversed && 'lg:order-2')}>
        <div
          ref={frameRef}
          className={cn('flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[28px]', copy.fondo)}
        >
          <div ref={imgRef} className="w-[62%] will-change-transform">
            <Pieza nombre={copy.pieza} ancho={400} className="h-auto w-full" />
          </div>
        </div>
      </div>

      {/* Texto */}
      <Reveal stagger className={cn('min-w-0 lg:col-span-6', reversed && 'lg:order-1')}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="rotulo">
            {contract.name}
          </p>
          <TxHash hash={contract.address} className="text-[0.8125rem] text-coal-mute hover:text-honey" />
        </div>
        <h3 className="display-l mt-5 text-coal-text">{t(copy.h3)}</h3>
        <p className="mt-5 max-w-lg text-[1.0625rem] leading-[1.65] text-coal-mute">{t(copy.text)}</p>

        {copy.bullets.length > 0 && (
          <ul className="mt-6 flex flex-col gap-2.5">
            {copy.bullets.map((b) => (
              <li key={b} className="flex items-start gap-3 text-[1rem] font-medium text-ink">
                <Hexagon size={14} className="mt-[5px] shrink-0 fill-honey text-honey" aria-hidden />
                {t(b)}
              </li>
            ))}
          </ul>
        )}

        {contract.id === 'escrow' && (
          <>
            <FeeBreakdown />
            <AutoReleaseTimeline />
          </>
        )}

        <CodeSnippet code={copy.comentario ? `${copy.snippet} // ${enSuDireccion(t(copy.comentario))}` : copy.snippet} className="mt-8 w-full max-w-xl" />
      </Reveal>
    </article>
  );
}

/** S4 · Los tres contratos del dinero, uno a uno: un bloque de color y su explicación. */
export default function DeepDiveSection() {
  return (
    <section className="overflow-hidden bg-paper py-16 text-coal-text md:py-28">
      <div className="container-hive flex flex-col gap-16 md:gap-28">
        {CONTRACTS.filter((c) => DEEP_DIVE_COPY[c.id]).map((contract, i) => (
          <DeepDiveBlock key={contract.id} contract={contract} reversed={i % 2 === 1} />
        ))}
      </div>
    </section>
  );
}
