import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export interface StatBlockProps {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  label: string;
  /** variante oscura (design.md §5) */
  dark?: boolean;
  className?: string;
  durationMs?: number;
  /**
   * Encoge la cifra si es larga (más de 6 caracteres), para que quepa en una
   * columna estrecha: «0,00000975» en la banda de seis de la ficha de un agente.
   */
  shrinkLong?: boolean;
}

/**
 * Número Space Grotesk + label eyebrow, con count-up al entrar en viewport (1.4s ease-out).
 * El número se escribe en el idioma de la página: 2.5 en inglés, 2,5 en español.
 */
export default function StatBlock({
  value,
  decimals = 0,
  suffix,
  prefix,
  label,
  dark = false,
  className,
  durationMs = 1400,
  shrinkLong = false,
}: StatBlockProps) {
  const { i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  // El valor del count-up, sin formato: se formatea al pintar, así que cambiar de idioma
  // a mitad (o al final) no lo vuelve a arrancar.
  const [shown, setShown] = useState(0);
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setActive(true);
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!active || reduced) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(value * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, reduced, value, durationMs]);

  const text = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(reduced ? value : shown);
  // Se mide con el valor final, no con el que va contando, para que la letra
  // no cambie de tamaño a mitad del count-up.
  const largo =
    (prefix ?? '').length +
    new Intl.NumberFormat(i18n.language, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value)
      .length;
  const escala = shrinkLong && largo > 6 ? Math.max(0.5, 5.5 / largo) : 1;

  return (
    <div ref={ref} className={cn('flex flex-col gap-2', className)}>
      {/* Si el sufijo no cabe («1950 $PANAL» en una columna estrecha), baja a
          la línea siguiente en vez de invadir la columna de al lado. El hueco
          es `gap`, no un margen a la izquierda: así vale también de derecha a
          izquierda. */}
      <span className={cn('stat-number inline-flex flex-wrap items-baseline gap-x-1', dark ? 'text-coal-text' : 'text-ink')}>
        {/* La altura de línea compensa la escala: la caja mide lo mismo que las de al
            lado y la etiqueta de debajo queda alineada con las demás. */}
        <span style={escala < 1 ? { fontSize: `${escala}em`, lineHeight: 1 / escala } : undefined}>
          {prefix}
          {text}
        </span>
        {suffix && (
          // En árabe y urdu, sin el `dir`, el «$» de $PANAL saltaba al otro lado.
          <span dir="ltr" className="text-[0.42em] font-semibold tracking-[-0.01em] text-ink-3">
            {suffix}
          </span>
        )}
      </span>
      <span className="mt-auto text-[0.875rem] leading-snug text-ink-3">{label}</span>
    </div>
  );
}
