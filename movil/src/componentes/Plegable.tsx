import { useState } from 'react';
import type { ReactNode } from 'react';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';

/**
 * Lo que está bien tener y casi nunca se mira: la tarjeta cerrada, con su
 * nombre, y dentro el detalle.
 *
 * Los hashes y las transacciones de un encargo ocupaban una pantalla entera por
 * delante de lo que se pidió y lo que se entregó. Siguen a un toque, enteros.
 */
export default function Plegable({
  icono,
  color,
  titulo,
  pie,
  children,
  abiertoAlEntrar = false,
}: {
  icono: NombreIcono;
  color?: string;
  titulo: ReactNode;
  pie?: ReactNode;
  children: ReactNode;
  abiertoAlEntrar?: boolean;
}): React.ReactElement {
  const [abierto, setAbierto] = useState(abiertoAlEntrar);
  return (
    <section className="tarjeta shrink-0 overflow-hidden">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="pulsable flex min-h-[60px] w-full items-center gap-3 px-3.5 py-3 text-left"
      >
        <Celda icono={icono} color={color} tamano={36} />
        <span className="min-w-0 grow">
          <span className="block text-[14px] font-semibold leading-snug">{titulo}</span>
          {pie && <span className="mt-0.5 block text-[12px] leading-[1.45] text-ink-3">{pie}</span>}
        </span>
        <Icono
          nombre="desplegar"
          tamano={14}
          color="#A39CBD"
          grosor={2.4}
          className={`shrink-0 transition-transform duration-200 ${abierto ? 'rotate-180' : ''}`}
        />
      </button>
      {abierto && <div className="aparecer border-t border-[rgba(183,168,252,.1)]">{children}</div>}
    </section>
  );
}
