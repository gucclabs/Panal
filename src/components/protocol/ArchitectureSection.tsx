import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { ArrowUpRight } from 'lucide-react';
import Reveal, { WordReveal } from '@/components/home/Reveal';
import SectionHeader from '@/components/SectionHeader';
import { CONTRACTS, NETWORK, type ContractInfo } from '@/data/protocol';
import { useTranslation } from 'react-i18next';
import ContractChip from '@/components/protocol/ContractChip';
import Frase from '@/components/piezas/Frase';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Geometría del diagrama (viewBox 1040×620) ---------- */

/** Hexágono con vértices izquierda/derecha (como el isotipo). */
function hexPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

/** El dibujo de cada contrato: el mismo que lleva lo que hace en el resto de la web. */
const DIBUJO: Record<ContractInfo['id'], NombreDePieza> = {
  registry: 'mercado',
  escrow: 'garantia',
  reputation: 'reputacion',
  multisig: 'disputa',
  names: 'agente',
  tablon: 'tablon',
  bans: 'cancelado',
  prices: 'moneda',
  currencies: 'wallet',
};

const HEX_R = 100;
/** La dirección corta de cada contrato, de la misma lista que los chips: así no se desfasan. */
const corta = (id: string) => CONTRACTS.find((c) => c.id === id)?.addressShort ?? '';
const NODES = {
  registry: { cx: 520, cy: 148, name: 'PanalRegistry', addr: corta('registry'), pieza: 'mercado', color: '#F4EFE6' },
  escrow: { cx: 288, cy: 438, name: 'PanalEscrow', addr: corta('escrow'), pieza: 'garantia', color: '#E29A2E' },
  reputation: { cx: 752, cy: 438, name: 'PanalReputation', addr: corta('reputation'), pieza: 'reputacion', color: '#E29A2E' },
} as const;

/** Trazos entre contratos + etiqueta + orientación de la punta de flecha. */
const EDGES = [
  {
    id: 'registry-escrow',
    d: 'M 470.0 234.6 C 428 302 392 300 338.0 351.4',
    label: 'protocolPage.arch.edge1',
    labelX: 400,
    labelY: 262,
    ancla: 'end',
    arrowX: 347,
    arrowY: 341.8,
    arrowAngle: 133,
  },
  {
    id: 'escrow-reputation',
    d: 'M 388.0 438.0 C 462 486 578 486 652.0 438.0',
    label: 'protocolPage.arch.edge2',
    labelX: 520,
    labelY: 572,
    ancla: 'middle',
    arrowX: 640,
    arrowY: 445.8,
    arrowAngle: -33,
  },
] as const;

/**
 * S2 · Arquitectura: tres hexágonos macizos unidos por flechas. Ligado al
 * scroll (sin pin): los hexágonos pasan de .8 a 1 y las flechas se dibujan con
 * stroke-dashoffset; cada rótulo aparece al completarse la suya. Debajo, una
 * tarjeta por contrato con su dibujo y su dirección.
 */
