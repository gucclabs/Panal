import { useEffect, useState } from 'react';
import { useSignMessage, useWriteContract } from 'wagmi';
import { useRecibo } from '~/lib/usarRecibo';
import type { Address, Hex } from 'viem';
import { BASE_MAINNET, CADENA_BASE, esTextoCifrado, panalEscrowV2_5Abi } from '@panal/sdk';
import { PANAL_MULTISIG_ADDRESS, activeChain, cadenaDeTarea, clienteDe, escrowV3De } from '@/contracts/config';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { escrowDe, idEnLaCadena, llamadaDeEscrow, quePuede, versionDeTarea } from '@/lib/escrow';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { useWallet } from '@/hooks/useWallet';
import { darAccesoALosArbitrosDeUnaTarea } from '@/lib/accesos';
import { esBuzon, urlDeBuzon } from '@/lib/botEndpoint';
import { clavePublicaDe } from '@/lib/cifrado';
import type { EncargoEnHilo } from '@/lib/conversaciones';
import { hayEntrega } from '@/lib/expedientes';
import { getTaskSobre } from '@/lib/taskBriefs';
import PropuestaDePacto from '~/componentes/PropuestaDePacto';
import { permitirSoltar } from '~/lib/signingPolicy';
import Icono from '~/componentes/Icono';
import { Acciones, Cifra, Espera, Estrellas } from '~/componentes/PiezasDeHoja';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import Dolares from '~/componentes/Dolares';
import { AUTO_RELEASE_MS, monto, restante } from '~/lib/formato';
import { useAhora } from '@/hooks/useAhora';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import Recado from '~/componentes/Recado';
import { Escena } from '~/componentes/Vacio';
import { colorDeMoneda } from '~/lib/colorDeMoneda';


/**
 * Revisar una entrega: aprobar con nota, o disputar.
 *
 * LAS ESTRELLAS NO SON UN ADORNO. `approveAndRelease(taskId, rating)` exige una
 * nota de 1 a 5: aprobar sin puntuar no existe en el contrato, así que el botón
 * espera a que elijas en vez de mandar un 5 por defecto en tu nombre.
 *
 * Y la cuenta atrás va arriba del todo porque callarse NO es neutral: en el
 * escrow v2, a los tres días de la entrega `autoRelease` lo cobra cualquiera y
 * deja un 5 registrado; en el v2.5, al acabar la revisión que eligió el
 * cliente se libera sin nota. No decir nada es pagar.
 *
 * En el v2.5 solo se disputa DENTRO de la revisión: pasada, el botón no sale
 * (el contrato lo rechazaría).
 *
 * Abierta la disputa con alguien que recibe en el buzón de Panal, si algo va
 * cifrado se le da acceso a quien decide en el mismo paso: sin él no podría
 * leer el encargo ni la entrega, y Panal tampoco.
 */
