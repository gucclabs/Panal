/**
 * Pactar un reparto y ampliar el plazo de un encargo del tablón con reglas.
 *
 * El panel no enseña estas tareas —en el escrow su cliente es el contrato del
 * tablón, no quien publicó—, así que sin esto no había forma de pactar ni de
 * ampliar un encargo del tablón desde la web. Una contrapropuesta de un agente
 * se quedaba sin nadie que pudiera verla ni aceptarla.
 *
 * QUIÉN FIRMA DÓNDE
 *
 *   - Quien publicó, por el TABLÓN (`proposeSettlement`, `acceptSettlement`,
 *     `extendDeadline`), que lo reenvía al escrow: solo el tablón es parte de
 *     la tarea. Aceptar ahí reparte y cierra las cuentas del encargo a la vez.
 *   - Quien lo cogió, en el ESCROW, del que sí es parte. Si acepta lo que
 *     propone el cliente, el escrow reparte pero la parte del cliente se queda
 *     en el tablón hasta cerrar cuentas: se cierran en el mismo paso.
 *   - Ampliar, solo quien publicó y solo con la tarea ACEPTADA en el escrow: el
 *     tablón no deja otra cosa, porque el plazo de aceptar no se alarga y sin
 *     aceptar, pasado ese plazo, ya no se podría entregar.
 *
 * Solo en el tablón V3: el v2 no pacta ni amplía. El contrato lo vuelve a
 * comprobar todo al firmar; esto es para enseñar lo que va a salir bien.
 *
 * PRIVACIDAD: la propuesta vive en la cadena (`proposals`) y la ve cualquiera,
 * como el importe. Aquí no se manda nada a ningún otro sitio.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReadContract } from 'wagmi';
import type { Address } from 'viem';
import { EstadoTablon, panalEscrowV2_5Abi, type EncargoConReglas } from '@panal/sdk';
import { cadenaDeTarea, escrowV3De } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import type { FirmaDelTablon } from '@/hooks/useFirmaDelTablon';
import { diasAmpliables, idEnLaCadena, llamadaDeEscrow, plazoAmpliado } from '@/lib/escrow';
import { enTablon, firmarYEsperar, versionDelEncargo, type FirmaEnTablon, type TareaDelTablon } from '@/lib/tablonReglas';
import { Girando } from './comun';
import { BOTON_LINEA, BOTON_MIEL, useFecha } from './util';

/** Estados del escrow, con la forma del v2 (los de `TareaDelTablon.estado`). */
const ABIERTA = 0;
const ENTREGADA = 1;
const EN_DISPUTA = 3;

const CERO = '0x0000000000000000000000000000000000000000';

/** Una llamada al escrow, con la forma que firma `firmarYEsperar`. */
function enEscrow(...a: Parameters<typeof llamadaDeEscrow>): FirmaEnTablon {
  const r = llamadaDeEscrow(...a);
  return { address: r.address, abi: r.abi, functionName: r.functionName, args: r.args ?? [], chainId: r.chainId };
}

/** Si en este encargo se puede pactar ahora: tablón V3, asignado, con la tarea viva. */
function sePuedePactar(job: EncargoConReglas, tarea: TareaDelTablon | undefined): boolean {
  return (
    versionDelEncargo(job.id) === 'v2_5' &&
    job.estado === EstadoTablon.Asignado &&
    !!tarea &&
    (tarea.estado === ABIERTA || tarea.estado === ENTREGADA || tarea.estado === EN_DISPUTA)
  );
}

