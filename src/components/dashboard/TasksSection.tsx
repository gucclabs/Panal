/**
 * Panal — Tareas REALES del dashboard (PanalEscrow).
 * Tabs Activas (Open/Delivered) / Completadas (Completed/Cancelled) /
 * En disputa (Disputed) con counts reales y acciones on-chain por rol:
 * - Worker: claimTask (Open sin worker) y deliverResult (Open asignada,
 *   resultado → keccak256(toBytes(texto))).
 * - Cliente: approveAndRelease (Delivered, rating 1–5), openDispute,
 *   cancelTask (Open) y autoRelease (Delivered y plazo AUTO_RELEASE pasado).
 * Todas pasan por el patrón de escritura obligatorio (useContractAction) y
 * tras minarse la tx se hace refetch de las tareas.
 */

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ListChecks, Loader2, Lock, MessageSquare, Paperclip, Star } from 'lucide-react';
import AvisoDeCuenta from '@/components/AvisoDeCuenta';
import AvisoDeTexto from '@/components/AvisoDeTexto';
import PasosDelEncargo from '@/components/dashboard/PasosDelEncargo';
import { ayudaPara } from '@/lib/soporte';
import PropuestaDePacto from '@/components/dashboard/PropuestaDePacto';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { keccak256, toBytes } from 'viem';
import type { Address } from 'viem';
import { useReadContract, useSignMessage } from 'wagmi';
import AvisoEjecutable from '@/components/AvisoEjecutable';
import ConversacionDelEncargo from '@/components/dashboard/ConversacionDelEncargo';
import HexAvatar from '@/components/HexAvatar';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useWallet } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import { getTaskBrief } from '@/lib/taskBriefs';
import { useMyAgentProfile } from '@/hooks/useMyAgentProfile';
import { cabecerasFirma, esBuzon, extractBotUrl, urlDeBuzon, type Credencial } from '@/lib/botEndpoint';
import { bajarArchivoDelEncargo, entregarEnBuzon, leerLoPedido } from '@/lib/entregaDeEncargo';
import { describirArchivo, tamanoLegible, MAX_ADJUNTOS, type Adjunto } from '@/lib/adjuntos';
import {
  ErrorDeArchivoGrande,
  GrandesSinClave,
  bajarGrande,
  claveDelFallo,
  esArchivoGrande,
  grandeDe,
  urlDeGrande,
  type Grande,
  type ProgresoDeArchivoGrande,
} from '@/lib/archivosGrandes';
import { parseAttachmentsManifest, parseLargeAttachmentsManifest, type Destinatario } from '@panal/sdk';
import { clavePublicaDe, miClave, publicarMiClave } from '@/lib/cifrado';
import { guardarGrandeComoArchivo } from '@/lib/archivosTablon';
import { hayEntrega } from '@/lib/expedientes';
import { esDelTablon } from '@/lib/tablonReglas';
import { TASK_STATUS, useMyTasks } from '@/hooks/useMyTasks';
import { usePendientes } from '@/hooks/usePendientes';
import { CADENA_BASE, panalEscrowV2_5Abi } from '@panal/sdk';
import { diasAmpliables, esDeBase, etiquetaTarea, finDeRevision, idEnLaCadena, llamadaDeEscrow, plazoAmpliado as plazoTrasAmpliar, porQueVencio, quePuede } from '@/lib/escrow';
import type { RealTask } from '@/hooks/useMyTasks';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import ResultDialog from '@/components/dashboard/ResultDialog';
import TxProgress from '@/components/dashboard/TxProgress';
import EmptyState from '@/components/EmptyState';
import CaminoDelEncargo from '@/components/piezas/CaminoDelEncargo';
import Deslizador from '@/components/piezas/Deslizador';
import Talon from '@/components/piezas/Talon';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { claveDelEscrow, estadoDelEscrow } from '@/lib/estados';
import { useContractAction } from '@/hooks/useContractAction';
import { useAccesoEnDisputa } from '@/hooks/useAccesoEnDisputa';
import type { ContractActionRequest } from '@/hooks/useContractAction';
import { shortAddress } from '@/hooks/useWallet';
import {
  cadenaDeTarea,
  escrowV3De,
  simboloEn,
  PANAL_ESCROW_V2_ADDRESS,
  activeChain,
  enUnidades,
} from '@/contracts/config';
import { panalEscrowV2Abi } from '@/contracts/abis';
import type { Perspective } from './data';
import { formatImporte } from './data';
import { guardarComoArchivo } from '@/lib/archivosTablon';
import BotonVer from '@/components/BotonVer';
import { DIBUJO_DE_ACCION } from '@/components/piezas/dibujos';
import { tintaDeMoneda } from '@/components/piezas/tintas';
import { Dinero } from '@/components/piezas/Pinta';
import SinLeerEncargos from '@/components/dashboard/SinLeerEncargos';
import type { EncargoPedido } from '@/lib/rutasDelPanel';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/* ---------- Diálogos de acción ---------- */

type DialogKind =
  | 'deliver'
  | 'approve'
  | 'dispute'
  | 'cancel'
  | 'autoRelease'
  | 'claim'
  | 'result'
  // Solo escrow v2.5:
  | 'accept'
  | 'reject'
  | 'settle'
  | 'extend';

interface ActionDialogState {
  kind: DialogKind;
  task: RealTask;
}

const PESTANA =
  'group shrink-0 gap-2 rounded-full px-4 py-2 text-[0.875rem] font-semibold text-ink-2 shadow-none hover:text-ink data-[state=active]:bg-honey data-[state=active]:puesta data-[state=active]:shadow-none sm:px-5';
/** Cuántos hay en cada pestaña. */
const CUENTA =
  'min-w-[1.375rem] rounded-full bg-[#3f3a58] px-1.5 py-0.5 text-center text-[0.75rem] font-bold leading-none tabular-nums text-[#F6F2EB] group-data-[state=active]:bg-[#141120]';

function EmptyTab({ title, desc, pieza }: { title: string; desc: string; pieza?: NombreDePieza }) {
  return <EmptyState title={title} description={desc} pieza={pieza} />;
}

/**
 * El encargo sin su bloque de adjuntos. Ese bloque es para la máquina —nombre,
 * tamaño y un hash de 66 caracteres que desbordaba el diálogo— y los adjuntos
 * ya salen debajo como botones para bajarlos.
 */
function sinBloqueDeAdjuntos(texto: string): string {
  const i = texto.search(/^\[panal-attach\/\d+\]\s*$/m);
  return i === -1 ? texto : texto.slice(0, i).trimEnd();
}

