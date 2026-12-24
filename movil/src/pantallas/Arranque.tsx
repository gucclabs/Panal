import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { BASE_ENABLED } from '@/contracts/config';
import { baseAceros, conDecimales, useSaldos } from '~/lib/usarSaldos';
import { useSesion } from '~/lib/sesion';
import { CabeceraPestana } from '~/componentes/Cabecera';
import { Numero } from '~/componentes/Celda';
import Frase from '~/componentes/Frase';
import Pieza, { Moneda } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Escena } from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
import Campana from '~/componentes/Campana';
import Menu from '~/componentes/Menu';
import HojaRecibir from '~/componentes/HojaRecibir';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { COLOR } from '~/lib/colores';
import CifraJusta from '~/componentes/CifraJusta';

/**
 * El primer arranque: lo que se ve al abrir la app sin nada dentro.
 *
 * DOS ESTADOS, no uno. Antes era una sola pantalla que se enseñaba igual con
 * wallet y sin ella, y sin wallet no ofrecía forma de conectar: el único botón
 * llevaba al mercado, donde tampoco se podía hacer nada. Se podía recorrer la
 * app entera sin encontrar la puerta.
 *
 * SE CAYÓ EL REGALO. Había una tarjeta que prometía «10 $PANAL para ti», con un
 * PENDIENTE en el código reconociendo que la cifra era de muestra y que el
 * saldo real ni se leía. Eso no es un adorno a medio hacer: es la app diciendo
 * en su primera pantalla que te va a dar dinero que no existe. En su sitio va
 * el saldo de verdad, leído de la cadena. Cuando haya reparto se vuelve a
 * poner, y entonces será cierto.
 *
 * «EMPIEZA AQUÍ». Es lo primero que se ve al crear una wallet, y antes decía
 * «Tu wallet está a cero» y que sin MON no se podía encargar, que desde el V3
 * ya no es verdad. Con todo a cero ahora son tres pasos —$PANAL, un poco de MON
 * para el gas, elegir un agente— y un botón que enseña la dirección para
 * recibir, que es justo lo que hace falta en ese momento.
 */
