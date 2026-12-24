import Icono from '~/componentes/Icono';
import { Cargando } from '~/componentes/VistoBueno';
import { abrirFuera } from '~/lib/wallets';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Pieza from '~/componentes/Pieza';

/**
 * «Hay algo esperando tu firma en la wallet».
 *
 * Existe porque una redirección puede fallar siempre: la wallet puede no haber
 * mandado su enlace de vuelta, el sistema puede no asociarlo, o la persona
 * puede volver a Panal sin firmar. En cualquiera de esos casos, sin esto la
 * app se queda quieta sin decir nada y parece rota —que es literalmente el
 * fallo que se estaba arreglando—.
 *
 * Va abajo y no en una hoja porque no hay nada que decidir aquí: lo que se
 * decide está en la otra app. Esto solo dice dónde mirar.
 */
export default function AvisoFirma({
  visible,
  enlace,
}: {
  visible: boolean;
  enlace: string | null;
}): React.ReactElement | null {
  const T = useTextos();
  if (!visible) return null;

  return (
    <div className="hoja-sube con-barra-abajo fixed inset-x-0 bottom-0 z-40 rounded-t-[26px] border-t border-[rgba(226,154,46,.55)] bg-franja px-5 pt-4 shadow-hoja">
      <div className="flex items-center gap-3.5">
        <Pieza nombre="llave" tamano={64} className="-my-1 -ml-1" />
        <div className="min-w-0 grow">
          <p className="titulo-tarjeta">{T.avisoFirma.titulo}</p>
          <p className="mt-0.5 text-[13px] leading-[1.5] text-ink-2">
            {enlace ? T.avisoFirma.conEnlace : T.avisoFirma.sinEnlace}
          </p>
        </div>
        <Cargando tamano={26} color={COLOR.miel} />
      </div>

      {enlace && (
        <button
          type="button"
          onClick={() => abrirFuera(enlace)}
          className="pulsable boton boton-miel boton-grande mt-3.5"
        >
          <Icono nombre="fuera" tamano={18} grosor={2.4} />
          {T.avisoFirma.abrir}
        </button>
      )}
    </div>
  );
}
