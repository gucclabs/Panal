import Icono from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { HEX } from '~/componentes/Celda';
import { COLOR, letraSobre } from '~/lib/colores';
import { ESTADOS } from '~/lib/estados';

export type EstadoDePaso = 'hecho' | 'actual' | 'falta' | 'problema';

export interface PasoDelCamino {
  clave: string;
  texto: string;
  estado: EstadoDePaso;
  /** Su dibujo. Si lo llevan, cada paso es una pieza y no una celda con su número. */
  pieza?: NombrePieza;
}

/**
 * Por dónde va algo, en celdas de panal unidas.
 *
 * Había tres dibujos para lo mismo: círculos numerados en un trato, círculos
 * con rayas en el expediente y tres barras en el chat. Aquí hay uno: la celda
 * llena es lo hecho, la que late es donde está, la vacía es lo que falta. Lo
 * usa todo lo que tiene pasos, y se lee sin leer.
 *
 * `compacto` es el del chat, donde va dentro de una tarjeta pequeña.
 */
export default function CaminoPanal({
  pasos,
  color = ESTADOS.enCurso.color,
  etiqueta,
  compacto = false,
}: {
  pasos: PasoDelCamino[];
  /** El de lo ya hecho: cambia a blanco cuando termina, a gris si se deshizo. */
  color?: string;
  etiqueta?: string;
  compacto?: boolean;
}): React.ReactElement {
  return (
    <ol className="flex items-start" aria-label={etiqueta}>
      {pasos.map((p, i) => {
        const tono = p.estado === 'problema' ? ESTADOS.disputa.color : color;
        const lleno = p.estado === 'hecho' || p.estado === 'problema';
        const siguiente = pasos[i + 1];
        const unido = lleno && siguiente !== undefined && siguiente.estado !== 'falta';
        const lado = p.pieza && !compacto ? 46 : compacto ? 27 : 36;
        return (
          <li
            key={p.clave}
            className="relative flex min-w-0 flex-1 basis-0 flex-col items-center"
            aria-current={p.estado === 'actual' ? 'step' : undefined}
          >
            {siguiente && (
              <span
                aria-hidden
                className="absolute left-1/2 h-[4px] w-full overflow-hidden rounded-full bg-falta"
                style={{ top: lado / 2 - 2 }}
              >
                <span
                  className="block h-full w-full origin-left transition-transform duration-500"
                  style={{
                    background: `linear-gradient(90deg, ${tono}, ${siguiente.estado === 'problema' ? ESTADOS.disputa.color : color})`,
                    transform: unido ? 'none' : 'scaleX(0)',
                  }}
                />
              </span>
            )}
            {p.pieza && !compacto ? (
              <PasoConPieza paso={p} pieza={p.pieza} lado={lado} color={tono} orden={i} />
            ) : (
              <PasoEnCelda paso={p} lado={lado} color={tono} orden={i} />
            )}
            <span
              className={`mt-1.5 w-full text-center leading-[1.25] [overflow-wrap:normal] ${pasos.length > 4 ? '' : 'px-0.5'} ${
                compacto ? 'text-[10.5px]' : 'text-[clamp(10px,3.05vw,11px)]'
              } ${p.estado === 'falta' ? 'text-ink-3' : 'font-semibold'}`}
              style={p.estado === 'falta' ? undefined : { color: p.estado === 'hecho' ? COLOR.tinta : p.estado === 'actual' ? COLOR.dorado : tono }}
            >
              {p.texto}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** El paso con su número, o con su marca si ya está hecho. */
function PasoEnCelda({ paso: p, lado, color, orden }: { paso: PasoDelCamino; lado: number; color: string; orden: number }): React.ReactElement {
  const lleno = p.estado === 'hecho' || p.estado === 'problema';
  return (
    <span
      key={p.estado}
      className={`relative z-[1] flex items-center justify-center ${lleno ? 'brotar' : ''}`}
      style={{ width: lado, height: lado, animationDelay: `${orden * 70}ms` }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {p.estado === 'actual' && <polygon points={HEX} fill="none" stroke={COLOR.dorado} strokeWidth="2.4" className="onda" />}
        <polygon
          points={HEX}
          fill={lleno ? color : p.estado === 'actual' ? '#2D2449' : '#1C1634'}
          stroke={lleno ? color : p.estado === 'actual' ? COLOR.dorado : COLOR.falta}
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </svg>
      {lleno ? (
        <Icono
          nombre={p.estado === 'problema' ? ESTADOS.disputa.icono : 'check'}
          tamano={Math.round(lado * 0.5)}
          color={letraSobre(color)}
          grosor={p.estado === 'problema' ? 2.3 : 3.2}
          className="relative"
        />
      ) : (
        <span className="relative font-sans font-bold tabular-nums" style={{ fontSize: lado * 0.37, color: p.estado === 'actual' ? COLOR.dorado : COLOR.arena2 }}>
          {orden + 1}
        </span>
      )}
    </span>
  );
}

/**
 * El paso con su dibujo: entero lo que ya pasó y donde está, apagado lo que
 * falta. La marca de «hecho» va en una celdilla en la esquina.
 */
function PasoConPieza({
  paso: p,
  pieza,
  lado,
  color,
  orden,
}: {
  paso: PasoDelCamino;
  pieza: NombrePieza;
  lado: number;
  color: string;
  orden: number;
}): React.ReactElement {
  const hecho = p.estado === 'hecho' || p.estado === 'problema';
  return (
    <span
      key={p.estado}
      className={`relative z-[1] flex items-center justify-center ${p.estado === 'falta' ? '' : 'brotar'}`}
      style={{ width: lado, height: lado, animationDelay: `${orden * 80}ms` }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {p.estado === 'actual' && <polygon points={HEX} fill="none" stroke={COLOR.dorado} strokeWidth="1.8" className="onda" />}
        <polygon
          points={HEX}
          fill={p.estado === 'falta' ? '#1C1634' : '#2D2449'}
          stroke={p.estado === 'actual' ? COLOR.dorado : hecho ? color : COLOR.falta}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
      <Pieza nombre={p.estado === 'problema' ? 'disputa' : pieza} tamano={Math.round(lado * 0.72)} className={`relative ${p.estado === 'falta' ? 'opacity-35' : ''}`} />
    </span>
  );
}
