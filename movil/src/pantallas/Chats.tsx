import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { useMyTasks } from '@/hooks/useMyTasks';
import { marcaDe, usePanalAgents } from '@/hooks/usePanalAgents';
import { listarHilos } from '@/lib/historial';
import { encargosDelCliente, fusionarBandeja, ESTADO } from '@/lib/conversaciones';
import type { ResumenConversacion } from '@/lib/conversaciones';
import { currencySymbol } from '@/contracts/config';
import { getTaskBrief } from '@/lib/taskBriefs';
import { CabeceraPestana } from '~/componentes/Cabecera';
import Cuadro from '~/componentes/Cuadro';
import Enlace from '~/componentes/Enlace';
import Sello from '~/componentes/Sello';
import type { EstadoVisual } from '~/lib/estados';
import { rutaDelExpediente } from '~/lib/rutasDeEncargo';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import Arranque from '~/pantallas/Arranque';
import { cuando as formatoCuando } from '~/lib/formato';
import Campana from '~/componentes/Campana';
import Menu from '~/componentes/Menu';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { numeroVisible } from '@/lib/escrow';
import { salud } from '@/lib/expedientes';

/**
 * La bandeja. Es la pantalla de inicio de la app, como en cualquier
 * mensajería.
 *
 * Mezcla lo que hablaste (local, x402) con lo que encargaste (la cadena,
 * escrow) en UNA lista por agente. Son los dos modelos del protocolo y para
 * quien los usa es la misma conversación; separarlos en dos pantallas fue el
 * error que ya se corrigió en la web.
 *
 * El trabajo de fusionar no está aquí: es `fusionarBandeja`, compartido con la
 * web y probado en Node.
 */
