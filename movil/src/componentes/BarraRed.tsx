import { useLocation } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { BASE_ENABLED, CADENA_PRINCIPAL, nombreDeCadena } from '@/contracts/config';
import Icono from '~/componentes/Icono';
import { useFirmandoFueraDeMonad } from '~/lib/enSuCadena';
import { useTextos } from '~/i18n/idiomas';

/**
 * La wallet está conectada pero en otra red.
 *
 * Va arriba del todo y en TODAS las pantallas a propósito. Con la wallet en
 * otra cadena, nada de lo que hace la app funciona —ni firmar un permit de
 * x402, ni bloquear un escrow, ni leer un saldo— pero la app se ve entera y
 * normal: se descubre al firmar, con la wallet ya abierta y un error suyo que
 * no explica nada. Enseñarlo antes convierte diez minutos de confusión en un
 * toque.
 *
 * «Otra red» es una que no es de Panal: Base y Monad lo son las dos (desde
 * el 11-dic), así que con la wallet en cualquiera de ellas no sale la barra.
 * El botón lleva a la principal (`CADENA_PRINCIPAL`).
 */
export default function BarraRed(): React.ReactElement | null {
  const { wrongNetwork, cambiarARedDePanal, chainId } = useWallet();
  const { pathname } = useLocation();
  const firmandoFuera = useFirmandoFueraDeMonad();
  const T = useTextos();
  if (!wrongNetwork) return null;
  if (BASE_ENABLED && chainId === 8453 && (firmandoFuera || pathname.startsWith('/trato/'))) return null;

  return (
    <button
      type="button"
      onClick={cambiarARedDePanal}
      className="pulsable flex w-full shrink-0 items-center gap-2.5 bg-terra-deep px-5 py-2.5 text-left"
    >
      <Icono nombre="info" tamano={15} color="#fff" grosor={2} />
      <span className="min-w-0 grow text-[13px] font-semibold text-white">
        {T.barraRed.otraRed}
      </span>
      <span className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-[12.5px] font-semibold text-white">
        {T.barraRed.cambiar(nombreDeCadena(CADENA_PRINCIPAL))}
      </span>
    </button>
  );
}
