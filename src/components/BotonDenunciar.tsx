/** «Denunciar»: abre la ventana (`DialogoDenuncia`) con un archivo o, sin `nombre`, contra la otra parte. */
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { denuncia } from '@/lib/denuncias';
import type { Origen } from '@/lib/origen';
import { cn } from '@/lib/utils';

export default function BotonDenunciar({
  que,
  antes,
  className,
}: {
  que: Origen & { nombre?: string };
  /** Cerrar la ventana desde la que se pulsa, si hay que cerrarla. */
  antes?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => {
        antes?.();
        denuncia.poner(que);
      }}
      className={cn('inline-flex items-center gap-1.5 self-start text-[0.8125rem] font-semibold text-terra underline-offset-4 hover:underline', className)}
    >
      <Flag size={13} aria-hidden /> {t(que.nombre ? 'denuncia.boton' : 'denuncia.tituloCuenta')}
    </button>
  );
}
