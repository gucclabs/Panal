/**
 * Lo que se repite en las hojas: la cifra, los botones del final, el «ha salido
 * bien», el «no ha salido», un archivo, un interruptor, las estrellas.
 *
 * Cada hoja las dibujaba a su manera y con otra medida. Con una sola pieza de
 * cada, quien sabe pagar un encargo sabe pagar un trato.
 */

import type { ReactNode } from 'react';
import { nombreDeCadena } from '@/contracts/config';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import { Boton } from '~/componentes/Hoja';
import Segmentos from '~/componentes/Segmentos';
import VistoBueno, { Cargando } from '~/componentes/VistoBueno';
import { vibrar } from '~/lib/tacto';

/** De cuánto dinero va la hoja. Arriba, grande y una sola vez. */
export function Cifra({ importe, simbolo, children }: { importe: string; simbolo: string; children?: ReactNode }): React.ReactElement {
  return (
    <div className="flex flex-col items-center gap-1.5 pb-1 pt-4 text-center">
      <p className="seleccionable max-w-full break-words font-display text-[38px] font-semibold leading-none -tracking-[0.03em]">
        {importe} <span className="text-[19px] tracking-normal text-ink-2">{simbolo}</span>
      </p>
      {children}
    </div>
  );
}

/**
 * Los botones del final, siempre a la vista.
 *
 * En una hoja larga el botón de pagar quedaba dos pantallas más abajo: había
 * que bajar para saber que existía. Aquí se queda pegado al borde y lo demás
 * pasa por detrás. `nota` es lo que falta para poder pulsarlo.
 */
export function Acciones({ children, nota }: { children: ReactNode; nota?: ReactNode }): React.ReactElement {
  return (
    <div className="acciones-hoja">
      {nota && <p className="pb-2.5 text-center text-[12.5px] leading-[1.45] text-ink-3">{nota}</p>}
      <div className="flex gap-2.5">{children}</div>
    </div>
  );
}

/** Ha salido bien, y se ve antes de leerlo. */
export function Exito({ titulo, texto, children }: { titulo: ReactNode; texto?: ReactNode; children?: ReactNode }): React.ReactElement {
  return (
    <div className="flex flex-col items-center pb-2 pt-1 text-center" role="status">
      <VistoBueno />
      <p className="aparecer text-pretty font-display text-[20px] font-semibold leading-tight">{titulo}</p>
      {texto && <p className="aparecer mt-2 max-w-[320px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{texto}</p>}
      {children}
    </div>
  );
}

/** No ha salido, y por qué. */
export function Problema({ children, className = 'mt-3.5' }: { children: ReactNode; className?: string }): React.ReactElement {
  return (
    <div role="alert" className={`tarjeta-terra sacudir flex items-start gap-2.5 px-3.5 py-3 ${className}`}>
      <Icono nombre="info" tamano={16} color="#E0805A" grosor={2.2} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words text-[13px] leading-[1.5] text-[#F0A081]">{children}</div>
    </div>
  );
}

/** `block` porque un `<span>` es en línea y sin él la altura no se aplica. */
export function Interruptor({ encendido }: { encendido: boolean }): React.ReactElement {
  return (
    <span
      aria-hidden
      className={`block h-7 w-[48px] shrink-0 rounded-full p-[3px] transition-colors duration-200 ${encendido ? 'bg-monad' : 'bg-[#3A3353]'}`}
    >
      <span
        className={`block h-[22px] w-[22px] rounded-full bg-white shadow transition-transform duration-200 ${encendido ? 'translate-x-[20px]' : ''}`}
      />
    </span>
  );
}

/** Sí o no, con la fila entera para tocar: una casilla de 16 px no se atina. */
export function Casilla({
  puesta,
  onCambiar,
  titulo,
  pie,
  disabled = false,
}: {
  puesta: boolean;
  onCambiar: (v: boolean) => void;
  titulo: ReactNode;
  pie?: ReactNode;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={puesta}
      disabled={disabled}
      onClick={() => onCambiar(!puesta)}
      className="pulsable flex min-h-[54px] w-full items-center gap-3 px-3.5 py-3 text-left disabled:opacity-50"
    >
      <span className="min-w-0 grow">
        <span className="block text-[14px] font-medium leading-[1.4]">{titulo}</span>
        {pie && <span className="mt-0.5 block text-[12px] leading-[1.45] text-ink-3">{pie}</span>}
      </span>
      <Interruptor encendido={puesta} />
    </button>
  );
}

/** De una a cinco. Grandes, porque se eligen con el pulgar. */
export function Estrellas({
  valor,
  onElegir,
  etiqueta,
  disabled = false,
}: {
  valor: number;
  onElegir: (v: number) => void;
  etiqueta: (v: number) => string;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <div className="flex justify-center gap-1" role="radiogroup">
      {[1, 2, 3, 4, 5].map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          aria-label={etiqueta(v)}
          disabled={disabled}
          onClick={() => {
            vibrar('ligero');
            onElegir(v);
          }}
          className="pulsable flex h-[52px] w-[52px] items-center justify-center"
        >
          <svg
            key={v <= valor ? 'llena' : 'vacia'}
            width="36"
            height="36"
            viewBox="0 0 24 24"
            fill={v <= valor ? '#E9A53A' : 'rgba(183,168,252,.06)'}
            stroke={v <= valor ? '#E9A53A' : '#5B5478'}
            strokeWidth="1.5"
            strokeLinejoin="round"
            className={v <= valor ? 'brotar' : ''}
            aria-hidden
          >
            <path d="M12 3.4l2.7 5.5 6 .9-4.35 4.2 1.03 6-5.38-2.83L6.62 20l1.03-6L3.3 9.8l6-.9z" />
          </svg>
        </button>
      ))}
    </div>
  );
}

