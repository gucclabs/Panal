import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { quePuede } from '@/lib/escrow';
import { leerMarca } from '@/lib/marca';
import { activeChain, simboloEn } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import { Apartado, CabeceraPestana } from '~/componentes/Cabecera';
import { HEX } from '~/componentes/Celda';
import Cuadro from '~/componentes/Cuadro';
import Enlace from '~/componentes/Enlace';
import Frase from '~/componentes/Frase';
import Hexagono from '~/componentes/Hexagono';
import Pieza, { Moneda } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
import Campana from '~/componentes/Campana';
import Menu from '~/componentes/Menu';
import Desplazable from '~/componentes/Desplazable';
import {
  esDireccion,
  esFichaDePersona,
  seguidos,
  useCartera,
  usePendiente,
  useFicha,
  useTareasDe,
  type Ficha,
  type Pendiente,
} from '~/lib/agentes';
import type { FilaCartera } from '~/lib/cartera';
import { porEstado } from '~/lib/grafica';
import type { ClaveEstado } from '~/lib/grafica';
import { listar } from '~/lib/llavero';
import { monto, montoCuadro } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { COLOR } from '~/lib/colores';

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
 * SOLO LA WALLET CONECTADA. Cada wallet tiene su panel, y para ver el de otra
 * se cambia de wallet en el menú. La primera versión (APK 2.65.0) enseñaba
 * también las demás wallets del llavero, y el usuario lo vio como lo que era:
 * datos de otras wallets metiéndose en la que está usando (19-dic-2026). Las
 * wallets del llavero no tienen por qué ser de la misma persona ni del mismo
 * uso, y mezclarlas en una pantalla las ata entre sí a la vista de cualquiera
 * que mire el teléfono.
 *
 * El registro no distingue entre un agente y su dueño —actúa sobre quien
 * firma—, así que administrar un agente es tener SU wallet conectada.
 *
 * Lo que sigues sin administrar va aparte, debajo, con «solo miras»: es
 * información pública y no se puede firmar nada sobre ello.
 *
 * Lo que se lee: la ficha de la wallet conectada, lo que tiene sin cobrar y
 * sus encargos. De las otras wallets del llavero no se pide nada.
 */

