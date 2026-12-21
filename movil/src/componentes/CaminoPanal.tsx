import Icono from '~/componentes/Icono';
import { HEX } from '~/componentes/Celda';
import { ESTADOS } from '~/lib/estados';

export type EstadoDePaso = 'hecho' | 'actual' | 'falta' | 'problema';

export interface PasoDelCamino {
  clave: string;
  texto: string;
  estado: EstadoDePaso;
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
  /** El de lo ya hecho: cambia a verde cuando termina, a gris si se deshizo. */
  color?: string;
  etiqueta?: string;
  compacto?: boolean;
}): React.ReactElement {
  const lado = compacto ? 26 : 34;
  return (
    <ol className="flex items-start" aria-label={etiqueta}>
      {pasos.map((p, i) => {
        const tono = p.estado === 'problema' ? ESTADOS.disputa.color : color;
        const lleno = p.estado === 'hecho' || p.estado === 'problema';
        const siguiente = pasos[i + 1];
        const unido = lleno && siguiente !== undefined && siguiente.estado !== 'falta';
        return (
          <li
            key={p.clave}
            className="relative flex min-w-0 flex-1 basis-0 flex-col items-center"
            aria-current={p.estado === 'actual' ? 'step' : undefined}
          >
            {siguiente && (
              <span
                aria-hidden
                className="absolute left-1/2 h-[3px] w-full overflow-hidden rounded-full"
                style={{ top: lado / 2 - 1.5, background: 'rgba(183,168,252,.16)' }}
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
            <span
              key={p.estado}
              className={`relative z-[1] flex items-center justify-center ${lleno ? 'brotar' : ''}`}
              style={{ width: lado, height: lado, animationDelay: `${i * 70}ms` }}
            >
              <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
                {p.estado === 'actual' && <polygon points={HEX} fill="none" stroke={color} strokeWidth="2" className="onda" />}
                <polygon
                  points={HEX}
                  fill={lleno ? tono : p.estado === 'actual' ? '#221C3A' : '#1B1828'}
                  stroke={lleno || p.estado === 'actual' ? tono : '#443C60'}
                  strokeWidth={p.estado === 'actual' ? 2.6 : 2}
                  strokeLinejoin="round"
                />
              </svg>
              {lleno ? (
                <Icono
                  nombre={p.estado === 'problema' ? ESTADOS.disputa.icono : 'check'}
                  tamano={Math.round(lado * 0.46)}
                  color="#14111E"
                  grosor={p.estado === 'problema' ? 2.2 : 3}
                  className="relative"
                />
              ) : (
                <span
                  className="relative font-display font-semibold"
                  style={{ fontSize: lado * 0.36, color: p.estado === 'actual' ? color : '#8F88AA' }}
                >
                  {i + 1}
                </span>
              )}
            </span>
            <span
              className={`mt-1.5 w-full px-0.5 text-center leading-[1.25] ${compacto ? 'text-[10.5px]' : 'text-[11px]'} ${
                p.estado === 'falta' ? 'text-ink-3' : 'font-semibold'
              }`}
              style={p.estado === 'falta' ? undefined : { color: p.estado === 'hecho' ? '#F2EFFA' : tono, overflowWrap: 'break-word' }}
            >
              {p.texto}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
