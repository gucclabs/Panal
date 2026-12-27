/**
 * Panal — Panel de arbitraje para los firmantes del multisig.
 *
 * POR QUÉ EXISTE
 * El rol de `arbitrator` del escrow lo ostenta un multisig 2-de-3, pero sus
 * firmantes no tenían dónde ver una disputa ni cómo resolverla: el dashboard
 * solo mostraba disputas a quien era PARTE del conflicto. Un juez entraba y no
 * veía nada, y resolver exigía construir el calldata a mano desde un
 * explorador. Mientras tanto el reloj de 14 días corría hacia el reembolso
 * automático al cliente.
 *
 * DELIBERACIÓN, NO VOTACIÓN A CIEGAS
 * Sobre una misma disputa puede haber VARIAS propuestas vivas a la vez: si el
 * juez 0 propone un reparto y el 2 no lo comparte, el 2 presenta la suya en
 * lugar de tener que tragar o bloquear. Gana la primera que reúna dos firmas.
 * Eso ya lo permitía el contrato —los `txId` son independientes— pero no había
 * forma de verlo ni de usarlo.
 *
 * Un firmante puede además RETIRAR su firma (`revoke`) mientras la propuesta no
 * se haya ejecutado, así que apoyar algo no es irreversible: se puede cambiar
 * de opinión al leer una alternativa mejor.
 *
 * NO HAY VOTO NEGATIVO, Y NO HACE FALTA. Con quórum de 2 sobre 3, que dos
 * firmantes no confirmen ya bloquea una propuesta para siempre. Un "no"
 * explícito exigiría cambiar el contrato sin añadir poder real.
 *
 * EL CALLDATA SE ENSEÑA DECODIFICADO
 * Quien confirma aprueba algo que escribió otro. Cada propuesta se muestra en
 * lenguaje llano (cuánto al agente, cuánto al cliente, qué nota) para que nadie
 * firme un hexadecimal a ciegas.
 *
 * EL EXPEDIENTE
 * Con una persona que recibe en el buzón —o con un encargo del tablón—, el
 * encargo y la entrega están en el buzón de Panal, y un firmante los pide con
 * su firma mientras dure la disputa. Si van cifrados, solo los abre con el
 * acceso que le dé una parte: para eso tiene que haber activado su clave. Con
 * un agente que tiene servidor propio, lo suyo está en su máquina y aquí no
 * hay nada que enseñar.
 */

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, BadgeCheck, Bot, Check, Download, ExternalLink, FileSearch, FileText, Gavel, Loader2, Lock, Plus, Scale, Undo2, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import PruebasDeLaDisputa from './PruebasDeLaDisputa';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { decodeFunctionData, encodeFunctionData, formatUnits, type Address, type Hex } from 'viem';
import { useAccount, useReadContract, useReadContracts, useSignMessage } from 'wagmi';
import { BASE_MAINNET, CADENA_BASE, EstadoV2_5, idDeBase, idDelV2_5, panalEscrowV2_5Abi, stripFilesManifest, tareaV2_5DeLaCadena, type HashedFile } from '@panal/sdk';
import { InsigniaDeCadena } from '@/components/Cadenas';
import SubcontratosDeLaEntrega from '@/components/dashboard/SubcontratosDeLaEntrega';
import AvisoEjecutable from '@/components/AvisoEjecutable';
import Celda from '@/components/piezas/Celda';
import Deslizador from '@/components/piezas/Deslizador';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import {
  bajarDelExpediente,
  bajarGrandeDelExpediente,
  leerExpediente,
  type ExpedienteDeDisputa,
  type TextoDelExpediente,
} from '@/lib/accesos';
import BotonVer from '@/components/BotonVer';
import { guardarComoArchivo, guardarGrandeComoArchivo } from '@/lib/archivosTablon';
import { esBuzon } from '@/lib/botEndpoint';
import { clavePublicaDe, publicarMiClave, faltaLaSemilla } from '@/lib/cifrado';
import { hayEntrega } from '@/lib/expedientes';
import { fetchDisputas, fetchTareasDeCliente } from '@/lib/indexer';
import { buzonDelTablon, encargoDeLaTarea, esDelTablon } from '@/lib/tablonReglas';
import { useContractAction } from '@/hooks/useContractAction';
import { shortAddress } from '@/hooks/useWallet';
import { panalEscrowV2Abi, panalMultisigAbi, panalResolveDisputeAbi } from '@/contracts/abis';
import {
  BASE_ENABLED,
  EXPLORER_ADDRESS,
  PANAL_ESCROW_BASE_ADDRESS,
  PANAL_ESCROW_V2_5_ADDRESS,
  PANAL_ESCROW_V2_ADDRESS,
  V2_5_ENABLED,
  V2_ENABLED,
  activeChain,
  decimalesDe,
  explorerAddressEn,
  explorerTxEn,
  simboloEn,
} from '@/contracts/config';
import { DISPUTA_CADUCA_S, idEnLaCadena, numeroVisible, versionDeTarea, type VersionEscrow } from '@/lib/escrow';
import { conUnDecimal } from '@/lib/numeros';
import { cn } from '@/lib/utils';
import { Dinero } from '@/components/piezas/Pinta';

/**
 * Reloj en segundos que se refresca solo.
 *
 * Leer `Date.now()` durante el render es impuro: cambia entre renderizados sin
 * que nada lo provoque y el compilador de React lo rechaza. Con estado, además,
 * la cuenta atrás avanza de verdad en pantalla en vez de quedarse congelada en
 * el instante en que se montó la tarjeta.
 */
