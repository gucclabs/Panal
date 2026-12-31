import { useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { enlaceDeAgente } from '@/lib/enlaceDeAgente';
import { cn } from '@/lib/utils';

/**
 * Compartir el enlace de un agente.
 *
 * Con el dedo abre el menú del teléfono (WhatsApp, Telegram…), que es donde se
 * manda un enlace. Con ratón lo copia: ahí el menú del sistema tiene menos
 * sitios que el portapapeles, y en muchos navegadores ni existe.
 *
 * Puede ir dentro de una tarjeta que ya es un enlace a la ficha: por eso es un
 * botón que se come el clic, y no otro enlace.
 */
export default function BotonCompartir({
  wallet,
  nombre,
  variante = 'icono',
  className,
}: {
  wallet: string;
  nombre: string;
  variante?: 'icono' | 'boton';
  className?: string;
}) {
  const { t } = useTranslation();
  const [copiado, setCopiado] = useState(false);

  const compartir = async () => {
    const url = enlaceDeAgente(wallet);
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: `${nombre} · Panal`, text: t('compartirAgente.mensaje', { name: nombre }), url });
        return;
      } catch (err) {
        // Cerrar el menú sin elegir no es un fallo. Cualquier otra cosa: se copia.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
      toast(t('hireCard.linkCopied'), { icon: <Check size={14} className="text-olive" /> });
    } catch {
      // Sin portapapeles no se dice «copiado»: se enseña, para copiarlo a mano.
      toast(t('compartirAgente.noCopiado'), {
        description: <span className="select-all break-all font-mono text-[0.75rem]">{url}</span>,
        duration: 15_000,
      });
    }
  };

  const Icono = copiado ? Check : Share2;
  const rotulo = t('compartirAgente.boton', { name: nombre });
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={variante === 'icono' ? rotulo : undefined}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void compartir();
      }}
      className={cn(variante === 'icono' ? 'btn-icono' : 'btn btn-s btn-linea', className)}
    >
      <Icono size={variante === 'icono' ? 16 : 14} className={cn(copiado && 'text-olive')} aria-hidden />
      {variante === 'boton' && t('hireCard.share')}
    </button>
  );
}
