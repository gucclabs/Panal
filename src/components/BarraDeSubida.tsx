/**
 * Cómo va la subida de los archivos de un encargo: qué archivo, cuántos megas
 * de cuántos, cuánto falta y qué pasa si la conexión se corta.
 *
 * Antes se decía «Subiendo 1 archivo al agente…» y nada más, durante minutos.
 * Con internet lento eso parece colgado, y lo natural es cerrar la página:
 * justo lo que corta la subida. Ver los megas avanzar es lo que hace esperar.
 */

import { useTranslation } from 'react-i18next';
import { minutosDe, type ProgresoDeSubida } from '@/lib/subidaDeAdjuntos';

export default function BarraDeSubida({ progreso }: { progreso: ProgresoDeSubida }) {
  const { t, i18n } = useTranslation();
  const p = progreso;
  const pct = p.total > 0 ? Math.min(100, Math.floor((p.enviados / p.total) * 100)) : 0;
  const mb = (bytes: number): string =>
    (bytes / 1_048_576).toLocaleString(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pie = [
    p.archivos > 1 ? t('subida.fileOf', { i: p.archivo, n: p.archivos }) : null,
    p.faltanS !== null && p.faltanS >= 60 ? t('subida.minutesLeft', { min: minutosDe(p.faltanS) }) : null,
  ].filter(Boolean);
  return (
    <div className="mt-2">
      <p className="text-[0.75rem] leading-relaxed text-ink-2">
        {t('subida.uploading', { name: p.nombre, done: mb(p.enviados), total: mb(p.total), pct })}
      </p>
      <div
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className="h-full rounded-full bg-monad transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      {pie.length > 0 && <p className="mt-1 tabular-nums text-[0.6875rem] text-ink-3">{pie.join(' · ')}</p>}
      {p.reintento && (
        <p className="mt-1 text-[0.75rem] leading-relaxed text-terra">
          {t('subida.retrying', { n: p.reintento.intento, s: p.reintento.enS })}
        </p>
      )}
      {p.lento && p.velocidad && (
        <p className="mt-1 text-[0.75rem] leading-relaxed text-monad-mist">
          {t('subida.slow', { min: minutosDe(p.total / p.velocidad) })}
        </p>
      )}
      <p className="mt-1 text-[0.6875rem] leading-relaxed text-ink-3">{t('subida.keepOpen')}</p>
    </div>
  );
}