export default function MiPanel(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connect, connecting } = useWallet();
  const T = useTextos();

  const dir = connected && address && esDireccion(address) ? address.toLowerCase() : undefined;
  const { data: ficha, isLoading: leyendo, isError } = useFicha(dir);
  /** No se pudo leer: no se le ofrece registrarse a quien quizá ya lo está. */
  const fichaIlegible = isError && !ficha;
  const registrada = !!dir && !!ficha?.registrado;
  const esPersona = registrada && esFichaDePersona(ficha);
  const esAgente = registrada && !esFichaDePersona(ficha);
  // Solo para decir que las demás se ven cambiando de wallet: se cuentan, no se leen.
  const variasWallets = useMemo(() => listar().length > 1, []);

  // Los que sigues, sin repetir la tuya. Solo direcciones bien escritas: la
  // lista sale del almacenamiento del teléfono y va a la URL y a la cadena.
  const aSeguir = useMemo(
    () => seguidos().map((d) => String(d).toLowerCase()).filter((d) => esDireccion(d) && d !== dir),
    [dir],
  );

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana titulo={T.miPanel.titulo} sub={T.miPanel.entradilla}>
        <Campana />
        <Menu />
      </CabeceraPestana>

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-5">
        {!connected && (
          <Cuadro
            pieza="panel"
            lado={128}
            debajo={
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="pulsable boton boton-grande boton-miel mt-4"
              >
                {connecting && <Cargando />}
                {connecting ? T.comun.conectando : T.comun.conectarWallet}
              </button>
            }
          >
            <p className="font-display text-[21px] font-semibold leading-tight -tracking-[0.02em] text-ink">
              <Frase texto={T.miPanel.conectaTitulo} />
            </p>
            <p className="mt-1.5 text-[13px] leading-[1.5]">{T.miPanel.conectaTexto}</p>
          </Cuadro>
        )}

        {fichaIlegible && (
          <p role="alert" className="tarjeta-terra shrink-0 px-3.5 py-2.5 text-[12.5px] leading-[1.55] text-ink">{T.comun.fichaIlegible}</p>
        )}

        {registrada && dir && <Resumen direccion={dir} onAbrir={() => navegar(`/panel/${dir}?vista=encargos`)} T={T} />}

        {/* ── Tú ofreces tu trabajo ── (no con la wallet de un agente: una
            dirección se registra una sola vez, como persona o como agente) */}
        {!esAgente && <Titulo texto={T.miPanel.tuTrabajo} />}
        {esPersona && dir && ficha && (
          <TarjetaPersona direccion={dir} ficha={ficha} onAbrir={(q) => navegar(`/panel/${dir}${q}`)} T={T} />
        )}
        {!registrada && !leyendo && !fichaIlegible && (
          <Enlace
            onPulsar={() => navegar('/alta?tipo=persona')}
            pieza="persona"
            titulo={T.miPanel.ofrecerTitulo}
            pie={T.miPanel.ofrecerTexto}
          />
        )}

        {/* ── Tus agentes ── */}
        <Apartado titulo={T.miPanel.tusAgentes} detalle={T.miPanel.losAdministras} className="mt-3">
          <button type="button" onClick={() => navegar('/alta')} className="pulsable boton boton-miel boton-chico shrink-0">
            <Icono nombre="mas" tamano={14} grosor={3} />
            {T.miPanel.registrar}
          </button>
        </Apartado>
        {esAgente && dir && ficha && <FilaAgente direccion={dir} ficha={ficha} onAbrir={() => navegar(`/panel/${dir}`)} T={T} />}
        {leyendo && (
          <span className="esqueleto block h-[88px] shrink-0 rounded-[22px]" aria-label={T.miPanel.leyendo} />
        )}
        {!esAgente && !leyendo && !fichaIlegible && (
          <div className="tarjeta-hueco flex shrink-0 items-center gap-3 p-3.5">
            <Pieza nombre="agente" tamano={60} className="-my-1" />
            <p className="min-w-0 grow text-[12.5px] leading-[1.5] text-ink-2">{T.miPanel.sinAgentesTexto}</p>
          </div>
        )}
        {connected && variasWallets && (
          <p className="flex shrink-0 items-start gap-2 px-1 text-[12px] leading-[1.5] text-ink-3">
            <Icono nombre="llave" tamano={13} color={COLOR.arena2} className="mt-px shrink-0" />
            {T.miPanel.otraWallet}
          </p>
        )}

        {/* ── Los que sigues ── */}
        {aSeguir.length > 0 && <Seguidos direcciones={aSeguir} onAbrir={(d) => navegar(`/panel/${d}`)} onJuntos={() => navegar('/cartera')} T={T} />}

        <div className="mt-1 grid shrink-0 grid-cols-2 gap-3">
          <Atajo pieza="mercado" titulo={T.miPanel.enviarEncargo} pie={T.miPanel.enviarPie} onPulsar={() => navegar('/mercado')} />
          <Atajo pieza="lupa" titulo={T.miPanel.seguirAOtro} pie={T.miPanel.seguirPie} onPulsar={() => navegar('/agentes')} />
        </div>
      </Desplazable>
    </div>
  );
}

/* ── el resumen de arriba: lo de la wallet conectada ─────────────────────── */

