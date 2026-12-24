import { useState } from 'react';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { Cierre } from '~/lib/llavero';
import type { Textos } from '~/i18n/idiomas';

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
        <Celda icono="llave" color="#E9A53A" tamano={60} />
        <h1 className="mt-5 shrink-0 text-pretty font-display text-[27px] leading-tight font-semibold -tracking-[0.015em]">{C.titulo}</h1>
        <p className="mt-3 shrink-0 text-[14.5px] leading-[1.6] text-ink-2">{cierre === 'sin-clave' ? C.textoSinClave : C.textoFallo}</p>

        <div className="tarjeta-miel mt-5 flex shrink-0 gap-3 p-4">
          <Icono nombre="llave" tamano={18} color="#E9A53A" grosor={2} className="mt-px shrink-0" />
          <p className="text-[13.5px] leading-[1.55] text-ink-2">{C.conPalabras}</p>
        </div>

        {sigue && (
          <p role="status" className="aparecer mt-4 shrink-0 text-[13.5px] leading-[1.5] text-[#F0A081]">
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
            <div role="alert" className="tarjeta aparecer mt-4 flex shrink-0 gap-3 p-4">
              <Icono nombre="info" tamano={18} color="#B7A8FC" grosor={2} className="mt-px shrink-0" />
              <p className="text-[13.5px] leading-[1.55] text-ink-2">{C.empezarTexto}</p>
            </div>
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
