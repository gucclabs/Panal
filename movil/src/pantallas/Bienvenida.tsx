import Frase from '~/componentes/Frase';
import Icono from '~/componentes/Icono';
import { IDIOMAS, cambiarIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';
import AvisoCopia from '~/componentes/AvisoCopia';
import AvisoTerminos from '~/componentes/AvisoTerminos';
import { COLOR } from '~/lib/colores';
import Pieza, { Abeja } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';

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
        <div className="flex gap-0.5 rounded-full bg-[#0F0C1B] p-1 shadow-[inset_0_0_0_1px_rgba(183,168,252,.2)]">
          {IDIOMAS.map((i) => (
            <button
              key={i.codigo}
              type="button"
              onClick={() => cambiarIdioma(i.codigo)}
              aria-pressed={i.codigo === idioma}
              className={`pulsable tocable min-w-[44px] rounded-full px-3 text-[13px] font-bold uppercase tracking-[0.03em] ${
                i.codigo === idioma ? 'puesta text-white' : 'text-ink-2'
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
      <div className="relative flex grow flex-col justify-center px-5 pb-7 pt-1">
        <Escenario />

        <h1 className="titulo-pantalla mt-2 shrink-0 text-balance text-center !text-[34px]">
          <Frase texto={T.bienvenida.titulo} />
        </h1>
        <p className="mt-2 shrink-0 text-pretty text-center text-[14.5px] leading-[1.55] text-ink-2">{T.bienvenida.texto}</p>

        <AvisoCopia className="mt-4" />

        {/* Lo que se viene a hacer, antes que las explicaciones: en un teléfono
            bajo los dos botones quedaban por debajo de lo que se ve. */}
        <button type="button" onClick={onCrear} className="pulsable boton boton-miel boton-grande mt-5 shrink-0">
          <Icono nombre="mas" tamano={18} grosor={2.8} />
          {T.bienvenida.crear}
        </button>
        <p className="mt-2 shrink-0 text-pretty text-center text-[12.5px] leading-[1.45] text-ink-3">{T.bienvenida.crearPie}</p>

        <button type="button" onClick={onTraer} className="pulsable boton boton-linea boton-grande mt-3.5 shrink-0">
          <Icono nombre="bajar" tamano={18} color={COLOR.mielClara} grosor={2.4} />
          {T.bienvenida.traer}
        </button>
        <p className="mt-2 shrink-0 text-pretty text-center text-[12.5px] leading-[1.45] text-ink-3">{T.bienvenida.traerPie}</p>

        <div className="tarjeta mt-6 shrink-0 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
          {/* En la versión de Play no se contrata ni se paga a un agente (ver
              `canal.ts`): la bienvenida cuenta lo que sí se hace allí. */}
          <Linea pieza={SIN_PAGOS ? 'mercado' : 'chat'} texto={SIN_PAGOS ? T.bienvenida.venderPlay : T.bienvenida.hablar} />
          <Linea pieza="garantia" texto={SIN_PAGOS ? T.bienvenida.cobrarPlay : T.bienvenida.encargar} />
          <Linea pieza="candado" texto={T.bienvenida.tuya} />
        </div>

        <p className="mt-6 shrink-0 text-pretty text-center text-[12px] leading-[1.55] text-ink-3">
          {T.bienvenida.pie}
        </p>
        <AvisoTerminos texto={T.bienvenida.aceptas} T={T} className="con-barra-abajo mt-2 shrink-0" />
      </div>
    </div>
  );
}

function Linea({ pieza, texto }: { pieza: NombrePieza; texto: string }): React.ReactElement {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <Pieza nombre={pieza} tamano={50} />
      <p className="text-[13.5px] leading-[1.45] text-ink-2">{texto}</p>
    </div>
  );
}

/**
 * El panal de la bienvenida: quien pide y quien trabaja, con el dinero en la
 * celda de en medio, la suya con candado y la abeja volando por encima.
 *
 * Es la única pantalla con una escena entera, y se ve una vez. Mide lo que deja
 * la pantalla, para que los dos botones quepan siempre debajo.
 */
function Escenario(): React.ReactElement {
  return (
    <div className="relative mx-auto mt-[clamp(2px,2.6vh,26px)] w-[min(100%,46vh)] shrink-0">
      <span
        aria-hidden
        className="absolute -inset-x-[14%] -inset-y-[10%] rounded-full bg-[radial-gradient(closest-side,rgba(142,107,255,.55),rgba(106,79,240,.18)_58%,transparent)]"
      />
      <img
        src="/piezas/bienvenida.webp"
        alt=""
        width={1080}
        height={824}
        draggable={false}
        className="posarse pointer-events-none relative h-auto w-full select-none"
      />
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-[9%] flex justify-center">
        <Abeja tamano={78} className="revolotear" />
      </span>
    </div>
  );
}
