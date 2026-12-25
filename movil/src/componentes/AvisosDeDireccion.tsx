import { useAvisosDeDireccion } from '@/hooks/useAvisosDeDireccion';
import Recado from '~/componentes/Recado';
import { useTextos } from '~/i18n/idiomas';
import { troceada } from '~/lib/formato';

/**
 * Bajo la dirección a la que se va a mandar: si imita a una conocida o si lleva
 * dentro un programa que se lleva lo que recibe. Casi siempre, nada.
 */
export default function AvisosDeDireccion({
  direccion,
  cadena,
  mias,
}: {
  direccion: string;
  cadena: number;
  mias?: readonly string[];
}): React.ReactElement | null {
  const T = useTextos();
  const { parecida, barredor } = useAvisosDeDireccion(direccion, cadena, mias);
  if (!parecida && !barredor) return null;
  return (
    <Recado pieza="aviso" tono="terra" alerta titulo={barredor ? T.direccion.barredorTitulo : T.direccion.parecidaTitulo} className="mt-3">
      {barredor && <p>{T.direccion.barredor}</p>}
      {parecida && (
        <>
          <p>{T.direccion.parecida}</p>
          <p className="mt-1.5 break-words font-mono text-[12.5px] leading-[1.6] text-ink">{troceada(parecida)}</p>
        </>
      )}
    </Recado>
  );
}
