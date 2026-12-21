import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { useMyTasks } from '@/hooks/useMyTasks';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { cadenaDeTarea, simboloEn } from '@/contracts/config';
import { ESTADO } from '@/lib/conversaciones';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Celda from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import Esqueletos from '~/componentes/Esqueletos';
import Segmentos from '~/componentes/Segmentos';
import Vacio from '~/componentes/Vacio';
import Icono from '~/componentes/Icono';
import { armar, salud } from '@/lib/expedientes';
import type { Expediente } from '@/lib/expedientes';
import { guardarCopia, todoAHtml } from '~/lib/copia';
import { monto, cuando } from '~/lib/formato';
import { useVolver } from '~/lib/volver';
import { useTextos, textos } from '~/i18n/idiomas';
import { etiquetaTarea } from '@/lib/escrow';
import Desplazable from '~/componentes/Desplazable';

/**
 * Tus expedientes.
 *
 * Lo que la cadena NO guarda de cada encargo: el texto de lo que pediste, el de
 * lo que te entregaron y la conversación. Eso vive solo en este teléfono, y hay
 * un tope — 200 briefs, 60 hilos — a partir del cual se empieza a tirar lo más
 * viejo sin avisar. Esta pantalla es el aviso.
 */
type Filtro = 'todos' | 'completos' | 'huecos';

export default function Archivo(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connecting, connect } = useWallet();
  const { tasks, loading } = useMyTasks();
  const { agents } = usePanalAgents();
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [copiando, setCopiando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const T = useTextos();

  const nombreDeAgente = useMemo(() => {
    const mapa = new Map(agents.map((a) => [a.workerAddress.toLowerCase(), a.name]));
    return (dir: string): string =>
      mapa.get(dir.toLowerCase()) ?? `${dir.slice(0, 6)}…${dir.slice(-4)}`;
  }, [agents]);

  const expedientes = useMemo<Expediente[]>(() => {
    if (!address) return [];
    return tasks.map((t) => armar(t, simboloEn(t.currency, cadenaDeTarea(t.id)), address));
  }, [tasks, address]);

  // `salud()` lee localStorage, así que no tiene dependencias que React pueda
  // ver. Se ata a `tasks` a propósito: son las tareas nuevas las que traen
  // briefs nuevos, y `useMyTasks` refresca cada 15 s.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const s = useMemo(() => salud(), [tasks]);

  const completos = expedientes.filter(estaCompleto).length;
  const lista = expedientes.filter((e) =>
    filtro === 'completos' ? estaCompleto(e) : filtro === 'huecos' ? !estaCompleto(e) : true,
  );

  const alCopiarTodo = async (): Promise<void> => {
    if (!address || expedientes.length === 0) return;
    setCopiando(true);
    setAviso(null);
    const r = await guardarCopia(
      `panal-expedientes-${new Date().toISOString().slice(0, 10)}.html`,
      todoAHtml(expedientes, address),
    );
    setCopiando(false);
    setAviso(r.ok ? T.archivo.copiaLista(r.donde) : T.archivo.copiaFallo(r.porque));
  };

  // Con la cabecera, no en su lugar: sin ella esta pantalla se quedaba sin
  // título y —desde que el menú vive ahí— sin forma de llegar a nada.
  if (!connected) {
    return (
      <div className="flex min-h-0 grow flex-col">
        <Cabecera />
        <div className="flex min-h-0 grow flex-col items-center justify-center overflow-y-auto pb-10">
          {/* CON BOTÓN, que es la mitad que faltaba: Chats y Saldo ofrecen
              conectar desde su propio hueco, y ésta decía lo mismo sin salida. */}
          <Vacio
            icono="carpeta"
            titulo={T.archivo.conectaTitulo}
            texto={T.archivo.conectaTexto}
            accion={{ texto: connecting ? T.comun.conectando : T.comun.conectarWallet, icono: 'cartera', onPulsar: connect, ocupado: connecting }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 grow flex-col">
      <Cabecera />

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-6 pt-1">
        {/* La salud del archivo va ARRIBA del todo, no al final: cuando se lea
            abajo ya se habrá tirado el primer brief. */}
        <div className={`shrink-0 p-4 ${s.apretado ? 'tarjeta-terra' : 'tarjeta'}`}>
          <div className="flex items-center gap-3">
            <Celda icono={s.apretado ? 'info' : 'check'} color={s.apretado ? '#E0805A' : '#A2B972'} tamano={38} />
            <div className="min-w-0 grow">
              <p className={`text-[14.5px] font-semibold leading-snug ${s.apretado ? 'text-[#F0A081]' : ''}`}>
                {s.apretado ? T.archivo.apretado(s.briefsTope - s.briefs) : T.archivo.holgado}
              </p>
              <p className="mt-0.5 text-[12px] text-ink-3">{T.archivo.deTantos(s.briefs, s.briefsTope)}</p>
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/30">
            <div
              className={`crecer h-full rounded-full ${s.apretado ? 'bg-terra' : 'bg-olive'}`}
              style={{ width: `${Math.min(100, (s.briefs / s.briefsTope) * 100)}%` }}
            />
          </div>
          {/* La explicación larga, solo cuando hace falta: con el archivo
              holgado era un párrafo técnico encima de todo lo demás. */}
          {s.apretado && (
            <p className="mt-3 text-[13px] leading-[1.55] text-ink-2">
              {T.archivo.salud(s.briefsTope, s.hilosTope, s.hilos)}
            </p>
          )}
        </div>

        {/* Con el archivo a punto de llenarse, la copia es LO que hay que hacer. */}
        <Enlace
          onPulsar={() => void alCopiarTodo()}
          disabled={copiando || expedientes.length === 0}
          icono="bajar"
          tono={s.apretado ? 'miel' : undefined}
          titulo={copiando ? T.archivo.preparando : T.archivo.sacarCopia}
          pie={T.archivo.sacarCopiaPie}
        />

        {aviso && (
          <p role="status" className="aparecer shrink-0 px-1 text-[12.5px] leading-[1.5] text-ink-2">
            {aviso}
          </p>
        )}

        {expedientes.length > 0 && (
          <Segmentos
            etiqueta={T.archivo.titulo}
            valor={filtro}
            onElegir={setFiltro}
            opciones={[
              { valor: 'todos' as Filtro, texto: T.archivo.todos(expedientes.length) },
              { valor: 'completos' as Filtro, texto: T.archivo.completos(completos) },
              { valor: 'huecos' as Filtro, texto: T.archivo.conHuecos(expedientes.length - completos) },
            ]}
          />
        )}

        {loading && expedientes.length === 0 && <Esqueletos cuantos={4} alto={96} />}

        {!loading && expedientes.length === 0 && (
          <Vacio
            icono="carpeta"
            titulo={T.archivo.sinNadaTitulo}
            texto={T.archivo.sinNada}
            accion={{ texto: T.arranque.verMercado, icono: 'bolsa', onPulsar: () => navegar('/mercado') }}
          />
        )}

        {lista.map((e) => {
          const roto = !estaCompleto(e);
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => navegar(`/expediente/${e.id}`)}
              className="tarjeta pulsable flex shrink-0 items-start gap-3 p-3.5 text-left"
            >
              <Celda icono={roto ? 'info' : 'hoja'} color={roto ? '#E0805A' : '#A2B972'} tamano={38} />
              <span className="min-w-0 grow">
                <span className="line-clamp-2 break-words text-[14.5px] font-semibold leading-[1.4]">
                  {e.local.brief ? primeraLinea(e.local.brief) : T.archivo.sinBrief}
                </span>
                <span className="mt-1 block text-[12.5px] text-ink-2">
                  {nombreDeAgente(e.agente)} · {monto(e.cadena.importe, e.cadena.simbolo)} {e.cadena.simbolo}
                </span>
                <span className="mt-0.5 block text-[12px] text-ink-3">
                  {etiquetaTarea(BigInt(e.id))} · {cuando(e.cadena.creado)}
                </span>
                <span
                  className={`mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium leading-snug ${
                    roto ? 'bg-terra/15 text-[#F0A081]' : 'bg-olive/15 text-olive'
                  }`}
                >
                  {resumen(e)}
                </span>
              </span>
              <Icono nombre="atras" tamano={16} color="#A39CBD" grosor={2} className="mt-2.5 shrink-0 rotate-180" />
            </button>
          );
        })}
      </Desplazable>
    </div>
  );
}

