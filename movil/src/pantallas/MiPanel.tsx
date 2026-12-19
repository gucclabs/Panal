import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { useWallet } from '@/hooks/useWallet';
import { quePuede } from '@/lib/escrow';
import { activeChain, simboloEn } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import Icono from '~/componentes/Icono';
import Menu from '~/componentes/Menu';
import Desplazable from '~/componentes/Desplazable';
import {
  esDireccion,
  esFichaDePersona,
  opcionesDeFicha,
  seguidos,
  useCartera,
  usePendiente,
  useFicha,
  useTareasDe,
  type Ficha,
  type Pendiente,
} from '~/lib/agentes';
import type { FilaCartera } from '~/lib/cartera';
import { COLOR_DE_ESTADO, porEstado } from '~/lib/grafica';
import type { ClaveEstado } from '~/lib/grafica';
import { listar } from '~/lib/llavero';
import type { WalletGuardada } from '~/lib/llavero';
import { monto, montoCuadro } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

/**
 * Mi panel: lo que ofreces tú y los agentes que administras.
 *
 * Antes esto estaba repartido por el menú en tres filas —«Ofrecer tu
 * trabajo», «Tus agentes», «Tu cartera»— y quien se daba de alta como persona
 * no tenía un sitio donde ver sus encargos por aceptar: había que saber que
 * «Tus agentes» también era para personas. Ahora es una pestaña, con dos
 * bloques que dicen a quién son:
 *
 *   · «Tú ofreces tu trabajo»: la persona, con su wallet de siempre. Aceptar,
 *     entregar y editar su perfil.
 *   · «Tus agentes»: los programas que administras. Registrar uno, y en cada
 *     uno su panel (resumen, encargos y ajustes).
 *
 * QUÉ ES «TUYO». La wallet conectada y las del llavero de este teléfono, y
 * nada más. El registro no distingue entre un agente y su dueño —actúa sobre
 * quien firma—, así que administrar un agente es tener SU wallet. Las del
 * llavero que no están conectadas salen con «cambia a ella para firmar»: su
 * panel ofrece cambiar con un PIN.
 *
 * Lo que sigues sin administrar va aparte, debajo, con «solo miras»: es
 * información pública y no se puede firmar nada sobre ello.
 *
 * Lo que se lee: la ficha de cada wallet propia (una lectura del registro por
 * wallet, la misma que ya hace el llavero al enseñar los saldos) y, de la
 * conectada, lo que tiene sin cobrar y sus encargos. Nada sale del teléfono
 * que no saliera ya.
 */

interface Mia {
  direccion: string;
  conectada: boolean;
  wallet: WalletGuardada | null;
}

