/**
 * Cómo va la subida de los archivos de un encargo: qué archivo, cuántos megas
 * de cuántos, cuánto falta y qué pasa si la señal se corta.
 *
 * Antes la pantalla decía «Subiendo 1 archivo…» y nada más, durante minutos.
 * Con internet lento eso parece colgado, y lo natural es cerrar la app: justo
 * lo que corta la subida. Ver los megas avanzar es lo que hace esperar.
 */

import type { ProgresoDeSubida } from '@/lib/subidaDeAdjuntos';
import { minutosDe } from '@/lib/subidaDeAdjuntos';
import { Avance } from '~/componentes/PiezasDeHoja';
import { megasDe } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import Pieza from '~/componentes/Pieza';

export default function BarraDeSubida({ progreso }: { progreso: ProgresoDeSubida }): React.ReactElement {
  const T = useTextos();
  const p = progreso;
  const pct = p.total > 0 ? Math.min(100, Math.floor((p.enviados / p.total) * 100)) : 0;
  return (
    <div className="tarjeta-monad mt-3.5 p-4 text-left">
      <div className="flex items-center gap-3">
        <Pieza nombre="avion" tamano={46} className="-my-1.5 -ml-1" />
        <p className="min-w-0 text-[13.5px] font-medium leading-[1.5]">{T.encargar.subiendoArchivo(p.nombre, megasDe(p.enviados), megasDe(p.total), pct)}</p>
      </div>
      <Avance parte={pct / 100} className="mt-2.5" />
      <p className="mt-2 text-[12.5px] text-ink-3 empty:hidden">
        {[
          p.archivos > 1 ? T.encargar.archivoDe(p.archivo, p.archivos) : null,
          p.faltanS !== null && p.faltanS >= 60 ? T.encargar.faltanMinutos(minutosDe(p.faltanS)) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {p.reintento && (
        <p className="mt-1.5 text-[12.5px] leading-[1.5] text-terra">{T.encargar.reintentando(p.reintento.intento, p.reintento.enS)}</p>
      )}
      {p.lento && p.velocidad && (
        <p className="mt-1.5 text-[12.5px] leading-[1.5] text-honey">
          {T.encargar.conexionLenta(minutosDe(p.total / p.velocidad))}
        </p>
      )}
      <p className="mt-1.5 text-[12.5px] leading-[1.5] text-ink-3">{T.encargar.noCierres}</p>
    </div>
  );
}