/** Completo = está todo lo que la cadena no guarda y este encargo debería tener. */
function estaCompleto(e: Expediente): boolean {
  const yaEntregado =
    e.cadena.estado === ESTADO.Entregado || e.cadena.estado === ESTADO.Completado;
  if (e.local.brief === null) return false;
  return !yaEntregado || e.local.entrega !== null;
}

/**
 * Se lee `textos()` en vez de recibir `T`: esta función la llaman `estaCompleto`
 * y el filtro, fuera de todo componente. Pasar la tabla por ahí obligaría a
 * enhebrarla por tres firmas que no pintan nada.
 */
function resumen(e: Expediente): string {
  const T = textos();
  if (e.local.brief === null) return T.archivo.soloCadena;
  const yaEntregado =
    e.cadena.estado === ESTADO.Entregado || e.cadena.estado === ESTADO.Completado;
  if (yaEntregado && e.local.entrega === null) return T.archivo.faltaEntrega;
  if (!yaEntregado) return T.archivo.sinEntregar;
  return e.local.hilo.length > 0 ? T.archivo.completoConHilo : T.archivo.completoSinHilo;
}

function primeraLinea(texto: string): string {
  const l = texto.trim().split('\n')[0] ?? '';
  return l.length > 68 ? `${l.slice(0, 68)}…` : l;
}

/**
 * Con «Volver» y sin menú: desde el 19-dic-2026 el archivo se abre desde el
 * menú (o desde el aviso de los chats) y ya no es una pestaña. Si se llegó sin
 * nada detrás —un enlace—, volver lleva al inicio en vez de a ninguna parte.
 */
function Cabecera(): React.ReactElement {
  const T = useTextos();
  return (
    <CabeceraInterior titulo={T.archivo.titulo} sub={T.archivo.subtitulo} onVolver={useVolver()} volver={T.archivo.volver} />
  );
}
