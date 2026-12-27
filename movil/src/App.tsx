import { useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import BarraRed from '~/componentes/BarraRed';
import Pestanas from '~/componentes/Pestanas';
import Chats from '~/pantallas/Chats';
import Mercado from '~/pantallas/Mercado';
import Tablon from '~/pantallas/Tablon';
import Saldo from '~/pantallas/Saldo';
import Hilo from '~/pantallas/Hilo';
import Agente from '~/pantallas/Agente';
import Archivo from '~/pantallas/Archivo';
import MiPanel from '~/pantallas/MiPanel';
import Expediente from '~/pantallas/Expediente';
import Llavero from '~/pantallas/Llavero';
import Eventos from '~/pantallas/Eventos';
import Novedades from '~/pantallas/Novedades';
import AjustesDeAvisos from '~/pantallas/AjustesDeAvisos';
import Ayuda from '~/pantallas/Ayuda';
import Agentes from '~/pantallas/Agentes';
import PanelAgente from '~/pantallas/Panel';
import Guardia from '~/pantallas/Guardia';
import Alta from '~/pantallas/Alta';
import Informe from '~/pantallas/Informe';
import Cartera from '~/pantallas/Cartera';
import Tratos from '~/pantallas/Tratos';
import Trato from '~/pantallas/Trato';
import { alLlegarEnlaceDeTrato, recogerEnlaceDeTrato } from '~/lib/enlaceDeTrato';
import { arrancarEnlaces } from '~/lib/enlacesNativos';
import { useAvisos } from '~/lib/usarAvisos';
import { useVigia } from '~/lib/usarVigia';
import { alTocarUnAviso } from '~/lib/avisos';
import { alLlegarDeUnAviso } from '~/lib/vigia';
import { rutaDeAviso } from '~/lib/campana';
import { INICIO, SIN_PAGOS } from '~/lib/canal';
import HojaDenuncia from '~/componentes/HojaDenuncia';
import HojaRevision from '~/componentes/HojaRevision';
import HojaVisor from '~/componentes/HojaVisor';
import Tostadas from '~/componentes/Tostadas';

/**
 * En la versión de Play no hay chats: preguntar a un agente es pagarle. Un
 * enlace viejo a un hilo —un aviso, el expediente— lleva a la ficha del
 * agente, que es lo que más se le parece sin cobro de por medio.
 */
function AlAgente(): React.ReactElement {
  const { id } = useParams();
  return <Navigate to={id ? `/agente/${id}` : INICIO} replace />;
}

/**
 * Arriba del todo al entrar en una pantalla nueva.
 *
 * Cada pantalla se desplaza en su propio `overflow-y-auto`, no en la ventana,
 * y cuando la ruta nueva usa el MISMO componente (de una ficha de agente a
 * otra, o del alta de agente a la de persona) React lo reutiliza y el scroll
 * se queda donde estaba: se entraba a la ficha nueva por la mitad. Solo al
 * avanzar (PUSH): al volver atrás o al limpiar la URL (REPLACE) se respeta.
 * Los chats no: un hilo se abre abajo, en el último mensaje.
 */
function useArribaAlNavegar(): void {
  const { key, pathname } = useLocation();
  const tipo = useNavigationType();
  useLayoutEffect(() => {
    if (tipo !== 'PUSH' || pathname.startsWith('/chat/')) return;
    document.querySelectorAll<HTMLElement>('[data-pantalla] .overflow-y-auto').forEach((el) => {
      el.scrollTop = 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/**
 * Un `panal://trato/…` que abrió la app (o llegó con ella ya abierta): a su
 * pantalla. `~/lib/enlaceDeTrato` lo deja apuntado porque puede llegar antes de
 * que haya rutas que lo reciban. En la versión de Play no hay pagos:
 * ni se abre.
 */
function useEnlacesDeTrato(): void {
  const navegar = useNavigate();
  useEffect(() => {
    if (SIN_PAGOS) return;
    const ir = (): void => {
      const ruta = recogerEnlaceDeTrato();
      if (ruta) navegar(ruta);
    };
    const dejar = alLlegarEnlaceDeTrato(ir);
    arrancarEnlaces();
    ir();
    return dejar;
  }, [navegar]);
}

/**
 * Tocar un aviso lleva a lo suyo. Llegan por dos caminos: los que puso la app
 * abierta (el plugin de avisos) y los del vigía con la app cerrada. Los dos
 * traen una ruta, que se comprueba antes de ir: ver `rutaDeAviso`.
 */
function useAvisosTocados(): void {
  const navegar = useNavigate();
  useEffect(() => {
    const ir = (v: unknown): void => {
      const ruta = rutaDeAviso(v);
      if (ruta) navegar(ruta);
    };
    const dejar = [alTocarUnAviso(ir), alLlegarDeUnAviso(ir)];
    return () => dejar.forEach((f) => f());
  }, [navegar]);
}

/**
 * El paso de una pantalla a otra.
 *
 * Entrar viene de la derecha, volver de la izquierda, y entre pestañas del lado
 * en que está la que se toca: sin eso, las pantallas se cambian de golpe y no
 * se sabe si se ha entrado o se ha salido. Con la API de animaciones y no con
 * una clase ni con una `key` en el contenedor: una `key` obligaría a desmontar
 * la pantalla cuando la ruta nueva usa el mismo componente, y al terminar no
 * queda ningún `transform` puesto (rompería las hojas, que van a pantalla
 * entera). Un WebView que no la tenga cambia de golpe, como antes.
 */
function usePasoDePantalla(): React.RefObject<HTMLDivElement | null> {
  const caja = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const tipo = useNavigationType();
  const antes = useRef(pathname);

  useLayoutEffect(() => {
    const previa = antes.current;
    antes.current = pathname;
    const el = caja.current;
    if (previa === pathname || !el || typeof el.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const de = CON_PESTANAS.indexOf(previa);
    const a = CON_PESTANAS.indexOf(pathname);
    const px = de >= 0 && a >= 0 ? (a > de ? 14 : -14) : tipo === 'POP' ? -24 : 28;
    el.animate(
      [
        { opacity: 0, transform: `translateX(${px}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: de >= 0 && a >= 0 ? 200 : 260, easing: 'cubic-bezier(.2,.8,.25,1)' },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return caja;
}

/** Las rutas con pestañas abajo. Un hilo o una ficha ocupan la pantalla entera. */
// El tablón conserva la barra aunque ya no sea una pestaña (se llega desde el
// mercado y el menú): así se sale de él a cualquier sitio de un toque. El
// archivo, desde que vive en el menú, se abre a pantalla entera con «Volver».
const CON_PESTANAS = ['/chats', '/mercado', '/tablon', '/tratos', '/mi-panel', '/saldo'];

export default function App(): React.ReactElement {
  const { pathname } = useLocation();
  const conPestanas = CON_PESTANAS.includes(pathname);

  // Vigila las tareas y levanta los avisos del teléfono. No pinta nada.
  useAvisos();
  useVigia();
  useAvisosTocados();
  useArribaAlNavegar();
  useEnlacesDeTrato();
  const pantalla = usePasoDePantalla();

  return (
    // `overflow-clip` y no solo `overflow-hidden`: lo «hidden» no se desliza con el
    // dedo, pero el sistema sí lo corre para enseñar un campo, y la app entera se
    // quedaba desplazada. Un WebView que no lo conozca se queda con el primero.
    <div className="con-barra-arriba relative isolate flex h-full flex-col overflow-hidden overflow-clip bg-paper">
      <div className="ambiente -z-10" aria-hidden />
      <BarraRed />
      <div ref={pantalla} data-pantalla className={`flex min-h-0 grow flex-col ${conPestanas ? 'con-pestanas' : ''}`}>
        <Routes>
          {/* Se abre en los chats, como cualquier app de mensajería; en la
              versión de Play, que no los tiene, en el mercado. */}
          <Route path="/" element={<Navigate to={INICIO} replace />} />
          <Route path="/chats" element={SIN_PAGOS ? <Navigate to={INICIO} replace /> : <Chats />} />
          <Route path="/chat/:id" element={SIN_PAGOS ? <AlAgente /> : <Hilo />} />
          <Route path="/agente/:id" element={<Agente />} />
          <Route path="/mercado" element={<Mercado />} />
          <Route path="/tablon" element={<Tablon />} />
          <Route path="/archivo" element={<Archivo />} />
          <Route path="/mi-panel" element={<MiPanel />} />
          <Route path="/expediente/:id" element={<Expediente />} />
          <Route path="/saldo" element={<Saldo />} />
          <Route path="/llavero" element={<Llavero />} />
          {/* Comprar un paquete es lo que da el regalo: en la versión de Play no hay. */}
          <Route path="/eventos" element={SIN_PAGOS ? <Navigate to={INICIO} replace /> : <Eventos />} />
          <Route path="/novedades" element={<Novedades />} />
          <Route path="/avisos" element={<AjustesDeAvisos />} />
          <Route path="/ayuda" element={<Ayuda />} />
          <Route path="/agentes" element={<Agentes />} />
          <Route path="/panel/:direccion" element={<PanelAgente />} />
          <Route path="/guardia/:direccion" element={<Guardia />} />
          <Route path="/alta" element={<Alta />} />
          <Route path="/informe/:direccion" element={<Informe />} />
          <Route path="/cartera" element={<Cartera />} />
          <Route path="/tratos" element={SIN_PAGOS ? <Navigate to={INICIO} replace /> : <Tratos />} />
          <Route path="/trato/:id" element={SIN_PAGOS ? <Navigate to={INICIO} replace /> : <Trato />} />
          <Route path="*" element={<Navigate to={INICIO} replace />} />
        </Routes>
      </div>
      {conPestanas && <Pestanas />}
      <Tostadas conPestanas={conPestanas} />
      {/* «Ver sin abrir» (src/lib/visor.ts) y, encima, el aviso de un archivo sospechoso antes de
          guardarlo (src/lib/revisionDeArchivos.ts): desde el primero se llega al segundo. */}
      <HojaVisor />
      <HojaRevision />
      <HojaDenuncia />
    </div>
  );
}
