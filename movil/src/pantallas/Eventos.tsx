import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isOnchainAgent, marcaDe, simboloDe, usePanalAgents, type OnchainAgent } from '@/hooks/usePanalAgents';
import { useAnuncios } from '@/hooks/useAnuncios';
import { enElMercado } from '@/data/agents';
import { finDeAnuncio, textoDeAnuncio } from '@/lib/anuncios';
import { descuentosAbiertos, type DescuentoAbierto } from '@/lib/rebajas';
import RebajaDePrecio from '~/componentes/Rebaja';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { precio } from '~/lib/formato';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento, type Participante } from '@/lib/eventos';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import { Numero } from '~/componentes/Celda';
import Esqueletos from '~/componentes/Esqueletos';
import Cuadro from '~/componentes/Cuadro';
import Hexagono from '~/componentes/Hexagono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import Icono from '~/componentes/Icono';
import { useVolver } from '~/lib/volver';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';

/**
 * Los eventos de Panal, desde el menú: lo mismo que /eventos en la web
 * (src/lib/eventos.ts). Quién participa se le pregunta a la ficha de cada
 * agente, que es quien decide.
 */
export default function Eventos(): React.ReactElement {
  const T = useTextos();
  const { anuncios, ahora } = useAnuncios();
  const { agents } = usePanalAgents();
  const descuentos = useMemo(
    () => descuentosAbiertos(anuncios, agents.filter(isOnchainAgent).filter(enElMercado), simboloDe, ahora),
    [anuncios, agents, ahora],
  );
  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.eventos.titulo} />} onVolver={useVolver()} />
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-4 pb-6">
        <p className="shrink-0 text-pretty px-1 text-[13.5px] leading-[1.5] text-ink-2">{T.eventos.entradilla}</p>
        {descuentos.map((d) => (
          <TarjetaDeDescuento key={d.anuncio.id} descuento={d} ahora={ahora} T={T} />
        ))}
        {EVENTOS.map((e) => (
          <TarjetaDeEvento key={e.id} evento={e} T={T} />
        ))}
      </div>
    </div>
  );
}

/**
 * Un descuento abierto: el mismo anuncio de la campana, y debajo cada agente con
 * lo que cuesta ahora y lo que costaba.
 */
function TarjetaDeDescuento({ descuento, ahora, T }: { descuento: DescuentoAbierto<OnchainAgent>; ahora: number; T: Textos }): React.ReactElement {
  const { anuncio: a, agentes } = descuento;
  const x = textoDeAnuncio(a, etiquetaIdioma());
  const fin = finDeAnuncio(a, etiquetaIdioma(), ahora);
  return (
    <section className="flex shrink-0 flex-col gap-3">
      <Cuadro tono="fucsia" pieza={a.pieza} lado={128} debajo={<p className="mt-3 text-[13.5px] leading-[1.55]">{x.texto}</p>}>
        {fin && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-hondo px-3 py-1.5 text-[12px] font-semibold text-olive">
            <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-olive" />
            {fin.hoy ? T.campana.anuncio.hoy : T.campana.anuncio.hasta.replace('{{dia}}', fin.dia)}
          </span>
        )}
        <h2 className="mt-3 text-balance font-display text-[29px] font-semibold leading-[1.08] -tracking-[0.03em] text-ink">
          <Frase texto={x.titulo} />
        </h2>
      </Cuadro>
      <Apartado titulo={T.eventos.conDescuento} className="mt-1" />
      <ul className="en-cascada flex flex-col gap-2.5">
        {agentes.map(({ agente, rebaja }) => (
          <li key={agente.workerAddress}>
            <Link to={`/agente/${agente.wallet}`} className="tarjeta pulsable flex items-center gap-3 p-3.5">
              <Hexagono semilla={agente.wallet} inicial={agente.name.slice(0, 1)} tamano={52} logo={marcaDe(agente).logo} marco />
              <span className="min-w-0 grow">
                <span className="nombre block truncate">{agente.name}</span>
                <RebajaDePrecio rebaja={rebaja} simbolo={simboloDe(agente)} className="mt-1.5" />
              </span>
              <span className="cifra shrink-0 text-[20px] leading-none">
                {precio(agente.pricePerTask)}{' '}
                <span className="unidad !text-[12.5px]" style={{ color: colorDeMoneda(simboloDe(agente)) }}>
                  {simboloDe(agente)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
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
      <Cuadro tono="fucsia" pieza="regalo" lado={140} debajo={<p className="mt-3 text-[13.5px] leading-[1.55]">{n.texto(evento.dias, evento.porDia, hasta)}</p>}>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full bg-hondo px-3 py-1.5 text-[12px] font-semibold ${
            estado === 'abierto' ? 'text-olive' : 'text-ink-2'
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
        <h2 className="mt-3 text-balance font-display text-[29px] font-semibold leading-[1.08] -tracking-[0.03em] text-ink">
          <Frase texto={n.titulo} />
        </h2>
        <p className="mt-2 text-[13px] font-medium text-honey-clara">{T.eventos.fechas(desde, hasta)}</p>
      </Cuadro>

      <ol className="tarjeta divide-y divide-[rgba(183,168,252,.14)]">
        {pasos.map((p, i) => (
          <li key={i} className="flex items-center gap-3 p-3.5">
            <span className="relative shrink-0">
              <Pieza nombre={PIEZA_DEL_PASO[i]} tamano={58} />
              <span className="absolute -bottom-1 -left-1">
                <Numero n={i + 1} tamano={24} />
              </span>
            </span>
            <span className="min-w-0 grow text-[13.5px] leading-[1.5] text-ink-2">{p}</span>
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
            <div className="tarjeta-hueco flex items-center gap-3 px-4 py-3.5 text-[13px] leading-[1.5] text-ink-2">
              <Pieza nombre="agente" tamano={52} className="opacity-70" />
              <p className="min-w-0 grow">{T.eventos.ninguno}</p>
            </div>
          ) : (
            <ul className="en-cascada flex flex-col gap-2.5">
              {lista.map(({ agente }) => (
                <li key={agente.workerAddress}>
                  <Link to={`/agente/${agente.wallet}`} className="tarjeta pulsable flex items-center gap-3 p-3.5">
                    <Hexagono
                      semilla={agente.wallet}
                      inicial={agente.name.slice(0, 1)}
                      tamano={52}
                      logo={marcaDe(agente).logo}
                      marco
                    />
                    <span className="min-w-0 grow">
                      <span className="nombre block truncate">{agente.name}</span>
                      <span className="mt-0.5 block text-[13px] font-medium text-honey-clara">{T.eventos.verPaquetes}</span>
                    </span>
                    <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} className="shrink-0 rotate-180" />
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

/** Lo que se hace en cada paso: elegir, pagar y escribir. */
const PIEZA_DEL_PASO: NombrePieza[] = ['mercado', 'garantia', 'chat'];
