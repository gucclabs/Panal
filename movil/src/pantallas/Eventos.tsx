import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isOnchainAgent, marcaDe, usePanalAgents, type OnchainAgent } from '@/hooks/usePanalAgents';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento, type Participante } from '@/lib/eventos';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import { Numero } from '~/componentes/Celda';
import Esqueletos from '~/componentes/Esqueletos';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import { useVolver } from '~/lib/volver';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

/**
 * Los eventos de Panal, desde el menú: lo mismo que /eventos en la web
 * (src/lib/eventos.ts). Quién participa se le pregunta a la ficha de cada
 * agente, que es quien decide.
 */
export default function Eventos(): React.ReactElement {
  const T = useTextos();
  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={T.eventos.titulo} onVolver={useVolver()} />
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-5 pb-6">
        <p className="shrink-0 text-pretty text-[13.5px] leading-[1.5] text-ink-2">{T.eventos.entradilla}</p>
        {EVENTOS.map((e) => (
          <TarjetaDeEvento key={e.id} evento={e} T={T} />
        ))}
      </div>
    </div>
  );
}

function TarjetaDeEvento({ evento, T }: { evento: Evento; T: Textos }): React.ReactElement {
  const idioma = document.documentElement.lang || 'es';
  const estado = estadoDe(evento);
  const { agents, loading } = usePanalAgents();
  const candidatos = useMemo(
    () => agents.filter((a): a is OnchainAgent => isOnchainAgent(a) && !a.privado && !!a.botUrl),
    [agents],
  );
  const clave = candidatos.map((a) => a.workerAddress.toLowerCase()).sort().join(',');
  const [participantes, setParticipantes] = useState<{ de: string; lista: Participante<OnchainAgent>[] } | null>(null);
  useEffect(() => {
    if (loading || estado === 'terminado' || candidatos.length === 0) return;
    let vigente = true;
    void participantesDe(evento, candidatos).then((lista) => {
      if (vigente) setParticipantes({ de: clave, lista });
    });
    return () => {
      vigente = false;
    };
    // `clave` resume `candidatos`: con los mismos agentes no se vuelve a preguntar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, loading, estado, evento]);
  const lista = participantes?.de === clave ? participantes.lista : null;

  const desde = fechaCorta(evento.desde, idioma);
  const hasta = fechaCorta(evento.hasta, idioma);
  const n = T.eventos.navidad;
  const pasos = [n.paso1, n.paso2(evento.dias), n.paso3(evento.porDia)];

  return (
    <section className="flex shrink-0 flex-col gap-5">
      {/* El cartel: qué es, hasta cuándo y si sigue abierto, sin leer nada más. */}
      <div className="tarjeta-miel relative overflow-hidden p-5">
        <Adorno />
        <div className="relative">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold ${
              estado === 'abierto' ? 'bg-olive/20 text-olive' : 'bg-white/10 text-ink-2'
            }`}
          >
            {estado === 'abierto' && <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-olive" />}
            {estado === 'abierto'
              ? T.eventos.abierto(hasta)
              : estado === 'pronto'
                ? T.eventos.pronto(desde)
                : estado === 'en-curso'
                  ? T.eventos.enCurso
                  : T.eventos.terminado}
          </span>
          <h2 className="mt-4 max-w-[230px] text-balance font-display text-[26px] font-semibold leading-[1.12] -tracking-[0.02em]">
            {n.titulo}
          </h2>
          <p className="mt-1.5 text-[13px] font-medium text-[#F1BE68]">{T.eventos.fechas(desde, hasta)}</p>
          <p className="mt-3 text-[13.5px] leading-[1.55] text-ink-2">{n.texto(evento.dias, evento.porDia, hasta)}</p>
        </div>
      </div>

      <ol className="tarjeta p-4">
        {pasos.map((p, i) => (
          <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
            {i < pasos.length - 1 && (
              <span aria-hidden className="absolute bottom-0 left-[15px] top-[34px] w-[2px] rounded-full bg-monad/30" />
            )}
            <Numero n={i + 1} tamano={32} />
            <span className="min-w-0 grow pt-[6px] text-[13.5px] leading-[1.5] text-ink-2">{p}</span>
          </li>
        ))}
      </ol>

      {estado !== 'terminado' && (
        <div>
          <Apartado titulo={T.eventos.participantes} className="mb-2.5" />
          {loading || (candidatos.length > 0 && lista === null) ? (
            <div role="status" aria-label={T.eventos.buscando}>
              <Esqueletos cuantos={3} alto={76} />
            </div>
          ) : !lista || lista.length === 0 ? (
            <p className="tarjeta-hueco px-4 py-5 text-center text-[13px] leading-[1.5] text-ink-2">{T.eventos.ninguno}</p>
          ) : (
            <ul className="en-cascada flex flex-col gap-2.5">
              {lista.map(({ agente }) => (
                <li key={agente.workerAddress}>
                  <Link to={`/agente/${agente.wallet}`} className="tarjeta pulsable flex items-center gap-3 p-3.5">
                    <Hexagono
                      semilla={agente.wallet}
                      inicial={agente.name.slice(0, 1)}
                      tamano={44}
                      logo={marcaDe(agente).logo}
                    />
                    <span className="min-w-0 grow">
                      <span className="block truncate text-[15px] font-semibold">{agente.name}</span>
                      <span className="mt-0.5 block text-[12.5px] text-monad-mist">{T.eventos.verPaquetes}</span>
                    </span>
                    <Icono nombre="atras" tamano={16} color="#A39CBD" grosor={2} className="shrink-0 rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 px-1 text-[12px] leading-[1.55] text-ink-3">{n.nota}</p>
        </div>
      )}
    </section>
  );
}

/** El regalo, grande y asomando por la esquina: un adorno, no un icono más. */
function Adorno(): React.ReactElement {
  return (
    <span aria-hidden className="pointer-events-none absolute -right-5 -top-5 flex h-[132px] w-[132px] items-center justify-center">
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full">
        <polygon points="20,2 36,11 36,29 20,38 4,29 4,11" fill="rgba(233,165,58,.16)" stroke="rgba(233,165,58,.35)" strokeWidth=".6" />
      </svg>
      <Icono nombre="regalo" tamano={50} color="#E9A53A" grosor={1.6} />
    </span>
  );
}
