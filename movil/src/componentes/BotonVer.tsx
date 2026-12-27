/** «Ver», al lado de un archivo recibido: enseña lo que lleva sin abrirlo (`src/lib/visor.ts`). */
import { useTextos } from '~/i18n/idiomas';

export default function BotonVer({ nombre, onPulsar, disabled }: { nombre: string; onPulsar: () => void; disabled?: boolean }): React.ReactElement {
  const V = useTextos().visor;
  return (
    <button
      type="button"
      onClick={onPulsar}
      disabled={disabled}
      aria-label={`${V.verSinAbrir}: ${nombre}`}
      className="pulsable boton boton-linea boton-chico mr-2.5 shrink-0"
    >
      {V.ver}
    </button>
  );
}