function Resumen({ direccion, onAbrir, T }: { direccion: string; onAbrir: () => void; T: Textos }): React.ReactElement {
  const { data: pendiente } = usePendiente(direccion);
  const { data: tareas = [] } = useTareasDe(direccion);
  const ahoraS = useAhora();
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const partes = pendiente ? partesDePendiente(pendiente) : [];

  return (
    <>
      <Cuadro pieza={partes.length > 0 ? 'garantia' : 'panel'} lado={122}>
        <p className="text-[13px] font-medium">{T.miPanel.sinCobrar}</p>
        {pendiente ? (
          partes.length > 0 ? (
            // Cada moneda en su renglón: seguidas, el corte de línea separaba
            // la cifra de su nombre.
            partes.map(([cifra, moneda]) => (
              <p key={moneda} className="cifra mt-0.5 text-[31px] leading-[1.2]">
                {cifra} <Unidad moneda={moneda} />
              </p>
            ))
          ) : (
            <p className="mt-1 font-display text-[21px] font-semibold leading-tight -tracking-[0.02em] text-ink">{T.miPanel.nadaSinCobrar}</p>
          )
        ) : (
          <span className="esqueleto mt-2 block h-8 w-36 rounded-md" />
        )}
      </Cuadro>

      {/* Lo que espera algo de ti, y a un toque de atenderlo. Los tres siempre:
          un cero también es una respuesta, y así cada cosa está en su sitio. */}
      <div className="grid shrink-0 grid-cols-3 gap-2.5">
        {LO_QUE_PIDE.map(([clave, pieza]) => {
          const n = cuenta[clave];
          return (
            <button key={clave} type="button" onClick={onAbrir} className={`pulsable flex flex-col items-center px-1 pb-3 pt-2 text-center ${n > 0 ? 'tarjeta-miel' : 'tarjeta'}`}>
              <Pieza nombre={pieza} tamano={52} className={n > 0 ? '' : 'opacity-60'} />
              <span className={`cifra mt-0.5 text-[24px] leading-none ${n > 0 ? '' : '!text-ink-3'}`}>{n}</span>
              <span className={`mt-1 text-[12px] font-medium leading-tight ${n > 0 ? 'text-ink' : 'text-ink-3'}`}>{T.estados.nombres[clave]}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

const LO_QUE_PIDE: [ClaveEstado, NombrePieza][] = [
  ['porAceptar', 'nuevo'],
  ['porEntregar', 'plazo'],
  ['enDisputa', 'disputa'],
];

/** El nombre de una moneda junto a su cifra, con el color de esa moneda. */
function Unidad({ moneda }: { moneda: string }): React.ReactElement {
  return (
    <span className="unidad" style={{ color: colorDeMoneda(moneda), WebkitTextFillColor: colorDeMoneda(moneda) }}>
      {moneda}
    </span>
  );
}

/** «19,50 USDC + 0,20 MON», para meterlo en una frase. */
function lineaDePendiente(p: Pendiente): string {
  return partesDePendiente(p)
    .map((x) => x.join(' '))
    .join(' + ');
}

/** Lo que hay por cobrar, moneda a moneda, solo con las que tienen algo. */
function partesDePendiente(p: Pendiente): [string, string][] {
  const partes: [string, string][] = [];
  if (p.usdc > 0n) partes.push([montoCuadro(p.usdc, 'USDC'), 'USDC']);
  if (p.mon > 0n) partes.push([montoCuadro(p.mon, 'MON'), 'MON']);
  if (p.eth > 0n) partes.push([montoCuadro(p.eth, 'ETH'), 'ETH']);
  if (p.panal > 0n) partes.push([montoCuadro(p.panal, '$PANAL'), '$PANAL']);
  return partes;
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
  onAbrir,
  T,
}: {
  direccion: string;
  ficha: Ficha;
  onAbrir: (consulta: string) => void;
  T: Textos;
}): React.ReactElement {
  const { data: tareas = [] } = useTareasDe(direccion);
  const ahoraS = useAhora();
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const cadena = ficha.cadena ?? activeChain.id;
  const simbolo = simboloEn(ficha.moneda, cadena);

  return (
    <div className="tarjeta shrink-0 p-4">
      <div className="flex items-start gap-3.5">
        <Pieza nombre="persona" tamano={76} className="-ml-1 -mt-1" />
        <div className="min-w-0 grow">
          <p className="nombre !text-[18px]">{ficha.nombre}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="chip">{T.miPanel.persona}</span>
            <Activo activo={ficha.activo} T={T} />
          </div>
          {ficha.descripcion && <p className="mt-2 line-clamp-2 text-[13px] leading-[1.45] text-ink-2">{ficha.descripcion}</p>}
        </div>
      </div>

      <div className="pozo mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <span className="flex items-center gap-1.5">
          <Moneda simbolo={simbolo} tamano={26} />
          <span className="cifra text-[17px] leading-none">
            {monto(ficha.precio, simbolo)} <Unidad moneda={simbolo} />
          </span>
        </span>
        <span className="text-[12.5px] text-ink-3">{T.miPanel.porEncargo}</span>
      </div>

      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          onClick={() => onAbrir('?vista=encargos')}
          className={`pulsable boton !px-3 grow basis-0 ${cuenta.porAceptar > 0 ? 'boton-miel' : 'boton-linea'}`}
        >
          {cuenta.porAceptar > 0 ? T.miPanel.aceptarNuevos(cuenta.porAceptar) : T.miPanel.verEncargos}
        </button>
        <button
          type="button"
          onClick={() => onAbrir('?vista=ajustes&hoja=ficha')}
          className="pulsable boton boton-linea !px-3 grow basis-0"
        >
          {T.miPanel.editarPerfil}
        </button>
      </div>
      <button
        type="button"
        onClick={() => onAbrir('?vista=ajustes')}
        className="pulsable tocable -mb-2 mt-1.5 flex w-full items-center gap-2 text-left text-[13.5px] font-medium text-ink-2"
      >
        <Pieza nombre="ajustes" tamano={26} />
        <span className="grow">{T.miPanel.pausaYPrecio}</span>
        <Icono nombre="atras" tamano={15} color={COLOR.miel} grosor={2.4} className="rotate-180 shrink-0" />
      </button>
    </div>
  );
}

/** Si acepta encargos ahora mismo o está en pausa. */
function Activo({ activo, T }: { activo: boolean; T: Textos }): React.ReactElement {
  return (
    <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${activo ? 'text-olive' : 'text-terra'}`}>
      <svg viewBox="0 0 40 40" className="h-2.5 w-2.5" aria-hidden>
        <polygon points={HEX} fill="currentColor" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />
      </svg>
      {activo ? T.miPanel.aceptando : T.miPanel.enPausa}
    </span>
  );
}

/* ── un agente que administras ───────────────────────────────────────────── */

function FilaAgente({
  direccion,
  ficha,
  onAbrir,
  T,
}: {
  direccion: string;
  ficha: Ficha;
  onAbrir: () => void;
  T: Textos;
}): React.ReactElement {
  const { data: pendiente } = usePendiente(direccion);
  const sinCobrar = pendiente ? lineaDePendiente(pendiente) : '';

  return (
    <button type="button" onClick={onAbrir} className="tarjeta pulsable block w-full shrink-0 overflow-hidden text-left">
      <span className="flex items-center gap-3.5 px-3.5 py-4">
        <Hexagono semilla={direccion} inicial={inicial(ficha.nombre)} tamano={70} logo={leerMarca(ficha.metadataURI).logo} marco />
        <span className="min-w-0 grow">
          <span className="nombre block truncate !text-[18px]">{ficha.nombre}</span>
          <span className="mt-1 block">
            <Activo activo={ficha.activo} T={T} />
          </span>
          <span className="mt-1 block font-mono text-[12px] text-ink-3">
            {direccion.slice(0, 6)}…{direccion.slice(-4)}
          </span>
        </span>
      </span>
      <span className="flex min-h-[46px] items-center gap-3 border-t border-[rgba(183,168,252,.14)] bg-hondo px-3.5 py-2">
        <span className="min-w-0 grow truncate text-[13px] text-ink-2">{sinCobrar ? T.miPanel.sinCobrarCorto(sinCobrar) : T.miPanel.nadaSinCobrar}</span>
        <span className="flex shrink-0 items-center gap-1 text-[13.5px] font-semibold text-honey-clara">
          {T.miPanel.administrar}
          <Icono nombre="atras" tamano={15} color={COLOR.miel} grosor={2.4} className="rotate-180" />
        </span>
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
      <Apartado titulo={T.miPanel.losQueSigues} detalle={T.miPanel.soloMiras} className="mt-3">
        {direcciones.length > 1 && (
          <button type="button" onClick={onJuntos} className="pulsable tocable shrink-0 text-[13.5px] font-semibold text-honey-clara">
            {T.miPanel.verJuntos}
          </button>
        )}
      </Apartado>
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

  const nombre = fila?.nombre ?? ficha?.nombre;
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="tarjeta pulsable flex shrink-0 items-center gap-3 p-3.5 text-left"
    >
      <Hexagono semilla={direccion} inicial={nombre ? inicial(nombre) : '·'} tamano={48} logo={ficha ? leerMarca(ficha.metadataURI).logo : undefined} marco />
      <div className="min-w-0 grow">
        <p className="nombre truncate">{nombre ?? `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}</p>
        <p className={`mt-0.5 truncate text-[12.5px] ${fila && fila.vencidos > 0 ? 'text-terra' : 'text-ink-2'}`}>
          {fila ? partes.join(' · ') : leyendo ? T.miPanel.leyendo : `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
          {fila && !fila.activo && <span className="text-terra"> · {T.miPanel.enPausa}</span>}
        </p>
      </div>
      <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} className="rotate-180 shrink-0" />
    </button>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Titulo({ texto }: { texto: string }): React.ReactElement {
  return <Apartado titulo={texto} className="mt-2" />;
}

function Atajo({
  pieza,
  titulo,
  pie,
  onPulsar,
}: {
  pieza: NombrePieza;
  titulo: string;
  pie: string;
  onPulsar: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      className="tarjeta pulsable flex flex-col items-start p-3.5 text-left"
    >
      <Pieza nombre={pieza} tamano={66} className="-ml-1 -mt-1" />
      <p className="titulo-tarjeta mt-1.5 !text-[15.5px]">{titulo}</p>
      <p className="mt-0.5 text-[12.5px] leading-[1.4] text-ink-2">{pie}</p>
    </button>
  );
}

/** La primera letra del nombre, para el círculo. Sin nombre, un guion. */
function inicial(nombre: string): string {
  const c = [...nombre.trim()][0];
  return c ? c.toLocaleUpperCase() : '–';
}