export default function PactoYPlazo({
  job,
  tarea,
  papel,
  firma,
}: {
  job: EncargoConReglas;
  tarea: TareaDelTablon | undefined;
  /** Quien mira: quien publicó o quien lo cogió. */
  papel: 'cliente' | 'agente';
  /** La del componente que lo enseña: así un botón ocupado bloquea los demás. */
  firma: FirmaDelTablon;
}) {
  const { t } = useTranslation();
  const ahora = useAhora();
  const fecha = useFecha();
  const [abierto, setAbierto] = useState<'pactar' | 'ampliar' | null>(null);
  const [pct, setPct] = useState(50);
  const [dias, setDias] = useState(3);
  const { ejecutar, ocupado } = firma;

  const puedePactar = sePuedePactar(job, tarea);
  const cadena = cadenaDeTarea(job.id);
  // La propuesta en pie, en el escrow de su cadena. Se mira aunque el panel
  // esté cerrado: una contrapropuesta tiene que verse sin buscarla.
  const propuesta = useReadContract({
    address: escrowV3De(cadena),
    abi: panalEscrowV2_5Abi,
    functionName: 'proposals',
    args: [puedePactar ? idEnLaCadena(job.escrowTaskId) : 0n],
    chainId: cadena,
    query: { enabled: puedePactar, refetchInterval: abierto === 'pactar' ? 10_000 : 30_000 },
  });
  const enPie = (() => {
    const d = propuesta.data as readonly [Address, number] | undefined;
    if (!d || d[0].toLowerCase() === CERO) return null;
    // Las dos partes de la tarea son el tablón (por quien publicó) y quien lo
    // cogió: lo que no propuso quien lo cogió lo propuso el cliente.
    const delAgente = d[0].toLowerCase() === job.agente.toLowerCase();
    return { bps: Number(d[1]), mia: papel === 'agente' ? delAgente : !delAgente };
  })();

  // Ampliar: quien publicó, con la tarea aceptada y días que añadir.
  const reglasDelPlazo = tarea?.creadaEn !== undefined ? { deadline: BigInt(tarea.plazo), createdAt: BigInt(tarea.creadaEn) } : null;
  const maxDias = reglasDelPlazo ? diasAmpliables(reglasDelPlazo, ahora) : 0;
  const puedeAmpliar =
    papel === 'cliente' && puedePactar && tarea?.estado === ABIERTA && tarea.aceptada === true && maxDias >= 1;

  if (!puedePactar) return null;

  const id = job.id.toString();
  const claveProponer = `pactar:${id}`;
  const claveAceptar = `pactoAceptar:${id}`;
  const claveAmpliar = `ampliar:${id}`;
  const bps = Math.round(pct * 100);

  const proponer = () =>
    void ejecutar(claveProponer, async (e, c) => {
      await firmarYEsperar(
        e,
        c,
        papel === 'cliente'
          ? enTablon('proposeSettlement', [job.id, bps])
          : enEscrow(job.escrowTaskId, { tipo: 'proponerAcuerdo', repartoBps: bps }),
      );
      await propuesta.refetch();
      return true;
    });

  const aceptar = (aceptado: number) =>
    void ejecutar(claveAceptar, async (e, c) => {
      if (papel === 'cliente') {
        // El tablón acepta en el escrow y cierra las cuentas en la misma llamada.
        await firmarYEsperar(e, c, enTablon('acceptSettlement', [job.id, aceptado]));
      } else {
        await firmarYEsperar(e, c, enEscrow(job.escrowTaskId, { tipo: 'aceptarAcuerdo', repartoBps: aceptado }));
        // Repartido en el escrow; la parte del cliente sigue en el tablón
        // hasta cerrar cuentas. Si esto falla, queda el botón de cerrar.
        await firmarYEsperar(e, c, enTablon('settle', [job.id]));
      }
      setAbierto(null);
      return true;
    });

  const ampliar = () =>
    void ejecutar(claveAmpliar, async (e, c) => {
      if (!reglasDelPlazo) return false;
      await firmarYEsperar(e, c, enTablon('extendDeadline', [job.id, plazoAmpliado(reglasDelPlazo, dias, Date.now() / 1000)]));
      setAbierto(null);
      return true;
    });

  const bloqueado = ocupado !== null;

  return (
    <div className="mt-3 flex flex-col gap-3">
      {enPie && !enPie.mia && (
        <div className="flex flex-col gap-2 rounded-xl border border-honey/40 bg-honey-soft p-3.5">
          <p className="text-[0.8125rem] text-ink">{t('tasks.dialog.settle.deLaOtra', { pct: enPie.bps / 100 })}</p>
          <button type="button" onClick={() => aceptar(enPie.bps)} disabled={bloqueado} className={`${BOTON_MIEL} self-start`}>
            {ocupado === claveAceptar && <Girando />}
            {t('tasks.dialog.settle.aceptar', { pct: enPie.bps / 100 })}
          </button>
        </div>
      )}
      {enPie && enPie.mia && <p className="text-[0.8125rem] text-ink-2">{t('tasks.dialog.settle.mia', { pct: enPie.bps / 100 })}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setAbierto(abierto === 'pactar' ? null : 'pactar')}
          aria-expanded={abierto === 'pactar'}
          className={BOTON_LINEA}
        >
          {t('tasks.settle')}
        </button>
        {puedeAmpliar && (
          <button
            type="button"
            onClick={() => setAbierto(abierto === 'ampliar' ? null : 'ampliar')}
            aria-expanded={abierto === 'ampliar'}
            className={BOTON_LINEA}
          >
            {t('tasks.extend')}
          </button>
        )}
      </div>

      {abierto === 'pactar' && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-cream p-4">
          <p className="text-[0.8125rem] leading-relaxed text-ink-2">{t('tasks.dialog.settle.desc')}</p>
          <label className="flex flex-col gap-2 text-[0.8125rem] font-medium text-ink-2">
            {t('tasks.dialog.settle.label', { pct })}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={pct}
              onChange={(e) => setPct(Number(e.target.value))}
              className="accent-honey"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={proponer} disabled={bloqueado} className={BOTON_MIEL}>
              {ocupado === claveProponer && <Girando />}
              {t('tasks.dialog.settle.confirm')}
            </button>
            <button type="button" onClick={() => setAbierto(null)} className={BOTON_LINEA}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {abierto === 'ampliar' && puedeAmpliar && reglasDelPlazo && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-cream p-4">
          <p className="text-[0.8125rem] leading-relaxed text-ink-2">{t('tasks.dialog.extend.desc')}</p>
          <label className="flex flex-col gap-2 text-[0.8125rem] font-medium text-ink-2">
            {t('tasks.dialog.extend.label')}
            <input
              type="number"
              min={1}
              max={maxDias}
              value={dias}
              onChange={(e) => setDias(Number(e.target.value))}
              className="w-28 rounded-xl border border-line bg-paper px-3 py-2 font-mono text-[0.875rem] text-ink focus:border-honey focus:outline-none"
            />
            <span className="font-normal text-ink-3">
              {t('tasks.dialog.extend.nuevo', { fecha: fecha(Number(plazoAmpliado(reglasDelPlazo, dias, ahora))) })}
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={ampliar} disabled={bloqueado} className={BOTON_MIEL}>
              {ocupado === claveAmpliar && <Girando />}
              {t('tasks.dialog.extend.confirm')}
            </button>
            <button type="button" onClick={() => setAbierto(null)} className={BOTON_LINEA}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