/**
 * Un archivo, elegido o por bajar: el mismo en un encargo, un trato, una
 * entrega o una prueba. Con candado y en verde si va cifrado y a trozos.
 */
export function FilaDeArchivo({
  nombre,
  tamano,
  grande = false,
  pie,
  onPulsar,
  onQuitar,
  quitar,
  bajando = false,
  avance = null,
  disabled = false,
}: {
  nombre: string;
  tamano: string;
  grande?: boolean;
  pie?: ReactNode;
  /** Bajarlo. Si no está, la fila no se toca. */
  onPulsar?: () => void;
  onQuitar?: () => void;
  /** Lo que lee el lector de pantalla en el botón de quitar. */
  quitar?: string;
  bajando?: boolean;
  /** De 0 a 1, si se sabe. */
  avance?: number | null;
  disabled?: boolean;
}): React.ReactElement {
  const color = grande ? '#A2B972' : '#A894FF';
  const dentro = (
    <>
      <Celda icono={grande ? 'candado' : onPulsar ? 'bajar' : 'hoja'} color={color} tamano={34} />
      <span className="min-w-0 grow">
        <span className="block truncate text-[13.5px] font-medium">{nombre}</span>
        <span className="block text-[12px] text-ink-3">
          {bajando && avance !== null ? `${Math.floor(avance * 100)} %` : tamano}
          {pie && <> · {pie}</>}
        </span>
      </span>
      {bajando && <Cargando tamano={20} color={color} />}
    </>
  );
  return (
    <div className="pozo relative flex items-center overflow-hidden">
      {onPulsar ? (
        <button
          type="button"
          onClick={onPulsar}
          disabled={disabled}
          className="pulsable flex min-w-0 grow items-center gap-3 px-3 py-2.5 text-left disabled:opacity-60"
        >
          {dentro}
        </button>
      ) : (
        <div className="flex min-w-0 grow items-center gap-3 px-3 py-2.5">{dentro}</div>
      )}
      {onQuitar && (
        <button
          type="button"
          onClick={onQuitar}
          disabled={disabled}
          aria-label={quitar}
          className="pulsable flex h-11 w-11 shrink-0 items-center justify-center disabled:opacity-40"
        >
          <Icono nombre="cerrar" tamano={15} color="#CBC6DF" grosor={2} />
        </button>
      )}
      {bajando && avance !== null && (
        <span
          aria-hidden
          className="absolute bottom-0 left-0 h-[3px] rounded-full transition-[width] duration-300"
          style={{ width: `${Math.floor(avance * 100)}%`, backgroundColor: color }}
        />
      )}
    </div>
  );
}

/** Por dónde va algo que se sube o se baja, de 0 a 1. */
export function Avance({ parte, className = 'mt-2' }: { parte: number; className?: string }): React.ReactElement {
  const pct = Math.min(100, Math.max(0, Math.floor(parte * 100)));
  return (
    <div
      className={`h-2 overflow-hidden rounded-full bg-black/30 ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-[#6A4FF0] to-[#A894FF] transition-[width] duration-500"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Dónde se añaden archivos: un hueco que se llena, no un botón más. */
export function HuecoDeArchivos({
  texto,
  onPulsar,
  disabled = false,
  cargando = false,
}: {
  texto: string;
  onPulsar: () => void;
  disabled?: boolean;
  cargando?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      disabled={disabled}
      className="pulsable tarjeta-hueco flex min-h-[52px] w-full items-center justify-center gap-2.5 px-4 py-3 text-[14px] font-medium text-ink-2 disabled:opacity-50"
    >
      {cargando ? <Cargando /> : <Icono nombre="clip" tamano={17} color="#B7A8FC" grosor={2} />}
      {texto}
    </button>
  );
}

/** Por qué red. Es la misma pregunta al enviar, al recibir y al encargar. */
export function ElegirRed({
  cadenas,
  valor,
  onElegir,
  etiqueta,
  disabled = false,
  className = 'mt-3',
}: {
  cadenas: readonly number[];
  valor: number;
  onElegir: (c: number) => void;
  etiqueta: string;
  disabled?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <div className={className}>
      <p className="etiqueta mb-2">{etiqueta}</p>
      <Segmentos
        etiqueta={etiqueta}
        valor={valor}
        onElegir={onElegir}
        disabled={disabled}
        opciones={cadenas.map((c) => ({ valor: c, texto: nombreDeCadena(c) }))}
      />
    </div>
  );
}

/** Lo que hay que firmar para leer: qué es, por qué se pide y el botón. */
export function AbrirConFirma({
  icono,
  texto,
  boton,
  cargando,
  error,
  onPulsar,
}: {
  icono: NombreIcono;
  texto: ReactNode;
  boton: string;
  cargando: boolean;
  error?: ReactNode;
  onPulsar: () => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col items-center gap-4 pb-4 pt-5 text-center">
      <Celda icono={icono} tamano={72} />
      <p className="max-w-[320px] text-pretty text-[13.5px] leading-[1.6] text-ink-2">{texto}</p>
      <Boton onClick={onPulsar} disabled={cargando} cargando={cargando}>
        {boton}
      </Boton>
      {error && <Problema className="w-full text-left">{error}</Problema>}
    </div>
  );
}

/** Cargando algo que ocupa la hoja entera. */
export function Espera({ texto }: { texto: string }): React.ReactElement {
  return (
    <div className="flex flex-col items-center gap-3.5 py-12" role="status">
      <Cargando tamano={44} color="#A894FF" />
      <p className="text-[13.5px] text-ink-2">{texto}</p>
    </div>
  );
}