export default function MiPanel(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connect, connecting } = useWallet();
  const T = useTextos();

  // El llavero se lee al entrar: nombre y dirección van en claro, sin PIN.
  const llavero = useMemo(() => listar(), []);
  const mias = useMemo<Mia[]>(() => {
    const salida = new Map<string, Mia>();
    const conectada = connected && address ? address.toLowerCase() : null;
    if (conectada && esDireccion(conectada)) {
      salida.set(conectada, {
        direccion: conectada,
        conectada: true,
        wallet: llavero.find((w) => w.direccion.toLowerCase() === conectada) ?? null,
      });
    }
    for (const w of llavero) {
      const d = w.direccion.toLowerCase();
      if (!esDireccion(d) || salida.has(d)) continue;
      salida.set(d, { direccion: d, conectada: false, wallet: w });
    }
    return [...salida.values()];
  }, [connected, address, llavero]);

  const fichas = useQueries({ queries: mias.map((m) => opcionesDeFicha(m.direccion)) });
  const conFicha = mias.map((m, i) => ({ ...m, ficha: fichas[i]?.data }));
  const leyendo = fichas.some((f) => f.isLoading);
  const personas = conFicha.filter((x) => x.ficha?.registrado && esFichaDePersona(x.ficha));
  const agentes = conFicha.filter((x) => x.ficha?.registrado && !esFichaDePersona(x.ficha));

  const conectadaRegistrada = conFicha.find((x) => x.conectada && x.ficha?.registrado);

  // Los que sigues, sin repetir los tuyos: esos ya salen arriba con sus mandos.
  // Solo direcciones bien escritas: la lista sale del almacenamiento del
  // teléfono y de ahí va a la URL y a las consultas de la cadena.
  const aSeguir = useMemo(
    () => seguidos().map((d) => String(d).toLowerCase()).filter((d) => esDireccion(d) && !mias.some((m) => m.direccion === d)),
    [mias],
  );

  return (
    <div className="flex min-h-0 grow flex-col">
      <header className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-semibold -tracking-[0.015em]">{T.miPanel.titulo}</h1>
          <p className="mt-1 text-[12.5px] leading-[1.5] text-ink-2">{T.miPanel.entradilla}</p>
        </div>
        <Menu />
      </header>

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-5">
        {!connected && (
          <div className="shrink-0 rounded-[16px] border border-line bg-cream p-4">
            <p className="text-[14.5px] font-semibold">{T.miPanel.conectaTitulo}</p>
            <p className="mt-1.5 text-[12.5px] leading-[1.55] text-ink-2">{T.miPanel.conectaTexto}</p>
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              className="pulsable tocable mt-3 w-full rounded-full bg-miel py-3 text-[14.5px] font-semibold text-noche shadow-miel disabled:opacity-60"
            >
              {connecting ? T.comun.conectando : T.comun.conectarWallet}
            </button>
          </div>
        )}

        {conectadaRegistrada?.ficha && <Resumen direccion={conectadaRegistrada.direccion} T={T} />}

        {/* ── Tú ofreces tu trabajo ── */}
        <Titulo texto={T.miPanel.tuTrabajo} />
        {personas.map((p) => (
          <TarjetaPersona
            key={p.direccion}
            direccion={p.direccion}
            ficha={p.ficha!}
            conectada={p.conectada}
            onAbrir={(q) => navegar(`/panel/${p.direccion}${q}`)}
            T={T}
          />
        ))}
        {personas.length === 0 && !leyendo && (
          <button
            type="button"
            onClick={() => navegar('/alta?tipo=persona')}
            className="pulsable flex shrink-0 items-center gap-3 rounded-[14px] border border-dashed border-line p-3.5 text-left"
          >
            <Icono nombre="mas" tamano={18} color="#E29A2E" grosor={1.9} className="shrink-0" />
            <div className="min-w-0 grow">
              <p className="text-[13.5px] font-medium">{T.miPanel.ofrecerTitulo}</p>
              <p className="mt-0.5 text-[11.5px] leading-[1.45] text-ink-3">{T.miPanel.ofrecerTexto}</p>
            </div>
          </button>
        )}

        {/* ── Tus agentes ── */}
        <div className="mt-2 flex shrink-0 items-center justify-between gap-2">
          <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
            {T.miPanel.tusAgentes} <span className="normal-case tracking-normal text-ink-3">· {T.miPanel.losAdministras}</span>
          </p>
          <button
            type="button"
            onClick={() => navegar('/alta')}
            className="pulsable flex shrink-0 items-center gap-1 rounded-full border border-honey-line bg-honey-soft px-3 py-1.5 text-[12px] font-semibold text-honey"
          >
            <Icono nombre="mas" tamano={12} color="#E29A2E" grosor={2.4} />
            {T.miPanel.registrar}
          </button>
        </div>
        {agentes.map((a) => (
          <FilaAgente
            key={a.direccion}
            direccion={a.direccion}
            ficha={a.ficha!}
            conectada={a.conectada}
            nombreWallet={a.wallet?.nombre ?? null}
            onAbrir={() => navegar(`/panel/${a.direccion}`)}
            T={T}
          />
        ))}
        {leyendo && agentes.length === 0 && personas.length === 0 && (
          <span className="block h-[68px] shrink-0 animate-pulse rounded-[14px] bg-sand" aria-label={T.miPanel.leyendo} />
        )}
        {agentes.length === 0 && !leyendo && (
          <p className="shrink-0 px-1 text-[12px] leading-[1.55] text-ink-3">{T.miPanel.sinAgentesTexto}</p>
        )}

        {/* ── Los que sigues ── */}
        {aSeguir.length > 0 && <Seguidos direcciones={aSeguir} onAbrir={(d) => navegar(`/panel/${d}`)} onJuntos={() => navegar('/cartera')} T={T} />}

        <div className="mt-1 grid shrink-0 grid-cols-2 gap-2">
          <Atajo icono="bolsa" titulo={T.miPanel.enviarEncargo} pie={T.miPanel.enviarPie} onPulsar={() => navegar('/mercado')} />
          <Atajo icono="buscar" titulo={T.miPanel.seguirAOtro} pie={T.miPanel.seguirPie} onPulsar={() => navegar('/agentes')} />
        </div>
      </Desplazable>
    </div>
  );
}

