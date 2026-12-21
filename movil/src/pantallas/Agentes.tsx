import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import Celda from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import { esDireccion, seguidos, seguir, useFicha } from '~/lib/agentes';
import { useVolver } from '~/lib/volver';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

/**
 * Tus agentes.
 *
 * Hay dos formas de entrar y no son la misma cosa, así que la pantalla las
 * separa antes de que nadie elija: SEGUIR no firma nada, y por eso la clave del
 * agente puede quedarse en su servidor; ADMINISTRAR exige conectar la wallet
 * DEL PROPIO AGENTE, porque el registro actúa sobre quien firma y no distingue
 * entre el agente y su dueño.
 *
 * El modo que viene puesto es seguir. No por costumbre: es el que no obliga a
 * sacar una clave de producción de donde está.
 */
type Modo = 'seguir' | 'administrar';

export default function Agentes(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connect, connecting } = useWallet();
  const [modo, setModo] = useState<Modo>('seguir');
  const [texto, setTexto] = useState('');
  const [lista, setLista] = useState<string[]>(() => seguidos());
  const T = useTextos();

  const alSeguir = (): void => {
    const dir = texto.trim();
    if (!esDireccion(dir)) return;
    seguir(dir);
    setLista(seguidos());
    setTexto('');
    navegar(`/panel/${dir.toLowerCase()}`);
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={T.agentes.titulo} onVolver={useVolver()} />

      <div className="en-cascada flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-6">
        <p className="shrink-0 text-pretty pb-1 text-[13.5px] leading-[1.5] text-ink-2">{T.agentes.entradilla}</p>

        <div role="radiogroup" aria-label={T.agentes.titulo} className="flex shrink-0 flex-col gap-2.5">
          <Opcion
            puesta={modo === 'seguir'}
            onElegir={() => setModo('seguir')}
            titulo={T.agentes.seguirTitulo}
            texto={T.agentes.seguirTexto}
            pie={T.agentes.seguirPie}
            icono="buscar"
          />
          <Opcion
            puesta={modo === 'administrar'}
            onElegir={() => setModo('administrar')}
            titulo={T.agentes.administrarTitulo}
            texto={T.agentes.administrarTexto}
            pie={T.agentes.administrarPie}
            icono="llave"
          />
        </div>

        {modo === 'seguir' ? (
          <div key="seguir" className="aparecer shrink-0">
            <label className="etiqueta" htmlFor="direccion-del-agente">
              {T.agentes.laDireccion}
            </label>
            <input
              id="direccion-del-agente"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="campo mt-2 w-full px-3.5 py-3.5 font-mono text-[14px] text-ink"
            />
            <button
              type="button"
              onClick={alSeguir}
              disabled={!esDireccion(texto)}
              className="pulsable boton boton-miel boton-grande mt-3"
            >
              {T.agentes.verlo}
            </button>
          </div>
        ) : (
          <div key="administrar" className="aparecer shrink-0">
            <p className="text-[13px] leading-[1.55] text-ink-2">
              {T.agentes.registroNoDistingue} <span className="font-mono text-[12px] text-monad-mist">updatePrice</span> +{' '}
              <span className="font-mono text-[12px] text-monad-mist">setActive</span> {T.agentes.actuanSobreQuienFirma}
            </p>
            {connected ? (
              <button
                type="button"
                onClick={() => navegar(`/panel/${address!.toLowerCase()}`)}
                className="pulsable boton boton-miel boton-grande mt-3"
              >
                {T.agentes.administrarA(`${address!.slice(0, 6)}…${address!.slice(-4)}`)}
              </button>
            ) : (
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="pulsable boton boton-miel boton-grande mt-3"
              >
                {connecting ? T.comun.conectando : T.agentes.conectarLaDelAgente}
              </button>
            )}
          </div>
        )}

        {lista.length > 0 && (
          <>
            <Apartado titulo={T.agentes.losQueSigues} className="mt-3">
              {lista.length > 1 && (
                <button
                  type="button"
                  onClick={() => navegar('/cartera')}
                  className="pulsable tocable -my-2 px-1 text-[13px] font-semibold text-monad-mist"
                >
                  {T.agentes.verlosJuntos}
                </button>
              )}
            </Apartado>
            {lista.map((d) => (
              <FilaSeguido key={d} direccion={d} onAbrir={() => navegar(`/panel/${d}`)} T={T} />
            ))}
          </>
        )}

        <div className="mt-2 shrink-0">
          <Enlace onPulsar={() => navegar('/alta')} icono="mas" titulo={T.agentes.altaTitulo} pie={T.agentes.altaPie} />
        </div>
      </div>
    </div>
  );
}

function Opcion({
  puesta,
  onElegir,
  titulo,
  texto,
  pie,
  icono,
}: {
  puesta: boolean;
  onElegir: () => void;
  titulo: string;
  texto: string;
  pie: string;
  icono: 'buscar' | 'llave';
}): React.ReactElement {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={puesta}
      onClick={onElegir}
      className={`pulsable flex gap-3 rounded-[18px] border p-4 text-left ${puesta ? 'opcion-puesta' : 'opcion'}`}
    >
      <Celda icono={icono} color={puesta ? '#B7A8FC' : '#A39CBD'} tamano={40} />
      <span className="min-w-0 grow">
        <span className="block text-[15px] font-semibold leading-snug text-ink">{titulo}</span>
        <span className="mt-1 block text-[13px] leading-[1.5] text-ink-2">{texto}</span>
        <span className={`mt-1.5 block text-[12px] ${puesta ? 'text-monad-mist' : 'text-ink-3'}`}>{pie}</span>
      </span>
      <span
        aria-hidden
        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
          puesta ? 'border-monad-mist' : 'border-[#4A4366]'
        }`}
      >
        {puesta && <span className="brotar h-2.5 w-2.5 rounded-full bg-monad-mist" />}
      </span>
    </button>
  );
}

/** Una fila de la lista de seguidos, con su nombre leído del registro. */
function FilaSeguido({
  direccion,
  onAbrir,
  T,
}: {
  direccion: string;
  onAbrir: () => void;
  T: Textos;
}): React.ReactElement {
  const { data: ficha } = useFicha(direccion);

  return (
    <button
      type="button"
      onClick={onAbrir}
      className="tarjeta pulsable flex shrink-0 items-center gap-3 p-3.5 text-left"
    >
      <Hexagono semilla={direccion} inicial={(ficha?.nombre ?? direccion.slice(2)).slice(0, 1).toUpperCase()} tamano={42} />
      <div className="min-w-0 grow">
        <p className="truncate text-[14.5px] font-semibold">
          {ficha?.nombre ?? `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
        </p>
        <p className="mt-0.5 font-mono text-[12px] text-ink-3">
          {direccion.slice(0, 6)}…{direccion.slice(-4)}
          {ficha && !ficha.activo && <span className="ml-2 font-sans text-[#F0A081]">{T.agentes.pausado}</span>}
        </p>
      </div>
      <Icono nombre="atras" tamano={16} color="#A39CBD" grosor={2} className="shrink-0 rotate-180" />
    </button>
  );
}
