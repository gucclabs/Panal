import { useRef } from 'react';
import type { ReactNode } from 'react';
import Icono from '~/componentes/Icono';
import { Cargando } from '~/componentes/VistoBueno';
import { useTextos } from '~/i18n/idiomas';
import { vibrar } from '~/lib/tacto';

/**
 * La hoja que sube desde abajo. Es el gesto de la app: todo lo que cuesta
 * dinero pasa por aquí, para que firmar nunca sea un botón perdido en medio
 * de una pantalla.
 *
 * El fondo oscurecido cierra al tocarlo, salvo mientras hay una firma en
 * marcha: cerrar por accidente con la wallet abierta deja a la persona sin
 * saber si pagó.
 */
export default function Hoja({
  abierta,
  titulo,
  onCerrar,
  bloqueada = false,
  children,
}: {
  abierta: boolean;
  titulo: string;
  onCerrar: () => void;
  bloqueada?: boolean;
  children: ReactNode;
}): React.ReactElement | null {
  const T = useTextos();
  const { hoja, asa } = useArrastre(onCerrar, bloqueada);
  if (!abierta) return null;

  return (
    <div className="velo absolute inset-0 z-20 flex flex-col justify-end bg-[rgba(8,6,14,.74)]">
      <button
        type="button"
        aria-label={T.comun.cerrar}
        className="min-h-[48px] grow"
        onClick={bloqueada ? undefined : onCerrar}
      />
      <div ref={hoja} className="hoja-sube flex max-h-[90%] min-h-0 flex-col rounded-t-[28px] bg-[#1A1728] shadow-hoja">
        {/* El asa y el título no se desplazan: con la hoja larga y a medio leer,
            de qué va y cómo se cierra siguen a la vista. */}
        <div {...asa} className="shrink-0 px-5 pt-2.5">
          <div className={`mx-auto h-1.5 w-11 rounded-full ${bloqueada ? 'bg-[#3A3353]/50' : 'bg-[#3A3353]'}`} />
          <div className="flex min-h-[56px] items-center gap-3 pb-1 pt-2">
            <h2 className="min-w-0 grow text-pretty font-display text-[21px] font-semibold leading-[1.2] -tracking-[0.015em]">
              {titulo}
            </h2>
            {!bloqueada && (
              <button
                type="button"
                aria-label={T.comun.cerrar}
                onClick={onCerrar}
                className="pulsable redondo -mr-1.5 !h-9 !w-9"
              >
                <Icono nombre="cerrar" tamano={15} color="#CBC6DF" grosor={2.2} />
              </button>
            )}
          </div>
        </div>
        <div className="con-barra-abajo min-h-0 overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
    </div>
  );
}

/** Cuánto hay que bajar la hoja para que se cierre al soltarla. */
const PX_PARA_CERRAR = 90;

/**
 * Bajar la hoja con el dedo, desde el asa.
 *
 * Se mueve el nodo a mano y no con estado: un render por cada píxel del dedo
 * va a tirones en un teléfono barato. Con una firma en marcha (`bloqueada`) no
 * se mueve, por lo mismo que no se cierra al tocar fuera.
 */
function useArrastre(
  onCerrar: () => void,
  bloqueada: boolean,
): { hoja: React.RefObject<HTMLDivElement | null>; asa: React.HTMLAttributes<HTMLDivElement> & { style: React.CSSProperties } } {
  const hoja = useRef<HTMLDivElement>(null);
  const desde = useRef<number | null>(null);
  const bajado = useRef(0);

  const poner = (px: number, suave: boolean): void => {
    if (!hoja.current) return;
    hoja.current.style.transition = suave ? 'transform 240ms cubic-bezier(.2,.9,.25,1)' : 'none';
    hoja.current.style.transform = px > 0 ? `translateY(${px}px)` : '';
  };
  const soltar = (cerrar: boolean): void => {
    if (desde.current === null) return;
    desde.current = null;
    if (cerrar && bajado.current > PX_PARA_CERRAR) {
      vibrar('ligero');
      onCerrar();
    }
    // También si se cerró: quien la vuelve a abrir la espera en su sitio.
    poner(0, true);
    bajado.current = 0;
  };

  return {
    hoja,
    asa: {
      style: { touchAction: 'none' },
      onPointerDown: (e) => {
        if (bloqueada || (e.target as HTMLElement).closest('button')) return;
        desde.current = e.clientY;
        bajado.current = 0;
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e) => {
        if (desde.current === null) return;
        bajado.current = Math.max(0, e.clientY - desde.current);
        poner(bajado.current, false);
      },
      onPointerUp: () => soltar(true),
      onPointerCancel: () => soltar(false),
    },
  };
}

/** Una fila etiqueta/valor dentro de una tarjeta con borde. */
export function Fila({
  etiqueta,
  pie,
  valor,
  color = 'text-ink',
  destacada = false,
}: {
  etiqueta: string;
  pie?: string;
  valor: ReactNode;
  color?: string;
  destacada?: boolean;
}): React.ReactElement {
  return (
    <div
      className={`flex items-center justify-between gap-3 px-4 py-3.5 ${destacada ? 'bg-monad/10' : ''}`}
    >
      <div className="min-w-0">
        <p className={`text-[14px] ${destacada ? 'font-semibold text-ink' : 'text-ink-2'}`}>
          {etiqueta}
        </p>
        {pie && <p className="mt-0.5 text-[12px] leading-[1.45] text-ink-3">{pie}</p>}
      </div>
      <div className={`shrink-0 text-right text-[14.5px] font-semibold ${color}`}>{valor}</div>
    </div>
  );
}

export function Tarjeta({ children }: { children: ReactNode }): React.ReactElement {
  return (
    <div className="tarjeta mt-4 divide-y divide-[rgba(183,168,252,.1)] overflow-hidden">
      {children}
    </div>
  );
}

export function Nota({ children, tono = 'gris' }: { children: ReactNode; tono?: 'gris' | 'miel' }) {
  // Con su icono: una nota sin él se lee como un párrafo más, y se salta.
  return (
    <div
      className={`mt-3.5 flex items-start gap-2.5 px-3.5 py-3 text-[13px] leading-[1.55] ${
        tono === 'miel' ? 'tarjeta-miel text-[#F1BE68]' : 'pozo text-ink-2'
      }`}
    >
      <Icono nombre="info" tamano={16} color={tono === 'miel' ? '#E9A53A' : '#A39CBD'} grosor={2} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

export function Boton({
  children,
  onClick,
  variante = 'principal',
  disabled = false,
  cargando = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  variante?: 'principal' | 'secundario' | 'peligro' | 'apagado';
  disabled?: boolean;
  /** Firmando, subiendo, esperando: la celda gira junto al texto. */
  cargando?: boolean;
}): React.ReactElement {
  const estilos = {
    principal: 'boton-miel',
    secundario: 'boton-linea',
    peligro: 'boton-peligro',
    apagado: 'boton-linea !text-ink-3',
  }[variante];

  return (
    <button
      type="button"
      onClick={() => {
        // Un toque corto en lo que firma o confirma: se nota que se ha pulsado
        // aunque la respuesta tarde lo que tarda la red.
        if (variante === 'principal' || variante === 'peligro') vibrar('ligero');
        onClick?.();
      }}
      disabled={disabled}
      aria-busy={cargando || undefined}
      className={`pulsable boton boton-grande ${estilos}`}
    >
      {cargando && <Cargando />}
      {children}
    </button>
  );
}
