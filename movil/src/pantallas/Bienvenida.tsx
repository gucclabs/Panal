import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import { IDIOMAS, cambiarIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';
import AvisoTerminos from '~/componentes/AvisoTerminos';

/**
 * Lo primero que se ve, y solo la primera vez.
 *
 * QUÉ HABÍA ANTES. La app abría directamente en los chats, y allí, sin wallet,
 * salía un botón de conectar que llevaba a una hoja con dos caminos mezclados
 * —la wallet de este teléfono y la de fuera— más una lista de aplicaciones que
 * quizá no están instaladas. Quien abría Panal por primera vez tenía que
 * decidir entre cinco cosas antes de entender qué era ninguna de ellas.
 *
 * AQUÍ SOLO HAY DOS, y son las dos únicas que existen de verdad: crear una
 * wallet, o traer la que ya tienes. No hay «saltar», y no es por insistir:
 * sin wallet no hay dirección, sin dirección no hay saldo y sin saldo no se
 * puede hablar con un agente ni encargarle nada. Un botón para entrar sin
 * wallet llevaría a una app entera en la que no se puede hacer nada, que es
 * exactamente lo que pasaba.
 *
 * LA WALLET DE FUERA NO SALE AQUÍ. Conectar una wallet que ya usas es lo que
 * hace falta para ADMINISTRAR un agente —el registro on-chain actúa sobre quien
 * firma, así que hay que firmar con la del agente— y esa es una decisión de
 * quien ya tiene un agente montado, no de quien acaba de instalar la app. Vive
 * donde se necesita, en «Tus agentes».
 *
 * EL IDIOMA, ANTES DE NADA. Es la única pantalla donde ponerlo importa de
 * verdad: si no se entiende esto, no se entiende ninguna de las dos opciones,
 * y el menú donde se cambia está detrás de justo la pantalla que no se puede
 * pasar.
 */
export default function Bienvenida({
  onCrear,
  onTraer,
}: {
  onCrear: () => void;
  onTraer: () => void;
}): React.ReactElement {
  const T = useTextos();
  const idioma = useIdioma();

  return (
    <div className="fixed inset-0 z-50 isolate flex flex-col overflow-y-auto bg-paper">
      <div className="ambiente" aria-hidden />
      <div className="con-barra-arriba relative flex shrink-0 justify-end px-4 pt-3">
        {/* Sin desplegable: son cuatro, caben, y un menú aquí sería una
            pantalla más antes de la primera. */}
        <div className="flex gap-0.5 rounded-full bg-black/25 p-1 shadow-[inset_0_0_0_1px_rgba(183,168,252,.1)]">
          {IDIOMAS.map((i) => (
            <button
              key={i.codigo}
              type="button"
              onClick={() => cambiarIdioma(i.codigo)}
              aria-pressed={i.codigo === idioma}
              className={`pulsable tocable min-w-[44px] rounded-full px-3 text-[13px] font-semibold uppercase tracking-[0.03em] ${
                i.codigo === idioma ? 'bg-monad text-white' : 'text-ink-2'
              }`}
            >
              {i.codigo}
            </button>
          ))}
        </div>
      </div>

      {/* Sin `min-h-0`: con él, en un teléfono bajo el bloque se encoge por
          debajo de su contenido y `justify-center` lo desborda por ARRIBA, donde
          no se puede desplazar: el principio queda cortado bajo la barra de
          arriba. Sin él, el bloque mide al menos lo que su contenido y la
          pantalla se desplaza desde arriba; si cabe, sigue centrado igual. */}
      <div className="en-cascada relative flex grow flex-col justify-center px-6 pb-7 pt-3">
        <Marca />

        <h1 className="mt-5 shrink-0 text-balance text-center font-display text-[30px] font-semibold leading-[1.12] -tracking-[0.025em]">
          {T.bienvenida.titulo}
        </h1>
        <p className="mt-2.5 shrink-0 text-pretty text-center text-[14.5px] leading-[1.6] text-ink-2">
          {T.bienvenida.texto}
        </p>

        <div className="tarjeta mt-6 shrink-0 divide-y divide-[rgba(183,168,252,.1)] overflow-hidden">
          {/* En la versión de Play no se contrata ni se paga a un agente (ver
              `canal.ts`): la bienvenida cuenta lo que sí se hace allí. */}
          <Linea icono={SIN_PAGOS ? 'bolsa' : 'chat'} texto={SIN_PAGOS ? T.bienvenida.venderPlay : T.bienvenida.hablar} />
          <Linea icono="candado" texto={SIN_PAGOS ? T.bienvenida.cobrarPlay : T.bienvenida.encargar} />
          <Linea icono="llave" texto={T.bienvenida.tuya} />
        </div>

        <p className="mt-7 shrink-0 text-center text-[13.5px] font-medium text-ink-2">{T.bienvenida.paraEmpezar}</p>

        <button
          type="button"
          onClick={onCrear}
          className="pulsable boton boton-miel boton-grande mt-3 shrink-0"
        >
          <Icono nombre="mas" tamano={18} color="#14111E" grosor={2} />
          {T.bienvenida.crear}
        </button>
        <p className="mt-2 shrink-0 text-center text-[12.5px] leading-[1.45] text-ink-3">
          {T.bienvenida.crearPie}
        </p>

        <button
          type="button"
          onClick={onTraer}
          className="pulsable boton boton-linea boton-grande mt-4 shrink-0"
        >
          <Icono nombre="bajar" tamano={18} color="#CBC6DF" grosor={1.9} />
          {T.bienvenida.traer}
        </button>
        <p className="mt-2 shrink-0 text-center text-[12.5px] leading-[1.45] text-ink-3">
          {T.bienvenida.traerPie}
        </p>

        <p className="mt-6 shrink-0 text-pretty text-center text-[12px] leading-[1.55] text-ink-3">
          {T.bienvenida.pie}
        </p>
        <AvisoTerminos texto={T.bienvenida.aceptas} T={T} className="con-barra-abajo mt-2 shrink-0" />
      </div>
    </div>
  );
}

function Linea({
  icono,
  texto,
}: {
  icono: 'chat' | 'bolsa' | 'candado' | 'llave';
  texto: string;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <Celda icono={icono} tamano={36} />
      <p className="text-[13.5px] leading-[1.45] text-ink-2">{texto}</p>
    </div>
  );
}

/** El panal lleno, no el vacío de la pantalla de arranque: aquí se entra. */
function Marca(): React.ReactElement {
  // Vértice arriba, así que las vecinas caen a 32 de lado y a 16/27 en
  // diagonal: con otras cuentas las celdas se pisaban y se notaba.
  const celdas: [number, number, boolean][] = [
    [-16, -27, true],
    [16, -27, false],
    [32, 0, true],
    [16, 27, false],
    [-16, 27, true],
    [-32, 0, false],
  ];
  return (
    <div className="flex shrink-0 justify-center">
      {/* El viewBox sale de las coordenadas, no a ojo: las celdas van de
          x −28 a 68 y de y −25 a 65. */}
      <svg width="132" height="124" viewBox="-32 -29 104 98" fill="none" aria-hidden className="overflow-visible">
        <defs>
          <radialGradient id="marca-halo">
            <stop offset="0" stopColor="#836EF9" stopOpacity="0.42" />
            <stop offset="1" stopColor="#836EF9" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="marca-miel" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F7C76B" />
            <stop offset="1" stopColor="#D8851A" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="78" fill="url(#marca-halo)" />
        {/* Se llena de fuera adentro: el centro, que es la marca, el último. */}
        {celdas.map(([x, y, llena], i) => (
          <g key={`${x},${y}`} transform={`translate(${x},${y})`}>
            <polygon
              className="brotar"
              style={{ animationDelay: `${120 + i * 70}ms`, transformBox: 'fill-box', transformOrigin: 'center' }}
              points="20,2 36,11 36,29 20,38 4,29 4,11"
              fill={llena ? 'rgba(233,165,58,.2)' : 'rgba(131,110,249,.1)'}
              stroke={llena ? '#E9A53A' : '#5B4E92'}
              strokeWidth="1.3"
            />
          </g>
        ))}
        <polygon
          className="brotar"
          style={{ animationDelay: '560ms', transformBox: 'fill-box', transformOrigin: 'center' }}
          points="20,2 36,11 36,29 20,38 4,29 4,11"
          fill="url(#marca-miel)"
          stroke="#F7C76B"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