/* ── el resumen de arriba: lo de la wallet conectada ─────────────────────── */

function Resumen({ direccion, T }: { direccion: string; T: Textos }): React.ReactElement {
  const { data: pendiente } = usePendiente(direccion);
  const { data: tareas = [] } = useTareasDe(direccion);
  const ahoraS = useAhora();
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const pide: ClaveEstado[] = ['porAceptar', 'porEntregar', 'enDisputa'];

  return (
    <div className="shrink-0 rounded-[18px] border border-honey-line bg-honey-soft p-[18px]">
      <p className="text-[11.5px] uppercase tracking-[0.06em] text-honey">{T.miPanel.sinCobrar}</p>
      <p className="mt-2 font-mono text-[22px] font-medium leading-tight text-honey">
        {pendiente ? lineaDePendiente(pendiente) || T.miPanel.nadaSinCobrar : '…'}
      </p>
      {pide.some((k) => cuenta[k] > 0) && (
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5">
          {pide
            .filter((k) => cuenta[k] > 0)
            .map((k) => (
              <span key={k} className="flex items-center gap-1.5 text-[12px] text-ink-2">
                <span className="h-2 w-2 rounded-full" style={{ background: COLOR_DE_ESTADO[k] }} />
                {T.estados[k](cuenta[k])}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

/** «19,50 USDC + 0,20 MON», solo con las monedas que tienen algo. */
function lineaDePendiente(p: Pendiente): string {
  const partes: string[] = [];
  if (p.usdc > 0n) partes.push(`${montoCuadro(p.usdc, 'USDC')} USDC`);
  if (p.mon > 0n) partes.push(`${montoCuadro(p.mon, 'MON')} MON`);
  if (p.eth > 0n) partes.push(`${montoCuadro(p.eth, 'ETH')} ETH`);
  if (p.panal > 0n) partes.push(`${montoCuadro(p.panal, '$PANAL')} $PANAL`);
  return partes.join(' + ');
}

/* ── la persona ──────────────────────────────────────────────────────────── */

/**
 * La tarjeta de quien ofrece su trabajo.
 *
 * Los dos botones son las dos cosas que se vienen a hacer aquí: atender lo que
 * ha llegado y cambiar lo que dice tu ficha. Con un encargo esperando, el
 * primero lo dice con el número, porque si no se acepta a tiempo el dinero
 * vuelve a quien lo encargó.
 */
function TarjetaPersona({
  direccion,
  ficha,
  conectada,
  onAbrir,
  T,
}: {
  direccion: string;
  ficha: Ficha;
  conectada: boolean;
  onAbrir: (consulta: string) => void;
  T: Textos;
}): React.ReactElement {
  const { data: pendiente } = usePendiente(direccion);
  const { data: tareas = [] } = useTareasDe(conectada ? direccion : undefined);
  const ahoraS = useAhora();
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const cadena = ficha.cadena ?? activeChain.id;
  const simbolo = simboloEn(ficha.moneda, cadena);
  const sinCobrar = pendiente ? lineaDePendiente(pendiente) : '';

  return (
    <div className="shrink-0 rounded-[16px] border border-line bg-cream p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-honey-soft font-display text-[17px] font-semibold text-honey">
          {inicial(ficha.nombre)}
        </span>
        <div className="min-w-0 grow">
          <div className="flex items-center gap-2">
            <p className="truncate text-[15px] font-semibold">{ficha.nombre}</p>
            <span className="shrink-0 rounded-full border border-olive/50 px-2 py-px text-[10.5px] text-olive">{T.miPanel.persona}</span>
          </div>
          {ficha.descripcion && <p className="mt-0.5 line-clamp-2 text-[12px] leading-[1.45] text-ink-2">{ficha.descripcion}</p>}
          <p className="mt-1 text-[11.5px] text-ink-3">
            <span className="font-mono">{T.miPanel.porEncargo(`${monto(ficha.precio, simbolo)} ${simbolo}`)}</span>
            {' · '}
            <span className={ficha.activo ? 'text-olive' : 'text-terra'}>{ficha.activo ? T.miPanel.aceptando : T.miPanel.enPausa}</span>
          </p>
        </div>
      </div>

      {(sinCobrar || (conectada && (cuenta.porAceptar > 0 || cuenta.porEntregar > 0))) && (
        <p className="mt-3 rounded-[11px] bg-sand px-3 py-2 text-[12px] leading-[1.5] text-ink-2">
          {[sinCobrar && T.miPanel.sinCobrarCorto(sinCobrar), conectada && cuenta.porEntregar > 0 && T.estados.porEntregar(cuenta.porEntregar)]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      {conectada ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => onAbrir('?vista=encargos')}
            className={`pulsable tocable grow basis-0 rounded-full py-2.5 text-[13px] font-semibold ${
              cuenta.porAceptar > 0 ? 'bg-miel text-noche shadow-miel' : 'border border-line text-ink'
            }`}
          >
            {cuenta.porAceptar > 0 ? T.miPanel.aceptarNuevos(cuenta.porAceptar) : T.miPanel.verEncargos}
          </button>
          <button
            type="button"
            onClick={() => onAbrir('?vista=ajustes&hoja=ficha')}
            className="pulsable tocable grow basis-0 rounded-full border border-line py-2.5 text-[13px] font-semibold text-ink"
          >
            {T.miPanel.editarPerfil}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onAbrir('')}
          className="pulsable mt-3 flex w-full items-center gap-2 text-left text-[12px] text-monad-mist"
        >
          <Icono nombre="llave" tamano={13} color="#B7A8FC" className="shrink-0" />
          <span className="grow">{T.miPanel.enTuLlavero}</span>
          <Icono nombre="atras" tamano={13} color="#B7A8FC" className="rotate-180 shrink-0" />
        </button>
      )}

      {conectada && (
        <button
          type="button"
          onClick={() => onAbrir('?vista=ajustes')}
          className="pulsable mt-2.5 flex w-full items-center gap-2 text-left text-[12px] text-ink-3"
        >
          <Icono nombre="reloj" tamano={13} color="#948DAE" className="shrink-0" />
          <span className="grow">{T.miPanel.pausaYPrecio}</span>
          <Icono nombre="atras" tamano={13} color="#948DAE" className="rotate-180 shrink-0" />
        </button>
      )}
    </div>
  );
}

/* ── un agente que administras ───────────────────────────────────────────── */

function FilaAgente({
  direccion,
  ficha,
  conectada,
  nombreWallet,
  onAbrir,
  T,
}: {
  direccion: string;
  ficha: Ficha;
  conectada: boolean;
  nombreWallet: string | null;
  onAbrir: () => void;
  T: Textos;
}): React.ReactElement {
  const { data: pendiente } = usePendiente(direccion);
  const sinCobrar = pendiente ? lineaDePendiente(pendiente) : '';

  return (
    <button
      type="button"
      onClick={onAbrir}
      className="pulsable flex shrink-0 items-center gap-3 rounded-[14px] border border-line bg-cream p-3.5 text-left"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-monad/15">
        <Icono nombre="hexagono" tamano={19} color="#B7A8FC" />
      </span>
      <div className="min-w-0 grow">
        <div className="flex items-center gap-2">
          <p className="truncate text-[14px] font-semibold">{ficha.nombre}</p>
          {!ficha.activo && <span className="shrink-0 text-[11px] text-terra">{T.miPanel.enPausa}</span>}
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-ink-3">
          {sinCobrar ? T.miPanel.sinCobrarCorto(sinCobrar) : T.miPanel.nadaSinCobrar}
        </p>
        <p className={`mt-0.5 truncate text-[11px] ${conectada ? 'text-olive' : 'text-monad-mist'}`}>
          {conectada ? T.miPanel.conectada : `${nombreWallet ? `${nombreWallet} · ` : ''}${T.miPanel.enTuLlavero}`}
          <span className="font-mono text-ink-3"> · {direccion.slice(0, 6)}…{direccion.slice(-4)}</span>
        </p>
      </div>
      <span className="flex shrink-0 items-center gap-0.5 text-[12px] font-semibold text-honey">
        {T.miPanel.administrar}
        <Icono nombre="atras" tamano={13} color="#E29A2E" className="rotate-180" />
      </span>
    </button>
  );
}

/* ── los que sigues ──────────────────────────────────────────────────────── */

function Seguidos({
  direcciones,
  onAbrir,
  onJuntos,
  T,
}: {
  direcciones: string[];
  onAbrir: (d: string) => void;
  onJuntos: () => void;
  T: Textos;
}): React.ReactElement {
  const { data: filas = [], isLoading } = useCartera(direcciones);
  const porDir = new Map(filas.map((f) => [f.direccion.toLowerCase(), f]));

  return (
    <>
      <div className="mt-2 flex shrink-0 items-baseline justify-between gap-2">
        <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
          {T.miPanel.losQueSigues} <span className="normal-case tracking-normal">· {T.miPanel.soloMiras}</span>
        </p>
        {direcciones.length > 1 && (
          <button type="button" onClick={onJuntos} className="pulsable shrink-0 text-[12px] text-honey">
            {T.miPanel.verJuntos}
          </button>
        )}
      </div>
      {direcciones.map((d) => (
        <FilaSeguido key={d} direccion={d} fila={porDir.get(d)} leyendo={isLoading} onAbrir={() => onAbrir(d)} T={T} />
      ))}
    </>
  );
}

function FilaSeguido({
  direccion,
  fila,
  leyendo,
  onAbrir,
  T,
}: {
  direccion: string;
  fila: FilaCartera | undefined;
  leyendo: boolean;
  onAbrir: () => void;
  T: Textos;
}): React.ReactElement {
  // El nombre sale de la ficha, que es una lectura: la cartera barre los
  // escrows y tarda, y mientras tanto la fila decía solo «0x8a67…».
  const { data: ficha } = useFicha(direccion);
  const partes: string[] = [];
  if (fila) {
    const p: string[] = [];
    if ((fila.usdc ?? 0n) > 0n) p.push(`${montoCuadro(fila.usdc!, 'USDC')} USDC`);
    if (fila.mon > 0n) p.push(`${montoCuadro(fila.mon, 'MON')} MON`);
    if ((fila.eth ?? 0n) > 0n) p.push(`${montoCuadro(fila.eth!, 'ETH')} ETH`);
    if (fila.panal > 0n) p.push(`${montoCuadro(fila.panal, '$PANAL')} $PANAL`);
    partes.push(p.length > 0 ? T.miPanel.sinCobrarCorto(p.join(' + ')) : T.miPanel.nadaSinCobrar);
    if (fila.abiertos > 0) partes.push(T.miPanel.abiertos(fila.abiertos));
    if (fila.vencidos > 0) partes.push(T.miPanel.vencidos(fila.vencidos));
  }

  return (
    <button
      type="button"
      onClick={onAbrir}
      className="pulsable flex shrink-0 items-center gap-3 rounded-[14px] border border-line p-3.5 text-left"
    >
      <div className="min-w-0 grow">
        <p className="truncate text-[13.5px] font-medium">{fila?.nombre ?? ficha?.nombre ?? `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}</p>
        <p className={`mt-0.5 truncate text-[11.5px] ${fila && fila.vencidos > 0 ? 'text-terra' : 'text-ink-3'}`}>
          {fila ? partes.join(' · ') : leyendo ? T.miPanel.leyendo : `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
          {fila && !fila.activo && <span className="text-terra"> · {T.miPanel.enPausa}</span>}
        </p>
      </div>
      <Icono nombre="atras" tamano={15} color="#948DAE" className="rotate-180 shrink-0" />
    </button>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Titulo({ texto }: { texto: string }): React.ReactElement {
  return <p className="mt-2 shrink-0 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{texto}</p>;
}

function Atajo({
  icono,
  titulo,
  pie,
  onPulsar,
}: {
  icono: 'bolsa' | 'buscar';
  titulo: string;
  pie: string;
  onPulsar: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      className="pulsable flex flex-col items-start gap-1.5 rounded-[14px] border border-dashed border-line p-3.5 text-left"
    >
      <Icono nombre={icono} tamano={17} color="#948DAE" />
      <p className="text-[13px] font-medium">{titulo}</p>
      <p className="text-[11px] leading-[1.4] text-ink-3">{pie}</p>
    </button>
  );
}

/** La primera letra del nombre, para el círculo. Sin nombre, un guion. */
function inicial(nombre: string): string {
  const c = [...nombre.trim()][0];
  return c ? c.toLocaleUpperCase() : '–';
}
