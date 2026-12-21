/**
 * Panal — Lo que se podía hacer con el dinero de un encargo en la web y no en
 * la app (hasta la 2.54):
 *
 *   - quien paga, recuperar el depósito si no llegó la entrega a tiempo (o
 *     nadie aceptó el encargo a tiempo): la app incluso avisaba «puedes
 *     recuperar el depósito», sin botón para hacerlo;
 *   - quien cobra, cobrar cuando acaba la revisión sin que quien paga apruebe
 *     ni dispute: la hoja de revisar decía «puede cobrarlo en…», y la app no
 *     tenía con qué;
 *   - cualquiera de las dos partes, cumplir la decisión de los jueces cuando es
 *     firme, o cerrar a mitad y mitad la disputa que nadie decidió en 14 días.
 *
 * Las reglas son las del contrato (`quePuede` y `disputaCaducada`, las mismas
 * que la web): el botón solo sale cuando la firma va a pasar. Lo que se
 * libera queda en el escrow, así que al terminar se lleva a la guardia, donde
 * retirarlo a la wallet es un botón.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useReadContract, useWaitForTransactionReceipt, useWriteContract } from 'wagmi';
import { panalEscrowV2_5Abi } from '@panal/sdk';
import { cadenaDeTarea, escrowV3De } from '@/contracts/config';
import type { RealTask } from '@/hooks/useMyTasks';
import { useAhora } from '@/hooks/useAhora';
import { useWallet } from '@/hooks/useWallet';
import { ESTADO, idEnLaCadena, llamadaDeEscrow, type AccionDeEscrow } from '@/lib/escrow';
import { queToca, type Que } from '~/lib/accionesDelEncargo';
import { monto } from '~/lib/formato';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { useAvisoDeRecibo } from '~/lib/tostada';
import Celda from '~/componentes/Celda';
import VistoBueno, { Cargando } from '~/componentes/VistoBueno';
import { useTextos } from '~/i18n/idiomas';

const PRINCIPAL = 'pulsable boton boton-miel mt-3.5 w-full !min-h-[48px]';

const LLAMADA: Record<Que, AccionDeEscrow> = {
  recuperar: { tipo: 'cancelar' },
  cobrar: { tipo: 'liberar' },
  cumplir: { tipo: 'cumplirDecision' },
  cerrar: { tipo: 'cerrarDisputaCaducada' },
};

export default function AccionDelEncargo({
  tarea,
  simbolo,
  onHecho,
}: {
  tarea: RealTask;
  /** El de su cadena: la nativa de un encargo de Base es ETH (`simboloEn`). */
  simbolo: string;
  onHecho: () => void;
}): React.ReactElement | null {
  const T = useTextos();
  const A = T.accion;
  const navegar = useNavigate();
  const { address } = useWallet();
  const ahoraS = useAhora();
  const cadena = cadenaDeTarea(tarea.id);
  const enDisputa = tarea.version === 'v2_5' && tarea.status === ESTADO.EnDisputa;

  // La decisión de los jueces autónomos: si la hay y si ya es firme. En su escrow y su cadena.
  const cumplible = useReadContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'isRulingFinalizable',
    args: [idEnLaCadena(tarea.id)],
    chainId: cadena,
    query: { enabled: enDisputa, refetchInterval: 60_000, retry: 1 },
  });
  const fallo = useReadContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'rulings',
    args: [idEnLaCadena(tarea.id)],
    chainId: cadena,
    query: { enabled: enDisputa, refetchInterval: 60_000, retry: 1 },
  });
  const enPie = (() => {
    const r = fallo.data as readonly [number, number, bigint, number, string] | undefined;
    // Sin leerla no se ofrece cerrar: firmaría algo que el contrato puede rechazar.
    return enDisputa && (r === undefined || r[2] > 0n);
  })();

  const { writeContractAsync, data: hash, isPending, isError, reset } = useWriteContract();
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);
  const enSuCadena = useEnSuCadena();

  useEffect(() => {
    if (recibo.isSuccess) onHecho();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  // Ya firmada: lo que toque está en el escrow, y se retira desde la guardia.
  if (recibo.isSuccess && address) {
    return (
      <div className="tarjeta-oliva aparecer shrink-0 p-4 text-center">
        <VistoBueno tamano={64} />
        <p className="text-[13.5px] leading-[1.55] text-ink">{A.hecho}</p>
        <button type="button" onClick={() => navegar(`/guardia/${address.toLowerCase()}`)} className={PRINCIPAL}>
          {A.retirar}
        </button>
      </div>
    );
  }

  const que = queToca(tarea, ahoraS, { cumplible: cumplible.data === true, enPie });
  if (!que) return null;

  // Lo que hay en juego, dicho como en la guardia: «el depósito de 0,6 MON».
  const deposito = T.guardia.deposito(monto(tarea.amountWei, simbolo), simbolo);
  const texto =
    que === 'recuperar' ? A.recuperarTexto(deposito) : que === 'cobrar' ? A.cobrarTexto(deposito) : que === 'cumplir' ? A.cumplirTexto : A.cerrarTexto;
  const titulo = { recuperar: A.recuperarTitulo, cobrar: A.cobrarTitulo, cumplir: A.cumplirTitulo, cerrar: A.cerrarTitulo }[que];
  const boton = { recuperar: A.recuperar, cobrar: A.cobrar, cumplir: A.cumplir, cerrar: A.cerrar }[que];
  const trabajando = isPending || recibo.isLoading;

  const firmar = (): void => {
    reset();
    // `llamadaDeEscrow` ya lleva el escrow y la cadena del encargo; el gas lo fija la wallet.
    void enSuCadena(cadena, () => writeContractAsync(llamadaDeEscrow(tarea.id, LLAMADA[que]) as never)).catch(() => undefined);
  };

  return (
    <div className="tarjeta-miel shrink-0 p-4">
      <div className="flex items-start gap-3">
        <Celda icono={que === 'cobrar' ? 'cartera' : que === 'recuperar' ? 'vuelta' : 'balanza'} color="#E9A53A" llena />
        <div className="min-w-0 grow">
          <p className="text-[15px] font-semibold leading-snug">{titulo}</p>
          <p className="mt-1 text-[13px] leading-[1.55] text-ink-2">{texto}</p>
        </div>
      </div>
      <button type="button" onClick={firmar} disabled={trabajando} className={PRINCIPAL}>
        {trabajando && <Cargando />}
        {trabajando ? A.firmando : boton}
      </button>
      {isError && !trabajando && <p className="mt-2 text-[12px] leading-[1.5] text-terra">{A.noSeFirmo}</p>}
    </div>
  );
}
