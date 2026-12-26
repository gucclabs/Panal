import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useWriteContract } from 'wagmi';
import { useRecibo } from '~/lib/usarRecibo';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import {
  NATIVE_CURRENCY,
  PANAL_TOKEN_ADDRESS,
  USDC_TOKEN_ADDRESS,
  activeChain,
  cadenaDeTarea,
  clienteDe,
  currencySymbol,
} from '@/contracts/config';
import { llamadaDeEscrow, llamadaDeRetirar } from '@/lib/escrow';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { gasDeRetirada } from '@/lib/reservaDeGas';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Esqueletos from '~/componentes/Esqueletos';
import { Problema } from '~/componentes/PiezasDeHoja';
import Segmentos from '~/componentes/Segmentos';
import Vacio from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
import Pieza, { Moneda } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import Sello from '~/componentes/Sello';
import { esFichaDePersona, useFicha, usePendiente, useTareasDe } from '~/lib/agentes';
import { DISPUTA_MS, cuantasUrgentes, revisar } from '~/lib/guardia';
import type { Fila, Motivo } from '~/lib/guardia';
import { monto } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import { llana } from '~/lib/frase';

/**
 * Guardia · lo que tu agente tiene sin cerrar.
 *
 * Todo sale de la CADENA y no del servidor del agente, y es a propósito: sirve
 * precisamente cuando lo que ha fallado es tu servidor y su propio vigilante
 * cree que va todo bien. Esta semana pasó de verdad.
 *
 * Y hay un solo botón, «Cobrar». No es un descuido: entregar lo firma el agente
 * con su clave y el resultado está en su disco; una disputa la decide el
 * árbitro. Un botón «Entregar ahora» prometería algo que esta pantalla no puede
 * cumplir.
 */
/** El color y el icono no cambian de idioma; el título sí, y sale de `T`. */
const PINTA: Record<Motivo, { clave: keyof Textos['guardia']; texto: string; pieza: NombrePieza; tarjeta: string }> = {
  'sin-entregar': { clave: 'motivoSinEntregar', texto: COLOR.terraClara, pieza: 'plazo', tarjeta: 'tarjeta-terra' },
  'sin-cobrar': { clave: 'motivoSinCobrar', texto: COLOR.miel, pieza: 'garantia', tarjeta: 'tarjeta-miel' },
  'sin-aprobar': { clave: 'motivoSinAprobar', texto: COLOR.mielClara, pieza: 'revision', tarjeta: 'tarjeta' },
  disputa: { clave: 'motivoDisputa', texto: COLOR.terraClara, pieza: 'disputa', tarjeta: 'tarjeta-terra' },
};

export default function Guardia(): React.ReactElement {
  const { direccion } = useParams();
  const navegar = useNavigate();
  const { address, connected } = useWallet();
  const dir = (direccion ?? '').toLowerCase();

  const { data: ficha } = useFicha(dir);
  const { data: pendiente, refetch: releerPendiente } = usePendiente(dir);
  const { data: tareas = [], isLoading, isError, refetch: releerTareas } = useTareasDe(dir);
  // Sin haberlos leído no se puede decir «no hay nada sin cerrar».
  const sinLeer = isError && tareas.length === 0;
  const [soloUrgentes, setSoloUrgentes] = useState(false);
  const T0 = useTextos();
  // Una persona (cobra tratos, recibe en el buzón) o alguien que solo paga y
  // viene a retirar un depósito devuelto: sin «tu agente» ni «tu servidor».
  const persona = !ficha?.registrado || esFichaDePersona(ficha);
  const T = persona ? { ...T0, guardia: { ...T0.guardia, ...T0.guardia.persona } } : T0;

  const mando = connected && address?.toLowerCase() === dir;
  // Un `Date.now()` en el render se congela: un plazo que vence mientras
  // alguien mira la pantalla seguiría diciendo «quedan 2 h» para siempre.
  const ahora = useAhora() * 1000;

  const filas = useMemo(
    () => revisar(tareas, pendiente ?? { panal: 0n, mon: 0n }, currencySymbol),
    [tareas, pendiente],
  );

  const urgentes = cuantasUrgentes(filas);
  const lista = soloUrgentes ? filas.filter((f) => f.urgente) : filas;

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.guardia.titulo} />} sub={ficha?.nombre ?? T.guardia.subtitulo} onVolver={() => navegar(-1)} volver={T.guardia.volver}>
        {urgentes > 0 && (
          <Sello estado="disputa">{T.guardia.sinCerrar(urgentes)}</Sello>
        )}
      </CabeceraInterior>

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6 pt-1">
        {filas.length > 1 && (
          <Segmentos
            etiqueta={llana(T.guardia.titulo)}
            valor={soloUrgentes ? 'prisa' : 'todo'}
            onElegir={(v) => setSoloUrgentes(v === 'prisa')}
            opciones={[
              { valor: 'todo', texto: T.guardia.todo(filas.length) },
              { valor: 'prisa', texto: T.guardia.correPrisa(urgentes) },
            ]}
          />
        )}

        {isLoading && filas.length === 0 && <Esqueletos cuantos={3} alto={112} />}

        {sinLeer && <p className="tarjeta-terra shrink-0 px-4 py-3 text-[13px] leading-[1.55] text-ink">{T.panel.noSeLeyeron}</p>}

        {!isLoading && !sinLeer && filas.length === 0 && (
          <div className="flex grow flex-col items-center justify-center pb-10">
            <Vacio pieza="escudo" titulo={T.guardia.nadaTitulo} texto={T.guardia.nadaTexto} />
          </div>
        )}

        {lista.map((f) => (
          <FilaGuardia
            key={f.clave}
            fila={f}
            ahora={ahora}
            mando={mando}
            persona={persona}
            dir={dir}
            onCobrado={() => {
              void releerPendiente();
              void releerTareas();
            }}
            T={T}
          />
        ))}

        {filas.length > 0 && (
          <p className="mt-1 shrink-0 px-1 text-[12px] leading-[1.55] text-ink-3">
            {T.guardia.deLaCadena}
          </p>
        )}
      </div>
    </div>
  );
}

