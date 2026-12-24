import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { BASE_ENABLED } from '@/contracts/config';
import { baseAceros, conDecimales, useSaldos } from '~/lib/usarSaldos';
import { useSesion } from '~/lib/sesion';
import { CabeceraPestana } from '~/componentes/Cabecera';
import Celda, { Numero } from '~/componentes/Celda';
import { Panal } from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
import Menu from '~/componentes/Menu';
import HojaRecibir from '~/componentes/HojaRecibir';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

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
        <Menu />
      </CabeceraPestana>

      {/* `shrink-0` en TODOS los hijos, y no por costumbre: sin él este mismo
          bloque se aplastaba. En una columna flex los hijos encogen antes de
          que el contenedor decida desplazarse, así que la tarjeta de abajo
          —que lleva `overflow-hidden`— perdía media fila: se veía «Encargar un
          trabajo» cortado por la mitad, sin su precio ni su estado. */}
      <div className="aparecer flex min-h-0 grow flex-col overflow-y-auto px-5 pb-5">
        <div className="flex shrink-0 justify-center pb-1">
          <Panal icono="chat" tamano={150} />
        </div>

        {connected ? (
          <Dentro saldos={saldos} sinNada={sinNada} T={T} />
        ) : (
          <Fuera conectando={connecting} onConectar={connect} T={T} />
        )}

        {sinNada ? (
          <>
            <ol className="tarjeta mt-5 shrink-0 overflow-hidden">
              <Paso n={1} titulo={T.arranque.paso1Titulo} pie={T.arranque.paso1Pie} />
              <div className="h-px bg-[rgba(183,168,252,.1)]" />
              <Paso n={2} titulo={T.arranque.paso2Titulo} pie={T.arranque.paso2Pie} />
              <div className="h-px bg-[rgba(183,168,252,.1)]" />
              <Paso n={3} titulo={T.arranque.paso3Titulo} pie={T.arranque.paso3Pie} />
            </ol>
            <button
              type="button"
              onClick={() => setRecibiendo(true)}
              className="pulsable boton boton-miel boton-grande mt-4 shrink-0"
            >
              <Icono nombre="recibir" tamano={17} color="#14111E" grosor={2.2} />
              {T.arranque.verDireccion}
            </button>
          </>
        ) : (
          <>
            <div className="tarjeta mt-5 shrink-0 overflow-hidden">
              <Puerta
                icono="chat"
                titulo={T.arranque.hablarTitulo}
                pie={T.arranque.hablarPie}
                estado={T.arranque.hablarEstado}
                bueno
              />
              <div className="h-px bg-[rgba(183,168,252,.1)]" />
              <Puerta
                icono="candado"
                titulo={T.arranque.encargarTitulo}
                pie={T.arranque.encargarPie}
                estado={T.arranque.encargarEstado}
              />
            </div>

            <p className="pozo mt-3 shrink-0 px-3.5 py-3 text-[12px] leading-[1.5] text-ink-3">
              {T.arranque.dondeSeCompra}
            </p>
          </>
        )}

        <button
          type="button"
          onClick={() => navegar('/mercado')}
          className="pulsable boton boton-linea boton-grande mt-4 shrink-0"
        >
          <Icono nombre="mercado" tamano={18} color="#CBC6DF" />
          {T.arranque.verMercado}
        </button>
        <p className="mt-2 shrink-0 text-center text-[12px] text-ink-3">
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

/** Un paso de «Empieza aquí»: su número en su celda, qué hacer y por qué. */
function Paso({ n, titulo, pie }: { n: number; titulo: string; pie: string }): React.ReactElement {
  return (
    <li className="flex items-start gap-3 px-3.5 py-3.5">
      <Numero n={n} />
      <div className="min-w-0 grow">
        <p className="text-[14px] font-semibold">{titulo}</p>
        <p className="mt-0.5 text-[12px] leading-[1.45] text-ink-3">{pie}</p>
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
      <h2 className="shrink-0 text-pretty text-center font-display text-[24px] font-semibold leading-tight -tracking-[0.02em]">
        {T.arranque.fueraTitulo}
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
      <h2 className="shrink-0 text-pretty text-center font-display text-[24px] font-semibold leading-tight -tracking-[0.02em]">
        {sinNada ? T.arranque.aCero : T.arranque.sinHablar}
      </h2>
      <p className="mt-2 shrink-0 text-pretty text-center text-[14px] leading-[1.55] text-ink-2">
        {sinNada ? T.arranque.aCeroTexto : T.arranque.sinHablarTexto}
      </p>

      <div className="mt-5 grid shrink-0 grid-cols-3 gap-2">
        <Bolsillo simbolo="$PANAL" valor={panal?.texto ?? null} color="#E29A2E" cargando={cargando} />
        <Bolsillo simbolo="USDC" valor={usdc?.texto ?? null} color="#7FC8A9" cargando={cargando} />
        <Bolsillo simbolo="MON" valor={mon?.texto ?? null} color="#B7A8FC" cargando={cargando} />
      </div>
      {deBase.length > 0 && (
        <div className="mt-2.5 flex shrink-0 gap-2.5">
          {deBase.map(([simbolo, valor, decimales]) => (
            <Bolsillo key={simbolo} simbolo={simbolo} valor={conDecimales(valor, decimales)} color="#8FA8FF" cargando={false} />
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
              color="#7FC8A9"
              cargando={false}
            />
          ))}
        </div>
      )}
    </>
  );
}

function Bolsillo({
  simbolo,
  valor,
  color,
  cargando,
}: {
  simbolo: string;
  valor: string | null;
  color: string;
  cargando: boolean;
}): React.ReactElement {
  return (
    <div className="tarjeta min-w-0 grow px-3 py-3">
      {cargando && valor === null ? (
        <span className="esqueleto my-0.5 block h-[22px] w-14 rounded" />
      ) : (
        <p
          className={`truncate font-display font-semibold leading-tight ${(valor ?? '').length > 6 ? 'text-[15px]' : 'text-[20px]'}`}
          style={{ color }}
        >
          {valor ?? '—'}
        </p>
      )}
      <p className="mt-1 text-[12px] font-semibold" style={{ color }}>
        {simbolo}
      </p>
    </div>
  );
}

function Puerta({
  icono,
  titulo,
  pie,
  estado,
  bueno = false,
}: {
  icono: 'chat' | 'candado';
  titulo: string;
  pie: string;
  estado: string;
  bueno?: boolean;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-3 px-3.5 py-3.5">
      <Celda icono={icono} tamano={38} color={bueno ? '#A2B972' : '#A894FF'} />
      <div className="min-w-0 grow">
        <p className="text-[14px] font-semibold">{titulo}</p>
        <p className="mt-0.5 text-[12px] leading-[1.4] text-ink-3">{pie}</p>
      </div>
      <span className={`shrink-0 text-[12px] font-semibold ${bueno ? 'text-olive' : 'text-monad-mist'}`}>{estado}</span>
    </div>
  );
}
