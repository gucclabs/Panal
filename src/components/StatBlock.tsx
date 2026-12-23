import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Cifra from '@/components/piezas/Cifra';
import { NombreDeCifra } from '@/components/piezas/Losa';
import { cn } from '@/lib/utils';

export interface StatBlockProps {
  value: number;
  decimals?: number;
  suffix?: string;
  /** La red de la moneda de `suffix`. */
  cadena?: number | null;
  prefix?: string;
  /** Su nombre. Se deja fuera cuando va en el `pie` de una losa, al lado del dibujo. */
  label?: string;
  className?: string;
  durationMs?: number;
  /**
   * Una cifra larga (más de 6 caracteres), más pequeña de entrada: al lado de un
   * «9» o un «3,9», «0,00000975» a tamaño completo pesaba más que nada.
   */
  shrinkLong?: boolean;
}

/**
 * Una cifra en miel con su unidad, y su nombre: cuenta al aparecer (1,4 s).
 * El número se escribe en el idioma de la página: 2.5 en inglés, 2,5 en español.
 */
export default function StatBlock({
  value,
  decimals = 0,
  suffix,
  cadena,
  prefix,
  label,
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

  const formato = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // Se mide con el valor final, no con el que va contando, para que la letra
  // no cambie de tamaño a mitad del count-up.
  const final = `${prefix ?? ''}${formato.format(value)}`;
  const encoge = shrinkLong && final.length > 6 ? Math.max(0.5, 5.5 / final.length) : 1;

  return (
    <div ref={ref} className={cn('flex flex-col gap-2', className)}>
      <Cifra mide={final} encoge={encoge} unidad={suffix} cadena={cadena}>
        {`${prefix ?? ''}${formato.format(reduced ? value : shown)}`}
      </Cifra>
      {label && <NombreDeCifra className="mt-auto">{label}</NombreDeCifra>}
    </div>
  );
}
