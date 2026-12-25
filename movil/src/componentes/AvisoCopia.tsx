import Recado from '~/componentes/Recado';
import { useTextos } from '~/i18n/idiomas';
import { useCopiaAjena } from '~/lib/original';

/**
 * «Esta copia no es de Panal», donde se crean o se escriben las doce palabras.
 * En la app de verdad no pinta nada. Ver `~/lib/original`.
 */
export default function AvisoCopia({ className = '' }: { className?: string }): React.ReactElement | null {
  const T = useTextos();
  if (!useCopiaAjena()) return null;
  return (
    <Recado pieza="aviso" tono="terra" alerta titulo={T.original.titulo} className={className}>
      {T.original.texto}
    </Recado>
  );
}
