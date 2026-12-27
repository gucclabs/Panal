/** «Denunciar»: abre `HojaDenuncia` con un archivo o, sin `nombre`, contra la otra parte del encargo. */
import { denuncia, type LoDenunciado } from '@/lib/denuncias';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Icono from './Icono';

export default function BotonDenunciar({
  que,
  antes,
  className = '',
}: {
  que: LoDenunciado;
  /** Cerrar la hoja desde la que se pulsa, si hay que cerrarla. */
  antes?: () => void;
  className?: string;
}): React.ReactElement {
  const D = useTextos().denuncia;
  return (
    <button
      type="button"
      onClick={() => {
        antes?.();
        denuncia.poner(que);
      }}
      className={`pulsable flex min-h-[44px] items-center gap-2 self-start text-[13.5px] font-semibold text-terra ${className}`}
    >
      <Icono nombre="bandera" tamano={16} color={COLOR.terra} grosor={2} /> {que.nombre ? D.boton : D.tituloCuenta}
    </button>
  );
}