function useNowSec(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Estado `Disputed` del enum Status de PanalEscrowV2. */
const STATUS_DISPUTED = 3;
/**
 * Cuántas tareas recientes de cada escrow se miran en la cadena, además de las
 * que el índice dice que están en disputa: por si va atrasado con las nuevas.
 */
const TASK_SCAN = 60;
/** Y cuántas si el índice no contesta: entonces no hay otra forma de dar con las viejas. */
const TASK_SCAN_SIN_INDICE = 500;
/** Cuántas propuestas recientes del multisig se revisan. */
const TX_SCAN = 40;
/** Firmas necesarias para ejecutar (quórum del multisig). */
const REQUIRED = 2;

/**
 * La multisig de los jueces en Base: los mismos tres firmantes y el mismo
 * quórum que en Monad (comprobado en la cadena el 12-dic-2026), otro contrato.
 */
const MULTISIG_BASE = BASE_MAINNET.arbitrator as Address;

interface DisputedTask {
  /** El número de fuera de la cadena (en el v2.5, más mil millones; en Base, más dos mil millones). */
  id: bigint;
  version: VersionEscrow;
  /** En qué cadena está: ahí se lee, se propone y se confirma. */
  cadena: number;
  /** Solo v2.5: viene con la tarea. En el v2 se lee aparte. */
  disputedAt?: bigint;
  client: Address;
  worker: Address;
  amount: bigint;
  currency: Address;
  taskHash: Hex;
  resultHash: Hex;
}

/** Los números que hay que leer de un escrow: los últimos y, de los de antes, los que el índice da en disputa. */
function idsQueMirar(total: bigint | undefined, delIndice: bigint[] | null): bigint[] {
  if (total === undefined) return [];
  const n = Number(total);
  const desde = Math.max(0, n - (delIndice === null ? TASK_SCAN_SIN_INDICE : TASK_SCAN));
  const viejas = (delIndice ?? []).filter((id) => id < BigInt(desde)).sort((a, b) => (a < b ? -1 : 1));
  return [...viejas, ...Array.from({ length: n - desde }, (_, k) => BigInt(desde + k))];
}

interface Proposal {
  txId: bigint;
  confirmations: number;
  executed: boolean;
  workerShareBps: number;
  rating: number;
}

export default function ArbitrationCard() {
  const { t } = useTranslation();
  const { address } = useAccount();
  const me = address?.toLowerCase();

  const { data: arbitrator } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'arbitrator',
    chainId: activeChain.id,
    query: { enabled: V2_ENABLED, retry: 1 },
  });
  const multisig = arbitrator as Address | undefined;

  // Los tres firmantes. Si el árbitro fuese una wallet suelta y no un multisig,
  // estas lecturas fallan y la tarjeta simplemente no se muestra.
  const { data: ownersRaw } = useReadContracts({
    contracts: [0, 1, 2].map((i) => ({
      address: multisig,
      abi: panalMultisigAbi,
      functionName: 'owners' as const,
      args: [BigInt(i)],
      chainId: activeChain.id,
    })),
    query: { enabled: Boolean(multisig), retry: 1 },
  });

  const owners = useMemo(
    () =>
      (ownersRaw ?? [])
        .map((r) => (r.status === 'success' ? (r.result as Address) : undefined))
        .filter((a): a is Address => Boolean(a)),
    [ownersRaw],
  );

  const isJudge = Boolean(me && owners.some((o) => o.toLowerCase() === me));

  // Las disputas por su estado, no por lo reciente que sea la tarea: con más de
  // 60 encargos detrás, una disputa dejaba de verse y a los 14 días se cerraba
  // sola. Mientras el índice no contesta (undefined), se miran las últimas.
  const { data: delIndice } = useQuery({
    queryKey: ['disputas-abiertas'],
    enabled: isJudge,
    queryFn: fetchDisputas,
    refetchInterval: 60_000,
  });
  const enDisputa = useMemo(() => {
    if (delIndice === undefined) return { v2: [], v25: [], base: [] };
    if (delIndice === null) return { v2: null, v25: null, base: null };
    const de = (cual: (id: bigint, cadena: 'monad' | 'base') => boolean) =>
      delIndice.filter((d) => cual(d.taskId, d.cadena)).map((d) => idEnLaCadena(d.taskId));
    return {
      v2: de((id, c) => c === 'monad' && versionDeTarea(id) === 'v2'),
      v25: de((id, c) => c === 'monad' && versionDeTarea(id) === 'v2_5'),
      base: de((_, c) => c === 'base'),
    };
  }, [delIndice]);

  const { data: taskCount } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'getTaskCount',
    chainId: activeChain.id,
    query: { enabled: isJudge, refetchInterval: 60_000, retry: 1 },
  });

  const scanIds = useMemo(() => idsQueMirar(taskCount as bigint | undefined, enDisputa.v2), [taskCount, enDisputa]);

  const { data: tasksRaw, refetch: refetchTasks } = useReadContracts({
    contracts: scanIds.map((id) => ({
      address: PANAL_ESCROW_V2_ADDRESS,
      abi: panalEscrowV2Abi,
      functionName: 'tasks' as const,
      args: [id],
      chainId: activeChain.id,
    })),
    query: { enabled: isJudge && scanIds.length > 0, refetchInterval: 60_000, retry: 1 },
  });

  const disputed = useMemo<DisputedTask[]>(() => {
    const out: DisputedTask[] = [];
    (tasksRaw ?? []).forEach((r, i) => {
      if (r.status !== 'success' || !r.result) return;
      const task = r.result as unknown as {
        client: Address;
        worker: Address;
        amount: bigint;
        status: number;
        currency: Address;
        taskHash: Hex;
        resultHash: Hex;
      };
      if (Number(task.status) !== STATUS_DISPUTED) return;
      out.push({
        id: scanIds[i]!,
        version: 'v2',
        cadena: activeChain.id,
        client: task.client,
        worker: task.worker,
        amount: task.amount,
        currency: task.currency,
        taskHash: task.taskHash,
        resultHash: task.resultHash,
      });
    });
    return out;
  }, [tasksRaw, scanIds]);

  /**
   * Las del escrow v2.5. La misma multisig decide en los dos escrows (es el
   * `arbitrator` de ambos), así que el panel junta las disputas de los dos.
   */
  const { data: taskCount25 } = useReadContract({
    address: PANAL_ESCROW_V2_5_ADDRESS,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTaskCount',
    chainId: activeChain.id,
    query: { enabled: isJudge && V2_5_ENABLED, refetchInterval: 60_000, retry: 1 },
  });
  const scanIds25 = useMemo(() => idsQueMirar(taskCount25 as bigint | undefined, enDisputa.v25), [taskCount25, enDisputa]);
  const { data: tasksRaw25, refetch: refetchTasks25 } = useReadContracts({
    contracts: scanIds25.map((id) => ({
      address: PANAL_ESCROW_V2_5_ADDRESS,
      abi: panalEscrowV2_5Abi,
      functionName: 'getTask' as const,
      args: [id],
      chainId: activeChain.id,
    })),
    query: { enabled: isJudge && scanIds25.length > 0, refetchInterval: 60_000, retry: 1 },
  });
  const disputed25 = useMemo<DisputedTask[]>(() => {
    const out: DisputedTask[] = [];
    (tasksRaw25 ?? []).forEach((r, i) => {
      if (r.status !== 'success' || !r.result) return;
      const t = tareaV2_5DeLaCadena(idDelV2_5(scanIds25[i]!), r.result as unknown as Record<string, unknown>);
      if (t.estado !== EstadoV2_5.EnDisputa) return;
      out.push({
        id: t.id,
        version: 'v2_5',
        cadena: activeChain.id,
        disputedAt: t.disputedAt,
        client: t.client,
        worker: t.worker,
        amount: t.amount,
        currency: t.currency,
        taskHash: t.taskHash,
        resultHash: t.resultHash,
      });
    });
    return out;
  }, [tasksRaw25, scanIds25]);

  /**
   * Las del escrow de Base. Su árbitro es otra multisig con los mismos tres
   * jueces: se leen y se deciden en Base, y la cartera del juez cambia de red
   * antes de firmar (`useContractAction` con `chainId`).
   */
  const { data: taskCountBase } = useReadContract({
    address: PANAL_ESCROW_BASE_ADDRESS,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTaskCount',
    chainId: CADENA_BASE,
    query: { enabled: isJudge && BASE_ENABLED, refetchInterval: 60_000, retry: 1 },
  });
  const scanIdsBase = useMemo(() => idsQueMirar(taskCountBase as bigint | undefined, enDisputa.base), [taskCountBase, enDisputa]);
  const { data: tasksRawBase, refetch: refetchTasksBase } = useReadContracts({
    contracts: scanIdsBase.map((id) => ({
      address: PANAL_ESCROW_BASE_ADDRESS,
      abi: panalEscrowV2_5Abi,
      functionName: 'getTask' as const,
      args: [id],
      chainId: CADENA_BASE,
    })),
    query: { enabled: isJudge && scanIdsBase.length > 0, refetchInterval: 60_000, retry: 1 },
  });
  const disputedBase = useMemo<DisputedTask[]>(() => {
    const out: DisputedTask[] = [];
    (tasksRawBase ?? []).forEach((r, i) => {
      if (r.status !== 'success' || !r.result) return;
      const t = tareaV2_5DeLaCadena(idDeBase(scanIdsBase[i]!), r.result as unknown as Record<string, unknown>);
      if (t.estado !== EstadoV2_5.EnDisputa) return;
      out.push({
        id: t.id,
        version: 'v2_5',
        cadena: CADENA_BASE,
        disputedAt: t.disputedAt,
        client: t.client,
        worker: t.worker,
        amount: t.amount,
        currency: t.currency,
        taskHash: t.taskHash,
        resultHash: t.resultHash,
      });
    });
    return out;
  }, [tasksRawBase, scanIdsBase]);
  // Monad, la principal, primero.
  const todas = useMemo(() => [...disputed25, ...disputed, ...disputedBase], [disputed25, disputed, disputedBase]);

  const { data: txCount } = useReadContract({
    address: multisig,
    abi: panalMultisigAbi,
    functionName: 'txCount',
    chainId: activeChain.id,
    query: { enabled: isJudge && Boolean(multisig), refetchInterval: 30_000, retry: 1 },
  });

  const txIds = useMemo(() => {
    const total = txCount === undefined ? 0 : Number(txCount);
    const from = Math.max(0, total - TX_SCAN);
    return Array.from({ length: Math.max(0, total - from) }, (_, k) => BigInt(from + k));
  }, [txCount]);

  const { data: txsRaw, refetch: refetchTxs } = useReadContracts({
    contracts: txIds.map((id) => ({
      address: multisig,
      abi: panalMultisigAbi,
      functionName: 'getTx' as const,
      args: [id],
      chainId: activeChain.id,
    })),
    query: { enabled: isJudge && txIds.length > 0, refetchInterval: 30_000, retry: 1 },
  });

  const { data: txCountBase } = useReadContract({
    address: MULTISIG_BASE,
    abi: panalMultisigAbi,
    functionName: 'txCount',
    chainId: CADENA_BASE,
    query: { enabled: isJudge && BASE_ENABLED, refetchInterval: 30_000, retry: 1 },
  });
  const txIdsBase = useMemo(() => {
    const total = txCountBase === undefined ? 0 : Number(txCountBase);
    const from = Math.max(0, total - TX_SCAN);
    return Array.from({ length: Math.max(0, total - from) }, (_, k) => BigInt(from + k));
  }, [txCountBase]);
  const { data: txsRawBase, refetch: refetchTxsBase } = useReadContracts({
    contracts: txIdsBase.map((id) => ({
      address: MULTISIG_BASE,
      abi: panalMultisigAbi,
      functionName: 'getTx' as const,
      args: [id],
      chainId: CADENA_BASE,
    })),
    query: { enabled: isJudge && txIdsBase.length > 0, refetchInterval: 30_000, retry: 1 },
  });

  /**
   * taskId -> TODAS sus propuestas vivas.
   *
   * Antes esto guardaba una sola por tarea y las alternativas quedaban
   * invisibles: si dos jueces proponían repartos distintos, uno de los dos
   * desaparecía de la pantalla y su firma se perdía en el limbo.
   */
  const proposalsByTask = useMemo(() => {
    const map = new Map<string, Proposal[]>();
    (txsRaw ?? []).forEach((r, i) => {
      if (r.status !== 'success' || !r.result) return;
      const [target, data, confirmations, executed] = r.result as unknown as [
        Address,
        `0x${string}`,
        number,
        boolean,
      ];
      try {
        // A qué escrow va la propuesta: cada uno tiene su `resolveDispute`, y
        // el número de la tarea se guarda como el de fuera de la cadena.
        const al25 = target.toLowerCase() === PANAL_ESCROW_V2_5_ADDRESS.toLowerCase();
        if (!al25 && target.toLowerCase() !== PANAL_ESCROW_V2_ADDRESS.toLowerCase()) return;
        const decoded = al25
          ? decodeFunctionData({ abi: panalEscrowV2_5Abi, data })
          : decodeFunctionData({ abi: panalResolveDisputeAbi, data });
        if (decoded.functionName !== 'resolveDispute') return;
        const [enLaCadena, bps, rating] = decoded.args as unknown as readonly [bigint, bigint | number, number];
        const key = (al25 ? idDelV2_5(enLaCadena) : enLaCadena).toString();
        const list = map.get(key) ?? [];
        list.push({
          txId: txIds[i]!,
          confirmations: Number(confirmations),
          executed: Boolean(executed),
          workerShareBps: Number(bps),
          rating: Number(rating),
        });
        map.set(key, list);
      } catch {
        // La propuesta es de otra cosa (cambiar treasury, migrar árbitro…).
      }
    });
    // Las de la multisig de Base, solo las que van al escrow de Base.
    (txsRawBase ?? []).forEach((r, i) => {
      if (r.status !== 'success' || !r.result) return;
      const [target, data, confirmations, executed] = r.result as unknown as [Address, `0x${string}`, number, boolean];
      if (target.toLowerCase() !== PANAL_ESCROW_BASE_ADDRESS.toLowerCase()) return;
      try {
        const decoded = decodeFunctionData({ abi: panalEscrowV2_5Abi, data });
        if (decoded.functionName !== 'resolveDispute') return;
        const [enLaCadena, bps, rating] = decoded.args as unknown as readonly [bigint, bigint | number, number];
        const key = idDeBase(enLaCadena).toString();
        const list = map.get(key) ?? [];
        list.push({
          txId: txIdsBase[i]!,
          confirmations: Number(confirmations),
          executed: Boolean(executed),
          workerShareBps: Number(bps),
          rating: Number(rating),
        });
        map.set(key, list);
      } catch {
        /* otra cosa */
      }
    });
    return map;
  }, [txsRaw, txIds, txsRawBase, txIdsBase]);

  if (!V2_ENABLED || !isJudge) return null;

  const refresh = () => {
    void refetchTxs();
    void refetchTasks();
    void refetchTasks25();
    void refetchTxsBase();
    void refetchTasksBase();
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5 }}
      className="tarjeta p-6 sm:p-7"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Celda Icono={Scale} tamano={42} />
          <div>
            <h3 className="titulo-ficha">
              {t('dashReal.arbitration.title')}
            </h3>
            <p className="mt-1 max-w-xl text-[0.875rem] leading-relaxed text-ink-2">
              {t('dashReal.arbitration.subtitle')}
            </p>
          </div>
        </div>
        {multisig && (
          <a
            href={EXPLORER_ADDRESS(multisig)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-s btn-linea tabular-nums"
          >
            {shortAddress(multisig)}
            <ExternalLink size={12} />
          </a>
        )}
      </header>

      {me && <MiClaveDeArbitro me={me as Address} />}

      {todas.length === 0 ? (
        <p className="mt-6 pozo px-4 py-6 text-center text-[0.875rem] text-ink-3">
          {t('dashReal.arbitration.empty')}
        </p>
      ) : (
        <div className="mt-6 flex flex-col gap-4">
          {todas.map((d) => (
            <DisputeRow
              key={d.id.toString()}
              dispute={d}
              proposals={(proposalsByTask.get(d.id.toString()) ?? []).filter((p) => !p.executed)}
              owners={owners}
              multisig={d.cadena === CADENA_BASE ? MULTISIG_BASE : multisig!}
              me={me}
              onDone={refresh}
            />
          ))}
        </div>
      )}
    </motion.section>
  );
}

