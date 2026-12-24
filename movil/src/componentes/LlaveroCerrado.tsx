import { useState } from 'react';
import type { Cierre } from '~/lib/llavero';
import type { Textos } from '~/i18n/idiomas';
import Frase from '~/componentes/Frase';
import Pieza from '~/componentes/Pieza';
import Recado from '~/componentes/Recado';

/**
 * Hay un llavero en este teléfono y el chip no lo ha abierto.
 *
 * Existe porque callarlo costaba wallets: la app apartaba el llavero y seguía
 * como recién instalada, y quien no apuntó sus doce palabras creía haberlo
 * perdido todo por un fallo que un momento después ya no estaba. Aquí se dice
 * qué ha pasado, se puede volver a probar, y empezar de nuevo no borra nada: lo
 * de antes se aparta y se vuelve a intentar en cada arranque.
 *
 * Con `sin-clave` no se ofrece reintentar, porque no va a volver: la clave del
 * chip ya no existe y quedan las doce palabras.
 */
export default function LlaveroCerrado({
  cierre,
  onReintentar,
  onEmpezar,
  onSeguir,
  T,
}: {
  cierre: Cierre;
  /** Resuelve cuando ha probado; si se abre, quien llama quita esta pantalla. */
  onReintentar: () => Promise<void>;
  onEmpezar: () => void;
  /** Mirar la app sin él: el llavero sigue cerrado y en su sitio. */
  onSeguir: () => void;
  T: Textos;
}): React.ReactElement {
  const [probando, setProbando] = useState(false);
  const [sigue, setSigue] = useState(false);
  const [seguro, setSeguro] = useState(false);
  const C = T.llaveroCerrado;

  const reintentar = async (): Promise<void> => {
    setProbando(true);
    setSigue(false);
    await onReintentar();
    // Si se abrió, esta pantalla ya no está; si sigue aquí, es que no.
    setProbando(false);
    setSigue(true);
  };

  return (
    <div className="fixed inset-0 z-50 isolate flex flex-col overflow-y-auto bg-paper">
      <div className="ambiente" aria-hidden />
      <div className="con-barra-arriba relative shrink-0" />
      <div className="relative flex grow flex-col justify-center px-6 pb-8 pt-4">
        <Pieza nombre="llave" tamano={148} className="posarse -my-1 self-center" />
        <h1 className="titulo-pantalla mt-3 shrink-0 text-pretty text-center !text-[29px]">
          <Frase texto={C.titulo} />
        </h1>
        <p className="mx-auto mt-2.5 max-w-[340px] shrink-0 text-pretty text-center text-[14.5px] leading-[1.55] text-ink-2">{cierre === 'sin-clave' ? C.textoSinClave : C.textoFallo}</p>

        <Recado pieza="palabras" tono="miel" className="mt-5">
          {C.conPalabras}
        </Recado>

        {sigue && (
          <p role="status" className="aparecer mt-4 shrink-0 text-[13.5px] leading-[1.5] text-terra-clara">
            {C.sigueSinAbrir}
          </p>
        )}

        {cierre === 'fallo' && (
          <button type="button" onClick={() => void reintentar()} disabled={probando} className="pulsable boton boton-miel boton-grande mt-6 shrink-0">
            {probando ? C.probando : C.reintentar}
          </button>
        )}
        {seguro ? (
          <>
            <Recado pieza="aviso" alerta className="aparecer mt-4">
              {C.empezarTexto}
            </Recado>
            <button type="button" onClick={onEmpezar} className="pulsable boton boton-miel boton-grande mt-3 shrink-0">
              {C.empezarSeguro}
            </button>
            <button type="button" onClick={() => setSeguro(false)} className="pulsable boton boton-linea boton-grande mt-2.5 shrink-0">
              {T.comun.cancelar}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setSeguro(true)} disabled={probando} className="pulsable boton boton-linea boton-grande mt-2.5 shrink-0">
              {C.empezar}
            </button>
            <button type="button" onClick={onSeguir} disabled={probando} className="pulsable mt-3 shrink-0 py-2 text-[14px] font-medium text-ink-2">
              {C.seguir}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
