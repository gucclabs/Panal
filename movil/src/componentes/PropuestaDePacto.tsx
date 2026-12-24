/** La propuesta de reparto que sigue viva, dicha antes de entregar o de disputar. Ver `usePropuestaEnPie`. */
import { usePropuestaEnPie } from '@/hooks/usePropuestaEnPie';
import { useTextos } from '~/i18n/idiomas';

export default function PropuestaDePacto({ tareaId, yo }: { tareaId: bigint; yo: string | null | undefined }): React.ReactElement | null {
  const T = useTextos();
  const p = usePropuestaEnPie(tareaId, yo);
  if (!p) return null;
  return (
    <p className="tarjeta mt-3.5 px-4 py-3.5 text-[13.5px] leading-[1.5] text-ink-2">
      {p.mia ? T.pacto.vivaMia(p.pct) : T.pacto.vivaDeLaOtra(p.pct)}
    </p>
  );
}