export default function ArchitectureSection() {
  const { t, i18n } = useTranslation();
  const diagramRef = useRef<HTMLDivElement>(null);
  // Sin animación, los rótulos y las flechas salen puestos: los enciende la
  // animación, y con «reducir movimiento» no llegaban a verse nunca.
  const quieto = REDUCED();

  useGSAP(
    () => {
      const el = diagramRef.current;
      if (!el || REDUCED()) return;

      const paths = Array.from(el.querySelectorAll<SVGPathElement>('.arch-edge'));
      // Prepara el "dibujo" de cada trazo
      paths.forEach((p) => {
        const len = p.getTotalLength();
        p.style.strokeDasharray = `${len}`;
        p.style.strokeDashoffset = `${len}`;
      });

      const tl = gsap.timeline({
        defaults: { ease: 'power2.out' },
        scrollTrigger: { trigger: el, start: 'top 70%', end: 'bottom 60%', scrub: 0.5 },
      });

      tl.fromTo(
        el.querySelectorAll('.arch-hex'),
        { scale: 0.8, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.8, stagger: 0.15 },
      );

      paths.forEach((p, i) => {
        const label = el.querySelector(`[data-edge-label="${p.dataset.edge}"]`);
        const arrow = el.querySelector(`[data-edge-arrow="${p.dataset.edge}"]`);
        tl.to(p, { strokeDashoffset: 0, duration: 0.7 }, i === 0 ? '>-0.1' : '>+0.2');
        tl.to([label, arrow], { opacity: 1, duration: 0.25 }, '<+0.55');
      });
    },
    { scope: diagramRef },
  );

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <div className="grid items-center gap-x-10 gap-y-8 lg:grid-cols-12">
          <SectionHeader
            className="lg:col-span-5"
            eyebrow={t('protocolPage.arch.eyebrow')}
            title={
              <WordReveal>
                <Frase partes={[t('protocolPage.arch.title'), t('protocolPage.arch.titleEm')]} />
              </WordReveal>
            }
            sub={t('protocolPage.arch.sub')}
          />

          {/* Los tres contratos y lo que se dicen. El diagrama se lee igual en
              todos los idiomas: sus nombres no se traducen. */}
          <div ref={diagramRef} className="min-w-0 lg:col-span-7">
            <svg
              viewBox="170 30 700 560"
              role="img"
              aria-label={t('protocolPage.arch.diagramAria')}
              className="mx-auto h-auto w-full max-w-[44rem]"
              style={{ direction: 'ltr' }}
            >
              {EDGES.map((edge) => (
                <g key={edge.id}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke="#E29A2E"
                    strokeWidth={6}
                    strokeLinecap="butt"
                    className="arch-edge"
                    data-edge={edge.id}
                  />
                  <polygon
                    points="10,0 -14,-13 -14,13"
                    transform={`translate(${edge.arrowX} ${edge.arrowY}) rotate(${edge.arrowAngle})`}
                    fill="#E29A2E"
                    opacity={quieto ? 1 : 0}
                    data-edge-arrow={edge.id}
                  />
                  <text
                    x={edge.labelX}
                    y={edge.labelY}
                    textAnchor={edge.ancla}
                    opacity={quieto ? 1 : 0}
                    data-edge-label={edge.id}
                    fill="#CFC7BA"
                    fontSize={21}
                    fontWeight={600}
                    className="font-sans"
                  >
                    {t(edge.label)}
                  </text>
                </g>
              ))}

              {Object.values(NODES).map((node) => (
                <g
                  key={node.name}
                  className="arch-hex"
                  style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                >
                  <polygon
                    points={hexPoints(node.cx, node.cy, HEX_R)}
                    fill="#120F1E"
                    stroke="#120F1E"
                    strokeWidth={18}
                    strokeLinejoin="round"
                  />
                  <polygon points={hexPoints(node.cx, node.cy, HEX_R + 6)} fill="none" stroke={node.color} strokeWidth={5} strokeLinejoin="round" />
                  <image href={`/piezas/${node.pieza}-440.webp`} x={node.cx - 41} y={node.cy - 79} width={82} height={82} />
                  <text
                    x={node.cx}
                    y={node.cy + 30}
                    textAnchor="middle"
                    fill="#F6F2EB"
                    fontSize={21}
                    fontWeight={700}
                    letterSpacing={-0.6}
                    className="font-display"
                  >
                    {node.name}
                  </text>
                  <text x={node.cx} y={node.cy + 55} textAnchor="middle" fill="#CFC7BA" fontSize={16} className="font-mono">
                    {node.addr}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

        {/* Cada contrato: qué hace, dónde está y su dibujo. */}
        <Reveal stagger className="mt-14 grid gap-3 sm:grid-cols-2 md:mt-20 lg:grid-cols-3">
          {CONTRACTS.map((c) => (
            // En el teléfono el dibujo va al lado del nombre: son nueve tarjetas.
            <div key={c.id} className="tarjeta flex min-w-0 flex-col p-5 md:p-6">
              <div className="flex items-center gap-3 max-sm:flex-row-reverse sm:flex-col sm:items-start sm:gap-4">
                <Pieza nombre={DIBUJO[c.id]} ancho={92} anchoMovil={76} className="w-[4.75rem] shrink-0 sm:w-20 md:w-[5.75rem]" />
                <p className="titulo-ficha min-w-0 flex-1 text-[1.125rem] max-[379px]:text-[1.0625rem]">{c.name}</p>
              </div>
              <p className="texto-ficha mt-1.5 text-ink-2">{t(c.tagline)}</p>
              <ContractChip contract={c} className="mt-auto pt-4" sinNombre />
            </div>
          ))}
        </Reveal>

        <Reveal className="mt-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
          {/* La red de debajo */}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] leading-relaxed text-ink-2">
            <span className="font-semibold text-monad-mist">Monad · EVM · {new Intl.NumberFormat(i18n.language).format(NETWORK.tps)} TPS</span>
            <span>{t('protocolPage.arch.monadBand', { finality: NETWORK.finality.replace('ms', '\u00a0ms') })}</span>
          </p>
          <a
            href="https://monadvision.com/"
            target="_blank"
            rel="noreferrer"
            className="btn btn-miel"
          >
            {t('protocolPage.arch.readSource')}
            <ArrowUpRight size={17} aria-hidden />
          </a>
        </Reveal>
      </div>
    </section>
  );
}
