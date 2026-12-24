/**
 * Panal — Pactar un reparto y ampliar el plazo desde la app. Hasta la 2.62
 * solo se podía en la web: una contrapropuesta de un agente se quedaba sin
 * verse en el teléfono, y quien pagaba no tenía cómo dar más tiempo.
 *
 * Sirve para los dos sitios donde vive un encargo del V3:
 *
 *   - Un encargo directo (expediente): las dos partes firman en el ESCROW.
 *   - Un encargo del tablón: quien publicó firma por el TABLÓN, que lo reenvía
 *     al escrow (solo el tablón es parte de la tarea) y al aceptar cierra las
 *     cuentas en la misma llamada. Quien lo cogió firma en el escrow y, si
 *     acepta, cierra después las cuentas del tablón: si no, la parte de quien
 *     publicó se quedaría en el tablón hasta que alguien las cerrara.
 *
 * Ampliar, solo quien paga. En el tablón, además, solo con la tarea ACEPTADA:
 * el tablón no deja otra cosa. Las reglas de cuándo se puede las pone quien
 * lo enseña (`quePuede` en el expediente, las del tablón en el tablón); el
 * contrato las vuelve a comprobar antes de pedir la firma (`firmarYEsperar`).
 *
 * PRIVACIDAD: la propuesta vive en la cadena (`proposals`) y la ve cualquiera,
 * como el importe. Aquí no se manda nada a ningún otro sitio.
 */
import { useState } from 'react';
import { useReadContract } from 'wagmi';
import type { Address } from 'viem';
import { panalEscrowV2_5Abi } from '@panal/sdk';
import { cadenaDeTarea, escrowV3De } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import { diasAmpliables, idEnLaCadena, llamadaDeEscrow, plazoAmpliado } from '@/lib/escrow';
import { enTablon, firmarYEsperar, type FirmaEnTablon } from '@/lib/tablonReglas';
import { Accion } from '~/componentes/tablon/Piezas';
import { fecha } from '~/componentes/tablon/util';
import { permitirSoltar } from '~/lib/signingPolicy';
import type { useFirmaTablon } from '~/lib/usarFirmaTablon';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Icono from '~/componentes/Icono';
import Recado from '~/componentes/Recado';
import Reparto from '~/componentes/Reparto';

type Firma = ReturnType<typeof useFirmaTablon>;

const CERO = '0x0000000000000000000000000000000000000000';

/** Una llamada al escrow, con la forma que firma `firmarYEsperar` (gas fijado y el «no» del contrato antes). */
function enEscrow(...a: Parameters<typeof llamadaDeEscrow>): FirmaEnTablon {
  const r = llamadaDeEscrow(...a);
  return { address: r.address, abi: r.abi, functionName: r.functionName, args: r.args ?? [], chainId: r.chainId };
}

