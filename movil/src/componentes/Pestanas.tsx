import { NavLink } from 'react-router-dom';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';
import { COLOR } from '~/lib/colores';
import { vibrar } from '~/lib/tacto';

/**
 * Cinco pestañas. La web tiene nueve rutas; aquí no cabe —ni hace falta— la
 * portada, el enjambre, el protocolo ni el token.
 *
 * «Mi panel» ocupa el sitio de «Archivo» (pedido el 19-dic-2026): es donde una
 * persona acepta y entrega, y donde el dueño de un agente lo registra y lo
 * administra, y estaba repartido en tres filas del menú. «Archivo» pasa al
 * menú, junto al idioma. Su razón para estar a la vista —200 briefs y 60
 * hilos son el tope y pasado eso se pierde lo más viejo sin avisar— se cumple
 * de otra forma: con el archivo casi lleno el botón del menú lleva un punto y
 * los chats un aviso. Un aviso que hay que buscar no es un aviso.
 */
/**
 * Tratos en la barra, donde estaba el tablón (pedido el 12-dic-2026): es lo
 * que hace una persona con otra —acordar, pagar, cobrar— y estaba escondido en
 * el menú. El tablón pasa al mercado (un botón junto al título) y al menú. En
 * la versión sin pagos no hay tratos, así que allí el tablón se queda.
 */
const TODAS: { a: string; clave: 'chats' | 'mercado' | 'tablon' | 'tratos' | 'miPanel' | 'saldo'; icono: NombreIcono }[] = [
  { a: '/chats', clave: 'chats', icono: 'chat' },
  { a: '/mercado', clave: 'mercado', icono: 'mercado' },
  SIN_PAGOS ? { a: '/tablon', clave: 'tablon', icono: 'tablon' } : { a: '/tratos', clave: 'tratos', icono: 'apreton' },
  { a: '/mi-panel', clave: 'miPanel', icono: 'panel' },
  { a: '/saldo', clave: 'saldo', icono: 'cartera' },
];

/** En la versión de Play, sin «Chats»: preguntar a un agente es pagarle. Ver `canal.ts`. */
const PESTANAS = SIN_PAGOS ? TODAS.filter((p) => p.a !== '/chats') : TODAS;

/** La celda del logo en una caja de 52 × 46. */
const CELDA = 'M47 23 36.5 41.2h-21L5 23 15.500 4.800h21z';

export default function Pestanas(): React.ReactElement {
  const T = useTextos();

  return (
    <nav className="pestanas">
      <div>
        {PESTANAS.map((p) => (
          <NavLink
            onClick={() => vibrar('ligero')}
            key={p.a}
            to={p.a}
            className="pulsable flex h-[62px] flex-1 basis-0 flex-col items-center justify-end pb-[9px]"
          >
            {({ isActive }) => (
              <>
                {/* La pestaña puesta es la celda del logo, llena de miel, que
                    asoma por encima de la barra: en una barra oscura, un tono
                    sobre gris es poca diferencia a la primera ojeada. */}
                <span className={`relative flex items-center justify-center ${isActive ? 'h-[46px] w-[52px]' : 'h-[30px] w-[40px]'}`}>
                  {isActive && (
                    <svg viewBox="0 0 52 46" className="brotar absolute inset-0 h-full w-full overflow-visible" aria-hidden>
                      <defs>
                        <linearGradient id="pestana-puesta" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="#F0B24E" />
                          <stop offset="0.5" stopColor={COLOR.miel} />
                          <stop offset="1" stopColor="#CB851C" />
                        </linearGradient>
                      </defs>
                      <g strokeLinejoin="round">
                        <path d={CELDA} fill="#130F24" stroke="#130F24" strokeWidth="11" />
                        <path d={CELDA} fill="#8E5708" stroke="#8E5708" strokeWidth="5" transform="translate(0 2.4)" />
                        <path d={CELDA} fill="url(#pestana-puesta)" stroke="url(#pestana-puesta)" strokeWidth="5" />
                      </g>
                    </svg>
                  )}
                  <Icono
                    nombre={p.icono}
                    tamano={23}
                    color={isActive ? '#FFFFFF' : COLOR.arena2}
                    grosor={isActive ? 2.1 : 1.8}
                    className="relative"
                  />
                </span>
                <span
                  className={`mt-1 whitespace-nowrap text-[clamp(10px,2.95vw,11.5px)] leading-none ${isActive ? 'font-bold text-honey-clara' : 'font-medium text-ink-3'}`}
                >
                  {T.pestanas[p.clave]}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
