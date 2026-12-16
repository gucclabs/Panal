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
import { megasDe } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';

export default function BarraDeSubida({ progreso }: { progreso: ProgresoDeSubida }): React.ReactElement {
  const T = useTextos();
  const p = progreso;
  const pct = p.total > 0 ? Math.min(100, Math.floor((p.enviados / p.total) * 100)) : 0;
  return (
    <div className="mt-2.5">
      <p className="text-[12.5px] leading-[1.5] text-ink-2">
        {T.encargar.subiendoArchivo(p.nombre, megasDe(p.enviados), megasDe(p.total), pct)}
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className="h-full rounded-full bg-honey transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 font-mono text-[11.5px] text-ink-3">
        {[
          p.archivos > 1 ? T.encargar.archivoDe(p.archivo, p.archivos) : null,
          p.faltanS !== null && p.faltanS >= 60 ? T.encargar.faltanMinutos(minutosDe(p.faltanS)) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {p.reintento && (
        <p className="mt-1.5 text-[12px] leading-[1.5] text-terra">{T.encargar.reintentando(p.reintento.intento, p.reintento.enS)}</p>
      )}
      {p.lento && p.velocidad && (
        <p className="mt-1.5 text-[12px] leading-[1.5] text-honey">
          {T.encargar.conexionLenta(minutosDe(p.total / p.velocidad))}
        </p>
      )}
      <p className="mt-1.5 text-[12px] leading-[1.5] text-ink-3">{T.encargar.noCierres}</p>
    </div>
  );
}