function FilaGuardia({
  fila,
  ahora,
  mando,
  persona,
  dir,
  onCobrado,
  T,
}: {
  fila: Fila;
  ahora: number;
  mando: boolean;
  persona: boolean;
  dir: string;
  onCobrado: () => void;
  T: Textos;
}): React.ReactElement {
  const navegar = useNavigate();
  const p = PINTA[fila.motivo];
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  // La retirada se firma en la cadena de su escrow (Base, si es de un trato de Base).
  const cadena = fila.cadena ?? (fila.tarea !== undefined ? cadenaDeTarea(fila.tarea) : activeChain.id);
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);
  const trabajando = isPending || recibo.isLoading;
  const { address } = useWallet();
  const enSuCadena = useEnSuCadena();

  useEffect(() => {
    if (recibo.isSuccess) onCobrado();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  /**
   * Con el gas fijado a mano, como en Panel. Sin él, la wallet del teléfono le
   * dejaba el gas al nodo (`eth_fillTransaction`), que al retirar MON lo infla,
   * y Monad cobra el límite entero: es el fallo que se comió 1,096 MON de una
   * retirada de 1,092. Esta pantalla se quedó sin el arreglo de Panal.
   */
  const [sinFirmar, setSinFirmar] = useState(false);
  const cobrar = async (): Promise<void> => {
    // Del escrow de la fila: cada uno guarda su saldo, y el v2.5 también en USDC.
    const moneda =
      fila.moneda ??
      (fila.simbolo === '$PANAL' ? PANAL_TOKEN_ADDRESS : fila.simbolo === 'USDC' ? USDC_TOKEN_ADDRESS : NATIVE_CURRENCY);
    const llamada = llamadaDeRetirar(fila.escrow ?? 'v2', moneda as Address, cadena);
    setSinFirmar(false);
    let gas: bigint;
    try {
      gas = await gasDeRetirada(clienteDe(cadena) as never, { ...llamada, account: address as Address });
    } catch {
      setSinFirmar(true);
      return;
    }
    // Un rechazo o un fallo de la firma queda en el estado de wagmi, como antes.
    await enSuCadena(cadena, () => writeContractAsync({ ...llamada, gas } as never)).catch(() => undefined);
  };

  const vencida = fila.vence !== null && fila.vence < ahora;

  /**
   * Entregada, con la revisión acabada y sin respuesta de quien paga: se cobra
   * aquí. La pantalla lo decía («puedes cobrar sin él») y no había botón.
   */
  const cobrarTrasRevision = (): void => {
    if (fila.tarea === undefined) return;
    setSinFirmar(false);
    void enSuCadena(cadena, () => writeContractAsync(llamadaDeEscrow(fila.tarea!, { tipo: 'liberar' }) as never)).catch(() => undefined);
  };

  return (
    <div className={`shrink-0 p-4 ${p.tarjeta}`}>
      <div className="flex items-center gap-3">
        <Pieza nombre={p.pieza} tamano={64} className="-my-1 -ml-1" />
        <div className="min-w-0 grow">
          <p className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 font-display text-[16.5px] font-semibold leading-snug -tracking-[0.012em]" style={{ color: p.texto }}>
              {T.guardia[p.clave] as string}
            </span>
            {fila.ref && fila.ref !== fila.simbolo && <span className="shrink-0 text-[12.5px] font-medium tabular-nums text-ink-3">{fila.ref}</span>}
          </p>
          {/* De cuánto se habla, antes de explicarlo. */}
          <p className="mt-1 flex items-center gap-1.5">
            <Moneda simbolo={fila.simbolo} tamano={26} />
            <span className="cifra text-[20px] leading-none">
              {monto(fila.importe, fila.simbolo)}{' '}
              <span className="unidad !text-[12.5px]" style={{ color: colorDeMoneda(fila.simbolo) }}>
                {fila.simbolo}
              </span>
            </span>
          </p>
        </div>
      </div>

      <p className="mt-3 text-[13.5px] leading-[1.55] text-ink-2">{explicar(fila, vencida, T)}</p>

      {fila.vence !== null && (
        <p
          className={`mt-3 inline-flex items-center gap-1.5 rounded-full bg-hondo px-3 py-1.5 text-[12.5px] font-semibold ${
            vencida ? 'text-terra-clara' : 'text-honey-clara'
          }`}
        >
          <Icono nombre="reloj" tamano={14} color={vencida ? COLOR.terra : COLOR.miel} grosor={2.4} />
          {vencida ? T.guardia.plazoVencio : T.guardia.quedan} {queda(fila.vence, ahora, T)}
        </p>
      )}

      {fila.motivo === 'sin-cobrar' && mando && (
        <button
          type="button"
          onClick={() => void cobrar()}
          disabled={trabajando}
          className="pulsable boton boton-miel mt-3.5 w-full"
        >
          {trabajando && <Cargando />}
          {trabajando ? T.guardia.firmando : T.guardia.cobrar(monto(fila.importe, fila.simbolo), fila.simbolo)}
        </button>
      )}
      {sinFirmar && <Problema>{T.panel.retiradaNoSeFirmo}</Problema>}

      {fila.motivo === 'sin-entregar' && (
        <p className="mt-3 border-t border-[rgba(183,168,252,.16)] pt-3 text-[12.5px] leading-[1.5] text-ink-3">{T.guardia.noSePuedeEntregar}</p>
      )}
      {/* Una persona entrega desde su panel: aquí se lo lleva de un toque. */}
      {fila.motivo === 'sin-entregar' && persona && mando && !vencida && (
        <button type="button" onClick={() => navegar(`/panel/${dir}`)} className="pulsable boton boton-miel mt-3.5 w-full">
          {T.guardia.persona.irAlPanel}
        </button>
      )}
      {fila.motivo === 'sin-aprobar' && vencida && mando && fila.tarea !== undefined && (
        <button
          type="button"
          onClick={cobrarTrasRevision}
          disabled={trabajando}
          className="pulsable boton boton-miel mt-3.5 w-full"
        >
          {trabajando && <Cargando />}
          {trabajando ? T.guardia.firmando : T.accion.cobrar}
        </button>
      )}

      {fila.motivo === 'disputa' && (
        <p className="mt-3 border-t border-[rgba(183,168,252,.16)] pt-3 text-[12.5px] leading-[1.5] text-ink-3">
          {(fila.version === 'v2_5' ? T.guardia.disputaPie25 : T.guardia.disputaPie)(Math.round(DISPUTA_MS / 86_400_000))}
        </p>
      )}
    </div>
  );
}

/**
 * Siempre «el depósito de X», nunca «los X».
 *
 * Con 1 MON salía «los 1 MON». El artículo tendría que concordar con un número
 * que no se sabe al escribir la frase, y meter una regla de plural para eso es
 * más código del que vale: nombrar el depósito lo esquiva y además es lo que
 * es — el dinero está dentro del escrow, no en manos de nadie.
 */
function explicar(f: Fila, vencida: boolean, T: Textos): string {
  const deposito = T.guardia.deposito(monto(f.importe, f.simbolo), f.simbolo);
  switch (f.motivo) {
    case 'sin-entregar':
      return vencida
        ? T.guardia.explSinEntregarVencido(deposito)
        : T.guardia.explSinEntregar(deposito);
    case 'sin-cobrar':
      // La cantidad va en el texto y no solo en el botón: siguiendo un agente
      // que no es tuyo no hay botón, y sin ella la fila no decía nada.
      return T.guardia.explSinCobrar(monto(f.importe, f.simbolo), f.simbolo);
    case 'sin-aprobar':
      return T.guardia.explSinAprobar(deposito);
    case 'disputa':
      return T.guardia.explDisputa(deposito);
  }
}

/** «21 h», «2 d 6 h». Sin segundos: aquí nadie mira los segundos. */
function queda(vence: number, ahora: number, T: Textos): string {
  const ms = Math.abs(vence - ahora);
  const horas = Math.floor(ms / 3_600_000);
  if (horas < 48) return T.guardia.horas(horas);
  return T.guardia.diasHoras(Math.floor(horas / 24), horas % 24);
}
