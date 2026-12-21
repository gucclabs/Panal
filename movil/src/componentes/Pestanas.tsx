import { NavLink } from 'react-router-dom';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import { HEX } from '~/componentes/Celda';
import { useTextos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';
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

export default function Pestanas(): React.ReactElement {
  const T = useTextos();

  return (
    <nav className="con-barra-abajo relative flex shrink-0 border-t border-[rgba(183,168,252,.12)] bg-[#13101D] px-1.5 pt-1.5">
      {PESTANAS.map((p) => (
        <NavLink
          onClick={() => vibrar('ligero')}
          key={p.a}
          to={p.a}
          className="pulsable tocable flex flex-1 basis-0 flex-col items-center gap-0.5 py-1"
        >
          {({ isActive }) => (
            <>
              {/* La pestaña activa es una celda llena, no solo otro color: en una
                  barra oscura, un tono sobre gris es poca diferencia a la
                  primera ojeada. En violeta, que es «dónde estás»; la miel se
                  queda para el botón de cada pantalla. */}
              <span className="relative flex h-[34px] w-[38px] items-center justify-center">
                {isActive && (
                  <svg viewBox="0 0 40 40" className="brotar absolute -inset-[3px] h-[40px] w-[44px]" aria-hidden>
                    <defs>
                      <linearGradient id="pestana-puesta" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stopColor="#9B87FF" />
                        <stop offset="1" stopColor="#5F45E0" />
                      </linearGradient>
                    </defs>
                    <polygon points={HEX} fill="url(#pestana-puesta)" stroke="url(#pestana-puesta)" strokeWidth="2" strokeLinejoin="round" />
                  </svg>
                )}
                <Icono
                  nombre={p.icono}
                  tamano={isActive ? 19 : 22}
                  color={isActive ? '#FFFFFF' : '#A39CBD'}
                  grosor={isActive ? 2 : 1.7}
                  className="relative"
                />
              </span>
              <span className={`whitespace-nowrap text-[clamp(10px,2.95vw,11px)] font-semibold ${isActive ? 'text-monad-mist' : 'text-ink-3'}`}>
                {T.pestanas[p.clave]}
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
