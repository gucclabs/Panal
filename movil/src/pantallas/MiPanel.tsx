import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { quePuede } from '@/lib/escrow';
import { activeChain, simboloEn } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import { Apartado, CabeceraPestana } from '~/componentes/Cabecera';
import Celda, { Numero } from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import Sello from '~/componentes/Sello';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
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
import { VISUAL_DE_ESTADO, porEstado } from '~/lib/grafica';
import type { ClaveEstado } from '~/lib/grafica';
import { listar } from '~/lib/llavero';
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
        <Menu />
      </CabeceraPestana>

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-5">
        {!connected && (
          <div className="tarjeta-monad shrink-0 p-4">
            <div className="flex items-start gap-3">
              <Celda icono="panel" tamano={44} />
              <div className="min-w-0 grow">
                <p className="text-[15.5px] font-semibold">{T.miPanel.conectaTitulo}</p>
                <p className="mt-1 text-[13px] leading-[1.5] text-ink-2">{T.miPanel.conectaTexto}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              className="pulsable boton boton-grande boton-miel mt-4"
            >
              {connecting && <Cargando />}
              {connecting ? T.comun.conectando : T.comun.conectarWallet}
            </button>
          </div>
        )}

        {fichaIlegible && (
          <p role="alert" className="tarjeta-terra shrink-0 px-3.5 py-2.5 text-[12.5px] leading-[1.55] text-ink">{T.comun.fichaIlegible}</p>
        )}

        {registrada && dir && <Resumen direccion={dir} T={T} />}

        {/* ── Tú ofreces tu trabajo ── (no con la wallet de un agente: una
            dirección se registra una sola vez, como persona o como agente) */}
        {!esAgente && <Titulo texto={T.miPanel.tuTrabajo} />}
        {esPersona && dir && ficha && (
          <TarjetaPersona direccion={dir} ficha={ficha} onAbrir={(q) => navegar(`/panel/${dir}${q}`)} T={T} />
        )}
        {!registrada && !leyendo && !fichaIlegible && (
          <Enlace
            onPulsar={() => navegar('/alta?tipo=persona')}
            icono="persona"
            color="#A2B972"
            titulo={T.miPanel.ofrecerTitulo}
            pie={T.miPanel.ofrecerTexto}
          />
        )}

        {/* ── Tus agentes ── */}
        <Apartado titulo={T.miPanel.tusAgentes} detalle={T.miPanel.losAdministras} className="mt-3">
          <button type="button" onClick={() => navegar('/alta')} className="pulsable boton boton-violeta boton-chico shrink-0">
            <Icono nombre="mas" tamano={13} color="#D8CFFF" grosor={2.6} />
            {T.miPanel.registrar}
          </button>
        </Apartado>
        {esAgente && dir && ficha && <FilaAgente direccion={dir} ficha={ficha} onAbrir={() => navegar(`/panel/${dir}`)} T={T} />}
        {leyendo && (
          <span className="esqueleto block h-[72px] shrink-0 rounded-[18px]" aria-label={T.miPanel.leyendo} />
        )}
        {!esAgente && !leyendo && !fichaIlegible && (
          <p className="shrink-0 px-1 text-[12.5px] leading-[1.55] text-ink-3">{T.miPanel.sinAgentesTexto}</p>
        )}
        {connected && variasWallets && (
          <p className="flex shrink-0 items-start gap-2 px-1 text-[12px] leading-[1.5] text-ink-3">
            <Icono nombre="llave" tamano={13} color="#A39CBD" className="mt-px shrink-0" />
            {T.miPanel.otraWallet}
          </p>
        )}

        {/* ── Los que sigues ── */}
        {aSeguir.length > 0 && <Seguidos direcciones={aSeguir} onAbrir={(d) => navegar(`/panel/${d}`)} onJuntos={() => navegar('/cartera')} T={T} />}

        <div className="mt-1 grid shrink-0 grid-cols-2 gap-3">
          <Atajo icono="mercado" titulo={T.miPanel.enviarEncargo} pie={T.miPanel.enviarPie} onPulsar={() => navegar('/mercado')} />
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
  const partes = pendiente ? partesDePendiente(pendiente) : [];
  const linea = partes.length > 0;

  return (
    <div className={`shrink-0 p-5 ${linea ? 'tarjeta-miel' : 'tarjeta'}`}>
      <div className="flex items-center gap-4">
        <Celda icono="cartera" tamano={48} color={linea ? '#E9A53A' : '#A39CBD'} llena={linea} />
        <div className="min-w-0 grow">
          <p className="text-[13px] text-ink-2">{T.miPanel.sinCobrar}</p>
          {pendiente ? (
            linea ? (
              // Cada moneda en su renglón: seguidas, el corte de línea separaba
              // la cifra de su nombre.
              partes.map(([cifra, moneda]) => (
                <p key={moneda} className="font-display text-[25px] font-semibold leading-[1.25] -tracking-[0.02em]">
                  {cifra} <span className="text-[15px] tracking-normal text-ink-2">{moneda}</span>
                </p>
              ))
            ) : (
              <p className="mt-0.5 font-display text-[18px] font-semibold text-ink-2">{T.miPanel.nadaSinCobrar}</p>
            )
          ) : (
            <span className="esqueleto mt-1.5 block h-6 w-32 rounded-md" />
          )}
        </div>
      </div>
      {pide.some((k) => cuenta[k] > 0) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {pide
            .filter((k) => cuenta[k] > 0)
            .map((k) => (
              <Sello key={k} estado={VISUAL_DE_ESTADO[k]}>
                {T.estados[k](cuenta[k])}
              </Sello>
            ))}
        </div>
      )}
    </div>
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
  const { data: pendiente } = usePendiente(direccion);
  const { data: tareas = [] } = useTareasDe(direccion);
  const ahoraS = useAhora();
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const cadena = ficha.cadena ?? activeChain.id;
  const simbolo = simboloEn(ficha.moneda, cadena);
  const sinCobrar = pendiente ? lineaDePendiente(pendiente) : '';

  return (
    <div className="tarjeta shrink-0 p-4">
      <div className="flex items-start gap-3">
        <Numero n={inicial(ficha.nombre)} tamano={50} />
        <div className="min-w-0 grow">
          <div className="flex items-center gap-2">
            <p className="truncate font-display text-[17px] font-semibold">{ficha.nombre}</p>
            <span className="shrink-0 rounded-full bg-olive/15 px-2 py-0.5 text-[12px] font-medium text-olive">{T.miPanel.persona}</span>
          </div>
          {ficha.descripcion && <p className="mt-0.5 line-clamp-2 text-[13px] leading-[1.45] text-ink-2">{ficha.descripcion}</p>}
          <p className="mt-1.5 text-[12.5px] text-ink-2">{T.miPanel.porEncargo(`${monto(ficha.precio, simbolo)} ${simbolo}`)}</p>
          <p className={`mt-1 flex items-center gap-1.5 text-[12.5px] font-medium ${ficha.activo ? 'text-olive' : 'text-terra'}`}>
            <span className={`h-2 w-2 rounded-full ${ficha.activo ? 'bg-olive' : 'bg-terra'}`} aria-hidden />
            {ficha.activo ? T.miPanel.aceptando : T.miPanel.enPausa}
          </p>
        </div>
      </div>

      {(sinCobrar || cuenta.porAceptar > 0 || cuenta.porEntregar > 0) && (
        <p className="pozo mt-3 px-3 py-2 text-[12px] leading-[1.5] text-ink-2">
          {[sinCobrar && T.miPanel.sinCobrarCorto(sinCobrar), cuenta.porEntregar > 0 && T.estados.porEntregar(cuenta.porEntregar)]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          onClick={() => onAbrir('?vista=encargos')}
          className={`pulsable boton !px-3 grow basis-0 ${cuenta.porAceptar > 0 ? 'boton-miel' : 'boton-violeta'}`}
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
        className="pulsable tocable -mb-2 mt-1.5 flex w-full items-center gap-2 text-left text-[13px] text-ink-2"
      >
        <Icono nombre="reloj" tamano={15} color="#A39CBD" className="shrink-0" />
        <span className="grow">{T.miPanel.pausaYPrecio}</span>
        <Icono nombre="atras" tamano={13} color="#A39CBD" className="rotate-180 shrink-0" />
      </button>
    </div>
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
    <Enlace
      onPulsar={onAbrir}
      icono="hexagono"
      titulo={
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate">{ficha.nombre}</span>
          {!ficha.activo && <span className="shrink-0 text-[12px] font-medium text-terra">{T.miPanel.enPausa}</span>}
        </span>
      }
      pie={
        <>
          {sinCobrar ? T.miPanel.sinCobrarCorto(sinCobrar) : T.miPanel.nadaSinCobrar}
          <span className="block font-mono text-[12px]">
            {direccion.slice(0, 6)}…{direccion.slice(-4)}
          </span>
        </>
      }
      derecha={
        <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-monad-mist">
          {T.miPanel.administrar}
          <Icono nombre="atras" tamano={14} color="#B7A8FC" grosor={2.2} className="rotate-180" />
        </span>
      }
    />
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
          <button type="button" onClick={onJuntos} className="pulsable tocable shrink-0 text-[13px] font-semibold text-monad-mist">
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

  return (
    <button
      type="button"
      onClick={onAbrir}
      className="tarjeta pulsable flex shrink-0 items-center gap-3 p-3.5 text-left"
    >
      <div className="min-w-0 grow">
        <p className="truncate text-[14px] font-semibold">{fila?.nombre ?? ficha?.nombre ?? `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}</p>
        <p className={`mt-0.5 truncate text-[12px] ${fila && fila.vencidos > 0 ? 'text-terra' : 'text-ink-3'}`}>
          {fila ? partes.join(' · ') : leyendo ? T.miPanel.leyendo : `${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
          {fila && !fila.activo && <span className="text-terra"> · {T.miPanel.enPausa}</span>}
        </p>
      </div>
      <Icono nombre="atras" tamano={15} color="#A39CBD" className="rotate-180 shrink-0" />
    </button>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Titulo({ texto }: { texto: string }): React.ReactElement {
  return <Apartado titulo={texto} className="mt-2" />;
}

function Atajo({
  icono,
  titulo,
  pie,
  onPulsar,
}: {
  icono: 'mercado' | 'buscar';
  titulo: string;
  pie: string;
  onPulsar: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      className="tarjeta pulsable flex flex-col items-start p-4 text-left"
    >
      <Celda icono={icono} tamano={36} />
      <p className="mt-2.5 text-[14px] font-semibold leading-snug">{titulo}</p>
      <p className="mt-0.5 text-[12px] leading-[1.4] text-ink-3">{pie}</p>
    </button>
  );
}

/** La primera letra del nombre, para el círculo. Sin nombre, un guion. */
function inicial(nombre: string): string {
  const c = [...nombre.trim()][0];
  return c ? c.toLocaleUpperCase() : '–';
}
