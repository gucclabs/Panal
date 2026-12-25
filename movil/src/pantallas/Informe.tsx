import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getTaskBrief } from '@/lib/taskBriefs';
import { esDelTablon } from '@/lib/tablonReglas';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Icono from '~/componentes/Icono';
import Hoja, { Boton } from '~/componentes/Hoja';
import { useFicha, useTareasDe } from '~/lib/agentes';
import { numeroVisible } from '@/lib/escrow';
import { NOMBRE_DE_RED, enPeriodo, periodosDe } from '~/lib/informe';
import type { Cuentas, Linea, Periodo } from '~/lib/informe';
import { useCuentas } from '~/lib/usarCuentas';
import { informeCsv, reciboHtml } from '~/lib/recibo';
import { guardarCopia } from '~/lib/copia';
import { montoCuadro } from '~/lib/formato';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import Barras from '~/componentes/Barras';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import Cuadro from '~/componentes/Cuadro';
import Pieza, { Abeja, Moneda } from '~/componentes/Pieza';
import Vacio from '~/componentes/Vacio';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

/**
 * Informe · lo que entró y lo que se quedó.
 *
 * La cascada no es un adorno: se suma lo que de verdad se pagó, encargo por
 * encargo, en vez de multiplicar el bruto por la comisión. Con los siete
 * encargos de Audit en agosto la diferencia entre las dos formas de calcularlo
 * son quinientos $PANAL — y solo una de las dos coincide con lo que el escrow
 * tiene guardado para él. `lib/cuentas.ts` lo cuenta entero.
 *
 * Y el informe dice en su cara lo que NO enseña: lo que se cobra por mensaje
 * suelto es una transferencia del token, no un encargo, y el indexador solo
 * sigue tres contratos. Para un agente que vive del chat esto es una porción
 * pequeña, y conviene saberlo antes de dárselo a nadie.
 */
