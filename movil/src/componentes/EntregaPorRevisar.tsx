import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';

/**
 * Lo que puede hacer quien pagó con una entrega que lo espera. Cada botón hace
 * lo que dice: ver es ver —el verde lechuga—, aprobar es pagar, y lo que no
 * cuadra va derecho a la disputa. Antes había uno solo, «Revisar la entrega», y
 * lo que abría era la hoja de pagar, sin haber visto nada.
 */
export default function EntregaPorRevisar({
  onVer,
  onAprobar,
  onDisputar,
}: {
  onVer: () => void;
  onAprobar: () => void;
  /** Sin ella, no se ofrece: pasada la revisión el contrato ya no deja. */
  onDisputar?: () => void;
}): React.ReactElement {
  const T = useTextos();
  return (
    <>
      <button type="button" onClick={onVer} className="pulsable boton boton-grande boton-lechuga">
        {T.hilo.verEntrega}
      </button>
      <button type="button" onClick={onAprobar} className="pulsable boton boton-grande boton-miel">
        {T.revisar.abrir}
      </button>
      {onDisputar && (
        <button type="button" onClick={onDisputar} className="pulsable boton boton-peligro-linea w-full">
          <Icono nombre="balanza" tamano={16} color={COLOR.terra} grosor={2} />
          {T.revisar.algoNoCuadra}
        </button>
      )}
    </>
  );
}
