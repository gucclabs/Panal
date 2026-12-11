import { useLocation } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { BASE_ENABLED, activeChain } from '@/contracts/config';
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
 * Salvo Base en la pantalla de un trato, o mientras se firma algo de un
 * encargo de Base: la wallet está ahí a propósito y vuelve a Monad al salir
 * de la pantalla o en cuanto sale la firma (`~/lib/enSuCadena`).
 */
export default function BarraRed(): React.ReactElement | null {
  const { wrongNetwork, switchToMonad, chainId } = useWallet();
  const { pathname } = useLocation();
  const firmandoFuera = useFirmandoFueraDeMonad();
  const T = useTextos();
  if (!wrongNetwork) return null;
  if (BASE_ENABLED && chainId === 8453 && (firmandoFuera || pathname.startsWith('/trato/'))) return null;

  return (
    <button
      type="button"
      onClick={switchToMonad}
      className="pulsable flex w-full shrink-0 items-center gap-2 bg-terra px-4 py-2 text-left"
    >
      <Icono nombre="info" tamano={15} color="#fff" grosor={2} />
      <span className="grow text-[12.5px] font-semibold text-white">
        {T.barraRed.otraRed}
      </span>
      <span className="shrink-0 text-[12.5px] font-semibold text-white underline">
        {T.barraRed.cambiar(activeChain.name)}
      </span>
    </button>
  );
}
