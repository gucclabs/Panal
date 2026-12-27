/**
 * Con quién se está tratando: en rojo, si esa cuenta mandó un archivo que el antivirus
 * reconoció como malware; sin alarma, si todavía no ha terminado nada con nadie. Casi
 * siempre, nada. Ver `src/hooks/useAvisoDeCuenta.ts`.
 */
import { useAvisoDeCuenta } from '@/hooks/useAvisoDeCuenta';
import Recado from '~/componentes/Recado';
import { useTextos } from '~/i18n/idiomas';

export default function AvisoDeCuenta({
  cuenta,
  soloMarca,
  className = '',
}: {
  cuenta: string | null | undefined;
  /** Donde su historial ya está a la vista (la ficha de un agente), solo lo rojo. */
  soloMarca?: boolean;
  className?: string;
}): React.ReactElement | null {
  const C = useTextos().cuentaAviso;
  const { marca, nueva } = useAvisoDeCuenta(cuenta, soloMarca);
  if (marca !== null) {
    return (
      <Recado pieza="cancelado" alerta titulo={C.marcada(marca)} className={`!shadow-[inset_0_0_0_1.5px_#FF6B6B] ${className}`}>
        {C.marcadaNota}
      </Recado>
    );
  }
  if (!nueva) return null;
  return (
    <Recado pieza="persona" titulo={C.nueva} lado={52} className={className}>
      {C.nuevaNota}
    </Recado>
  );
}