export default function TasksSection({
  perspective,
  pedido = null,
  onAbierto,
}: {
  perspective: Perspective;
  /** El encargo que se viene a ver (`rutasDelPanel`), ya de este lado. */
  pedido?: EncargoPedido | null;
  /** Ya está a la vista: que la dirección deje de pedirlo. */
  onAbierto?: () => void;
}) {
  // Su logo, si es un agente que lo publica. Ver `useLogoDeAgente`.
  const logoDe = useLogoDeAgente();
  const { t, i18n } = useTranslation();
  const { address } = useWallet();
  const { tasks, loading, error, refetch } = useMyTasks();
  const { agents, loading: cargandoAgentes } = usePanalAgents();
  const [pestana, setPestana] = useState('activas');
  /** El que se ha venido a ver: su tarjeta, con el borde de miel un rato. */
  const [senalado, setSenalado] = useState<bigint | null>(null);
  const action = useContractAction({ onMined: refetch });
  /**
   * Abierta la disputa, que quien decide pueda leerla: si el encargo o la
   * entrega iban cifrados, se le da acceso en el mismo paso. Una vez por
   * disputa, y sin firmas si no hay nada cifrado.
   */
  const accesoEnDisputa = useAccesoEnDisputa();
  const disputaConAcceso = useRef<bigint | null>(null);

  // La revisión del v2 (72 h); la del v2.5 la trae cada tarea.
  const { data: autoReleaseSec } = useReadContract({
    address: PANAL_ESCROW_V2_ADDRESS,
    abi: panalEscrowV2Abi,
    functionName: 'AUTO_RELEASE',
    chainId: activeChain.id,
    query: { staleTime: 300_000, retry: 1 },
  });

  const [dialog, setDialog] = useState<ActionDialogState | null>(null);
  useEffect(() => {
    if (dialog?.kind !== 'dispute' || !action.mined || disputaConAcceso.current === dialog.task.id) return;
    disputaConAcceso.current = dialog.task.id;
    void accesoEnDisputa.dar(dialog.task, { soloSiCifrado: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por disputa minada
  }, [dialog, action.mined]);
  const [deliverText, setDeliverText] = useState('');
  const [rating, setRating] = useState(5);
  /** Pactar (v2.5): la parte de quien trabaja, en %. */
  const [repartoPct, setRepartoPct] = useState(50);
  /** Ampliar el plazo (v2.5): cuántos días más. */
  const [diasMas, setDiasMas] = useState(3);
  /** La propuesta de reparto en pie de la tarea del diálogo (v2.5). */
  // En el escrow de la cadena de la tarea: Base tiene su propio V3.
  const cadenaDelDialogo = dialog ? cadenaDeTarea(dialog.task.id) : activeChain.id;
  const propuesta = useReadContract({
    address: escrowV3De(cadenaDelDialogo),
    abi: panalEscrowV2_5Abi,
    functionName: 'proposals',
    args: [dialog && dialog.task.version === 'v2_5' ? idEnLaCadena(dialog.task.id) : 0n],
    chainId: cadenaDelDialogo,
    query: { enabled: dialog?.kind === 'settle' && dialog.task.version === 'v2_5', refetchInterval: 10_000 },
  });
  const propuestaEnPie = (() => {
    const d = propuesta.data as readonly [string, number] | undefined;
    if (!d || d[0].toLowerCase() === ZERO_ADDRESS) return null;
    return { by: d[0], bps: Number(d[1]) };
  })();

  /**
   * Mi buzón, si es ahí donde recibo.
   *
   * Solo el buzón: un agente con servidor propio ya tiene el encargo —se lo
   * mandan a él— y no expone estas rutas, así que pedírselas sería un 404.
   *
   * Con la ficha de la cadena de CADA encargo: cada red tiene su registro, y
   * con la de Monad quien solo está en Base salía sin buzón. Si esa ficha no se
   * ha podido leer se ofrece el buzón de Panal, que es donde reciben las
   * personas: como mucho dirá que ahí no hay nada.
   */
  const perfilMonad = useMyAgentProfile(activeChain.id);
  const perfilBase = useMyAgentProfile(CADENA_BASE);
  const buzonDe = (cadena: number): string | null => {
    const perfil = cadena === CADENA_BASE ? perfilBase : perfilMonad;
    if (perfil.error && !perfil.agent) return address ? urlDeBuzon(address) : null;
    const url = extractBotUrl(perfil.agent?.metadataURI);
    return esBuzon(url) ? url : null;
  };
  /** El del encargo del diálogo abierto. */
  const miBuzon = buzonDe(cadenaDelDialogo);
  /** Si recibe en el buzón en alguna red: es a quien se le habla de su clave de cifrado. */
  const recibeEnBuzon = buzonDe(activeChain.id) !== null || buzonDe(CADENA_BASE) !== null;
  const { signMessageAsync } = useSignMessage();
  /** El encargo bajado del buzón para ESTA tarea, y en qué punto va. */
  const [encargo, setEncargo] = useState<
    { estado: 'pidiendo' | 'listo' | 'nada' | 'error'; texto?: string; cifrado?: boolean } | null
  >(null);
  /**
   * Si quien recibe en el buzón ha publicado su clave de cifrado. `undefined`
   * mientras se pregunta. Sin ella sus clientes le escriben en claro, y el
   * panel se lo ofrece.
   */
  const [miClavePublicada, setMiClavePublicada] = useState<Destinatario | null | undefined>(undefined);
  const [activandoCifrado, setActivandoCifrado] = useState(false);
  useEffect(() => {
    if (!recibeEnBuzon || !address) return;
    let vigente = true;
    void clavePublicaDe(address as Address).then((c) => {
      if (vigente) setMiClavePublicada(c);
    });
    return () => {
      vigente = false;
    };
  }, [recibeEnBuzon, address]);

  /** Publica la clave: dos firmas, una vez. Desde entonces le escriben cifrado. */
  const activarCifrado = async () => {
    if (!address) return;
    setActivandoCifrado(true);
    try {
      const { yo, cambio } = await publicarMiClave(address as Address, (mensaje) =>
        signMessageAsync({ message: mensaje }),
      );
      setMiClavePublicada(yo);
      toast.success(t('tasks.cifrado.activado'));
      if (cambio) toast.warning(t('tasks.cifrado.cambio'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/reject|denied|user/i.test(msg)) toast.error(t('tasks.cifrado.errorActivar'));
    } finally {
      setActivandoCifrado(false);
    }
  };
  /** Cómo va el envío de la entrega al buzón, que pasa ANTES de la firma. */
  const [envio, setEnvio] = useState<{ estado: 'yendo' | 'error'; detalle?: string } | null>(null);
  /** Lo que se adjunta a la entrega, ya leído y hasheado. */
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  /** Los de más de 25 MB: no se leen hasta subirlos, cifrados, a R2. */
  const [grandes, setGrandes] = useState<Grande[]>([]);
  /** Cómo va la subida de un grande, para la línea de progreso. */
  const [progreso, setProgreso] = useState<{ nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number } | null>(null);
  const inputArchivos = useRef<HTMLInputElement>(null);
  /**
   * La credencial de lectura del encargo: una firma abre el texto y sus
   * archivos.
   *
   * En estado y no en una ref porque de ella depende lo que se pinta: sin
   * firma no hay archivos que ofrecer, y sus botones salen apagados.
   */
  const [credEncargo, setCredEncargo] = useState<Credencial | null>(null);
  const [bajando, setBajando] = useState<string | null>(null);
  /** Cuánto va (0 a 1) el adjunto grande que se está bajando. */
  const [avanceAdjunto, setAvanceAdjunto] = useState<number | null>(null);

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) map.set(a.workerAddress.toLowerCase(), a.name);
    return (addr: string) => map.get(addr.toLowerCase()) ?? shortAddress(addr);
  }, [agents]);

  /** Si lo hace una persona: en su talón sale ella, y no un agente. */
  const hacePersona = (task: RealTask): boolean =>
    agents.find((a) => a.workerAddress.toLowerCase() === task.worker.toLowerCase())?.type === 'humano';

  const meLc = address?.toLowerCase();

  /**
   * Dónde vive la conversación de un encargo: en el buzón de quien lo hace.
   *
   * Solo si recibe ahí —una persona, o un agente de buzón—: uno con servidor
   * propio no lee el buzón, y abrir una conversación que nadie va a contestar
   * es peor que no tenerla. Ni las del tablón, que se llevan en /tablon.
   */
  const [conversacion, setConversacion] = useState<RealTask | null>(null);
  /** El encargo cuyos pasos y transacciones se enseñan, o null. */
  const [pasosDe, setPasosDe] = useState<bigint | null>(null);
  const baseDeConversacion = (task: RealTask): string | null => {
    if (esDelTablon(task.client) || task.worker.toLowerCase() === ZERO_ADDRESS) return null;
    if (task.role === 'worker') return meLc === task.worker.toLowerCase() ? buzonDe(cadenaDeTarea(task.id)) : null;
    const botUrl = agents.find((a) => a.workerAddress.toLowerCase() === task.worker.toLowerCase())?.botUrl ?? null;
    return esBuzon(botUrl) ? botUrl : null;
  };

  /**
   * Lo aprobado que espera en el escrow, por moneda.
   *
   * Solo sirve para una cosa: que junto a una tarea que TE aprobaron no ponga
   * únicamente «Completada». El escrow acredita, no envía; quien ve el encargo
   * aprobado y mira su wallet no encuentra el dinero y cree que no le han
   * pagado. Se mira el saldo pendiente y no la tarea, porque una vez retirado
   * decir «te espera» sería mentira.
   */
  // Cada escrow guarda su saldo: el de la tarea es el de su versión.
  const pendientes = usePendientes();
  const quedaPorRetirar = (task: RealTask): boolean =>
    pendientes.de(task.version, task.currency, cadenaDeTarea(task.id)) > 0n;
  const mine = useMemo(
    () => tasks.filter((tk) => (perspective === 'proveedor' ? tk.role === 'worker' : tk.role === 'client')),
    [tasks, perspective],
  );
  const active = mine.filter((tk) => tk.status === TASK_STATUS.Open || tk.status === TASK_STATUS.Delivered);
  const completed = mine.filter((tk) => tk.status === TASK_STATUS.Completed || tk.status === TASK_STATUS.Cancelled);
  const disputed = mine.filter((tk) => tk.status === TASK_STATUS.Disputed);

  // Se refresca solo: calculado en el render se congelaba, y un plazo que
  // vencia mientras alguien miraba la pantalla seguia diciendo que quedaba rato.
  const nowSec = useAhora();

  /* ---------- Acciones por rol ---------- */

  /**
   * La llamada al escrow de la tarea, sea del v2 o del v2.5: `llamadaDeEscrow`
   * pone el contrato y el número de la cadena.
   */
  const requestFor = (
    kind: DialogKind,
    task: RealTask,
    extra?: { text?: string; rating?: number; aceptarPropuesta?: number },
  ): ContractActionRequest => {
    switch (kind) {
      case 'claim':
        return llamadaDeEscrow(task.id, { tipo: 'coger' });
      case 'deliver':
        return llamadaDeEscrow(task.id, { tipo: 'entregar', resultHash: keccak256(toBytes(extra?.text ?? '')) });
      case 'approve':
        return llamadaDeEscrow(task.id, { tipo: 'aprobar', nota: extra?.rating ?? 5 });
      case 'dispute':
        return llamadaDeEscrow(task.id, { tipo: 'disputar' });
      case 'cancel':
        return llamadaDeEscrow(task.id, { tipo: 'cancelar' });
      case 'autoRelease':
        return llamadaDeEscrow(task.id, { tipo: 'liberar' });
      case 'accept':
        return llamadaDeEscrow(task.id, { tipo: 'aceptar' });
      case 'reject':
        return llamadaDeEscrow(task.id, { tipo: 'rechazar' });
      case 'settle':
        return extra?.aceptarPropuesta !== undefined
          ? llamadaDeEscrow(task.id, { tipo: 'aceptarAcuerdo', repartoBps: extra.aceptarPropuesta })
          : llamadaDeEscrow(task.id, { tipo: 'proponerAcuerdo', repartoBps: Math.round(repartoPct * 100) });
      case 'extend':
        return llamadaDeEscrow(task.id, { tipo: 'ampliarPlazo', plazo: plazoAmpliado(task) });
      case 'result':
        // "Ver resultado" no es una escritura on-chain: se resuelve con firma
        // EIP-191 + fetch al bot del agente (ResultDialog), nunca llega aquí.
        throw new Error('result no es una acción de contrato');
    }
  };

  /**
   * El plazo nuevo: los días elegidos, desde ahora si ya venció, sin pasar del
   * año desde la contratación. `nowSec` puede ir hasta 30 s por detrás, y da
   * igual: se cuenta desde el mayor de los dos, así que el plazo nuevo siempre
   * queda por delante del de ahora y dentro del año.
   */
  const plazoAmpliado = (task: RealTask): bigint => plazoTrasAmpliar(task, diasMas, nowSec);

  const openDialog = (kind: DialogKind, task: RealTask) => {
    action.reset();
    setDeliverText('');
    setRating(5);
    setRepartoPct(50);
    setDiasMas(3);
    setEncargo(null);
    setEnvio(null);
    setAdjuntos([]);
    setGrandes([]);
    setProgreso(null);
    setCredEncargo(null);
    setDialog({ kind, task });
  };

  const closeDialog = () => {
    setDialog(null);
    setEncargo(null);
    setEnvio(null);
    setAdjuntos([]);
    setGrandes([]);
    setProgreso(null);
    setCredEncargo(null);
    action.reset();
  };

  /**
   * Baja del buzón lo que le han pedido a este agente.
   *
   * Con un botón y no al abrir el diálogo: hay que firmar, y una ventana de la
   * wallet que salta sola por mirar una tarea es lo que enseña a la gente a
   * firmar sin leer. Es la misma decisión que en «ver resultado».
   */
  const pedirEncargo = async (task: RealTask) => {
    if (!miBuzon || !address) return;
    setEncargo({ estado: 'pidiendo' });
    try {
      // Su buzón y, si no está, el del tablón; descifrado si va cifrado
      // (lib/entregaDeEncargo.ts, el mismo código que la app).
      const { texto, cifrado, cred } = await leerLoPedido({
        botUrl: miBuzon,
        taskId: task.id,
        yo: address as Address,
        firmar: (mensaje) => signMessageAsync({ message: mensaje }),
      });
      // Se guarda: la misma firma abre el texto y los archivos que traiga, y
      // una ventana de wallet por archivo sería una ventana de más cada vez.
      setCredEncargo(cred);
      setEncargo(texto === null ? { estado: 'nada' } : { estado: 'listo', texto, ...(cifrado ? { cifrado: true } : {}) });
    } catch (err) {
      console.warn(`[panal] no se pudo leer el encargo: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      setEncargo({ estado: 'error' });
    }
  };

  const origenDe = (task: RealTask, archivo: { hash: string }) => ({ base: urlDeBuzon(task.worker), tarea: task.id, hash: archivo.hash });

  /** Baja un archivo que el cliente adjuntó, comprobando sus bytes, para guardarlo o para verlo. */
  const bajarAdjunto = async (task: RealTask, archivo: { name: string; size: number; hash: string; mime?: string }, ver = false) => {
    if (!miBuzon || !address || !credEncargo) return;
    setBajando(archivo.name);
    try {
      // Comprobado contra su hash y, si iba cifrado, abierto con la clave de
      // esta cuenta (lib/entregaDeEncargo.ts, el mismo código que la app).
      const bytes = await bajarArchivoDelEncargo({
        botUrl: miBuzon,
        taskId: task.id,
        archivo,
        cifrado: encargo?.cifrado === true,
        cred: credEncargo,
        yo: address as Address,
        firmar: (mensaje) => signMessageAsync({ message: mensaje }),
      });
      // Se revisa antes de guardarlo: lo que manda un cliente puede ser una trampa.
      await guardarComoArchivo(archivo.name, bytes, archivo.mime, { ver, origen: origenDe(task, archivo) });
    } catch {
      toast.error(t('tasks.buzon.archivoError', { name: archivo.name }));
    } finally {
      setBajando(null);
    }
  };

  /**
   * Baja un adjunto GRANDE del encargo: de R2, abierto a trozos con la clave
   * de esta cuenta y comprobado al final contra el hash que anunció el
   * encargo. Antes de guardarlo lo revisa el navegador, como los pequeños.
   */
  const bajarAdjuntoGrande = async (task: RealTask, archivo: { name: string; size: number; hash: string; mime?: string }, ver = false) => {
    if (!miBuzon || !address || !credEncargo) return;
    setBajando(archivo.name);
    setAvanceAdjunto(0);
    try {
      const url = await urlDeGrande({
        base: miBuzon,
        taskId: task.id,
        hash: archivo.hash,
        para: 'adjunto',
        cabeceras: async () => cabecerasFirma(address, credEncargo.firma, credEncargo.expira),
      });
      const clave = await miClave(address as Address, (mensaje) => signMessageAsync({ message: mensaje }));
      const blob = await bajarGrande({ url, archivo, yo: address as Address, secreta: clave, alProgresar: setAvanceAdjunto });
      await guardarGrandeComoArchivo(archivo.name, blob, archivo.mime, { ver, origen: origenDe(task, archivo) });
    } catch (err) {
      toast.error(
        err instanceof ErrorDeArchivoGrande && err.codigo === 'cambiado'
          ? t('grandes.error.cambiado')
          : t('tasks.buzon.archivoError', { name: archivo.name }),
      );
    } finally {
      setBajando(null);
      setAvanceAdjunto(null);
    }
  };

  /** Añade archivos a la entrega: se leen y se hashean antes de nada. */
  const anadirArchivos = async (lista: FileList | null) => {
    if (!lista || lista.length === 0) return;
    const nuevos: Adjunto[] = [];
    const nuevosGrandes: Grande[] = [];
    for (const file of Array.from(lista)) {
      // Los de más de 25 MB no se leen aquí: se cifran y se suben a trozos al entregar.
      if (esArchivoGrande(file.size)) {
        try {
          nuevosGrandes.push(grandeDe(file));
        } catch (err) {
          toast.error(
            err instanceof ErrorDeArchivoGrande
              ? t('grandes.demasiadoGrande', { name: file.name })
              : t('tasks.buzon.archivoNoVale', { name: file.name }),
          );
        }
        continue;
      }
      try {
        nuevos.push(await describirArchivo(file));
      } catch {
        toast.error(t('tasks.buzon.archivoNoVale', { name: file.name }));
      }
    }
    if (nuevosGrandes.length > 0) {
      setGrandes((previos) => {
        const todos = [...previos];
        for (const g of nuevosGrandes) {
          if (!todos.some((x) => x.name === g.name && x.size === g.size)) todos.push(g);
        }
        if (todos.length > MAX_ADJUNTOS) {
          toast.error(t('hire.attach.tooMany', { max: MAX_ADJUNTOS }));
          return todos.slice(0, MAX_ADJUNTOS);
        }
        return todos;
      });
    }
    setAdjuntos((previos) => {
      const porHash = new Map(previos.map((a) => [a.hash, a]));
      for (const a of nuevos) if (!porHash.has(a.hash)) porHash.set(a.hash, a);
      const todos = [...porHash.values()];
      if (todos.length > MAX_ADJUNTOS) {
        toast.error(t('hire.attach.tooMany', { max: MAX_ADJUNTOS }));
        return todos.slice(0, MAX_ADJUNTOS);
      }
      return todos;
    });
  };

  /**
   * Entregar: primero al buzón, después a la cadena.
   *
   * Ese orden no es preferencia. Al revés, un fallo de red deja al cliente con
   * una entrega anclada que no puede descargar: el texto existiría solo en
   * este navegador. Así, si el envío falla no se firma nada y se puede
   * reintentar; y un texto en el buzón sin anclar no se le sirve a nadie.
   *
   * SIEMPRE, sin mirar dónde recibe: antes, si no constaba que recibiera en el
   * buzón, se firmaba el hash de un texto que se quedaba aquí. Quien tiene
   * servidor propio también lo deja en el buzón de Panal, que es donde la web y
   * la app buscan la entrega si su servidor no la tiene.
   */
  const submitDialog = () => {
    if (!dialog) return;
    if (dialog.kind !== 'deliver') {
      void action.run(requestFor(dialog.kind, dialog.task, { text: deliverText, rating }));
      return;
    }
    if (!address) return;
    const dondeSeDeja = miBuzon ?? urlDeBuzon(address);
    setEnvio({ estado: 'yendo' });
    void (async () => {
      let texto = deliverText;
      try {
        // UNA firma para los archivos y el texto, cifrados para el cliente si
        // publicó su clave, y con el manifiesto dentro de lo que se ancla
        // (lib/entregaDeEncargo.ts, el mismo código que la app).
        texto = await entregarEnBuzon({
          botUrl: dondeSeDeja,
          taskId: dialog.task.id,
          cliente: dialog.task.client as Address,
          yo: address as Address,
          texto: deliverText,
          adjuntos,
          grandes,
          alProgresar: setProgreso,
          firmar: (mensaje) => signMessageAsync({ message: mensaje }),
        });
      } catch (err) {
        setProgreso(null);
        setEnvio({
          estado: 'error',
          detalle:
            err instanceof GrandesSinClave || err instanceof ErrorDeArchivoGrande
              ? t(claveDelFallo(err))
              : err instanceof Error
                ? err.message.split('\n')[0]
                : undefined,
        });
        return;
      }
      setProgreso(null);
      setEnvio(null);
      // Se ancla el texto CON el manifiesto, que es lo que se ha guardado.
      void action.run(requestFor('deliver', dialog.task, { text: texto }));
    })();
  };

  /** Botones de acción disponibles para una tarea (según rol y estado real). */
  const actionsFor = (task: RealTask) => {
    // De miel, solo lo que toca ahora; el resto se queda en línea.
    const out: { kind: DialogKind; label: string; className: string }[] = [];
    // Las del tablón con reglas se llevan en /tablon: su cliente en el escrow
    // es PanalTablon y el encargo vive en el buzón del tablón, no en el tuyo.
    if (esDelTablon(task.client)) return out;
    const workerZero = task.worker.toLowerCase() === ZERO_ADDRESS;
    // Lo que deja cada escrow ahora mismo, con sus reglas (lib/escrow.ts).
    const puede = quePuede(task, nowSec, autoReleaseSec !== undefined ? Number(autoReleaseSec) : undefined);
    const pactar = { kind: 'settle' as const, label: t('tasks.settle'), className: 'btn-linea' };
    if (task.role === 'worker') {
      if (task.status === TASK_STATUS.Open && workerZero) {
        out.push({ kind: 'claim', label: t('tasks.claim'), className: 'btn-miel' });
      }
      const mia = !!meLc && task.worker.toLowerCase() === meLc;
      if (mia && puede.aceptar) {
        out.push({ kind: 'accept', label: t('tasks.accept'), className: 'btn-miel' });
      }
      if (mia && puede.entregar) {
        out.push({ kind: 'deliver', label: t('tasks.deliver'), className: puede.aceptar ? 'btn-linea' : 'btn-miel' });
      }
      if (mia && puede.rechazar) {
        out.push({ kind: 'reject', label: t('tasks.reject'), className: 'btn-peligro-linea' });
      }
      if (mia && puede.disputarComoTrabajador) {
        out.push({ kind: 'dispute', label: t('tasks.openDispute'), className: 'btn-peligro-linea' });
      }
      if (mia && puede.pactar) out.push(pactar);
    } else {
      // «Ver resultado» EN CUANTO HAY ENTREGA, y ya para siempre.
      //
      // Antes solo salía mientras la tarea estuviera en Delivered, así que
      // aprobar —o sea, pagar— era justo lo que te dejaba sin forma de volver a
      // lo que acababas de comprar. El contenido no se iba a ninguna parte: el
      // bot del agente no mira el estado, solo la firma del cliente. Era la web
      // la que dejaba de ofrecerlo.
      if (hayEntrega(task.resultHash)) {
        // En verde, el de lo ya entregado: el amarillo queda para «Aprobar».
        out.push({ kind: 'result', label: t('tasks.viewResult'), className: 'btn-lechuga' });
      }
      if (puede.aprobar) {
        out.push({ kind: 'approve', label: t('tasks.approve'), className: 'btn-miel' });
      }
      if (puede.disputarComoCliente) {
        out.push({ kind: 'dispute', label: t('tasks.openDispute'), className: 'btn-peligro-linea' });
      }
      // La revisión del v2 son 72 h sin aviso; la del v2.5, la que eligió el cliente.
      if (puede.liberar) {
        out.push({ kind: 'autoRelease', label: t('tasks.autoReleaseBtn'), className: 'btn-miel' });
      }
      // Cancelar: en el v2, sin worker o pasado el plazo; en el v2.5, además,
      // si quien trabaja no aceptó a tiempo (ver `quePuede`).
      if (puede.cancelar) {
        out.push({ kind: 'cancel', label: t('tasks.cancelTask'), className: 'btn-peligro-linea' });
      }
      if (puede.ampliarPlazo) {
        out.push({ kind: 'extend', label: t('tasks.extend'), className: 'btn-linea' });
      }
      if (puede.pactar) out.push(pactar);
    }
    return out;
  };

  const fmtDate = (ts: bigint) =>
    ts === 0n
      ? '—'
      : new Date(Number(ts) * 1000).toLocaleString(i18n.language, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        });

  /**
   * Una tarjeta por encargo: con quién y qué, por dónde va, cuánto y qué toca
   * hacer. Era una tabla de seis columnas: en el móvil había que arrastrarla de
   * lado para llegar a los botones, y el estado era una palabra entre otras.
   */
  const renderTasks = (rows: RealTask[], withActions: boolean) => (
    <ul className="flex flex-col gap-3">
      {rows.map((task, i) => {
        const counterparty = task.role === 'worker' ? task.client : task.worker;
        const counterpartyZero = counterparty.toLowerCase() === ZERO_ADDRESS;
        const acts = withActions ? actionsFor(task) : [];
        const delTablon = esDelTablon(task.client);
        const aceptada = task.version !== 'v2_5' || task.aceptada;
        const vencio = porQueVencio(task, nowSec);
        const brief = getTaskBrief(task.taskHash);
        const conversacionPosible = withActions && baseDeConversacion(task) !== null;
        return (
          <motion.li
            key={task.id.toString()}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: Math.min(i * 0.04, 0.4) }}
            id={`encargo-${task.id}`}
            className={cn('tarjeta flex flex-col overflow-hidden ring-inset ring-honey transition-shadow duration-500 sm:flex-row', senalado === task.id && 'ring-2')}
          >
            <Talon estado={estadoDelEscrow(task.status, aceptada)} pieza={hacePersona(task) && aceptada && task.status === TASK_STATUS.Open ? 'persona' : undefined}>
              {t(claveDelEscrow(task.status, aceptada))}
            </Talon>
            <div className="min-w-0 flex-1 p-4 sm:p-5">
              <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 items-start gap-3">
                  <HexAvatar seed={counterparty} size={52} logo={logoDe(counterparty)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="nombre min-w-0 truncate">
                        {counterpartyZero ? t('tasks.unassigned') : delTablon ? t('tasks.delTablon') : nameOf(counterparty)}
                      </p>
                      <p className="shrink-0 text-[1.1875rem] font-bold leading-none tracking-[-0.015em] text-honey">
                        {formatImporte(enUnidades(task.amountWei, task.currency))}{' '}
                        <span className={cn('text-[0.62em] tracking-normal', tintaDeMoneda(simboloEn(task.currency, cadenaDeTarea(task.id)), cadenaDeTarea(task.id)))}>
                          {simboloEn(task.currency, cadenaDeTarea(task.id))}
                        </span>
                      </p>
                    </div>
                    {brief ? (
                      <p className="mt-1 line-clamp-2 break-words text-[0.875rem] leading-snug text-ink-2" title={brief}>
                        {brief}
                      </p>
                    ) : (
                      <p className="mt-1 text-[0.8125rem] italic text-ink-3">{t('tasks.briefMissing')}</p>
                    )}
                  </div>
                </div>
                <CaminoDelEncargo id={task.id} estado={task.status} aceptada={aceptada} entregado={hayEntrega(task.resultHash)} compacto />
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-ink-3">
                  {/* El número abre sus pasos y la transacción de cada uno. Los de
                      Base todavía no: los pasos salen del indexador, que aún no lee Base. */}
                  {esDeBase(task.id) ? (
                    <>
                      <span className="tabular-nums">{etiquetaTarea(task.id)}</span>
                      {/* En los demás está al final de sus pasos. */}
                      <Link to={ayudaPara(task.id)} className="enlace">
                        {t('ayuda.algoVaMal')}
                      </Link>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPasosDe(task.id)}
                      title={t('pasos.ver')}
                      aria-label={`${etiquetaTarea(task.id)} · ${t('pasos.ver')}`}
                      className="enlace inline-flex min-h-[32px] items-center gap-1.5"
                    >
                      {etiquetaTarea(task.id)}
                      <ListChecks size={14} aria-hidden />
                    </button>
                  )}
                  {/* El v2.5: si quien trabaja aceptó, y hasta cuándo dura la revisión. */}
                  {vencio ? (
                    <span className="font-medium text-terra">
                      {t(acts.some((a) => a.kind === 'cancel') ? `tasks.v25.vencio.${vencio}` : 'tasks.v25.vencio.nota')}
                    </span>
                  ) : (
                    task.version === 'v2_5' &&
                    task.status === TASK_STATUS.Open && (
                      <span>{task.aceptada ? t('tasks.v25.aceptada') : t('tasks.v25.porAceptar')}</span>
                    )
                  )}
                  {task.version === 'v2_5' && task.status === TASK_STATUS.Delivered && finDeRevision(task) !== null ? (
                    <span>{t('tasks.v25.revisionHasta', { fecha: fmtDate(finDeRevision(task)!) })}</span>
                  ) : (
                    task.deadline !== 0n && (
                      <span>
                        {t('tasks.colDeadline')}: {fmtDate(task.deadline)}
                      </span>
                    )
                  )}
                  {task.role === 'worker' &&
                    task.status === TASK_STATUS.Completed &&
                    meLc === task.worker.toLowerCase() &&
                    quedaPorRetirar(task) && (
                      <a href="#pagos" className="enlace">
                        {t('tasks.aprobadaEnEscrow')}
                      </a>
                    )}
                </div>
                {withActions && (delTablon || conversacionPosible || acts.length > 0) && (
                  // Lo que toca va primero: arriba en el móvil y, en pantalla
                  // ancha, a la derecha, donde acaba la lectura.
                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:flex-row-reverse">
                    {acts.map((a) => (
                      <button key={a.kind} type="button" onClick={() => openDialog(a.kind, task)} className={cn('btn btn-s', a.className)}>
                        {a.label}
                      </button>
                    ))}
                    {delTablon && (
                      <Link to="/tablon#trabajo" className="btn btn-s btn-miel">
                        {t('tasks.enElTablon')}
                      </Link>
                    )}
                    {conversacionPosible && (
                      <button type="button" onClick={() => setConversacion(task)} className="btn btn-s btn-linea">
                        <MessageSquare size={14} aria-hidden />
                        {t('conversacion.boton')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.li>
        );
      })}
    </ul>
  );

  /**
   * El encargo que se viene a ver: su pestaña, su tarjeta a la vista y, si se
   * pide, lo mismo que abriría su botón —la entrega, la conversación, aceptarlo
   * o entregarlo—. Sin el botón, tampoco se abre.
   */
  const sabeDondeRecibe = !cargandoAgentes && !perfilMonad.loading && !perfilBase.loading;
  const abrirElPedido = (tarea: RealTask, ver: EncargoPedido['ver']): void => {
    setPestana(
      tarea.status === TASK_STATUS.Disputed ? 'disputa' : tarea.status === TASK_STATUS.Completed || tarea.status === TASK_STATUS.Cancelled ? 'completadas' : 'activas',
    );
    setSenalado(tarea.id);
    const deja = (kind: DialogKind) => actionsFor(tarea).some((a) => a.kind === kind);
    if (ver === 'entrega' && deja('result')) openDialog('result', tarea);
    else if (ver === 'aceptar' && deja('accept')) openDialog('accept', tarea);
    else if (ver === 'entregar' && deja('deliver')) openDialog('deliver', tarea);
    else if (ver === 'conversacion' && baseDeConversacion(tarea)) setConversacion(tarea);
    // En disputa, su ficha de arriba: allí se aportan las pruebas.
    requestAnimationFrame(() => (document.getElementById(`disputa-${tarea.id}`) ?? document.getElementById(`encargo-${tarea.id}`))?.scrollIntoView({ block: 'center' }));
    onAbierto?.();
  };
  useEffect(() => {
    if (!pedido || loading) return;
    const tarea = mine.find((tk) => tk.id === pedido.id);
    // Dónde se habla de él depende de la ficha de quien lo hace, que llega aparte.
    if (!tarea || (pedido.ver === 'conversacion' && !sabeDondeRecibe)) return;
    const cuadro = requestAnimationFrame(() => abrirElPedido(tarea, pedido.ver));
    return () => cancelAnimationFrame(cuadro);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por encargo pedido
  }, [pedido, loading, sabeDondeRecibe]);
  useEffect(() => {
    if (senalado === null) return;
    const id = window.setTimeout(() => setSenalado(null), 4000);
    return () => window.clearTimeout(id);
  }, [senalado]);

  /* ---------- Estados de carga / error ---------- */
  if (error) {
    return (
      <SinLeerEncargos onReintentar={refetch} />
    );
  }

  const dialogTitle = dialog
    ? t(`tasks.dialog.${dialog.kind}.title`, { id: etiquetaTarea(dialog.task.id) })
    : '';
  // Liberar en el v2.5 no pone nota (en el v2, cinco estrellas): otro texto.
  const dialogDesc = dialog
    ? t(
        dialog.kind === 'autoRelease' && dialog.task.version === 'v2_5'
          ? 'tasks.dialog.autoRelease.desc25'
          : `tasks.dialog.${dialog.kind}.desc`,
      )
    : '';
  const dialogConfirm = dialog ? t(`tasks.dialog.${dialog.kind}.confirm`) : '';

  return (
    <div>
      {/* Quien recibe en el buzón y aún no publicó su clave: sus clientes le
          escriben en claro y Panal podría leerlo. Se le ofrece una vez aquí. */}
      {recibeEnBuzon && miClavePublicada === null && (
        <div className="mb-5 tarjeta-miel flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
          <Lock size={18} className="shrink-0 text-honey" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[0.875rem] font-semibold text-ink">{t('tasks.cifrado.titulo')}</p>
            <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-2">{t('tasks.cifrado.texto')}</p>
          </div>
          <button
            type="button"
            onClick={() => void activarCifrado()}
            disabled={activandoCifrado}
            className="btn btn-s btn-miel shrink-0"
          >
            {activandoCifrado && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {t('tasks.cifrado.boton')}
          </button>
        </div>
      )}
      {/* Cifrado activado, pero solo el clásico: esta cuenta no tiene clave
          poscuántica (una wallet del navegador no puede guardar su semilla).
          Se dice, y se manda a la app: así se decidió el 4-dic-2026. */}
      {recibeEnBuzon && miClavePublicada && !miClavePublicada.poscuantica && (
        <p className="con-icono mb-5 gap-1.5 text-[0.8125rem] leading-relaxed text-ink-2">
          <Lock size={14} className="text-ink-3" aria-hidden />
          {t('cifradoPq.soloClasico')}
        </p>
      )}
      {/* Con la poscuántica activada en la app, lo que le cifren con ella solo
          se abre donde está su semilla: este navegador no la tiene. */}
      {recibeEnBuzon && miClavePublicada?.poscuantica && (
        <p className="con-icono mb-5 gap-1.5 text-[0.8125rem] leading-relaxed text-olive">
          <Lock size={14} aria-hidden />
          {t('cifradoPq.activaEnLaApp')}
        </p>
      )}
      <Tabs value={pestana} onValueChange={setPestana}>
        <TabsList className="segmentos h-auto max-w-full justify-start rounded-full bg-sand p-[5px]">
          <TabsTrigger
            value="activas"
            className={PESTANA}
          >
            {t('tasks.tabActive')}
            <span className={CUENTA}>{active.length}</span>
          </TabsTrigger>
          <TabsTrigger
            value="completadas"
            className={PESTANA}
          >
            {t('tasks.tabCompleted')}
            <span className={CUENTA}>{completed.length}</span>
          </TabsTrigger>
          <TabsTrigger
            value="disputa"
            className={PESTANA}
          >
            {t('tasks.tabDisputed')}
            {disputed.length > 0 && (
              <span className={cn(CUENTA, 'bg-terra text-[#141120] group-data-[state=active]:bg-terra')}>{disputed.length}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="activas" className="mt-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 tarjeta py-14 text-ink-3">
              <Loader2 size={18} className="animate-spin" /> {t('tasks.loading')}
            </div>
          ) : active.length > 0 ? (
            renderTasks(active, true)
          ) : (
            <EmptyTab title={t('tasks.noActive')} desc={t('tasks.noActiveDesc')} pieza="garantia" />
          )}
        </TabsContent>

        <TabsContent value="completadas" className="mt-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 tarjeta py-14 text-ink-3">
              <Loader2 size={18} className="animate-spin" /> {t('tasks.loading')}
            </div>
          ) : completed.length > 0 ? (
            renderTasks(completed, true)
          ) : (
            <EmptyTab title={t('tasks.noCompleted')} desc={t('tasks.noCompletedDesc')} pieza="pago" />
          )}
        </TabsContent>

        <TabsContent value="disputa" className="mt-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 tarjeta py-14 text-ink-3">
              <Loader2 size={18} className="animate-spin" /> {t('tasks.loading')}
            </div>
          ) : disputed.length > 0 ? (
            renderTasks(disputed, true)
          ) : (
            <EmptyTab title={t('tasks.noDisputes')} desc={t('tasks.noDisputesDesc')} pieza="escudo" />
          )}
        </TabsContent>
      </Tabs>

      {/* Diálogo de acción (deliver / approve / confirmaciones) */}
      <ConversacionDelEncargo
        task={conversacion}
        base={conversacion ? baseDeConversacion(conversacion) : null}
        onClose={() => setConversacion(null)}
      />

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && !action.busy && closeDialog()}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1.5rem)] flex-col sm:max-w-lg">
          {dialog && (
            <>
              <DialogHeader>
                <DialogTitle pieza={DIBUJO_DE_ACCION[dialog.kind]}>{dialogTitle}</DialogTitle>
                <DialogDescription className="text-ink-2">{dialogDesc}</DialogDescription>
              </DialogHeader>

              <DialogBody>
                {dialog.kind === 'result' ? (
                  // `key`: el visor lee su copia guardada en el inicializador
                  // del estado, así que tiene que remontarse al cambiar de tarea.
                  <ResultDialog key={dialog.task.id.toString()} task={dialog.task} />
                ) : action.busy || action.txHash ? (
                  <TxProgress action={action} onClose={closeDialog} />
                ) : (
                  <div className="flex flex-col gap-4">
                    {dialog.task.role === 'worker' && <AvisoDeCuenta cuenta={dialog.task.client} />}
                    {(() => {
                      // La copia de este navegador si la hay —quien encargó fue
                      // quien la guardó—, y si no, la que se puede bajar del
                      // buzón firmando. Un trabajador nunca tiene la primera:
                      // el encargo se guardó en el navegador de su cliente.
                      const brief = getTaskBrief(dialog.task.taskHash) ?? encargo?.texto ?? null;
                      const puedeBajarlo =
                        !brief && !!miBuzon && dialog.task.role === 'worker' && encargo?.estado !== 'nada';
                      return (
                        <div className="tarjeta-miel p-4">
                          <p className="mb-1.5 flex items-center gap-2 text-[0.8125rem] font-semibold text-honey">
                            {t('tasks.briefLabel')}
                            {encargo?.cifrado && (
                              <span className="inline-flex items-center gap-1 text-olive">
                                <Lock size={11} aria-hidden />
                                {t('tasks.cifrado.etiqueta')}
                              </span>
                            )}
                          </p>
                          {brief ? (
                            <>
                              <p className="whitespace-pre-wrap break-words text-[0.875rem] leading-relaxed text-ink">
                                {sinBloqueDeAdjuntos(brief)}
                              </p>
                              {/* Quien trabaja recibe el texto de un desconocido que ya ha pagado: también se revisa. */}
                              {dialog.task.role === 'worker' && <AvisoDeTexto texto={sinBloqueDeAdjuntos(brief)} />}
                            </>
                          ) : (
                            <>
                              <p className="text-[0.8125rem] italic text-ink-3">
                                {encargo?.estado === 'nada'
                                  ? t('tasks.buzon.encargoNoLlego')
                                  : t('tasks.briefMissingLong')}
                              </p>
                              {puedeBajarlo && (
                                <button
                                  type="button"
                                  onClick={() => void pedirEncargo(dialog.task)}
                                  disabled={encargo?.estado === 'pidiendo'}
                                  className="btn btn-s btn-linea mt-2.5"
                                >
                                  {encargo?.estado === 'pidiendo' && (
                                    <Loader2 size={13} className="animate-spin" aria-hidden />
                                  )}
                                  {t(
                                    encargo?.estado === 'pidiendo'
                                      ? 'tasks.buzon.bajando'
                                      : 'tasks.buzon.verEncargo',
                                  )}
                                </button>
                              )}
                              {encargo?.estado === 'error' && (
                                <p className="mt-2 text-[0.75rem] text-terra">{t('tasks.buzon.encargoError')}</p>
                              )}
                            </>
                          )}
                          {/*
                            Lo que el cliente adjuntó. Sus hashes viajan DENTRO
                            del encargo, y el encargo cuadra con el `taskHash`
                            que se firmó al pagar: por eso al bajarlos se
                            comprueban los bytes, y por eso un archivo que no
                            cuadre no se guarda «avisando».
                          */}
                          {brief &&
                            miBuzon &&
                            dialog.task.role === 'worker' &&
                            parseAttachmentsManifest(brief).map((a) => (
                              <Fragment key={a.hash}>
                                <div className="mt-2 flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void bajarAdjunto(dialog.task, a)}
                                    disabled={bajando === a.name || !credEncargo}
                                    className="flex min-w-0 flex-1 items-center gap-2 pozo px-3 py-2 text-start text-[0.8125rem] text-ink-2 transition-colors hover:border-honey hover:text-honey disabled:opacity-50"
                                  >
                                    {bajando === a.name ? (
                                      <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden />
                                    ) : (
                                      <Paperclip size={13} className="shrink-0" aria-hidden />
                                    )}
                                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                                    <span className="shrink-0 text-[0.75rem] tabular-nums text-ink-3">
                                      {tamanoLegible(a.size)}
                                    </span>
                                  </button>
                                  <BotonVer nombre={a.name} onClick={() => void bajarAdjunto(dialog.task, a, true)} disabled={bajando === a.name || !credEncargo} />
                                </div>
                                <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                              </Fragment>
                            ))}
                          {/* Los grandes: de R2, cifrados para las dos partes. */}
                          {brief &&
                            miBuzon &&
                            dialog.task.role === 'worker' &&
                            parseLargeAttachmentsManifest(brief).map((a) => (
                              <Fragment key={a.hash}>
                                <div className="mt-2 flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void bajarAdjuntoGrande(dialog.task, a)}
                                    disabled={bajando !== null || !credEncargo}
                                    className="flex min-w-0 flex-1 items-center gap-2 pozo px-3 py-2 text-start text-[0.8125rem] text-ink-2 transition-colors hover:border-honey hover:text-honey disabled:opacity-50"
                                  >
                                    {bajando === a.name ? (
                                      <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden />
                                    ) : (
                                      <Lock size={13} className="shrink-0 text-olive" aria-label={t('grandes.etiqueta')} />
                                    )}
                                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                                    <span className="shrink-0 text-[0.75rem] tabular-nums text-ink-3">
                                      {bajando === a.name && avanceAdjunto !== null
                                        ? `${Math.floor(avanceAdjunto * 100)} %`
                                        : tamanoLegible(a.size)}
                                    </span>
                                  </button>
                                  <BotonVer nombre={a.name} onClick={() => void bajarAdjuntoGrande(dialog.task, a, true)} disabled={bajando !== null || !credEncargo} />
                                </div>
                                <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                              </Fragment>
                            ))}
                        </div>
                      );
                    })()}
                    <div className="pozo flex items-baseline justify-between gap-4 px-4 py-3 text-[0.875rem] text-ink-2">
                      {t('tasks.escrowAmount')}
                      <span className="shrink-0 text-[1.0625rem] font-bold tabular-nums">
                        <Dinero cantidad={formatImporte(enUnidades(dialog.task.amountWei, dialog.task.currency))} simbolo={simboloEn(dialog.task.currency, cadenaDeTarea(dialog.task.id))} cadena={cadenaDeTarea(dialog.task.id)} />
                      </span>
                    </div>

                    {(dialog.kind === 'deliver' || dialog.kind === 'dispute') && <PropuestaDePacto tareaId={dialog.task.id} yo={address} />}

                    {dialog.kind === 'deliver' && (
                      <div className="flex flex-col gap-2">
                        <textarea
                          value={deliverText}
                          onChange={(e) => setDeliverText(e.target.value)}
                          rows={4}
                          placeholder={t('tasks.dialog.deliver.placeholder')}
                          className="campo min-h-[112px] w-full resize-y px-4 py-3 text-[0.9375rem] leading-relaxed text-ink"
                        />
                        {address && (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                ref={inputArchivos}
                                type="file"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                  void anadirArchivos(e.target.files);
                                  e.target.value = '';
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => inputArchivos.current?.click()}
                                disabled={envio?.estado === 'yendo'}
                                className="btn btn-s btn-linea"
                              >
                                <Paperclip size={13} aria-hidden />
                                {t('tasks.buzon.adjuntar')}
                              </button>
                              {adjuntos.map((a) => (
                                <span
                                  key={a.hash}
                                  className="chip gap-1.5 py-1.5 text-[0.8125rem]"
                                >
                                  <span className="max-w-[12rem] truncate">{a.name}</span>
                                  <span className="text-[0.75rem] tabular-nums text-ink-3">
                                    {tamanoLegible(a.size)}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={t('tasks.buzon.quitar', { name: a.name })}
                                    onClick={() =>
                                      setAdjuntos((previos) => previos.filter((x) => x.hash !== a.hash))
                                    }
                                    className="text-ink-3 transition-colors hover:text-terra"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                              {grandes.map((g) => (
                                <span
                                  key={`${g.name}-${g.size}`}
                                  className="chip gap-1.5 py-1.5 text-[0.8125rem]"
                                >
                                  <Lock size={11} className="shrink-0 text-olive" aria-hidden />
                                  <span className="max-w-[12rem] truncate">{g.name}</span>
                                  <span className="text-[0.75rem] tabular-nums text-ink-3">{tamanoLegible(g.size)}</span>
                                  <button
                                    type="button"
                                    aria-label={t('tasks.buzon.quitar', { name: g.name })}
                                    disabled={envio?.estado === 'yendo'}
                                    onClick={() => setGrandes((previos) => previos.filter((x) => x !== g))}
                                    className="text-ink-3 transition-colors hover:text-terra"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                            <p className="text-[0.75rem] leading-relaxed text-ink-3">
                              {t('tasks.buzon.entregaNota')}
                            </p>
                            {grandes.length > 0 && (
                              <p className="text-[0.75rem] leading-relaxed text-olive">{t('grandes.nota')}</p>
                            )}
                          </>
                        )}
                        {envio?.estado === 'yendo' && (
                          <p className="inline-flex items-center gap-2 text-[0.75rem] text-ink-2">
                            <Loader2 size={13} className="animate-spin" aria-hidden />
                            {progreso
                              ? progreso.fase === 'comprobando'
                                ? t('grandes.comprobando', { name: progreso.nombre })
                                : t('grandes.subiendo', { name: progreso.nombre, pct: Math.floor(progreso.parte * 100) })
                              : t('tasks.buzon.entregaYendo')}
                          </p>
                        )}
                        {envio?.estado === 'error' && (
                          <p className="text-[0.75rem] leading-relaxed text-terra">
                            {t('tasks.buzon.entregaError')}
                            {envio.detalle ? ` (${envio.detalle})` : ''}
                          </p>
                        )}
                      </div>
                    )}

                    {dialog.kind === 'approve' && (
                      <div className="flex flex-col gap-2">
                        <span className="text-[0.8125rem] font-medium text-ink-2">{t('tasks.dialog.approve.ratingLabel')}</span>
                        <div className="flex gap-1" role="radiogroup" aria-label={t('tasks.dialog.approve.ratingLabel')}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              role="radio"
                              aria-checked={rating === n}
                              aria-label={String(n)}
                              onClick={() => setRating(n)}
                              className="rounded-full p-1 transition-transform hover:scale-110"
                            >
                              <Star
                                size={26}
                                className={n <= rating ? 'fill-honey text-honey' : 'fill-line text-line'}
                                strokeWidth={0}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {dialog.kind === 'settle' && (
                      <div className="flex flex-col gap-3">
                        {propuestaEnPie && meLc && propuestaEnPie.by.toLowerCase() !== meLc && (
                          <div className="flex flex-col gap-2 tarjeta-miel p-3.5">
                            <p className="text-[0.8125rem] text-ink">
                              {t('tasks.dialog.settle.deLaOtra', { pct: propuestaEnPie.bps / 100 })}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void action.run(requestFor('settle', dialog.task, { aceptarPropuesta: propuestaEnPie.bps }))
                              }
                              className="btn btn-s btn-miel self-start"
                            >
                              {t('tasks.dialog.settle.aceptar', { pct: propuestaEnPie.bps / 100 })}
                            </button>
                          </div>
                        )}
                        {propuestaEnPie && meLc && propuestaEnPie.by.toLowerCase() === meLc && (
                          <p className="text-[0.8125rem] text-ink-2">
                            {t('tasks.dialog.settle.mia', { pct: propuestaEnPie.bps / 100 })}
                          </p>
                        )}
                        <label className="flex flex-col gap-2 text-[0.8125rem] font-medium text-ink-2">
                          {t('tasks.dialog.settle.label', { pct: repartoPct })}
                          <Deslizador valor={repartoPct} alCambiar={setRepartoPct} paso={5} />
                        </label>
                      </div>
                    )}

                    {dialog.kind === 'extend' && (
                      <label className="flex flex-col gap-2 text-[0.8125rem] font-medium text-ink-2">
                        {t('tasks.dialog.extend.label')}
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, diasAmpliables(dialog.task, nowSec))}
                          value={diasMas}
                          onChange={(e) => setDiasMas(Number(e.target.value))}
                          className="campo w-28 px-3 py-2 text-[0.9375rem] tabular-nums text-ink"
                        />
                        <span className="font-normal text-ink-3">
                          {t('tasks.dialog.extend.nuevo', {
                            fecha: fmtDate(plazoAmpliado(dialog.task)),
                          })}
                        </span>
                      </label>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={closeDialog}
                        className="btn btn-linea flex-1"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={submitDialog}
                        disabled={
                          (dialog.kind === 'deliver' && deliverText.trim().length === 0) ||
                          envio?.estado === 'yendo'
                        }
                        className={cn(
                          'btn flex-1',
                          dialog.kind === 'dispute' || dialog.kind === 'cancel' || dialog.kind === 'reject'
                            ? 'btn-peligro'
                            : 'btn-miel',
                        )}
                      >
                        {dialogConfirm}
                      </button>
                    </div>
                  </div>
                )}
              </DialogBody>
            </>
          )}
        </DialogContent>
      </Dialog>

      <PasosDelEncargo taskId={pasosDe} open={pasosDe !== null} onOpenChange={(o) => !o && setPasosDe(null)} />
    </div>
  );
}