export default function Arranque(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connecting, connect } = useWallet();
  const sesion = useSesion();
  const T = useTextos();
  const saldos = useSaldos();
  const [recibiendo, setRecibiendo] = useState(false);
  const { panal, mon, usdc, estables, base, cargando } = saldos;
  const sinNada =
    connected &&
    !cargando &&
    panal?.valor === 0n &&
    mon?.valor === 0n &&
    (usdc?.valor ?? 0n) === 0n &&
    estables.length === 0 &&
    (!BASE_ENABLED || baseAceros(base));

  return (
    <div className="flex min-h-0 grow flex-col">
      {/* El menú también aquí: esta es la primera pantalla de la app, y sin
          él quien acaba de instalarla no tiene ninguna forma de llegar al
          llavero ni de ver en qué red está. */}
      <CabeceraPestana titulo={T.arranque.titulo}>
        <Campana />
        <Menu />
      </CabeceraPestana>

      {/* `shrink-0` en TODOS los hijos, y no por costumbre: sin él este mismo
          bloque se aplastaba. En una columna flex los hijos encogen antes de
          que el contenedor decida desplazarse, así que la tarjeta de abajo
          —que lleva `overflow-hidden`— perdía media fila: se veía «Encargar un
          trabajo» cortado por la mitad, sin su precio ni su estado. */}
      <div className="rueda aparecer flex min-h-0 grow flex-col overflow-y-auto px-4 pb-5">
        <div className="flex shrink-0 justify-center pb-1">
          <Escena pieza="chat" tamano={158} />
        </div>

        {connected ? (
          <Dentro saldos={saldos} sinNada={sinNada} T={T} />
        ) : (
          <Fuera conectando={connecting} onConectar={connect} T={T} />
        )}

        {sinNada ? (
          <>
            <ol className="mt-5 flex shrink-0 flex-col gap-2.5">
              <Paso n={1} pieza="ficha_panal" titulo={T.arranque.paso1Titulo} pie={T.arranque.paso1Pie} />
              <Paso n={2} pieza="ficha_mon" titulo={T.arranque.paso2Titulo} pie={T.arranque.paso2Pie} />
              <Paso n={3} pieza="agente" titulo={T.arranque.paso3Titulo} pie={T.arranque.paso3Pie} />
            </ol>
            <button
              type="button"
              onClick={() => setRecibiendo(true)}
              className="pulsable boton boton-miel boton-grande mt-4 shrink-0"
            >
              <Icono nombre="recibir" tamano={18} grosor={2.5} />
              {T.arranque.verDireccion}
            </button>
          </>
        ) : (
          <>
            <div className="mt-5 flex shrink-0 flex-col gap-2.5">
              <Puerta
                pieza="chat"
                titulo={T.arranque.hablarTitulo}
                pie={T.arranque.hablarPie}
                estado={T.arranque.hablarEstado}
                bueno
              />
              <Puerta
                pieza="garantia"
                titulo={T.arranque.encargarTitulo}
                pie={T.arranque.encargarPie}
                estado={T.arranque.encargarEstado}
              />
            </div>

            <p className="pozo mt-3 shrink-0 px-4 py-3 text-[12.5px] leading-[1.5] text-ink-3">
              {T.arranque.dondeSeCompra}
            </p>
          </>
        )}

        <button
          type="button"
          onClick={() => navegar('/mercado')}
          className={`pulsable boton boton-grande mt-4 shrink-0 ${connected && !sinNada ? 'boton-miel' : 'boton-linea'}`}
        >
          <Icono nombre="mercado" tamano={19} color={connected && !sinNada ? undefined : COLOR.mielClara} grosor={2.2} />
          {T.arranque.verMercado}
        </button>
        <p className="mt-2 shrink-0 text-center text-[12.5px] text-ink-3">
          {T.arranque.verMercadoPie}
        </p>
      </div>

      {recibiendo && address && (
        <HojaRecibir
          wallet={{
            direccion: address,
            nombre: sesion.wallet?.nombre ?? `${address.slice(0, 6)}…${address.slice(-4)}`,
          }}
          onCerrar={() => setRecibiendo(false)}
          T={T}
        />
      )}
    </div>
  );
}

/** Un paso de «Empieza aquí»: su dibujo con el número, qué hacer y por qué. */
function Paso({ n, pieza, titulo, pie }: { n: number; pieza: NombrePieza; titulo: string; pie: string }): React.ReactElement {
  return (
    <li className="tarjeta flex items-center gap-3 p-3">
      <span className="relative shrink-0">
        <Pieza nombre={pieza} tamano={62} />
        <span className="absolute -bottom-1 -left-1">
          <Numero n={n} tamano={25} />
        </span>
      </span>
      <div className="min-w-0 grow">
        <p className="titulo-tarjeta !text-[15.5px]">{titulo}</p>
        <p className="mt-0.5 text-[12.5px] leading-[1.45] text-ink-2">{pie}</p>
      </div>
    </li>
  );
}

/** Sin wallet: lo único que importa es la puerta. */
function Fuera({
  conectando,
  onConectar,
  T,
}: {
  conectando: boolean;
  onConectar: () => void;
  T: Textos;
}): React.ReactElement {
  return (
    <>
      <h2 className="shrink-0 text-pretty text-center font-display text-[27px] font-semibold leading-tight -tracking-[0.025em]">
        <Frase texto={T.arranque.fueraTitulo} />
      </h2>
      <p className="mt-2 shrink-0 text-pretty text-center text-[14px] leading-[1.55] text-ink-2">
        {T.arranque.fueraTexto}
      </p>
      <button
        type="button"
        onClick={onConectar}
        disabled={conectando}
        className="pulsable boton boton-miel boton-grande mt-5 shrink-0"
      >
        {conectando && <Cargando />}
        {conectando ? T.comun.conectando : T.comun.conectarWallet}
      </button>
    </>
  );
}