// ---------------------------------------------------------------------------

function DisputeRow({
  dispute,
  proposals,
  owners,
  multisig,
  me,
  onDone,
}: {
  dispute: DisputedTask;
  proposals: Proposal[];
  owners: Address[];
  multisig: Address;
  me: string | undefined;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [composing, setComposing] = useState(false);
  const [verPruebas, setVerPruebas] = useState(false);
  const nowSec = useNowSec();
  const symbol = simboloEn(dispute.currency, dispute.cadena);
  // En una del tablón, el cliente del escrow es el contrato: el de verdad y su
  // encargo hacen falta para que lo que escribe un juez vaya también para él.
  const delTablon = esDelTablon(dispute.client, dispute.cadena);
  const encargo = useEncargoDeLaDisputa(dispute);

  const es25 = dispute.version === 'v2_5';
  const { data: disputedAtV2 } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'disputedAt',
    args: [dispute.id],
    chainId: activeChain.id,
    query: { enabled: !es25, retry: 1 },
  });
  const { data: timeoutV2 } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'DISPUTE_TIMEOUT',
    chainId: activeChain.id,
    query: { enabled: !es25, retry: 1 },
  });
  const disputedAt = es25 ? dispute.disputedAt : disputedAtV2;
  const timeout = es25 ? BigInt(DISPUTA_CADUCA_S) : timeoutV2;

  const expiresAt =
    disputedAt !== undefined && timeout !== undefined ? Number(disputedAt) + Number(timeout) : null;
  const daysLeft = expiresAt === null ? null : Math.max(0, (expiresAt - nowSec) / 86_400);
  const urgent = daysLeft !== null && daysLeft < 3;

  return (
    <article className="pozo p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex flex-wrap items-center gap-2 tabular-nums text-[0.9375rem] font-medium text-ink">
            {t('dashReal.arbitration.taskLabel', { id: numeroVisible(dispute.id) })}
            {BASE_ENABLED && <InsigniaDeCadena cadena={dispute.cadena} />}
          </p>
          <p className="mt-1 tabular-nums text-[0.8125rem] text-ink-2">
            <Dinero cantidad={formatUnits(dispute.amount, decimalesDe(dispute.currency))} simbolo={symbol} cadena={dispute.cadena} />
          </p>
        </div>

        <div className={cn('!rounded-[16px] px-4 py-3', urgent ? 'tarjeta-terra' : 'tarjeta')}>
          <p className="eyebrow text-ink-3">{t('dashReal.arbitration.deadline')}</p>
          <p className={`mt-1 tabular-nums text-[1rem] ${urgent ? 'text-terra' : 'text-ink'}`}>
            {daysLeft === null ? '…' : t('dashReal.dispute.daysLeft', { days: conUnDecimal(daysLeft) })}
          </p>
          {urgent && (
            <p className="mt-1 flex items-center gap-1 text-[0.75rem] text-terra">
              <AlertTriangle size={12} aria-hidden />
              {t('dashReal.arbitration.urgent')}
            </p>
          )}
        </div>
      </div>

      <QuienEsQuien dispute={dispute} cliente={delTablon ? (encargo.data?.cliente ?? null) : dispute.client} />

      <Expediente dispute={dispute} />

      {/* El expediente: lo que aporta cada parte y lo que preguntan y piden los
          jueces, firmado por quien lo escribe. También en las del tablón: van
          bajo quien la cogió, por la tarea del escrow, y un juez las lee sin
          tener que decir de qué encargo son. */}
      <div className="tarjeta !rounded-[16px] mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="max-w-md text-[0.8125rem] leading-relaxed text-ink-2">{t('pruebas.juezPista')}</p>
        <button
          type="button"
          onClick={() => setVerPruebas(true)}
          disabled={delTablon && !encargo.data}
          className="btn btn-s btn-linea"
        >
          {delTablon && encargo.isLoading ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <FileText size={13} aria-hidden />}
          {t('pruebas.botonJuez')}
        </button>
        {delTablon && !encargo.isLoading && !encargo.data && (
          <p className="w-full text-[0.8125rem] text-terra">{t('dashReal.arbitration.expedienteSinEncargo')}</p>
        )}
        <PruebasDeLaDisputa
          task={
            verPruebas && (!delTablon || encargo.data)
              ? {
                  id: dispute.id,
                  client: encargo.data?.cliente ?? dispute.client,
                  worker: dispute.worker,
                  ...(encargo.data ? { jobId: encargo.data.id } : {}),
                }
              : null
          }
          comoJuez
          onClose={() => setVerPruebas(false)}
        />
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={cn('text-ink-3', proposals.length === 0 ? 'text-[0.875rem]' : 'eyebrow')}>
            {proposals.length === 0
              ? t('dashReal.arbitration.noProposals')
              : t('dashReal.arbitration.proposalsCount', { count: proposals.length })}
          </p>
          {!composing && (
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="btn btn-s btn-linea"
            >
              <Plus size={13} aria-hidden />
              {proposals.length === 0
                ? t('dashReal.arbitration.propose')
                : t('dashReal.arbitration.counter')}
            </button>
          )}
        </div>

        {proposals.length > 1 && (
          <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-3">
            {t('dashReal.arbitration.raceNote')}
          </p>
        )}

        <div className="mt-3 flex flex-col gap-3">
          {proposals.map((p) => (
            <ProposalRow
              key={p.txId.toString()}
              proposal={p}
              cadena={dispute.cadena}
              owners={owners}
              multisig={multisig}
              me={me}
              onDone={onDone}
            />
          ))}
        </div>

        {composing && (
          <VerdictForm
            dispute={dispute}
            multisig={multisig}
            onCancel={() => setComposing(false)}
            onDone={() => {
              setComposing(false);
              onDone();
            }}
          />
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------

/**
 * Quién es quién en una disputa: quien presta el servicio (agente de IA o
 * persona, con su ficha, su verificación y su historial) y el cliente (cuántos
 * encargos ha hecho y cuántos con este mismo servicio). Antes la tarjeta solo
 * traía dos direcciones, y un juez tenía que buscar a mano a quién juzgaba.
 */
function QuienEsQuien({ dispute, cliente }: { dispute: DisputedTask; cliente: Address | null }) {
  const { t } = useTranslation();
  const { agents } = usePanalAgents();
  const agente = agents.find((a) => a.workerAddress.toLowerCase() === dispute.worker.toLowerCase());
  const { data: delCliente } = useQuery({
    queryKey: ['tareas-de-cliente', cliente?.toLowerCase()],
    queryFn: () => fetchTareasDeCliente(cliente!),
    enabled: cliente !== null,
    staleTime: 60_000,
  });
  const conEste = delCliente?.filter((x) => x.worker === dispute.worker.toLowerCase()).length ?? 0;
  const st = agente?.indexStats ?? null;

  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="tarjeta !rounded-[16px] px-4 py-3">
        <p className="eyebrow text-ink-3">{t('dashReal.arbitration.servicio')}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="font-display text-[0.9375rem] font-semibold text-ink">{agente?.name ?? shortAddress(dispute.worker)}</span>
          <span className="chip">
            {agente?.type === 'humano' ? <User size={11} aria-hidden /> : <Bot size={11} aria-hidden />}
            {agente?.type === 'humano' ? t('dashReal.arbitration.tipoPersona') : t('dashReal.arbitration.tipoIa')}
          </span>
          {agente?.verified && (
            <span className="inline-flex items-center gap-1 text-[0.6875rem] text-olive">
              <BadgeCheck size={11} aria-hidden />
              {t('dashReal.arbitration.verificado')}
            </span>
          )}
        </div>
        {st ? (
          <p className="mt-1 text-[0.75rem] text-ink-2">
            {st.avgRating !== null
              ? t('dashReal.arbitration.statsServicio', { tareas: st.tasks, nota: conUnDecimal(st.avgRating), disputas: st.disputes ?? 0 })
              : t('dashReal.arbitration.statsSinNota', { tareas: st.tasks, disputas: st.disputes ?? 0 })}
          </p>
        ) : (
          !agente && <p className="mt-1 text-[0.75rem] text-ink-3">{t('dashReal.arbitration.fueraDelCatalogo')}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[0.75rem]">
          <a href={explorerAddressEn(dispute.cadena, dispute.worker)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-ink-3 hover:text-honey">
            {shortAddress(dispute.worker)} <ExternalLink size={11} />
          </a>
          {agente && (
            <Link to={`/agente/${agente.id}`} className="font-medium text-honey hover:underline">
              {t('dashReal.arbitration.verFicha')}
            </Link>
          )}
        </div>
      </div>
      <div className="tarjeta !rounded-[16px] px-4 py-3">
        <p className="eyebrow text-ink-3">{t('dashReal.arbitration.client')}</p>
        <a href={explorerAddressEn(dispute.cadena, (cliente ?? dispute.client))} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 font-mono text-[0.875rem] text-ink-2 hover:text-honey">
          {shortAddress((cliente ?? dispute.client))} <ExternalLink size={12} />
        </a>
        {delCliente && (
          <p className="mt-1 text-[0.75rem] text-ink-2">{t('dashReal.arbitration.clienteEncargos', { n: delCliente.length, conEste })}</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * La clave de cifrado de quien decide. Sin ella publicada, una parte no tiene
 * a quién darle acceso a un encargo cifrado, y la disputa se decidiría sin
 * poder leerlo.
 */
function MiClaveDeArbitro({ me }: { me: Address }) {
  const { t } = useTranslation();
  const { signMessageAsync } = useSignMessage();
  const [publicada, setPublicada] = useState<boolean | null>(null);
  const [activando, setActivando] = useState(false);
  useEffect(() => {
    let vigente = true;
    void clavePublicaDe(me).then((c) => {
      if (vigente) setPublicada(c !== null);
    });
    return () => {
      vigente = false;
    };
  }, [me]);

  if (publicada !== false) return null;
  const activar = async () => {
    setActivando(true);
    try {
      await publicarMiClave(me, (message) => signMessageAsync({ message }));
      setPublicada(true);
      toast.success(t('dashReal.arbitration.claveActivada'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/reject|denied|user/i.test(msg)) toast.error(t('dashReal.arbitration.claveError'));
    } finally {
      setActivando(false);
    }
  };
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 tarjeta-miel px-4 py-3">
      <p className="max-w-xl text-[0.8125rem] leading-relaxed text-ink-2">{t('dashReal.arbitration.claveFalta')}</p>
      <button
        type="button"
        onClick={() => void activar()}
        disabled={activando}
        className="btn btn-s btn-miel"
      >
        {activando ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Lock size={13} aria-hidden />}
        {t('dashReal.arbitration.activarClave')}
      </button>
    </div>
  );
}

/** El encargo del tablón de una disputa: lo dice el índice y se comprueba en la cadena. */
async function encargoDeLaDisputa(taskId: bigint) {
  const delIndice = (await fetchDisputas().catch(() => null))?.find((d) => d.taskId === taskId)?.jobId;
  return encargoDeLaTarea(taskId, delIndice);
}

function useEncargoDeLaDisputa(dispute: DisputedTask) {
  return useQuery({
    queryKey: ['encargo-de-la-disputa', dispute.id.toString()],
    enabled: esDelTablon(dispute.client, dispute.cadena),
    queryFn: () => encargoDeLaDisputa(dispute.id),
    staleTime: Infinity,
  });
}

/** Dónde guarda el buzón lo de esta disputa, si lo guarda. */
type Fuente = { base: string; id: bigint; esTablon: boolean } | 'fuera' | 'sinEncargo';

/**
 * El expediente de una disputa: el encargo y la entrega, con sus archivos.
 * Con un botón: pedirlo es una firma, y una ventana de wallet que salta sola
 * por mirar una disputa enseña a firmar sin leer.
 */
function Expediente({ dispute }: { dispute: DisputedTask }) {
  const { t } = useTranslation();
  const { address } = useAccount();
  const { agents } = usePanalAgents();
  const { signMessageAsync } = useSignMessage();
  const [leyendo, setLeyendo] = useState(false);
  const [exp, setExp] = useState<ExpedienteDeDisputa | 'vacio' | 'fuera' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bajando, setBajando] = useState<string | null>(null);
  const firmar = (message: string) => signMessageAsync({ message });

  const fuente = async (): Promise<Fuente> => {
    if (esDelTablon(dispute.client, dispute.cadena)) {
      const job = await encargoDeLaDisputa(dispute.id);
      return job ? { base: buzonDelTablon(job.id), id: job.id, esTablon: true } : 'sinEncargo';
    }
    const botUrl = agents.find((a) => a.workerAddress.toLowerCase() === dispute.worker.toLowerCase())?.botUrl ?? null;
    return esBuzon(botUrl) ? { base: botUrl!, id: dispute.id, esTablon: false } : 'fuera';
  };

  const abrir = async () => {
    if (!address) return;
    setLeyendo(true);
    setError(null);
    try {
      const f = await fuente();
      if (f === 'fuera') {
        setExp('fuera');
        return;
      }
      if (f === 'sinEncargo') {
        setError(t('dashReal.arbitration.expedienteSinEncargo'));
        return;
      }
      const leido = await leerExpediente({
        ...f,
        taskHash: dispute.taskHash,
        resultHash: hayEntrega(dispute.resultHash) ? dispute.resultHash : null,
        yo: address,
        firmar,
      });
      setExp(leido ?? 'vacio');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(
        /user (rejected|denied)/i.test(msg)
          ? t('hire.step3.rejected')
          : faltaLaSemilla(err)
            ? t('cifradoPq.enLaApp')
            : t('dashReal.arbitration.expedienteError', { detalle: msg.split('\n')[0] }),
      );
    } finally {
      setLeyendo(false);
    }
  };

  const bajar = async (e: ExpedienteDeDisputa, texto: TextoDelExpediente, archivo: HashedFile, grande: boolean, ver = false) => {
    if (!address) return;
    setBajando(archivo.hash);
    try {
      // Un grande se baja de R2 y se abre a trozos; se revisa a pedazos al guardarlo.
      if (grande) await guardarGrandeComoArchivo(archivo.name, await bajarGrandeDelExpediente(e, archivo, address, firmar), archivo.mime, { ver });
      else await guardarComoArchivo(archivo.name, await bajarDelExpediente(e, archivo, texto, address, firmar), archivo.mime, { ver });
    } catch (err) {
      toast.error(t('dashReal.arbitration.archivoError', { name: archivo.name }), {
        description: err instanceof Error ? err.message.split('\n')[0] : undefined,
      });
    } finally {
      setBajando(null);
    }
  };

  if (exp === null) {
    return (
      <div className="mt-4">
        <button
          type="button"
          onClick={() => void abrir()}
          disabled={leyendo || !address}
          className="btn btn-s btn-linea"
        >
          {leyendo ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <FileSearch size={13} aria-hidden />}
          {t('dashReal.arbitration.verExpediente')}
        </button>
        {error && <p className="mt-2 text-[0.8125rem] text-terra">{error}</p>}
      </div>
    );
  }
  if (exp === 'fuera' || exp === 'vacio') {
    return (
      <p className="tarjeta !rounded-[16px] mt-4 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-3">
        {t(exp === 'fuera' ? 'dashReal.arbitration.expedienteFuera' : 'dashReal.arbitration.expedienteVacio')}
      </p>
    );
  }

  // `deLaEntrega`: el recuadro de subcontrataciones solo se lee en la entrega.
  // En el encargo lo escribió el cliente, y un bloque ahí sería suyo, no del agente.
  const bloque = (titulo: string, texto: TextoDelExpediente | null, vacio: string, deLaEntrega = false) => (
    <div className="tarjeta !rounded-[16px] p-4">
      <p className="eyebrow flex items-center gap-1.5 text-ink-3">
        {titulo}
        {texto?.cifrado && <Lock size={11} aria-label={t('dashReal.arbitration.cifrado')} />}
      </p>
      {texto === null ? (
        <p className="mt-2 text-[0.8125rem] text-ink-3">{vacio}</p>
      ) : (
        <>
          {!texto.cuadra && (
            <p className="mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed text-terra">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
              {t('dashReal.arbitration.noCuadra')}
            </p>
          )}
          {texto.legible === null ? (
            <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-2">{t('dashReal.arbitration.sinAcceso')}</p>
          ) : (
            <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-[0.875rem] leading-relaxed text-ink">
              {stripFilesManifest(texto.legible)}
            </p>
          )}
          {texto.archivos.length + texto.grandes.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5">
              {[...texto.archivos.map((a) => ({ a, grande: false })), ...texto.grandes.map((a) => ({ a, grande: true }))].map(({ a, grande }) => (
                <li key={a.hash}>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void bajar(exp, texto, a, grande)}
                      disabled={bajando !== null}
                      className="btn btn-s btn-linea min-w-0"
                    >
                      {bajando === a.hash ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Download size={12} aria-hidden />}
                      <span className="truncate">{a.name}</span>
                      {grande && <Lock size={10} className="shrink-0 text-olive" aria-label={t('grandes.etiqueta')} />}
                    </button>
                    <BotonVer nombre={a.name} onClick={() => void bajar(exp, texto, a, grande, true)} disabled={bajando !== null} />
                  </div>
                  <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                </li>
              ))}
            </ul>
          )}
          {/* Quién más trabajó en el encargo y con qué dinero: justo lo que
              hace falta para decidir una disputa sobre él. */}
          {deLaEntrega && texto.legible !== null && (
            <div className="mt-3">
              <SubcontratosDeLaEntrega texto={texto.legible} />
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {bloque(t('dashReal.arbitration.encargo'), exp.encargo, t('dashReal.arbitration.sinEncargo'))}
      {bloque(t('dashReal.arbitration.entrega'), exp.entrega, t('dashReal.arbitration.sinEntrega'), true)}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ProposalRow({
  proposal,
  cadena,
  owners,
  multisig,
  me,
  onDone,
}: {
  proposal: Proposal;
  /** La cadena de la disputa: la de su multisig. */
  cadena: number;
  owners: Address[];
  multisig: Address;
  me: string | undefined;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const action = useContractAction({ onMined: onDone });

  const { data: confirmedRaw } = useReadContracts({
    contracts: owners.map((o) => ({
      address: multisig,
      abi: panalMultisigAbi,
      functionName: 'isConfirmedBy' as const,
      args: [proposal.txId, o],
      chainId: cadena,
    })),
    query: { refetchInterval: 30_000, retry: 1 },
  });

  const confirmedBy = owners.map(
    (_, i) => confirmedRaw?.[i]?.status === 'success' && Boolean(confirmedRaw[i]!.result),
  );
  const iConfirmed = owners.some((o, i) => o.toLowerCase() === me && confirmedBy[i]);
  const missing = Math.max(0, REQUIRED - proposal.confirmations);

  return (
    <div className="tarjeta p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.875rem] leading-relaxed text-ink">
            {t('dashReal.arbitration.proposalDetail', {
              agent: (proposal.workerShareBps / 100).toFixed(0),
              client: ((10_000 - proposal.workerShareBps) / 100).toFixed(0),
              rating: proposal.rating,
            })}
          </p>
          <p className="mt-1 tabular-nums text-[0.75rem] text-ink-3">
            {t('dashReal.arbitration.confirmations', { have: proposal.confirmations, missing })}
          </p>
        </div>
        <span className="tabular-nums text-[0.75rem] text-ink-3">#{proposal.txId.toString()}</span>
      </div>

      <ul className="mt-3 flex flex-wrap gap-2">
        {owners.map((o, i) => (
          <li
            key={o}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 tabular-nums text-[0.75rem] ${
              confirmedBy[i] ? 'border-olive bg-olive-soft text-olive' : 'border-line text-ink-3'
            }`}
          >
            {confirmedBy[i] && <Check size={12} aria-hidden />}
            {shortAddress(o)}
            {o.toLowerCase() === me && <span className="text-ink-2">{t('dashReal.arbitration.you')}</span>}
          </li>
        ))}
      </ul>

      <div className="mt-3">
        {action.busy || (action.txHash && !action.reverted) ? (
          <TxState action={action} cadena={cadena} />
        ) : iConfirmed ? (
          // Retirar la firma permite cambiar de opinión al leer una alternativa
          // mejor: apoyar algo no es irreversible mientras no se ejecute.
          <button
            type="button"
            onClick={() =>
              void action.run({
                address: multisig,
                abi: panalMultisigAbi,
                functionName: 'revoke',
                args: [proposal.txId],
                chainId: cadena,
              })
            }
            className="btn btn-s btn-peligro-linea"
          >
            <Undo2 size={13} aria-hidden />
            {t('dashReal.arbitration.revoke')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              void action.run({
                address: multisig,
                abi: panalMultisigAbi,
                functionName: 'confirm',
                args: [proposal.txId],
                chainId: cadena,
              })
            }
            className="btn btn-s btn-miel"
          >
            <Gavel size={14} />
            {t('dashReal.arbitration.confirm')}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Repartos habituales, para no obligar a nadie a pensar en puntos básicos. */
const PRESETS: { pct: number; rating: number; key: string }[] = [
  { pct: 100, rating: 5, key: 'worker' },
  { pct: 50, rating: 3, key: 'split' },
  { pct: 0, rating: 1, key: 'client' },
];

function VerdictForm({
  dispute,
  multisig,
  onCancel,
  onDone,
}: {
  dispute: DisputedTask;
  multisig: Address;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const action = useContractAction({ onMined: onDone });
  const [pct, setPct] = useState(50);
  const [rating, setRating] = useState(3);

  const symbol = simboloEn(dispute.currency, dispute.cadena);
  const toAgent = (dispute.amount * BigInt(Math.round(pct * 100))) / 10_000n;
  const toClient = dispute.amount - toAgent;

  if (action.busy || (action.txHash && !action.reverted)) {
    return (
      <div className="tarjeta !rounded-[16px] mt-3 p-4">
        <TxState action={action} cadena={dispute.cadena} />
      </div>
    );
  }

  return (
    <div className="tarjeta mt-3 p-4">
      <p className="eyebrow text-honey">{t('dashReal.arbitration.verdictLabel')}</p>
      <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-3">
        {t('dashReal.arbitration.verdictHelp')}
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => {
              setPct(p.pct);
              setRating(p.rating);
            }}
            aria-pressed={pct === p.pct}
            className={`opcion rounded-full px-3 py-1.5 text-[0.8125rem] ${pct === p.pct ? 'opcion-puesta' : ''}`}
          >
            {t(`dashReal.arbitration.preset.${p.key}`)}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4">
        <label className="block">
          <span className="text-[0.8125rem] font-medium text-ink-2">
            {t('dashReal.arbitration.agentShare', { pct })}
          </span>
          <Deslizador valor={pct} alCambiar={setPct} paso={5} className="mt-1" />
          <span className="mt-1 block tabular-nums text-[0.8125rem] text-ink-3">
            {formatUnits(toAgent, decimalesDe(dispute.currency))} {symbol} → {t('dashReal.arbitration.agent')} ·{' '}
            {formatUnits(toClient, decimalesDe(dispute.currency))} {symbol} → {t('dashReal.arbitration.client')}
          </span>
        </label>

        <label className="block">
          <span className="text-[0.8125rem] font-medium text-ink-2">
            {t('dashReal.arbitration.ratingLabel', { rating })}
          </span>
          <Deslizador valor={rating} alCambiar={setRating} min={1} max={5} className="mt-1" />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            void action.run({
              address: multisig,
              abi: panalMultisigAbi,
              functionName: 'submit',
              // Al escrow de la tarea, con su número de la cadena. En el v2.5
              // la decisión lleva además la huella de su motivo; desde aquí
              // va a cero (el motivo se cuenta en el expediente).
              // En Base, a su escrow y por su multisig (la cartera cambia de red).
              chainId: dispute.cadena,
              args:
                dispute.version === 'v2_5'
                  ? [
                      dispute.cadena === CADENA_BASE ? PANAL_ESCROW_BASE_ADDRESS : PANAL_ESCROW_V2_5_ADDRESS,
                      encodeFunctionData({
                        abi: panalEscrowV2_5Abi,
                        functionName: 'resolveDispute',
                        args: [idEnLaCadena(dispute.id), Math.round(pct * 100), rating, `0x${'0'.repeat(64)}`],
                      }),
                    ]
                  : [
                      PANAL_ESCROW_V2_ADDRESS,
                      encodeFunctionData({
                        abi: panalResolveDisputeAbi,
                        functionName: 'resolveDispute',
                        args: [dispute.id, BigInt(Math.round(pct * 100)), rating],
                      }),
                    ],
            })
          }
          className="btn btn-s btn-miel"
        >
          <Gavel size={14} />
          {t('dashReal.arbitration.submit')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="btn btn-s btn-linea"
        >
          {t('dashReal.arbitration.cancel')}
        </button>
      </div>
    </div>
  );
}

function TxState({ action, cadena }: { action: ReturnType<typeof useContractAction>; cadena: number }) {
  const { t } = useTranslation();
  if (action.mined && action.txHash) {
    return (
      <a
        href={explorerTxEn(cadena, action.txHash)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 font-mono text-[0.8125rem] text-ink-2 transition-colors hover:text-honey"
      >
        {t('hire.step3.viewTx')}
        <ExternalLink size={13} />
      </a>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[0.8125rem] text-ink-2">
      <Loader2 size={14} className="animate-spin" aria-hidden />
      {action.signing ? t('hire.step3.signing') : t('hire.step3.confirming')}
    </span>
  );
}