export default function PactoYPlazo({
  tareaId,
  trabajador,
  papel,
  puedePactar,
  plazo,
  jobId,
  firma,
  conResultado = false,
  onHecho,
}: {
  /** El número de fuera de la tarea del escrow (V3: +1e9 en Monad, +2e9 en Base). */
  tareaId: bigint;
  /** Quien hace el trabajo: con eso se sabe de quién es la propuesta en pie. */
  trabajador: Address;
  /** Quien mira: quien paga (o publicó) o quien trabaja. */
  papel: 'cliente' | 'agente';
  puedePactar: boolean;
  /** El plazo y la creación de la tarea si quien mira puede ampliarlo; si no, null. */
  plazo: { deadline: bigint; createdAt: bigint } | null;
  /** Si es un encargo del tablón, su número (el de fuera). */
  jobId?: bigint;
  /** La de la pantalla: así un botón ocupado bloquea los demás. */
  firma: Firma;
  /** Enseñar aquí cómo fue la firma (el tablón ya lo enseña arriba). */
  conResultado?: boolean;
  onHecho?: () => void;
}): React.ReactElement | null {
  const T = useTextos();
  const P = T.pacto;
  const ahora = useAhora();
  const [abierto, setAbierto] = useState<'pactar' | 'ampliar' | null>(null);
  const [pct, setPct] = useState(50);
  const [dias, setDias] = useState(3);
  const [firmada, setFirmada] = useState(false);
  const { ejecutar, ocupado } = firma;

  const cadena = cadenaDeTarea(tareaId);
  // La propuesta en pie, en el escrow de su cadena. Se mira con el panel
  // cerrado: una contrapropuesta tiene que verse sin buscarla.
  const propuesta = useReadContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'proposals',
    args: [puedePactar ? idEnLaCadena(tareaId) : 0n],
    chainId: cadena,
    query: { enabled: puedePactar, refetchInterval: abierto === 'pactar' ? 10_000 : 30_000 },
  });
  const enPie = (() => {
    const d = propuesta.data as readonly [Address, number] | undefined;
    if (!d || d[0].toLowerCase() === CERO) return null;
    // Las dos partes son quien trabaja y quien paga (o el tablón, por quien
    // publicó): lo que no propuso quien trabaja lo propuso quien paga.
    const delTrabajador = d[0].toLowerCase() === trabajador.toLowerCase();
    return { bps: Number(d[1]), mia: papel === 'agente' ? delTrabajador : !delTrabajador };
  })();

  const maxDias = plazo ? diasAmpliables(plazo, ahora) : 0;
  const puedeAmpliar = papel === 'cliente' && plazo !== null && maxDias >= 1;

  if (!puedePactar && !puedeAmpliar) return null;

  const porTablon = papel === 'cliente' && jobId !== undefined;
  const clave = (que: string) => `${que}:${tareaId.toString()}`;
  const bloqueado = ocupado !== null;
  const diasElegidos = Math.min(Math.max(1, dias), Math.max(1, Math.min(maxDias, 60)));

  const proponer = () =>
    void ejecutar(clave('pactar'), async (e, c) => {
      const bps = Math.round(pct * 100);
      const llamada = porTablon
        ? enTablon('proposeSettlement', [jobId, bps])
        : enEscrow(tareaId, { tipo: 'proponerAcuerdo', repartoBps: bps });
      permitirSoltar(llamada);
      await firmarYEsperar(e, c, llamada);
      await propuesta.refetch();
      setAbierto(null);
      return true;
    });

  const aceptar = (bps: number) =>
    void ejecutar(clave('aceptar'), async (e, c) => {
      if (porTablon) {
        // El tablón acepta en el escrow y cierra las cuentas en la misma llamada.
        const llamada = enTablon('acceptSettlement', [jobId, bps]);
        permitirSoltar(llamada);
        await firmarYEsperar(e, c, llamada);
      } else {
        const llamada = enEscrow(tareaId, { tipo: 'aceptarAcuerdo', repartoBps: bps });
        permitirSoltar(llamada);
        await firmarYEsperar(e, c, llamada);
        // Quien cogió un encargo del tablón cierra las cuentas: la parte de
        // quien publicó sigue en el tablón hasta entonces. Si esto falla,
        // queda el botón de cerrar de siempre.
        if (jobId !== undefined) await firmarYEsperar(e, c, enTablon('settle', [jobId]));
      }
      setAbierto(null);
      setFirmada(true);
      onHecho?.();
      return true;
    });

  const ampliar = () =>
    void ejecutar(clave('ampliar'), async (e, c) => {
      if (!plazo) return false;
      // Desde el momento de firmar: un plazo ya vencido se cuenta desde ahora.
      const nuevo = plazoAmpliado(plazo, diasElegidos, Date.now() / 1000);
      await firmarYEsperar(
        e,
        c,
        porTablon ? enTablon('extendDeadline', [jobId, nuevo]) : enEscrow(tareaId, { tipo: 'ampliarPlazo', plazo: nuevo }),
      );
      setAbierto(null);
      onHecho?.();
      return true;
    });

  return (
    <div className="flex shrink-0 flex-col gap-2.5">
      {puedePactar && enPie && !enPie.mia && !firmada && (
        <Recado
          pieza="trato"
          tono="miel"
          titulo={P.deLaOtra(enPie.bps / 100)}
          acciones={
            <>
              <Reparto pct={enPie.bps / 100} />
              <button type="button" onClick={() => aceptar(enPie.bps)} disabled={bloqueado} className="pulsable boton boton-grande boton-miel">
                {ocupado === clave('aceptar') ? T.accion.firmando : P.aceptar(enPie.bps / 100)}
              </button>
            </>
          }
        />
      )}
      {puedePactar && enPie && enPie.mia && (
        <Recado pieza="trato" titulo={P.mia(enPie.bps / 100)} acciones={<Reparto pct={enPie.bps / 100} />} />
      )}

      <div className="flex flex-wrap gap-2.5">
        {puedePactar && (
          <button
            type="button"
            onClick={() => setAbierto(abierto === 'pactar' ? null : 'pactar')}
            disabled={bloqueado}
            aria-expanded={abierto === 'pactar'}
            className="pulsable boton boton-linea grow whitespace-nowrap !px-3 !text-[13.5px]"
          >
            <Icono nombre="apreton" tamano={19} color={COLOR.mielClara} grosor={2.1} />
            {P.pactar}
          </button>
        )}
        {puedeAmpliar && (
          <button
            type="button"
            onClick={() => setAbierto(abierto === 'ampliar' ? null : 'ampliar')}
            disabled={bloqueado}
            aria-expanded={abierto === 'ampliar'}
            className="pulsable boton boton-linea grow whitespace-nowrap !px-3 !text-[13.5px]"
          >
            <Icono nombre="reloj" tamano={19} color={COLOR.mielClara} grosor={2.1} />
            {P.ampliar}
          </button>
        )}
      </div>

      {abierto === 'pactar' && puedePactar && (
        <div className="tarjeta aparecer p-4">
          <p className="text-[13.5px] leading-[1.55] text-ink-2">{P.pactarPie}</p>
          <Reparto pct={pct} className="mt-4" />
          <label className="mt-3 flex flex-col gap-2 text-[15.5px] font-semibold">
            {P.paraQuienTrabaja(pct)}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={pct}
              onChange={(e) => setPct(Number(e.target.value))}
              className="deslizador"
            />
            <span className="text-[12.5px] font-normal text-ink-3">{P.vuelve(100 - pct)}</span>
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <Accion tono="miel" onClick={proponer} disabled={bloqueado}>
              {ocupado === clave('pactar') ? T.accion.firmando : P.firmarPropuesta}
            </Accion>
            <Accion onClick={() => setAbierto(null)}>{T.comun.cancelar}</Accion>
          </div>
        </div>
      )}

      {abierto === 'ampliar' && puedeAmpliar && plazo && (
        <div className="tarjeta aparecer p-4">
          <p className="text-[13.5px] leading-[1.55] text-ink-2">{P.ampliarPie}</p>
          <label className="mt-4 flex flex-col gap-2 text-[15px] font-semibold">
            {P.dias(diasElegidos)}
            {/* Hasta 60 días por firma: un deslizador de un año no se atina con
                el dedo. Se puede volver a ampliar, hasta el año desde que se creó. */}
            <input
              type="range"
              min={1}
              max={Math.max(1, Math.min(maxDias, 60))}
              step={1}
              value={diasElegidos}
              onChange={(e) => setDias(Number(e.target.value))}
              className="deslizador"
            />
            <span className="text-[12.5px] font-normal text-ink-3">{P.nuevoPlazo(fecha(Number(plazoAmpliado(plazo, diasElegidos, ahora))))}</span>
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <Accion tono="miel" onClick={ampliar} disabled={bloqueado}>
              {ocupado === clave('ampliar') ? T.accion.firmando : P.firmarAmpliacion}
            </Accion>
            <Accion onClick={() => setAbierto(null)}>{T.comun.cancelar}</Accion>
          </div>
        </div>
      )}

      {conResultado && firma.resultado && (
        <p
          role="status"
          className={`aparecer px-3.5 py-3 text-[13px] leading-[1.45] ${firma.resultado.bien ? 'tarjeta-oliva' : 'tarjeta-terra'}`}
        >
          {firma.resultado.texto}
        </p>
      )}
    </div>
  );
}