/** Con wallet y sin conversaciones: lo que tienes y con qué se hace qué. */
function Dentro({
  saldos,
  sinNada,
  T,
}: {
  saldos: ReturnType<typeof useSaldos>;
  sinNada: boolean;
  T: Textos;
}): React.ReactElement {
  const { panal, mon, usdc, estables, base, cargando } = saldos;
  const deBase = base ? ([['ETH · Base', base.eth, 18], ['USDC · Base', base.usdc, 6]] as const).filter(([, v]) => v > 0n) : [];

  return (
    <>
      <h2 className="shrink-0 text-pretty text-center font-display text-[27px] font-semibold leading-tight -tracking-[0.025em]">
        <Frase texto={sinNada ? T.arranque.aCero : T.arranque.sinHablar} />
      </h2>
      <p className="mt-2 shrink-0 text-pretty text-center text-[14px] leading-[1.55] text-ink-2">
        {sinNada ? T.arranque.aCeroTexto : T.arranque.sinHablarTexto}
      </p>

      <div className="mt-5 grid shrink-0 grid-cols-3 gap-2">
        <Bolsillo simbolo="$PANAL" valor={panal?.texto ?? null} cargando={cargando} />
        <Bolsillo simbolo="USDC" valor={usdc?.texto ?? null} cargando={cargando} />
        <Bolsillo simbolo="MON" valor={mon?.texto ?? null} cargando={cargando} />
      </div>
      {deBase.length > 0 && (
        <div className="mt-2.5 flex shrink-0 gap-2.5">
          {deBase.map(([simbolo, valor, decimales]) => (
            <Bolsillo key={simbolo} simbolo={simbolo} valor={conDecimales(valor, decimales)} cargando={false} />
          ))}
        </div>
      )}
      {estables.length > 0 && (
        <div className="mt-2.5 flex shrink-0 gap-2.5">
          {estables.map((e) => (
            <Bolsillo
              key={e.simbolo}
              simbolo={e.simbolo}
              valor={conDecimales(e.valor, e.decimales)}
              cargando={false}
            />
          ))}
        </div>
      )}
    </>
  );
}

/** Lo que hay de una moneda, con su ficha encima. */
function Bolsillo({
  simbolo,
  valor,
  cargando,
}: {
  /** El de la moneda, o «USDC · Base» si es la de la segunda red. */
  simbolo: string;
  valor: string | null;
  cargando: boolean;
}): React.ReactElement {
  const moneda = simbolo.split(' ')[0];
  return (
    <div className="tarjeta flex min-w-0 grow flex-col items-center px-2 pb-3 pt-2 text-center">
      <Moneda simbolo={moneda} tamano={46} />
      {cargando && valor === null ? (
        <span className="esqueleto my-0.5 block h-[22px] w-14 rounded" />
      ) : (
        <CifraJusta texto={valor ?? '—'} tamano={20} hueco="33vw - 36px" className="flex min-h-[25px] items-center" />
      )}
      <p className="mt-0.5 text-[12px] font-semibold" style={{ color: colorDeMoneda(moneda) }}>
        {simbolo}
      </p>
    </div>
  );
}

function Puerta({
  pieza,
  titulo,
  pie,
  estado,
  bueno = false,
}: {
  pieza: NombrePieza;
  titulo: string;
  pie: string;
  estado: string;
  bueno?: boolean;
}): React.ReactElement {
  return (
    <div className="tarjeta flex items-center gap-3 p-3">
      <Pieza nombre={pieza} tamano={62} />
      <div className="min-w-0 grow">
        <p className="titulo-tarjeta !text-[15.5px]">{titulo}</p>
        <p className="mt-0.5 text-[12.5px] leading-[1.45] text-ink-2">{pie}</p>
        <p className={`mt-1.5 text-[12.5px] font-semibold ${bueno ? 'text-olive' : 'text-honey-clara'}`}>{estado}</p>
      </div>
    </div>
  );
}
