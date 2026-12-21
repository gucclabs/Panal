import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isOnchainAgent, marcaDe, usePanalAgents, type OnchainAgent } from '@/hooks/usePanalAgents';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento, type Participante } from '@/lib/eventos';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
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
      <header className="shrink-0 px-5 pb-3 pt-5">
        <h1 className="font-display text-[26px] font-semibold -tracking-[0.015em]">{T.eventos.titulo}</h1>
        <p className="mt-1.5 text-[13px] leading-[1.55] text-ink-2">{T.eventos.entradilla}</p>
      </header>
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-5 pb-5">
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
    <section className="rounded-2xl border border-line bg-cream p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-honey-soft">
          <Icono nombre="regalo" tamano={22} color="#E29A2E" />
        </span>
        <div className="min-w-0 grow">
          <h2 className="text-[17px] font-semibold">{n.titulo}</h2>
          <p className="mt-0.5 text-[12px] text-ink-2">{T.eventos.fechas(desde, hasta)}</p>
        </div>
      </div>
      <span
        className={`mt-3 inline-block rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
          estado === 'abierto' ? 'bg-miel text-noche' : 'border border-line text-ink-2'
        }`}
      >
        {estado === 'abierto'
          ? T.eventos.abierto(hasta)
          : estado === 'pronto'
            ? T.eventos.pronto(desde)
            : estado === 'en-curso'
              ? T.eventos.enCurso
              : T.eventos.terminado}
      </span>

      <p className="mt-3 text-[13px] leading-[1.55] text-ink-2">{n.texto(evento.dias, evento.porDia, hasta)}</p>

      <ol className="mt-3 flex flex-col gap-2">
        {pasos.map((p, i) => (
          <li key={i} className="flex gap-2.5 rounded-xl border border-line/70 bg-paper p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-honey-soft font-mono text-[11.5px] font-semibold text-honey">
              {i + 1}
            </span>
            <span className="text-[12.5px] leading-[1.5] text-ink-2">{p}</span>
          </li>
        ))}
      </ol>

      {estado !== 'terminado' && (
        <>
          <h3 className="mt-5 text-[14px] font-semibold">{T.eventos.participantes}</h3>
          {loading || (candidatos.length > 0 && lista === null) ? (
            <p className="mt-2 text-[12.5px] text-ink-3">{T.eventos.buscando}</p>
          ) : !lista || lista.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-ink-3">{T.eventos.ninguno}</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {lista.map(({ agente }) => (
                <li key={agente.workerAddress}>
                  <Link
                    to={`/agente/${agente.wallet}`}
                    className="pulsable flex items-center gap-3 rounded-xl border border-line/70 bg-paper p-2.5"
                  >
                    <Hexagono semilla={agente.wallet} inicial={agente.name.slice(0, 1)} tamano={38} logo={marcaDe(agente).logo} />
                    <span className="min-w-0 grow">
                      <span className="block truncate text-[14px] font-semibold">{agente.name}</span>
                      <span className="block text-[11.5px] text-ink-3">{T.eventos.verPaquetes}</span>
                    </span>
                    <Icono nombre="atras" tamano={13} color="#948DAE" className="rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11.5px] leading-[1.5] text-ink-3">{n.nota}</p>
        </>
      )}
    </section>
  );
}
