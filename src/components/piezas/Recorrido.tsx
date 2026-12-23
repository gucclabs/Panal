import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import Pieza from '@/components/piezas/Pieza';
import { PASOS_DEL_DINERO } from '@/components/piezas/dibujos';

/** El recorrido corto, para una tarjeta: las cinco piezas unidas y su nombre. */
export default function Recorrido({ className, ancho = 60 }: { className?: string; /** Lo que mide cada pieza. */ ancho?: number }) {
  const { t } = useTranslation();
  return (
    <ol className={cn('recorrido-corto flex flex-row items-start', className)}>
      {PASOS_DEL_DINERO.map((p, i) => (
        <motion.li
          key={p.n}
          initial={{ opacity: 0, y: 8 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-8%' }}
          transition={{ duration: 0.5, delay: i * 0.1, ease: 'easeOut' }}
          className="relative flex min-w-0 flex-1 basis-0 flex-col items-center"
        >
          <span className="relative flex w-full justify-center">
            {i < PASOS_DEL_DINERO.length - 1 && <span aria-hidden className="absolute start-1/2 top-[60%] h-[5px] w-full bg-honey" />}
            {/* Nunca llena su columna: así una pieza no toca a la siguiente. */}
            <span className="relative z-[1] block w-[84%]" style={{ maxWidth: ancho }}>
              <Pieza nombre={p.pieza} ancho={ancho} className="w-full" />
            </span>
          </span>
          <span className="recorrido-texto mt-2 w-full text-center text-[0.75rem] font-semibold leading-tight tracking-[-0.01em] text-ink-2 [overflow-wrap:normal]">
            {t(`protocol.lifecycle.${p.n}.title`)}
          </span>
        </motion.li>
      ))}
    </ol>
  );
}
