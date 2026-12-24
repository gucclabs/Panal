/** La propuesta de pacto que sigue viva, dicha antes de entregar o de disputar. Ver `usePropuestaEnPie`. */
import { useTranslation } from 'react-i18next';
import { usePropuestaEnPie } from '@/hooks/usePropuestaEnPie';

export default function PropuestaDePacto({ tareaId, yo }: { tareaId: bigint; yo: string | null }) {
  const { t } = useTranslation();
  const p = usePropuestaEnPie(tareaId, yo);
  if (!p) return null;
  return (
    <p className="tarjeta-miel px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2">
      {t(p.mia ? 'tasks.pactoVivo.mia' : 'tasks.pactoVivo.deLaOtra', { pct: p.pct })}
    </p>
  );
}