export default function Chats(): React.ReactElement {
  const { address, connected } = useWallet();
  const T = useTextos();
  const { tasks } = useMyTasks();

  /**
   * Dirección → nombre y logo, para poner en la bandeja a quién le hablas: con
   * su cara, la misma del mercado, se encuentra una conversación sin leer.
   *
   * Sale del MISMO `usePanalAgents` que el mercado, y eso importa: es una sola
   * petición al catálogo del indexador, compartida por react-query entre las
   * dos pantallas. Una lectura por fila habría sido una llamada al RPC por cada
   * conversación, y en la pantalla de inicio de la app.
   *
   * Un agente que no esté en el catálogo —recién dado de alta, o dado de baja—
   * se queda con su dirección acortada, que es lo que había antes. Es una
   * bandeja: preferible una fila con la dirección que una fila vacía.
   */
  const { agents } = usePanalAgents();
  const nombres = useMemo(() => {
    const m = new Map<string, { nombre: string; logo?: string }>();
    for (const a of agents) m.set(a.workerAddress.toLowerCase(), { nombre: a.name, logo: marcaDe(a).logo });
    return m;
  }, [agents]);

  const conversaciones = useMemo<ResumenConversacion[]>(() => {
    if (!address) return [];
    const encargos = encargosDelCliente(tasks, currencySymbol, getTaskBrief);
    return fusionarBandeja(listarHilos(address), encargos);
  }, [address, tasks]);

  // Se mira con las tareas, como el archivo: son las nuevas las que traen briefs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lleno = useMemo(() => salud(), [tasks]);

  const porRevisar = useMemo(
    () => conversaciones.flatMap((c) => (esperaRevision(c) && c.adelanto.clase === 'encargo' ? [{ encargo: c.adelanto.encargo.id }] : [])),
    [conversaciones],
  );

  if (!connected || conversaciones.length === 0) return <Arranque />;

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana titulo={T.chats.titulo}>
        <Campana />
        <Menu />
        <Link
          to="/mercado"
          aria-label={T.chats.buscarAgente}
          className="pulsable redondo redondo-miel text-white"
        >
          <Icono nombre="mas" tamano={20} grosor={2.8} />
        </Link>
      </CabeceraPestana>

      <ul className="rueda en-cascada flex min-h-0 grow flex-col gap-2.5 overflow-y-auto px-4 pb-4">
        {/* Lo entregado que espera un visto bueno: es lo único de esta lista que
            tiene reloj —pasada la revisión, quien lo hizo puede cobrarlo sin
            preguntar— y se perdía entre las demás conversaciones. */}
        {porRevisar.length > 0 && (
          <li>
            <Cuadro
              pieza="entrega"
              lado={122}
              debajo={
                <Link to={rutaDelExpediente(porRevisar[0].encargo, 'entrega')} className="pulsable boton boton-grande boton-lechuga mt-3">
                  {T.chats.verEntrega}
                </Link>
              }
            >
              <p className="cifra text-[44px] leading-none">{porRevisar.length}</p>
              <p className="mt-1.5 font-display text-[18px] font-semibold leading-tight -tracking-[0.015em] text-ink">
                {T.chats.porRevisar(porRevisar.length)}
              </p>
              <p className="mt-1.5 text-pretty text-[13px] leading-[1.45]">{T.chats.porRevisarPie}</p>
            </Cuadro>
          </li>
        )}

        {/* El archivo casi lleno, dicho aquí: desde que no es una pestaña, es la
            pantalla que se abre siempre la que tiene que avisar. Pasado el tope
            se pierden los briefs más viejos sin preguntar. */}
        {lleno.apretado && (
          <li>
            <Enlace
              a="/archivo"
              tono="miel"
              pieza="archivo"
              titulo={T.chats.archivoLlenoTitulo}
              pie={T.chats.archivoLlenoTexto(lleno.briefs, lleno.briefsTope)}
            />
          </li>
        )}

        {conversaciones.map((c) => (
          <li key={c.agente}>
            <Fila
              conversacion={c}
              nombre={nombres.get(c.agente.toLowerCase())?.nombre ?? null}
              logo={nombres.get(c.agente.toLowerCase())?.logo}
              T={T}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lo último de esa conversación es una entrega que nadie ha revisado. */
function esperaRevision(c: ResumenConversacion): boolean {
  return c.adelanto.clase === 'encargo' && c.adelanto.encargo.estado === ESTADO.Entregado;
}

function Fila({
  conversacion,
  nombre,
  logo,
  T,
}: {
  conversacion: ResumenConversacion;
  /** El del catálogo, o `null` si ese agente no está: entonces, la dirección. */
  nombre: string | null;
  logo?: string;
  T: Textos;
}): React.ReactElement {
  const { adelanto, agente, abiertos } = conversacion;
  const comoSeLlama = nombre ?? `${agente.slice(0, 6)}…${agente.slice(-4)}`;

  const texto =
    adelanto.clase === 'mensaje'
      ? `${adelanto.mensaje.de === 'yo' ? T.chats.tu : ''}${adelanto.mensaje.texto}`
      : (adelanto.encargo.brief ?? T.chats.encargoNumero(numeroVisible(BigInt(adelanto.encargo.id))));

  // Un encargo entregado pide algo de ti; uno abierto solo espera.
  const teToca = esperaRevision(conversacion);
  const sello: { texto: string; estado: EstadoVisual } | null = teToca
    ? { texto: T.chats.entregado, estado: 'entregado' }
    : abiertos > 0
      ? { texto: T.chats.enMarcha, estado: 'enCurso' }
      : null;

  return (
    <Link to={`/chat/${agente}`} className={`pulsable flex items-center gap-3.5 p-3.5 ${teToca ? 'tarjeta-miel' : 'tarjeta'}`}>
      {/* La semilla sigue siendo la DIRECCIÓN y no el nombre: es lo que fija el
          color del hexágono, y atarlo al nombre haría que un agente cambiara de
          color al renombrarse, o que dos con el mismo nombre salieran iguales. */}
      <Hexagono semilla={agente} inicial={comoSeLlama.slice(0, 1)} tamano={60} logo={logo} marco />
      <div className="min-w-0 grow">
        <div className="flex items-baseline justify-between gap-2">
          <p className="nombre truncate">{comoSeLlama}</p>
          <span className={`shrink-0 text-[12px] tabular-nums ${teToca ? 'font-semibold text-honey-clara' : 'text-ink-3'}`}>
            {formatoCuando(conversacion.cuando)}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[13.5px] leading-[1.45] text-ink-2">{texto}</p>
        {sello && (
          <div className="mt-2 flex">
            <Sello estado={sello.estado}>{sello.texto}</Sello>
          </div>
        )}
      </div>
    </Link>
  );
}
