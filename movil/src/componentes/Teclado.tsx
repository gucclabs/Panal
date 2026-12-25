import { useEffect, useRef, useState } from 'react';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { HEX } from '~/componentes/Celda';
import Frase from '~/componentes/Frase';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { useSinCapturas } from '~/lib/pantalla';

/**
 * El teclado del PIN.
 *
 * Numérico y de la app, no el del sistema: un `<input type="password">` en
 * Android levanta el teclado, empuja la pantalla y ofrece autocompletar y
 * pegar. Para seis dígitos que abren un llavero, eso sobra.
 *
 * Avisa cuando se completan los seis y no antes: el PIN no viaja dígito a
 * dígito, y quien llama derivará la clave una sola vez.
 *
 * Con `huella`, la tecla de abajo a la izquierda —que estaba vacía— es la de
 * la huella. Es el sitio donde la pone cualquier teléfono, y así el teclado no
 * cambia de forma según esté activada o no.
 */
export const LARGO_PIN = 6;

export default function Teclado({
  titulo,
  explicacion,
  onCompleto,
  error,
  ocupado,
  huella,
  pieza = 'candado',
}: {
  /** Con la palabra que va en miel entre asteriscos (`Frase`). */
  titulo: string;
  explicacion: string;
  onCompleto: (pin: string) => void;
  /** Un texto aquí vacía los puntos y los tiñe de rojo. */
  error?: string | null;
  ocupado?: boolean;
  /** La tecla de la huella, si está activada en este teléfono. */
  huella?: { onPulsar: () => void; etiqueta: string } | null;
  /** El dibujo de arriba: el candado, salvo que se esté poniendo otra cosa. */
  pieza?: NombrePieza;
}): React.ReactElement {
  const [pin, setPin] = useState('');
  const T = useTextos();
  // La tecla se ilumina al pulsarla: una grabación de la pantalla se lleva el PIN.
  useSinCapturas();

  /**
   * Los puntos tiemblan con cada PIN equivocado, también con el segundo.
   *
   * No basta con mirar si cambió `error`: dos fallos seguidos traen el mismo
   * texto y no cambia nada. Por eso cuenta también el final de cada intento
   * (`ocupado` que pasa a falso con un error puesto).
   */
  const [sacudida, setSacudida] = useState(0);
  const antes = useRef({ ocupado, error });
  useEffect(() => {
    const a = antes.current;
    if (error && (error !== a.error || (a.ocupado && !ocupado))) setSacudida((n) => n + 1);
    antes.current = { ocupado, error };
  }, [ocupado, error]);

  /**
   * Se vacía SIEMPRE al completar los seis, no cuando llega un error.
   *
   * Al principio se vaciaba con el error, y eso dejaba el teclado muerto en dos
   * casos reales: al confirmar un PIN nuevo —que no es ningún error, y sin
   * embargo hay que volver a teclear— y al fallar dos veces seguidas, porque el
   * mensaje era idéntico y no había cambio que detectar. Los seis puntos se
   * quedaban llenos y no pasaba nada al pulsar. Lo encontró el recorrido
   * automático, no el typecheck.
   */
  const teclear = (d: string): void => {
    if (ocupado || pin.length >= LARGO_PIN) return;
    const nuevo = pin + d;
    setPin(nuevo);
    if (nuevo.length === LARGO_PIN) {
      onCompleto(nuevo);
      setPin('');
    }
  };

  const digitos = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="flex min-h-0 grow flex-col items-center overflow-y-auto px-7 pb-[clamp(6px,2.5vh,24px)] pt-2">
      <div className="my-auto flex w-full flex-col items-center">
      <span className="relative flex shrink-0 items-center justify-center">
        <span aria-hidden className="absolute h-[clamp(130px,30vh,270px)] w-[clamp(130px,30vh,270px)] rounded-full bg-[radial-gradient(circle,rgba(142,107,255,.5),rgba(106,79,240,.16)_52%,transparent_70%)]" />
        <Pieza
          nombre={pieza}
          tamano={148}
          medida="clamp(68px, 17.5vh, 148px)"
          className={`relative drop-shadow-[0_16px_16px_rgba(5,3,14,.45)] ${ocupado ? 'animate-pulse' : 'flotar'}`}
        />
      </span>

      <h1 className="relative mt-[clamp(4px,1.4vh,14px)] text-center font-display text-[27px] font-semibold leading-tight -tracking-[0.02em]">
        <Frase texto={titulo} />
      </h1>
      <p className="relative mt-1.5 max-w-[300px] text-pretty text-center text-[13.5px] leading-[1.5] text-ink-2">
        {explicacion}
      </p>

      <div
        key={sacudida}
        className={`relative mt-[clamp(12px,2.6vh,24px)] flex h-[20px] items-center gap-3 ${sacudida > 0 && error ? 'sacudir' : ''}`}
      >
        {Array.from({ length: LARGO_PIN }, (_, i) => {
          // Con `ocupado` van todos llenos: el PIN ya se mandó y se está
          // derivando la clave, así que vaciarlos parecería que se ha borrado.
          const lleno = ocupado || i < pin.length;
          return (
            <svg key={i} viewBox="0 0 40 40" className={`h-5 w-5 ${lleno ? 'brotar' : ''}`} aria-hidden>
              <polygon
                points={HEX}
                fill={lleno ? COLOR.miel : '#17112E'}
                stroke={error && !lleno ? COLOR.terra : lleno ? '#F6C26A' : '#6D5CB8'}
                strokeWidth="3.4"
                strokeLinejoin="round"
              />
            </svg>
          );
        })}
      </div>

      {/* El hueco se reserva siempre: sin esto el teclado da un salto cada vez
          que aparece o desaparece el aviso. */}
      <p role="alert" className="mt-2.5 min-h-[19px] max-w-[300px] text-center text-[13px] font-medium leading-[1.4] text-terra-clara">
        {error ?? ''}
      </p>

      <div className="mt-2 grid grid-cols-3 gap-x-[clamp(10px,4.4vw,20px)] gap-y-[clamp(5px,1vh,10px)]">
        {digitos.map((d) => (
          <Tecla key={d} digito={d} onPulsar={() => teclear(d)} ocupado={ocupado} />
        ))}

        {huella ? (
          <button
            type="button"
            disabled={ocupado}
            onClick={huella.onPulsar}
            aria-label={huella.etiqueta}
            className="pulsable tecla !bg-none"
          >
            <Pieza nombre="huella" tamano={52} />
          </button>
        ) : (
          <span />
        )}

        <Tecla digito="0" onPulsar={() => teclear('0')} ocupado={ocupado} />

        <button
          type="button"
          disabled={ocupado || pin.length === 0}
          onClick={() => setPin(pin.slice(0, -1))}
          aria-label={T.comun.borrar}
          className="pulsable tecla !bg-none"
        >
          <Icono nombre="borrar" tamano={28} color={COLOR.mielClara} grosor={1.9} />
        </button>
      </div>

      <p role="status" className="mt-2.5 h-5 text-[13px] text-ink-2">{ocupado ? T.comun.abriendo : ''}</p>
      </div>
    </div>
  );
}

function Tecla({
  digito,
  onPulsar,
  ocupado,
}: {
  digito: string;
  onPulsar: () => void;
  ocupado?: boolean;
}): React.ReactElement {
  return (
    <button type="button" disabled={ocupado} onClick={onPulsar} className="pulsable tecla">
      {digito}
    </button>
  );
}