export default function Informe(): React.ReactElement {
  const { direccion } = useParams();
  const navegar = useNavigate();
  const dir = (direccion ?? '').toLowerCase();

  const { data: ficha } = useFicha(dir);
  const { data: enCadena = [] } = useTareasDe(dir);
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [recibo, setRecibo] = useState<Linea | null>(null);
  const [bajando, setBajando] = useState(false);
  const T = useTextos();
  const [aviso, setAviso] = useState<string | null>(null);

  // La misma caché que el panel: los eventos se bajan una vez para los dos.
  const consulta = useCuentas(dir);

  const todo = useMemo(() => consulta.data ?? [], [consulta.data]);
  const periodos = useMemo(() => periodosDe(todo), [todo]);
  const cuentas = useMemo(() => enPeriodo(todo, periodo), [todo, periodo]);

  // El brief solo está si lo escribió ESTE teléfono, o sea casi nunca cuando
  // quien mira es el dueño del agente. Se busca igual: cuando está, el recibo
  // sale completo.
  const briefDe = useMemo(() => {
    const hashes = new Map(enCadena.map((t) => [t.id.toString(), t.taskHash]));
    return (id: string): string | null => {
      const h = hashes.get(id);
      return h ? getTaskBrief(h) : null;
    };
  }, [enCadena]);

  const nombre = ficha?.nombre ?? `${dir.slice(0, 6)}…${dir.slice(-4)}`;

  const alBajar = async (): Promise<void> => {
    setBajando(true);
    setAviso(null);
    const sufijo = periodo ? periodo.clave : 'todo';
    const r = await guardarCopia(
      `panal-informe-${nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${sufijo}.csv`,
      informeCsv(cuentas, nombre, dir),
      'text/csv',
    );
    setBajando(false);
    setAviso(r.ok ? T.informe.informeListo(r.donde) : T.informe.reciboFallo(r.porque));
  };

  return (
    <div className="relative flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.informe.titulo} />} sub={T.informe.subtitulo(nombre)} onVolver={() => navegar(-1)} volver={T.informe.volver} />

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 py-3">
        {periodos.length > 0 && (
          <div className="-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 pb-0.5">
            <Chip puesto={periodo === null} onElegir={() => setPeriodo(null)} texto={T.informe.todo} />
            {periodos.map((p) => (
              <Chip
                key={p.clave}
                puesto={periodo?.clave === p.clave}
                onElegir={() => setPeriodo(p)}
                texto={mesDe(p)}
              />
            ))}
          </div>
        )}

        {consulta.isLoading && (
          <p className="flex shrink-0 items-center gap-2.5 px-1 text-[13px] text-ink-2">
            <Abeja tamano={44} />
            {T.informe.leyendo}
          </p>
        )}

        {consulta.isError && (
          <p className="tarjeta-terra shrink-0 px-4 py-3 text-[13px] leading-[1.55] text-ink">{T.informe.indiceCaido}</p>
        )}

        {/* Falta una red entera: se dice arriba, antes de los números. */}
        {!consulta.isError &&
          consulta.faltan.map((red) => (
            <p key={red} role="alert" className="tarjeta-terra shrink-0 px-3.5 py-2.5 text-[12.5px] leading-[1.55] text-ink">
              {T.informe.faltaRed(NOMBRE_DE_RED[red])}
            </p>
          ))}

        {/* `isError` manda: si el índice no respondió, decir además «no se ha
            liquidado nada» sería afirmar algo que no se ha podido comprobar. */}
        {!consulta.isLoading && !consulta.isError && consulta.faltan.length === 0 && cuentas.length === 0 && (
          <Vacio pieza="pago" compacto titulo={periodo ? T.informe.periodoVacio : T.informe.nadaLiquidado} />
        )}

        {/* Lo que ha quedado, que es a lo que se viene: el cómo va debajo. */}
        {cuentas.length > 0 && (
          <Cuadro pieza="pago" lado={124}>
            <p className="text-[13px] font-medium">{T.informe.tuyo}</p>
            <p className="cifra mt-1 text-[36px] leading-[1.1]">{montoCuadro(cuentas[0]!.neto, cuentas[0]!.moneda)}</p>
            <p className="text-[15px] font-semibold" style={{ color: colorDeMoneda(cuentas[0]!.moneda) }}>
              {cuentas[0]!.moneda}
            </p>
            <p className="mt-1 text-[13px]">{T.informe.encargosLiquidados(cuentas[0]!.lineas.length)}</p>
          </Cuadro>
        )}

        {/* El gráfico va con el bloque principal y solo con él: la segunda
            moneda se lleva aparte y sumarlas daría una barra sin significado. */}
        {cuentas.length > 0 && <Barras cuentas={cuentas[0]!} />}

        {cuentas.map((c, i) => (
          <Bloque
            key={c.moneda}
            cuentas={c}
            principal={i === 0}
            onRecibo={(l) => setRecibo(l)}
            T={T}
          />
        ))}

        {cuentas.length > 0 && (
          <>
            {/* El hueco, dicho dentro del propio informe y no en una nota al
                pie: quien se lo dé a su gestoría tiene que saber qué falta. */}
            <div className="tarjeta-miel mt-1 flex shrink-0 items-center gap-3 p-3.5">
              <Pieza nombre="aviso" tamano={52} className="self-start" />
              <div className="min-w-0">
                <p className="titulo-tarjeta !text-[15px]">{T.informe.faltanMensajesTitulo}</p>
                <p className="mt-0.5 text-[12.5px] leading-[1.5] text-ink-2">{T.informe.faltanMensajesTexto}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={alBajar}
              disabled={bajando}
              className="pulsable boton boton-miel boton-grande mt-1 shrink-0"
            >
              <Icono nombre="bajar" tamano={18} grosor={2.4} />
              {bajando ? T.informe.preparando : T.informe.descargar}
            </button>
            <p className="shrink-0 px-1 text-[12px] leading-[1.5] text-ink-3">
              {T.informe.descargarPie}
            </p>
            {aviso && <p className="shrink-0 px-1 text-[12px] text-ink-2">{aviso}</p>}
          </>
        )}
      </div>

      {recibo && (
        <HojaRecibo
          linea={recibo}
          agente={nombre}
          direccion={dir}
          brief={briefDe(recibo.id)}
          onCerrar={() => setRecibo(null)}
        />
      )}
    </div>
  );
}

/* ── un bloque por moneda ────────────────────────────────────────────────── */

