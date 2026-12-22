import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { CADENA_BASE } from '@panal/sdk';
import { BASE_ENABLED, CADENA_PRINCIPAL, nombreDeCadena } from '@/contracts/config';
import { CabeceraPestana } from '~/componentes/Cabecera';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import { conDecimales, useSaldos } from '~/lib/usarSaldos';
import { useSesion } from '~/lib/sesion';
import { useCambio } from '~/lib/cambio';
import { copiar } from '~/lib/wallets';
import Icono from '~/componentes/Icono';
import Celda, { Numero } from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import { Panal } from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import HojaRecibir from '~/componentes/HojaRecibir';
import Menu from '~/componentes/Menu';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { usePendiente } from '~/lib/agentes';
import { monto } from '~/lib/formato';
import Dolares from '~/componentes/Dolares';

/**
 * El saldo.
 *
 * Era un botón «Conectar wallet» pegado al título sobre una pantalla entera
 * vacía, y el botón además no hacía nada. Ahora es lo que tiene que ser: qué
 * tienes, en qué se gasta cada cosa y cuál es tu dirección para recibir.
 *
 * Las tres monedas van separadas y con su explicación al lado a propósito. Es
 * la pregunta que de verdad se hace quien abre esta pantalla —«¿puedo pagar lo
 * que quiero hacer?»— y la respuesta depende de CUÁL tengas: con $PANAL o USDC y
 * cero MON se puede hablar con un agente, pero encargar necesita algo de MON
 * para el gas. USDC sale siempre, aunque esté a cero: desde el V3 es una de las
 * tres monedas de los encargos, y antes no aparecía en ningún sitio.
 */
