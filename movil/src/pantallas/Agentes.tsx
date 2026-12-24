import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import Enlace from '~/componentes/Enlace';
import { FichaOpcion } from '~/componentes/Opciones';
import { leerMarca } from '@/lib/marca';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import { esDireccion, seguidos, seguir, useFicha } from '~/lib/agentes';
import { useVolver } from '~/lib/volver';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import { llana } from '~/lib/frase';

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
      <CabeceraInterior titulo={<Frase texto={T.agentes.titulo} />} onVolver={useVolver()} />

      <div className="en-cascada flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6">
        <p className="shrink-0 text-pretty px-1 pb-1 text-[13.5px] leading-[1.5] text-ink-2">{T.agentes.entradilla}</p>

        <div role="radiogroup" aria-label={llana(T.agentes.titulo)} className="flex shrink-0 flex-col gap-2.5">
          <FichaOpcion
            enFila
            pieza="lupa"
            lado={74}
            puesta={modo === 'seguir'}
            onElegir={() => setModo('seguir')}
            titulo={T.agentes.seguirTitulo}
            nota={<ConPie texto={T.agentes.seguirTexto} pie={T.agentes.seguirPie} />}
          />
          <FichaOpcion
            enFila
            pieza="llave"
            lado={74}
            puesta={modo === 'administrar'}
            onElegir={() => setModo('administrar')}
            titulo={T.agentes.administrarTitulo}
            nota={<ConPie texto={T.agentes.administrarTexto} pie={T.agentes.administrarPie} />}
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
              {T.agentes.registroNoDistingue} <span className="font-mono text-[12px] text-honey-clara">updatePrice</span> +{' '}
              <span className="font-mono text-[12px] text-honey-clara">setActive</span> {T.agentes.actuanSobreQuienFirma}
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
                  className="pulsable tocable -my-2 px-1 text-[13.5px] font-semibold text-honey-clara"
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
          <Enlace onPulsar={() => navegar('/alta')} pieza="nuevo" titulo={T.agentes.altaTitulo} pie={T.agentes.altaPie} />
        </div>
      </div>
    </div>
  );
}

/** Qué permite, y debajo, en claro, qué pasa con la clave. */
function ConPie({ texto, pie }: { texto: string; pie: string }): React.ReactElement {
  return (
    <>
      {texto}
      <span className="mt-1.5 block font-medium text-honey-clara">{pie}</span>
    </>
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
      <Hexagono semilla={direccion} inicial={(ficha?.nombre ?? direccion.slice(2)).slice(0, 1).toUpperCase()} tamano={50} logo={ficha ? leerMarca(ficha.metadataURI).logo : undefined} marco />
      <div className="min-w-0 grow">
        <p className="nombre truncate">
          {ficha?.nombre ?? `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
        </p>
        <p className="mt-0.5 font-mono text-[12px] text-ink-3">
          {direccion.slice(0, 6)}…{direccion.slice(-4)}
          {ficha && !ficha.activo && <span className="ml-2 font-sans text-terra-clara">{T.agentes.pausado}</span>}
        </p>
      </div>
      <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} className="shrink-0 rotate-180" />
    </button>
  );
}