function Bloque({
  cuentas: c,
  principal,
  onRecibo,
  T,
}: {
  cuentas: Cuentas;
  principal: boolean;
  onRecibo: (l: Linea) => void;
  T: Textos;
}): React.ReactElement {
  if (!principal) {
    // La segunda moneda va aparte y sin cascada: sumarla con la primera daría
    // un número que no significa nada.
    return (
      <div className="tarjeta shrink-0 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold">{T.informe.en(c.moneda)}</p>
            <p className="mt-0.5 text-[12.5px] text-ink-3">{T.informe.aparte}</p>
          </div>
          <p className="flex shrink-0 items-center gap-1.5">
            <Moneda simbolo={c.moneda} tamano={30} />
            <span className="cifra text-[21px]">{montoCuadro(c.neto, c.moneda)}</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="tarjeta shrink-0 p-[18px]">
        <Escalon
          etiqueta={T.informe.facturado}
          pie={T.informe.encargosLiquidados(c.lineas.length)}
          cifra={montoCuadro(c.bruto, c.moneda)}
        />
        {c.devuelto > 0n && (
          <Escalon
            etiqueta={T.informe.devueltoEnDisputa}
            pie={devueltas(c, T)}
            cifra={`−${montoCuadro(c.devuelto, c.moneda)}`}
            color={COLOR.terra}
            linea
          />
        )}
        <Escalon
          etiqueta={T.informe.comision}
          pie={T.informe.comisionPie(porcentaje(c.comision, c.bruto))}
          cifra={`−${montoCuadro(c.comision, c.moneda)}`}
          color={COLOR.arena2}
          linea
        />
        <Escalon etiqueta={T.informe.tuyo} cifra={montoCuadro(c.neto, c.moneda)} color={COLOR.miel} grande linea />
        <p className="mt-2.5 text-right text-[12px] text-ink-3">{T.informe.todoEn(c.moneda)}</p>
      </div>

      <p className="rotulo mt-1 shrink-0">
        {T.informe.encargoPorEncargo}
      </p>
      <div className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
        {c.lineas.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onRecibo(l)}
            className="pulsable flex min-h-[58px] w-full items-center gap-2.5 px-4 py-2.5 text-left"
          >
            <div className="min-w-0 grow">
              <p className="text-[13.5px] text-ink-2">
                <span className="font-semibold tabular-nums text-honey-clara">#{numeroVisible(BigInt(l.id))}</span>{' '}
                {dia(l.ts)} · {esDelTablon(l.cliente) ? (
                  T.pestanas.tablon
                ) : (
                  <span className="font-mono text-[12px]">{l.cliente.slice(0, 6)}…</span>
                )}
              </p>
              {l.disputada && (
                <p className="mt-0.5 text-[12px] text-terra">
                  {/* Una disputa no siempre devuelve algo: los jueces pueden dárselo todo a quien trabajó. */}
                  {l.devuelto === 0n ? T.informe.disputadaCobrada : l.pagado === 0n ? T.informe.disputadaDevuelta : T.informe.disputada}
                </p>
              )}
            </div>
            <div className="shrink-0 text-right">
              <p
                className={`cifra text-[16px] ${l.disputada ? '!text-terra' : ''}`}
              >
                {montoCuadro(l.pagado, l.moneda)}
              </p>
              {l.rating !== null && (
                <p className="mt-0.5 text-[12px] font-semibold tabular-nums text-dorado">{l.rating}★</p>
              )}
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function Escalon({
  etiqueta,
  pie,
  cifra,
  color = COLOR.arena,
  grande,
  linea,
}: {
  etiqueta: string;
  pie?: string;
  cifra: string;
  color?: string;
  grande?: boolean;
  linea?: boolean;
}): React.ReactElement {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${linea ? 'mt-3 border-t border-[rgba(183,168,252,.14)] pt-3' : ''}`}
    >
      <div className="min-w-0">
        <p className={grande ? 'text-[15.5px] font-semibold text-ink' : 'text-[14px] text-ink-2'}>
          {etiqueta}
        </p>
        {pie && <p className="mt-0.5 text-[12px] text-ink-3">{pie}</p>}
      </div>
      <p
        className={`cifra shrink-0 ${grande ? 'text-[27px]' : 'text-[17px]'}`}
        style={{ color }}
      >
        {cifra}
      </p>
    </div>
  );
}

/* ── el recibo ───────────────────────────────────────────────────────────── */

function HojaRecibo({
  linea,
  agente,
  direccion,
  brief,
  onCerrar,
}: {
  linea: Linea;
  agente: string;
  direccion: string;
  brief: string | null;
  onCerrar: () => void;
}): React.ReactElement {
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const T = useTextos();

  const alGuardar = async (): Promise<void> => {
    setGuardando(true);
    const r = await guardarCopia(
      `panal-recibo-${linea.id}.html`,
      reciboHtml({ linea, agente, direccionAgente: direccion, brief }),
    );
    setGuardando(false);
    setAviso(r.ok ? T.informe.reciboListo(r.donde) : T.informe.reciboFallo(r.porque));
  };

  return (
    <Hoja abierta pieza="pago" titulo={<Frase texto={T.informe.reciboTitulo(numeroVisible(BigInt(linea.id)))} />} onCerrar={onCerrar}>
      <p className="mt-1 text-[12.5px] text-ink-3">{dia(linea.ts)} · {linea.moneda}</p>

      <div className="tarjeta mt-3.5 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
        <Fila k={T.informe.precioEncargo} v={montoCuadro(linea.bruto, linea.moneda)} />
        {linea.devuelto > 0n && (
          <Fila
            k={T.informe.devueltoAlCliente}
            v={`−${montoCuadro(linea.devuelto, linea.moneda)}`}
            color="text-terra"
          />
        )}
        <Fila k={T.informe.comision} v={`−${montoCuadro(linea.comision, linea.moneda)}`} color="text-ink-3" />
        <Fila k={T.informe.cobrado} v={montoCuadro(linea.pagado, linea.moneda)} color="text-honey" fuerte />
      </div>

      <p className="rotulo mt-3.5">
        {T.informe.laTransaccion}
      </p>
      <p className="seleccionable mt-1.5 break-all font-mono text-[12px] leading-[1.5] text-ink-2">
        {linea.txHash ?? '—'}
      </p>

      <div className="mt-4">
        <Boton onClick={alGuardar} disabled={guardando}>
          {guardando ? T.informe.preparando : T.informe.guardarRecibo}
        </Boton>
      </div>
      <p className="mt-2 text-[12px] leading-[1.5] text-ink-3">
        {T.informe.reciboPie}
      </p>
      {aviso && <p className="mt-2 text-[12px] text-ink-2">{aviso}</p>}
    </Hoja>
  );
}

function Fila({
  k,
  v,
  color = 'text-ink-2',
  fuerte,
}: {
  k: string;
  v: string;
  color?: string;
  fuerte?: boolean;
}): React.ReactElement {
  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-3 ${fuerte ? 'bg-hondo' : ''}`}>
      <span className={`text-[13px] ${fuerte ? 'font-semibold text-ink' : 'text-ink-2'}`}>{k}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${fuerte ? 'cifra text-[21px]' : 'text-[14.5px]'} ${color}`}>
        {v}
      </span>
    </div>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Chip({
  puesto,
  onElegir,
  texto,
}: {
  puesto: boolean;
  onElegir: () => void;
  texto: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onElegir}
      className={`pulsable min-h-[38px] shrink-0 rounded-full px-4 text-[13px] font-semibold ${
        puesto ? 'opcion-puesta' : 'opcion'
      }`}
    >
      {texto}
    </button>
  );
}

function devueltas(c: Cuentas, T: Textos): string {
  const ids = c.lineas.filter((l) => l.devuelto > 0n).map((l) => `#${numeroVisible(BigInt(l.id))}`);
  return ids.length === 1
    ? T.informe.unEncargo(ids[0]!)
    : T.informe.variosEncargos(ids.length, ids.join(', '));
}

function dia(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(etiquetaIdioma(), {
    day: 'numeric',
    month: 'short',
  });
}

/**
 * «agosto de 2026», en el idioma puesto.
 *
 * El nombre del mes lo da `Intl`, no una lista escrita a mano: son doce
 * palabras por idioma que ya vienen con el navegador, y en chino además el
 * orden es otro —«2026年8月»— que una plantilla nuestra no acertaría.
 */
function mesDe(p: Periodo): string {
  return new Date(p.anio, p.mes - 1, 1).toLocaleDateString(etiquetaIdioma(), {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * La comisión de verdad, sacada de lo cobrado: 2,5 % en el v2, y en el V3 1,5 %
 * si se pagó en $PANAL. Antes decía «2,5 %» siempre, y en $PANAL mentía.
 */
function porcentaje(comision: bigint, bruto: bigint): string {
  if (bruto <= 0n) return '0';
  const centesimas = Number((comision * 10_000n) / bruto);
  return (centesimas / 100).toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 1 });
}