export default function Saldo(): React.ReactElement {
  const { address, addressShort, connected, connecting, connect, disconnect, wrongNetwork, cambiarARedDePanal } =
    useWallet();
  // Lo aprobado que espera en el escrow. Es la misma lectura que el panel del
  // agente, con su caché: mirar aquí no añade consultas.
  const { data: pendiente } = usePendiente(connected ? (address ?? undefined) : undefined);
  const { panal, mon, usdc, estables, base, cargando } = useSaldos();
  const sesion = useSesion();
  const { cambiar } = useCambio();
  const T = useTextos();
  const [copiado, setCopiado] = useState(false);
  const [recibiendo, setRecibiendo] = useState(false);
  const navegar = useNavigate();

  const alCopiar = async (): Promise<void> => {
    if (!address) return;
    if (await copiar(address)) {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    }
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana titulo={T.saldo.titulo}>
        <Menu />
      </CabeceraPestana>

      {!connected ? (
        <SinWallet conectando={connecting} onConectar={connect} T={T} />
      ) : (
        <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-5">
          {wrongNetwork && (
            <div className="tarjeta-terra shrink-0 p-4">
              <div className="flex items-center gap-3">
                <Celda icono="info" color="#E0805A" tamano={36} />
                <p className="text-[14px] font-semibold">{T.saldo.otraRedTitulo}</p>
              </div>
              <p className="mt-2 text-[12.5px] leading-[1.5] text-ink-2">
                {T.saldo.otraRedTexto(nombreDeCadena(CADENA_PRINCIPAL))}
              </p>
              <button type="button" onClick={cambiarARedDePanal} className="pulsable boton boton-peligro mt-3 w-full">
                {T.barraRed.cambiar(nombreDeCadena(CADENA_PRINCIPAL))}
              </button>
            </div>
          )}

          {/* La cartera: de quién es, dónde firma y los dos botones que se
              buscan al entrar. Lo que hay va debajo, moneda a moneda: no se
              suma, porque no se gastan en lo mismo. */}
          <section
            className="relative shrink-0 overflow-hidden rounded-[24px] p-5"
            style={{
              background:
                'radial-gradient(120% 110% at 100% 0%, #6A4FF0 0%, rgba(106,79,240,.35) 45%, rgba(106,79,240,0) 75%), radial-gradient(110% 90% at 0% 110%, rgba(226,154,46,.38) 0%, rgba(226,154,46,0) 60%), #221C3A',
              boxShadow: '0 0 0 1px rgba(183,168,252,.22) inset, 0 20px 44px -24px rgba(106,79,240,.9)',
            }}
          >
            <PanalDeFondo />
            <div className="relative flex items-center justify-between gap-3">
              {/* Sin `uppercase`: un nombre lo escribe una persona, y «Nómina»
                  convertido en «NÓMINA» ya no es el que puso. */}
              <p className="min-w-0 truncate font-display text-[19px] font-semibold -tracking-[0.01em]">
                {sesion.wallet?.nombre ?? T.comun.tuDireccion}
              </p>
              {/* Cuál de las dos está firmando. No es un detalle: decide si al
                  aprobar algo se abre otra app o no se abre nada. */}
              <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/30 px-2.5 py-1.5 text-[12px] font-medium text-ink">
                <Icono nombre={sesion.abierta ? 'llave' : 'eslabon'} tamano={12} color={sesion.abierta ? '#F2B552' : '#D8CFFF'} />
                {sesion.abierta ? T.menu.firmaAqui : T.menu.firmaFuera}
              </span>
            </div>
            {/* Tocarla la copia entera: es lo que casi siempre se quiere hacer con
                ella. En su propia fila: al lado de «Firma en este teléfono», en
                una pantalla de 360 px se partía en dos. */}
            <button
              type="button"
              onClick={alCopiar}
              aria-label={T.comun.copiarDireccion}
              className="pulsable tocable relative -ml-1 flex items-center gap-2 whitespace-nowrap px-1 font-mono text-[13px] text-[#D8CFFF]"
            >
              {addressShort}
              <Icono nombre={copiado ? 'check' : 'copiar'} tamano={15} color={copiado ? '#C4DB93' : '#D8CFFF'} grosor={2} />
              {copiado && <span className="aparecer font-sans text-[12px] font-semibold text-[#C4DB93]">{T.comun.copiada}</span>}
            </button>

            {/* Mandar y recibir, que es lo primero que se busca en una cartera.
                Estaban SOLO dentro del llavero, una pantalla más adentro, así que
                desde aquí —donde se mira el saldo— no había forma de mover nada.

                Recibir se abre aquí mismo: no firma nada, solo enseña la
                dirección, y eso vale igual para una wallet del llavero que para
                una conectada por fuera.

                Enviar manda al llavero con `?hacer=enviar`. Firmar exige la llave
                descifrada y esa solo existe allí, tras el PIN; duplicar el
                desbloqueo en esta pantalla sería duplicar la parte delicada. Con
                una wallet de fuera no sale: mandar desde ella se hace en su app,
                que es la que tiene su clave. */}
            <div className="relative mt-3 flex gap-2.5">
              {sesion.wallet && (
                <button
                  type="button"
                  onClick={() => navegar('/llavero?hacer=enviar')}
                  className="pulsable boton boton-miel !min-h-[50px] grow basis-0 text-[15px]"
                >
                  <Icono nombre="enviar" tamano={17} color="#14111E" grosor={2.4} />
                  {T.saldo.enviar}
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecibiendo(true)}
                className={`pulsable boton !min-h-[50px] grow basis-0 text-[15px] ${
                  sesion.wallet ? '!border-white/25 !bg-white/10 text-ink' : 'boton-miel'
                }`}
              >
                <Icono nombre="recibir" tamano={17} color={sesion.wallet ? '#F2EFFA' : '#14111E'} grosor={2.4} />
                {T.saldo.recibir}
              </button>
            </div>
          </section>

          {/* LO APROBADO QUE NO ESTÁ EN ESTE SALDO. Es el sitio donde alguien que
              acaba de cobrar un encargo mira, no ve el dinero y cree que no le
              han pagado: el escrow ACREDITA, no envía. Por eso se dice aquí
              arriba, con la cantidad, y lleva a donde retirarlo es un botón.
              Solo sale si hay algo esperando. A la guardia y no al panel: el
              panel pide estar dado de alta, y quien solo paga también tiene
              aquí lo que le devolvieron. */}
          {address && pendiente?.hay && (
            <Enlace
              a={`/guardia/${address.toLowerCase()}`}
              tono="miel"
              icono="cartera"
              titulo={T.saldo.enEscrow(
                [
                  pendiente.mon > 0n ? `${monto(pendiente.mon)} MON` : null,
                  pendiente.panal > 0n ? `${monto(pendiente.panal)} $PANAL` : null,
                  pendiente.usdc > 0n ? `${monto(pendiente.usdc, 'USDC')} USDC` : null,
                  pendiente.eth > 0n ? `${monto(pendiente.eth, 'ETH')} ETH` : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              )}
              pie={T.saldo.enEscrowPie}
            />
          )}

          {/* Cada red con su bloque: Monad, la principal, arriba; Base debajo.
              $PANAL primero: es la moneda oficial. Luego USDC y MON. */}
          <Red cadena={CADENA_PRINCIPAL} etiqueta={T.saldo.redPrincipal}>
            <Moneda simbolo="$PANAL" color="#E9A53A" cantidad={panal ?? null} cargando={cargando} para={T.saldo.panalParaQue} pie={T.saldo.panalPie} />
            <Moneda simbolo="USDC" color="#7FC8A9" cantidad={usdc ?? null} cargando={cargando} para={T.saldo.usdcParaQue} pie={T.saldo.usdcPie} />
            <Moneda simbolo="MON" color="#B7A8FC" cantidad={mon ?? null} cargando={cargando} para={T.saldo.monParaQue} pie={T.saldo.monPie} />
            {estables.map((e) => (
              <Moneda
                key={e.simbolo}
                simbolo={e.simbolo}
                color="#7FC8A9"
                cantidad={{ valor: e.valor, texto: conDecimales(e.valor, e.decimales) }}
                cargando={false}
                para={T.saldo.usdcParaQue}
              />
            ))}
          </Red>
          {/* Base con su propio bloque: su USDC no es el de Monad, y con todo a
              cero también se ve que esta wallet puede recibir allí. */}
          {BASE_ENABLED && (
            <Red cadena={CADENA_BASE} etiqueta={T.saldo.redSegunda}>
              <Moneda
                simbolo="ETH"
                color="#8FA8FF"
                cantidad={base ? { valor: base.eth, texto: conDecimales(base.eth, 18) } : null}
                cargando={cargando}
                para={T.saldo.ethParaQue}
                pie={T.saldo.ethPie}
              />
              <Moneda
                simbolo="USDC"
                color="#7FC8A9"
                cantidad={base ? { valor: base.usdc, texto: conDecimales(base.usdc, 6) } : null}
                cargando={cargando}
                para={T.saldo.usdcParaQue}
                pie={T.saldo.usdcPie}
              />
            </Red>
          )}
          <p className="shrink-0 px-1 text-[12px] leading-[1.5] text-ink-3">
            {BASE_ENABLED ? `${T.saldo.mismaDireccion} ` : ''}
            {T.saldo.dondeSeCompra}
          </p>

          {/* El llavero cuelga de aquí y no de una pestaña propia: es otra
              forma de tener una wallet, así que vive donde se mira la que hay.
              Y los agentes, por lo mismo: administrar uno es conectar SU wallet. */}
          <Enlace a="/llavero" icono="llave" color="#E9A53A" titulo={T.saldo.llavero} pie={T.saldo.llaveroPie} />
          <Enlace a="/agentes" icono="hexagono" titulo={T.saldo.agentes} pie={T.saldo.agentesPie} />

          {/* Cambiar de wallet, donde se mira cuál hay. Antes esto solo se
              podía hacer desconectando, y desconectar no es lo que se quiere
              cuando lo que se busca es pagar con otra. */}
          <div className="flex shrink-0 flex-col items-stretch gap-1 pt-1">
            <button type="button" onClick={() => cambiar()} className="pulsable boton boton-linea">
              <Icono nombre="recargar" tamano={16} color="#CBC6DF" />
              {T.saldo.cambiarWallet}
            </button>
            <button type="button" onClick={disconnect} className="pulsable boton text-[13.5px] !font-medium text-ink-3">
              {T.saldo.desconectar(addressShort ?? '')}
            </button>
          </div>
        </div>
      )}

      {recibiendo && address && (
        <HojaRecibir
          wallet={{
            direccion: address,
            // El nombre que se le puso si es del llavero; si viene de fuera, la
            // dirección corta, que es como la llama su propia app.
            nombre: sesion.wallet?.nombre ?? `${address.slice(0, 6)}…${address.slice(-4)}`,
          }}
          onCerrar={() => setRecibiendo(false)}
          T={T}
        />
      )}
    </div>
  );
}

interface Cantidad {
  texto: string;
  valor: bigint;
}

/** Una red: su insignia, si es la principal o la segunda, y sus monedas. */
function Red({ cadena, etiqueta, children }: { cadena: number; etiqueta: string; children: React.ReactNode }): React.ReactElement {
  return (
    <section className="shrink-0">
      <div className="mb-2 mt-1 flex items-center gap-2 px-1">
        <InsigniaDeCadena cadena={cadena} />
        <span className="text-[12px] text-ink-3">{etiqueta}</span>
      </div>
      <div className="tarjeta divide-y divide-[rgba(183,168,252,.1)] overflow-hidden">{children}</div>
    </section>
  );
}

/**
 * Una moneda: cuánto hay y, al tocarla, para qué sirve.
 *
 * Las explicaciones iban en su propia tarjeta debajo de los saldos: cuatro
 * párrafos siempre abiertos que se leen una vez en la vida. Aquí están en la
 * moneda de la que hablan, y se abren cuando alguien se lo pregunta.
 */
function Moneda({
  simbolo,
  color,
  cantidad,
  cargando,
  para,
  pie,
}: {
  simbolo: string;
  color: string;
  cantidad: Cantidad | null;
  cargando: boolean;
  para: string;
  pie?: string;
}): React.ReactElement {
  const [abierta, setAbierta] = useState(false);
  const vacia = cantidad !== null && cantidad.valor === 0n;
  return (
    <div>
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        aria-expanded={abierta}
        className="pulsable flex min-h-[64px] w-full items-center gap-3 px-3.5 py-2.5 text-left"
      >
        <Numero n={simbolo.replace('$', '').slice(0, 1)} tamano={38} color={color} />
        <span className="flex min-w-0 shrink-0 items-center gap-1.5 text-[14.5px] font-semibold">
          {simbolo}
          <Icono
            nombre="desplegar"
            tamano={11}
            color="#8F88AA"
            grosor={2.6}
            className={`transition-transform duration-200 ${abierta ? 'rotate-180' : ''}`}
          />
        </span>
        <span className="flex min-w-0 grow flex-col items-end">
          {cargando && cantidad === null ? (
            <span className="esqueleto h-5 w-20 rounded-md" />
          ) : (
            <span className={`max-w-full truncate font-display text-[18px] font-semibold leading-tight ${vacia ? 'text-ink-3' : ''}`}>
              {cantidad?.texto ?? '—'}
            </span>
          )}
          {cantidad && cantidad.valor > 0n && <Dolares wei={cantidad.valor} simbolo={simbolo} className="mt-0.5 block text-[12px]" />}
        </span>
      </button>
      {abierta && (
        <div className="aparecer px-3.5 pb-3.5 pl-[64px]">
          <p className="text-[13px] leading-[1.5] text-ink-2">{para}</p>
          {pie && <p className="mt-1 text-[12px] leading-[1.5] text-ink-3">{pie}</p>}
        </div>
      )}
    </div>
  );
}

/** Un panal apenas marcado en la esquina de la tarjeta: la marca, sin ruido. */
function PanalDeFondo(): React.ReactElement {
  const celdas: [number, number][] = [
    [0, 0],
    [32, 0],
    [64, 0],
    [16, 27],
    [48, 27],
    [80, 27],
    [32, 54],
    [64, 54],
    [48, -27],
    [80, -27],
  ];
  return (
    <svg
      viewBox="-20 -50 120 130"
      className="pointer-events-none absolute -right-8 -top-12 h-[210px] w-[196px]"
      fill="none"
      aria-hidden
    >
      <g stroke="rgba(242,239,250,.13)" strokeWidth="1">
        {celdas.map(([x, y]) => (
          <polygon key={`${x},${y}`} points="0,-18 16,-9 16,9 0,18 -16,9 -16,-9" transform={`translate(${x},${y})`} />
        ))}
      </g>
    </svg>
  );
}

/** Sin wallet no hay saldo que enseñar, así que la pantalla es la puerta. */
function SinWallet({
  conectando,
  onConectar,
  T,
}: {
  conectando: boolean;
  onConectar: () => void;
  T: Textos;
}): React.ReactElement {
  return (
    <div className="aparecer flex min-h-0 grow flex-col items-center justify-center px-6 pb-10">
      <Panal icono="cartera" tamano={170} />
      <h2 className="mt-4 text-center font-display text-[24px] font-semibold leading-tight -tracking-[0.02em]">
        {T.saldo.conectaTitulo}
      </h2>
      <p className="mt-2 max-w-[290px] text-pretty text-center text-[14px] leading-[1.55] text-ink-2">{T.saldo.conectaTexto}</p>
      <button type="button" onClick={onConectar} disabled={conectando} className="pulsable boton boton-grande boton-miel mt-7 max-w-[320px]">
        {conectando && <Cargando />}
        {conectando ? T.comun.conectando : T.comun.conectarWallet}
      </button>
    </div>
  );
}