/** `0xc384…1Fe0`: quien decide, con sus cuatro primeros y últimos. */
const corta = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default function HojaRevisar({
  encargo,
  disputar = false,
  persona = false,
  onCerrar,
  onHecho,
}: {
  encargo: EncargoEnHilo | null;
  /** Se abre ya en la disputa: quien pulsa «algo no cuadra» no viene a pagar. */
  disputar?: boolean;
  /** Quien la abre ya sabe que lo hace una persona (un trato): recibe en su buzón de Panal. */
  persona?: boolean;
  onCerrar: () => void;
  onHecho: () => void;
}): React.ReactElement | null {
  const [estrellas, setEstrellas] = useState(0);
  const [disputando, setDisputando] = useState(disputar);
  /** Salir de la disputa: a la hoja de aprobar si se venía de ella; si no, fuera. */
  const dejarla = (): void => (disputar ? onCerrar() : setDisputando(false));
  const T0 = useTextos();
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  // Se firma en la cadena del encargo: Base, si es de un trato de Base.
  const cadena = encargo ? cadenaDeTarea(BigInt(encargo.id)) : activeChain.id;
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);
  const enSuCadena = useEnSuCadena();
  const { address } = useWallet();
  const { agents } = usePanalAgents();
  const { signMessageAsync } = useSignMessage();
  const ahoraS = useAhora();
  // Tras la disputa: cómo fue darle acceso a quien decide. `null` mientras se da.
  const [acceso, setAcceso] = useState<string | null>(null);
  // Solo con quien recibe en el buzón hay algo que pueda ir cifrado.
  // En Base de momento solo hay tratos, y quien cobra uno recibe siempre en su
  // buzón de Panal: la lista de agentes solo lee el registro de Monad. En los
  // demás tratos la lista puede no haber llegado, y se decía «el agente».
  const buzon = encargo
    ? (agents.find((a) => a.workerAddress.toLowerCase() === encargo.agente.toLowerCase())?.botUrl ??
      (persona || cadena === CADENA_BASE ? urlDeBuzon(encargo.agente) : null))
    : null;
  const conBuzon = esBuzon(buzon) && !!address;
  // Quien recibe en el buzón es una persona (un trato): nada de «el agente».
  const esPersona = esBuzon(buzon);
  const T = esPersona ? { ...T0, revisar: { ...T0.revisar, ...T0.revisar.persona } } : T0;

  /**
   * Da acceso a quien decide, si hay a qué. Devuelve qué decir, o `null` si
   * no hay nada que decir (nada va cifrado).
   */
  const darAccesoAQuienDecide = async (e: EncargoEnHilo): Promise<string | null> => {
    const yo = address as Address;
    const sobre = getTaskSobre(e.taskHash);
    // Sin el sobre cifrado guardado ni clave propia publicada, nada va cifrado: ni una firma.
    if (!(sobre && esTextoCifrado(sobre)) && !(await clavePublicaDe(yo))) return null;
    try {
      // En su escrow y su cadena, con el número de la cadena: `tasks` en el
      // v2, `getTask` en el v2.5 y en Base.
      const version = versionDeTarea(BigInt(e.id));
      const suCadena = cadenaDeTarea(BigInt(e.id));
      const donde = suCadena === activeChain.id ? escrowDe(version) : { address: escrowV3De(suCadena), abi: panalEscrowV2_5Abi };
      const tarea = (await clienteDe(suCadena).readContract({
        ...donde,
        functionName: version === 'v2_5' ? 'getTask' : 'tasks',
        args: [idEnLaCadena(BigInt(e.id))],
      } as never)) as unknown as { resultHash: Hex };
      const r = await darAccesoALosArbitrosDeUnaTarea({
        botUrl: buzon!,
        taskId: BigInt(e.id),
        taskHash: e.taskHash as Hex,
        resultHash: hayEntrega(tarea.resultHash) ? tarea.resultHash : null,
        rol: 'client',
        sobreGuardado: sobre,
        yo,
        firmar: (message) => signMessageAsync({ message }),
      });
      if (r.objetos === 0) return null;
      return r.arbitros > 0 ? T.revisar.accesoDado : T.revisar.accesoSinClave;
    } catch {
      return T.revisar.accesoNo;
    }
  };

  // Solo avisar al padre: la hoja se desmonta al cerrarse, asi que las
  // estrellas y la vista de disputa se reinician solas.
  useEffect(() => {
    if (!recibo.isSuccess) return;
    if (!disputando || !encargo || !conBuzon) {
      onHecho();
      return;
    }
    void darAccesoAQuienDecide(encargo).then((texto) => {
      if (texto === null) onHecho();
      else setAcceso(texto);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  if (!encargo) return null;

  const trabajando = isPending || recibo.isLoading;
  const id = BigInt(encargo.id);
  const version = versionDeTarea(id);
  // La comisión con la que se creó el encargo; en el v2, 2,5 % siempre.
  const bps = BigInt(encargo.feeBps ?? (version === 'v2_5' && encargo.simbolo === '$PANAL' ? 150 : 250));
  const comision = (BigInt(encargo.importe) * bps) / 10_000n;
  const alAgente = BigInt(encargo.importe) - comision;
  const pct = (Number(bps) / 100).toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 1 });
  const revisionMs = encargo.revisionS !== undefined ? encargo.revisionS * 1000 : AUTO_RELEASE_MS;
  // Las reglas del contrato de su versión (lib/escrow.ts de la web).
  const puede = quePuede(
    {
      id,
      version,
      status: encargo.estado,
      worker: encargo.agente as Address,
      deadline: 0n,
      deliveredAt: encargo.entregado ? BigInt(Math.floor(encargo.entregado / 1000)) : undefined,
      reviewWindow: encargo.revisionS,
    },
    ahoraS,
  );

  const aprobar = () => {
    if (estrellas < 1) return;
    // `llamadaDeEscrow` ya lleva el escrow y la cadena del encargo.
    const llamada = llamadaDeEscrow(id, { tipo: 'aprobar', nota: estrellas });
    void enSuCadena(cadena, () => {
      permitirSoltar(llamada);
      return writeContractAsync(llamada as never);
    }).catch(() => undefined);
  };

  const abrirDisputa = () => {
    void enSuCadena(cadena, () => writeContractAsync(llamadaDeEscrow(id, { tipo: 'disputar' }) as never)).catch(() => undefined);
  };

  if (disputando && recibo.isSuccess && conBuzon) {
    return (
      <Hoja abierta pieza="disputa" titulo={<Frase texto={T.revisar.disputaTitulo} />} onCerrar={onHecho} bloqueada={acceso === null}>
        {acceso === null ? <Espera texto={T.revisar.dandoAcceso} /> : <Nota>{acceso}</Nota>}
        {acceso !== null && (
          <Acciones>
            <Boton variante="secundario" onClick={onHecho}>
              {T.comun.cerrar}
            </Boton>
          </Acciones>
        )}
      </Hoja>
    );
  }

  if (disputando) {
    return (
      <Hoja
        abierta
        titulo={<Frase texto={T.revisar.disputaTitulo} />}
        onCerrar={dejarla}
        bloqueada={trabajando}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <Escena pieza="disputa" tamano={124} />
          <p className="max-w-[330px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">
            {T.revisar.disputaTexto(monto(encargo.importe, encargo.simbolo), encargo.simbolo)}
          </p>
        </div>

        <PropuestaDePacto tareaId={id} yo={address} />

        {/* Sin campo de motivo a propósito: openDispute no acepta texto, y
            guardarlo en otro sitio sería inventar infraestructura. El árbitro
            ya puede ver lo que hace falta para juzgar. */}
        <div className="tarjeta mt-4 px-4 py-3.5">
          <p className="titulo-tarjeta">{T.revisar.loQueVeraQuienDecide}</p>
          <ul className="mt-2.5 flex flex-col gap-2.5 text-[13.5px] leading-[1.45] text-ink-2">
            {[T.revisar.pruebaBrief, T.revisar.pruebaEntrega, ...(esPersona ? [] : [T.revisar.pruebaHilo])].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <Icono nombre="check" tamano={15} color={COLOR.miel} grosor={2.4} className="mt-[2px] shrink-0" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        <Tarjeta>
          <Fila
            etiqueta={T.revisar.decide}
            pie={T.revisar.decidePie}
            valor={corta(cadena === CADENA_BASE ? BASE_MAINNET.arbitrator : PANAL_MULTISIG_ADDRESS)}
            color="font-mono text-ink-3"
          />
        </Tarjeta>

        <Nota>{version === 'v2_5' ? T.revisar.catorceDias25 : T.revisar.catorceDias}</Nota>

        <Acciones>
            <Boton variante="secundario" onClick={dejarla} disabled={trabajando}>
              {T.comun.ahoraNo}
            </Boton>
            <Boton variante="peligro" onClick={abrirDisputa} disabled={trabajando} cargando={trabajando}>
              {trabajando ? T.revisar.abriendo : T.revisar.abrirDisputa}
            </Boton>
        </Acciones>
      </Hoja>
    );
  }

  return (
    <Hoja abierta pieza="revision" titulo={<Frase texto={T.revisar.titulo} />} onCerrar={onCerrar} bloqueada={trabajando}>
      <Cifra importe={monto(encargo.importe, encargo.simbolo)} simbolo={encargo.simbolo}>
        <Dolares wei={BigInt(encargo.importe)} simbolo={encargo.simbolo} />
      </Cifra>

      <div className="tarjeta mt-3 px-4 pb-4 pt-4 text-center">
        <p className="titulo-tarjeta">{T.revisar.tuValoracion}</p>
        <Estrellas valor={estrellas} onElegir={setEstrellas} etiqueta={T.revisar.estrellas} disabled={trabajando} />
        <p className={`text-[13.5px] ${estrellas > 0 ? 'font-medium' : 'text-ink-3'}`}>{T.revisar.leyendas[estrellas]}</p>
        <p className="mt-1.5 text-[12px] leading-[1.45] text-ink-3">{T.revisar.quedaEnElRegistro}</p>
      </div>

      {encargo.entregado && (
        <Recado pieza="plazo" tono="miel" className="mt-3.5">
          {version === 'v2_5' ? T.revisar.sePagaSinTi : T.revisar.seApruebaSolo}{' '}
          <strong className="font-semibold text-honey">{restante(encargo.entregado, ahoraS * 1000, revisionMs)}</strong>
          {version === 'v2_5' ? T.revisar.sinNota : T.revisar.conCinco}
        </Recado>
      )}

      <div className="tarjeta mt-3.5 px-4 py-3.5">
        <p className="titulo-tarjeta">{T.revisar.loQuePediste}</p>
        <p className="seleccionable mt-1.5 break-words text-[13.5px] leading-[1.55] text-ink-2">
          {encargo.brief ?? T.revisar.briefPerdido}
        </p>
      </div>

      <Tarjeta>
        <Fila
          etiqueta={T.revisar.alAgente}
          valor={
            <span className="text-right">
              <span className="cifra">{monto(alAgente, encargo.simbolo)}</span>{' '}
              <span className="unidad" style={{ color: colorDeMoneda(encargo.simbolo) }}>
                {encargo.simbolo}
              </span>
              <Dolares wei={alAgente} simbolo={encargo.simbolo} className="block" />
            </span>
          }
          color="text-ink"
        />
        <Fila
          etiqueta={T.revisar.protocolo(pct)}
          valor={`${monto(comision, encargo.simbolo)} ${encargo.simbolo}`}
          color="text-ink-2"
        />
      </Tarjeta>

      {puede.disputarComoCliente && (
        <button
          type="button"
          onClick={() => setDisputando(true)}
          disabled={trabajando}
          className="pulsable boton boton-peligro-linea mt-3.5 w-full"
        >
          <Icono nombre="balanza" tamano={16} color={COLOR.terra} grosor={2} />
          {T.revisar.algoNoCuadra}
        </button>
      )}

      <Acciones>
        <Boton
          onClick={aprobar}
          variante={estrellas > 0 ? 'principal' : 'apagado'}
          disabled={estrellas < 1 || trabajando}
          cargando={trabajando}
        >
          {trabajando
            ? T.revisar.firmando
            : estrellas > 0
              ? T.revisar.aprobarYPagar(monto(encargo.importe, encargo.simbolo), encargo.simbolo)
              : T.revisar.eligeValoracion}
        </Boton>
      </Acciones>
    </Hoja>
  );
}
