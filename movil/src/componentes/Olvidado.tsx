import { useState } from 'react';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { Textos } from '~/i18n/idiomas';

/**
 * La salida del PIN olvidado.
 *
 * Existe porque desde que el PIN se pide al abrir la app, olvidarlo ya no deja
 * a nadie sin sus wallets: lo deja sin la aplicación, delante de un teclado que
 * no se puede pasar y que no lleva a ningún sitio. Sin esta pantalla la única
 * salida sería desinstalar, que borra exactamente lo mismo pero sin avisar de
 * nada.
 *
 * NO PROMETE RECUPERAR NADA, y no es un descuido: no se puede. La clave está
 * cifrada con el PIN y sin él no hay forma de descifrarla —ni aquí, ni con el
 * código delante, ni con el teléfono en la mano—. Lo único honesto que se puede
 * ofrecer es empezar de cero, y decir con todas las letras qué se pierde: una
 * wallet cuyas doce palabras no estén apuntadas fuera del teléfono no la
 * recupera nadie.
 *
 * Por eso el botón que borra no está a un toque. El primero enseña lo que pasa;
 * el segundo lo hace.
 */
export default function Olvidado({
  onBorrar,
  onVolver,
  T,
}: {
  onBorrar: () => void;
  onVolver: () => void;
  T: Textos;
}): React.ReactElement {
  const [seguro, setSeguro] = useState(false);

  return (
    <div className="fixed inset-0 z-50 isolate flex flex-col overflow-y-auto bg-paper">
      <div className="ambiente" aria-hidden />
      <div className="con-barra-arriba relative flex shrink-0 items-center px-4 pt-3">
        <button type="button" onClick={onVolver} aria-label={T.olvidado.volver} className="pulsable redondo">
          <Icono nombre="atras" tamano={19} color="#F2EFFA" grosor={2.1} className="-ml-0.5" />
        </button>
      </div>

      {/* Sin `min-h-0`: con él, en un teléfono bajo el bloque se encoge por
          debajo de su contenido y `justify-center` lo desborda por ARRIBA, donde
          no se puede desplazar: el principio queda cortado bajo la barra de
          arriba. Sin él, el bloque mide al menos lo que su contenido y la
          pantalla se desplaza desde arriba; si cabe, sigue centrado igual. */}
      <div className="relative flex grow flex-col justify-center px-6 pb-8 pt-4">
        <Celda icono="candado" color="#E0805A" tamano={60} />
        <h1 className="mt-5 shrink-0 text-pretty font-display text-[27px] leading-tight font-semibold -tracking-[0.015em]">
          {T.olvidado.titulo}
        </h1>
        <p className="mt-3 shrink-0 text-[14.5px] leading-[1.6] text-ink-2">{T.olvidado.texto}</p>

        <div className="tarjeta-miel mt-5 flex shrink-0 gap-3 p-4">
          <Icono nombre="llave" tamano={18} color="#E9A53A" grosor={2} className="mt-px shrink-0" />
          <p className="text-[13.5px] leading-[1.55] text-ink-2">{T.olvidado.conPalabras}</p>
        </div>

        {seguro ? (
          <>
            <div role="alert" className="tarjeta-terra aparecer mt-3 flex shrink-0 gap-3 p-4">
              <Icono nombre="info" tamano={18} color="#E0805A" grosor={2} className="mt-px shrink-0" />
              <p className="text-[13.5px] leading-[1.55] text-ink-2">{T.olvidado.seguroTexto}</p>
            </div>
            <button
              type="button"
              onClick={onBorrar}
              className="pulsable boton boton-peligro boton-grande mt-5 shrink-0"
            >
              {T.olvidado.borrarSeguro}
            </button>
            <button
              type="button"
              onClick={() => setSeguro(false)}
              className="pulsable boton boton-linea boton-grande mt-2.5 shrink-0"
            >
              {T.comun.cancelar}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setSeguro(true)}
            className="pulsable boton boton-peligro-linea boton-grande mt-7 shrink-0"
          >
            {T.olvidado.borrar}
          </button>
        )}
      </div>
    </div>
  );
}
