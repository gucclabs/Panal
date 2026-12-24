import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Mail } from 'lucide-react';
import { toast } from 'sonner';
import Ambiente from '@/components/piezas/Ambiente';
import Frase from '@/components/piezas/Frase';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import { etiquetaTarea } from '@/lib/escrow';
import { CORREO_SOPORTE, correoASoporte, encargoPedido } from '@/lib/soporte';

const NOTAS: Array<{ clave: 'contar' | 'estafa' | 'dinero'; pieza: NombreDePieza }> = [
  { clave: 'contar', pieza: 'revision' },
  // Hacerse pasar por el soporte de una marca es de lo que más se usa para
  // robar wallets: va aquí, junto a la dirección, y no en una letra pequeña.
  { clave: 'estafa', pieza: 'escudo' },
  { clave: 'dinero', pieza: 'garantia' },
];

/**
 * La ayuda (`/ayuda`): a qué dirección se escribe, qué contar y qué no puede
 * hacer soporte. Con `#encargo=12` —así llega quien pulsa «¿Algo va mal?» en
 * un encargo— el correo se abre con su número en el asunto.
 *
 * La dirección está escrita y se copia: en un ordenador sin programa de correo,
 * un `mailto:` no abre nada y no avisa.
 */
export default function Ayuda() {
  const { t } = useTranslation();
  useTituloDePagina('ayuda.metaTitle');
  const encargo = encargoPedido(useLocation().hash);
  const [copiada, setCopiada] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(CORREO_SOPORTE);
      setCopiada(true);
      toast.success(t('ayuda.copiada'));
      setTimeout(() => setCopiada(false), 2000);
    } catch {
      toast.error(t('ayuda.noCopia'));
    }
  };

  return (
    <section className="con-ambiente relative overflow-x-clip pb-20 md:pb-28">
      <Ambiente pieza="chat" />
      <div className="container-hive relative pt-8 md:pt-14">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }} className="alto-de-la-pieza">
          <h1 className="display-xl max-w-[14ch]">
            <Frase texto={t('ayuda.titulo')} />
          </h1>
          <p className="bajada mt-5 max-w-xl">{t('ayuda.bajada')}</p>
        </motion.div>

        <div className="tarjeta mt-8 p-6 md:mt-10 md:p-9">
          <p className="text-[0.9375rem] font-medium text-ink-3">{t('ayuda.correo')}</p>
          {/* El `dir`: en árabe y urdu la arroba y el punto se descolocaban. */}
          <p dir="ltr" className="titulo-seccion mt-1.5 select-all break-all rtl:text-end">
            {CORREO_SOPORTE}
          </p>
          {encargo !== null && (
            <p className="mt-3 text-[1rem] leading-[1.6] text-ink-2">{t('ayuda.conEncargo', { n: etiquetaTarea(encargo) })}</p>
          )}
          <div className="mt-6 flex flex-wrap gap-2.5">
            <a
              href={correoASoporte({ asunto: encargo !== null ? t('ayuda.asuntoEncargo', { n: etiquetaTarea(encargo) }) : t('ayuda.asunto') })}
              className="btn btn-miel"
            >
              <Mail size={17} strokeWidth={2.2} aria-hidden />
              {t('ayuda.escribir')}
            </a>
            <button type="button" onClick={() => void copiar()} className="btn btn-linea">
              {copiada ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {t('ayuda.copiar')}
            </button>
          </div>
        </div>

        <ul className="mt-3 grid gap-3 md:grid-cols-3">
          {NOTAS.map(({ clave, pieza }) => (
            <li key={clave} className="tarjeta flex min-w-0 flex-col p-6 md:p-7">
              <Pieza nombre={pieza} ancho={96} anchoMovil={84} className="-ms-1.5 w-[5.25rem] md:w-24" />
              <h2 className="titulo-ficha mt-4">{t(`ayuda.${clave}.titulo`)}</h2>
              <p className="mt-2.5 text-[1rem] leading-[1.6] text-ink-2">{t(`ayuda.${clave}.texto`)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
