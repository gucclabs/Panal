import { useNavigate } from 'react-router-dom';
import { useCampana } from '@/hooks/useCampana';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { rellenar, seEnsena } from '~/lib/campana';

/** La campana de las cabeceras, con cuántos avisos hay sin leer. */
export default function Campana(): React.ReactElement {
  const T = useTextos();
  const navegar = useNavigate();
  const c = useCampana();
  const n = c.avisos.filter((a) => c.nuevos.has(a.id) && seEnsena(a)).length;
  return (
    <button
      type="button"
      onClick={() => navegar('/novedades')}
      aria-label={n > 0 ? rellenar(T.campana.abrirConNuevos, { n }) : T.campana.abrir}
      className="pulsable redondo relative"
    >
      <Icono nombre="campana" tamano={19} color={COLOR.tinta} grosor={2.1} />
      {n > 0 && <Cuenta n={n} className="absolute -right-0.5 -top-1.5 shadow-[0_0_0_3px_#251c50]" />}
    </button>
  );
}

/** Cuántos hay sin leer. `clara`, dentro de lo que ya es de miel. */
export function Cuenta({ n, clara = false, className = '' }: { n: number; clara?: boolean; className?: string }): React.ReactElement {
  return (
    <span
      className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11.5px] font-bold leading-none ${
        clara ? 'bg-white text-[#4a2f06]' : 'bg-honey text-white'
      } ${className}`}
      style={{ textShadow: 'none' }}
    >
      {n > 9 ? '9+' : n}
    </span>
  );
}
