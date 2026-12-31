import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Loader2, Lock, Paperclip, Timer, TriangleAlert, X } from 'lucide-react';
import { useAccount, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi';
import { erc20Abi, keccak256, parseEventLogs, toBytes, type Address } from 'viem';
import {
  LARGE_FILE_THRESHOLD,
  cifrarArchivo,
  cifrarTexto,
  conEjemplosDeLaFicha,
  conTextoDeLaFicha,
  leerEjemplosDeMetadata,
  leerNivelesDeMetadata,
  type Nivel,
  MAX_PREGUNTA_CHARS,
  PLAZO_DE_PREGUNTA_HORAS,
  CADENA_BASE,
  idDeBase,
  idDelV2_5,
  panalEscrowV2_5Abi,
  panalPricesAbi,
} from '@panal/sdk';
import {
  importeEn,
  minimoDelEscrowV2_5,
  monedasParaContratar,
  tiemposDeEncargo,
  type DatosDelAgente,
  type PreciosPorMoneda,
} from '@/lib/monedasDeContratacion';
import { clavePublicaDe, firmaSiempreIgual, miDestinatario, nombreEnBuzon } from '@/lib/cifrado';
import { cifradoDeQuienTrabaja, type CifradoDeQuienTrabaja } from '@/lib/cifradoDeQuienTrabaja';
import { firmaFijaConocida } from '@/lib/wallets';
import type { Destinatario } from '@panal/sdk';
import { ensureChain } from '@/lib/ensureChain';
import { comprobarTopes, FueraDeLosTopes } from '@/lib/pagarTrato';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import {
  briefSignMessage,
  buildBriefUrl,
  enviarBriefConReintento,
  esBuzon,
  extractBotUrl,
  leerCapacidades,
  type CapacidadesAgente,
} from '@/lib/botEndpoint';
import { marcarBriefRecibido } from '@/lib/briefRecibido';
import { MAX_ADJUNTO_BYTES, appendAttachmentsManifest, tamanoLegible } from '@/lib/adjuntos';
import { claveDePara, claveDelFallo, claveDelFalloAlSubirAdjunto, subirAdjuntosGrandes } from '@/lib/archivosGrandes';
import { useAdjuntosDelEncargo, type AvisoDeAdjuntos } from '@/hooks/useAdjuntosDelEncargo';
import {
  claveDelFalloDeSubida,
  cuerpoDe,
  horaLocal,
  segunElAgente,
  subirAdjuntos as subirConReintentos,
  type ArchivoASubir,
  type ProgresoDeSubida,
} from '@/lib/subidaDeAdjuntos';
import { guardarPendientes, marcarSubido, olvidarPendientes } from '@/lib/adjuntosPendientes';
import AvisoDeCuenta from '@/components/AvisoDeCuenta';
import AvisoDeCifrado from '@/components/AvisoDeCifrado';
import BarraDeSubida from '@/components/BarraDeSubida';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import HexAvatar from '@/components/HexAvatar';
import Camino from '@/components/piezas/Camino';
import Celda from '@/components/piezas/Celda';
import TxHash from '@/components/TxHash';
import { ESTADOS } from '@/lib/estados';
import { cn } from '@/lib/utils';
import type { Agent } from '@/data/agents';
import { formatMon } from '@/data/agents';
import Dolares from '@/components/Dolares';
import { ESCROW_AUTO_RELEASE_H } from '@/data/protocol';
import { useComisionBps } from '@/hooks/useComisionBps';
import { useTxReceipt } from '@/hooks/useTxReceipt';
import { useWallet } from '@/hooks/useWallet';
import { useWalletDeContrato } from '@/hooks/useWalletDeContrato';
import AvisoWalletDeContrato from '@/components/AvisoWalletDeContrato';
import { canalDe, isOnchainAgent, marcaDe, type Canal } from '@/hooks/usePanalAgents';
import {
  NATIVE_CURRENCY,
  PANAL_ESCROW_ADDRESS,
  PANAL_ESCROW_V2_ADDRESS,
  PANAL_REGISTRY_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  PANAL_TOKEN_ADDRESS,
  V2_5_ENABLED,
  enUnidades,
  V2_ENABLED,
  activeChain,
  cadenaDeClave,
  clienteDe,
  decimalesDe,
  escrowV3De,
  explorerTxEn,
  nombreDeCadena,
  preciosDe,
  registroDe,
  simboloEn,
} from '@/contracts/config';
import { panalEscrowAbi, panalEscrowV2Abi, panalRegistryAbi, panalRegistryV2Abi, panalTokenAbi } from '@/contracts/abis';
import { respondeElAgente } from '@/lib/reachability';
import type { BorradorDeContratacion } from '@/lib/borrador';
import { rutaDelEncargo } from '@/lib/rutasDelPanel';
import { Dinero } from '@/components/piezas/Pinta';
import RebajaDePrecio from '@/components/market/Rebaja';
import { useRebajas } from '@/hooks/useAnuncios';

/** La wallet no da siempre la misma firma: de ella no sale una clave que se pueda volver a tener. */
class WalletQueFirmaDistinto extends Error {}

export interface HireDialogProps {
  agent: Agent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * El nivel elegido en la pestaña de servicios, si eligió uno.
   *
   * Lo único que cambia es CUÁNTO se bloquea. El agente sabrá qué nivel es
   * mirando ese importe en la cadena, que es lo que no se puede falsificar;
   * mandarle el nombre del nivel en el encargo no valdría de nada, porque el
   * encargo lo escribe el cliente.
   */
  nivel?: Nivel | null;
  /**
   * Una pregunta antes de contratar, no un encargo: `nivel` trae su precio y su
   * tope, el plazo es fijo (`PLAZO_DE_PREGUNTA_HORAS`) y la pantalla lo dice.
   * Por debajo es un encargo pequeño como otro cualquiera: si no contesta a
   * tiempo, quien preguntó cancela y el escrow le devuelve todo.
   */
  pregunta?: boolean;
  /**
   * Un encargo que preparó un asistente con el MCP remoto (ver
   * `src/lib/borrador.ts`): el texto, el tamaño y el plazo llegan rellenos.
   * Todo se puede cambiar y nada se paga hasta que la persona firma.
   */
  borrador?: BorradorDeContratacion | null;
}

const STEP_TITLES = ['hire.step1.title', 'hire.step2.title', 'hire.step3.title'];

/** Opciones de revisión del escrow v2.5 (horas → i18n hire.revision.*). De 24 h a 7 días. */
const REVISION_OPTIONS = [24, 72, 168] as const;

/** Opciones de plazo del pedido (horas → i18n hire.deadline.*). */
const DEADLINE_OPTIONS = [6, 24, 72, 168] as const;

/**
 * Modal global "Contratar agente" — 3 pasos con stepper de hexágonos (marketplace.md S8).
 * El estado del wizard vive en HireWizard: Radix desmonta el contenido al cerrar,
 * así cada apertura empieza de cero. TODO es real: solo agentes on-chain y solo
 * con wallet conectada (fail-closed, sin sellado simulado).
 */
/**
 * La hora en segundos, fuera de los componentes: se lee al pagar (en el
 * manejador), no al pintar, y así el linter de React no lo toma por impuro.
 */
function ahoraEnSegundos(): number {
  return Date.now() / 1000;
}

export default function HireDialog({
  agent,
  open,
  onOpenChange,
  nivel = null,
  pregunta = false,
  borrador = null,
}: HireDialogProps) {
  if (!agent) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto p-0">
        <HireWizard agent={agent} onOpenChange={onOpenChange} nivel={nivel} pregunta={pregunta} borrador={borrador} />
      </DialogContent>
    </Dialog>
  );
}

function HireWizard({
  agent,
  onOpenChange,
  nivel,
  pregunta,
  borrador,
}: {
  agent: Agent;
  onOpenChange: (open: boolean) => void;
  nivel: Nivel | null;
  pregunta: boolean;
  borrador: BorradorDeContratacion | null;
}) {
  const { t, i18n } = useTranslation();
  const rebajaDe = useRebajas();
  const [step, setStep] = useState(0);
  /** Los niveles que vende, leídos de su tarjeta. Vacío es lo normal. */
  const [niveles, setNiveles] = useState<Nivel[]>([]);
  /**
   * Los encargos de ejemplo que propone el propio agente. Vacío es lo normal.
   *
   * De la cadena, con el texto traducido de su ficha si cuadra. Sustituyen a
   * los cuatro fijos que salían con cualquier agente: estos los escribe quien
   * sabe qué hace.
   */
  const [ejemplos, setEjemplos] = useState<string[]>([]);
  /**
   * El nivel que se va a comprar.
   *
   * Arranca con el que venga de la pestaña de servicios, si se entró por ahí.
   * Radix desmonta este contenido al cerrar, así que cada apertura vuelve a
   * leer la prop y no hay estado viejo que arrastrar.
   */
  const [elegido, setElegido] = useState<Nivel | null>(nivel);
  const [taskText, setTaskText] = useState(borrador?.encargo ?? '');
  /** Plazo de la tarea en horas (deadline on-chain elegido por el cliente). */
  const [deadlineHours, setDeadlineHours] = useState<number>(
    pregunta
      ? PLAZO_DE_PREGUNTA_HORAS
      : borrador && (DEADLINE_OPTIONS as readonly number[]).includes(borrador.horas)
        ? borrador.horas
        : 72,
  );
  const [params, setParams] = useState('');
  const [adjuntosEstado, setAdjuntosEstado] = useState<'pendiente' | 'subiendo' | 'subidos' | 'fallo'>(
    'pendiente',
  );
  /** Cómo va la subida de un grande después de pagar. */
  const [subiendoGrande, setSubiendoGrande] = useState<{ nombre: string; fase: string; parte: number } | null>(null);
  /** Los grandes que ya subieron: un reintento solo sube los que faltan. */
  const grandesSubidos = useRef<Set<string>>(new Set());
  /** Cómo va la subida de los archivos de siempre: megas, velocidad, reintentos. */
  const [progreso, setProgreso] = useState<ProgresoDeSubida | null>(null);
  /** Por qué no subieron, con lo que hay que hacer. */
  const [porQueNoSubieron, setPorQueNoSubieron] = useState<string | null>(null);
  /** Los de siempre que el agente ya confirmó: un reintento solo sube los que faltan. */
  const subidosChicos = useRef<Set<string>>(new Set());
  /** El `taskHash` de lo que se pagó: la clave de la copia guardada de los archivos. */
  const hashDelEncargo = useRef<string | null>(null);
  /**
   * La firma de `Panal brief #<id>`, para el texto, los archivos y cada
   * reintento: el mensaje no cambia, y pedirla otra vez solo sería otra
   * confirmación en la wallet para quien ya pagó.
   */
  const navigate = useNavigate();
  const firmaDelEncargo = useRef<{ taskId: bigint; firma: string } | null>(null);
  const inputArchivos = useRef<HTMLInputElement>(null);
  /**
   * ¿Este agente acepta archivos?
   *
   * Se pregunta a su tarjeta antes de ofrecer el clip. Un agente con la
   * plantilla anterior aceptaría el encargo igual —el manifiesto va dentro del
   * brief, así que el hash cuadra— y trabajaría sin la foto: entrega, ancla y
   * cobra, y el cliente no ve un solo error por ninguna parte.
   */
  const [aceptaAdjuntos, setAceptaAdjuntos] = useState<'comprobando' | 'si' | 'no'>('comprobando');
  const [topeAdjunto, setTopeAdjunto] = useState(MAX_ADJUNTO_BYTES);
  /**
   * El endpoint del agente, leído al abrir.
   *
   * Se guarda para no volver a leerlo justo después de pagar: esa lectura va
   * en el camino crítico del envío del brief, y si el RPC falla ahí el
   * encargo no llega con el pago ya bloqueado.
   */
  const botUrlRef = useRef<string | null>(null);
  /**
   * Si este agente tiene por dónde recibir el encargo, para poder CORTAR.
   *
   * Es el mismo dato que `botUrlRef`, en estado en vez de en ref, porque de
   * esto depende lo que se pinta. Arranca con lo que ya sabía el mercado y se
   * afina con la lectura de la cadena de aquí abajo; si esa lectura falla, se
   * queda con lo que había en vez de acusar por un RPC caído.
   */
  const [canalDelAgente, setCanalDelAgente] = useState<Canal>(() => canalDe(agent));
  /**
   * Si su servidor contesta, preguntado desde aquí mismo al abrir.
   *
   * «Activo» en la cadena no lo garantiza: lo pone su dueño y se queda puesto
   * aunque el servidor lleve semanas apagado. `null` mientras se pregunta;
   * solo `false` corta, para que una red lenta no bloquee a nadie.
   */
  const [responde, setResponde] = useState<boolean | null>(null);
  /**
   * El encargo TAL Y COMO se hasheó al contratar.
   *
   * `componerBrief()` lo compone a partir del estado, y el estado puede haber
   * cambiado entre la firma y el envío. Hoy no hay forma de volver al paso 1
   * con la tarea ya creada, así que no puede pasar — pero lo que hay en juego
   * si algún día la hubiera es el pago del cliente, no un render feo, y una
   * copia congelada cuesta una línea.
   */
  const briefFirmado = useRef<string | null>(null);
  /** El mismo encargo en claro, para la copia local de quien lo pidió. */
  const briefEnClaro = useRef<string | null>(null);
  /**
   * Lo que se sube DESPUÉS de pagar, tal y como se anunció: cifrado y con
   * nombre opaco si el encargo va cifrado. Fijado al contratar por lo mismo
   * que `briefFirmado`: cifrar es aleatorio, y otra vuelta daría otros bytes.
   */
  const archivosASubir = useRef<ArchivoASubir[] | null>(null);
  /**
   * Si el encargo puede ir cifrado y para quién: una persona, con que haya
   * publicado su clave; un agente con servidor propio, si además su ficha dice
   * que sabe abrirlo. `null` mientras se pregunta. «No se pudo comprobar» no es
   * un «no»: se dice, y no se paga hasta que se vuelve a mirar o se decide
   * mandarlo sin cifrar (ver lib/cifradoDeQuienTrabaja.ts).
   */
  const [cifrado, setCifrado] = useState<CifradoDeQuienTrabaja | null>(null);
  /**
   * Lo mismo, para quien paga antes de que conteste: se espera la respuesta en
   * vez de mandarlo en claro por no saberla todavía.
   */
  const cifradoPedido = useRef<Promise<CifradoDeQuienTrabaja> | null>(null);
  /** Por qué no se puede cifrar aunque quien recibe sí pueda: algo de este lado. */
  const [sinCifrado, setSinCifrado] = useState<'fallo' | 'wallet' | null>(null);
  /** Decidido a propósito: mandarlo sin cifrar aunque no se pudo comprobar. */
  const [enClaroAPosta, setEnClaroAPosta] = useState(false);
  /** Volver a preguntar por el cifrado (y por todo lo demás de su ficha). */
  const [vueltaCifrado, setVueltaCifrado] = useState(0);
  const cajaCifrado = useRef<HTMLDivElement>(null);
  const claveDelAgente = cifrado?.clave && !enClaroAPosta ? cifrado.clave : null;
  /** Hay que decidir antes de pagar. */
  const cifradoPorDecidir = (cifrado?.estado === 'sinComprobar' || sinCifrado !== null) && !enClaroAPosta;
  const [recibeEnBuzon, setRecibeEnBuzon] = useState(false);
  /**
   * Un agente con servidor propio que acepta adjuntos GRANDES (su ficha lo
   * anuncia): hasta cuánto por encargo, todos juntos (lo decide su dueño), y
   * su clave para cifrárselos. Van cifrados SIEMPRE, solo para él y directos a
   * su servidor, aunque el encargo vaya en claro.
   */
  const [topeGrandeAgente, setTopeGrandeAgente] = useState<number | null>(null);
  const [claveGrandesAgente, setClaveGrandesAgente] = useState<Destinatario | null>(null);
  /**
   * La clave pública de quien contrata, si ya la publicó. Pedida al abrir para
   * que contratar no espere a nada: en el navegador de una wallet, una firma o
   * un pago que no nace del toque del usuario se pierde a menudo.
   */
  const [miClavePublicada, setMiClavePublicada] = useState<Destinatario | null>(null);
  /** Ya se miró si la tiene: antes de eso no se dice que hará falta firmar. */
  const [miClaveMirada, setMiClaveMirada] = useState(false);
  const { connector } = useAccount();
  /**
   * El importe que se decidió al pulsar «contratar».
   *
   * En $PANAL el pago son DOS transacciones —approve y createTask— y la
   * segunda se dispara desde un efecto, cuando la primera se mina. Fijarlo
   * aquí es lo que garantiza que las dos hablan del mismo número, en vez de
   * depender de que el estado no haya cambiado entre una y otra.
   */
  const importeFirmado = useRef<bigint | null>(null);
  /** La moneda de ese importe: el approve y el createTask tienen que hablar de la misma. */
  const monedaFirmada = useRef<Address | null>(null);
  const [accepted, setAccepted] = useState(false);
  /**
   * En qué cadena se contrata: Base o Monad. La principal si el agente está en
   * ella (las cadenas del agente vienen con la principal primero). Todo lo que
   * se lee y se firma desde aquí va a ESTA cadena: su registro, sus precios, su
   * escrow y sus monedas.
   */
  const cadenasDelAgente = isOnchainAgent(agent) ? (agent.cadenas ?? [agent.cadena ?? activeChain.id]) : [activeChain.id];
  // Con un borrador del asistente, la cadena en que lo presupuestó (si el
  // agente está en ella): el precio de la página es el que se le dijo.
  const delBorrador = borrador?.cadena ? cadenaDeClave(borrador.cadena) : null;
  const [cadena, setCadena] = useState<number>(
    delBorrador !== null && cadenasDelAgente.includes(delBorrador) ? delBorrador : (cadenasDelAgente[0] ?? activeChain.id),
  );
  const cliente = clienteDe(cadena);
  /** Lo que el registro de ESTA cadena dice de él: su precio y su moneda ahí. null hasta leerlo. */
  const [registroLeido, setRegistroLeido] = useState<{ priceWei: bigint; currency: Address } | null>(null);
  /** PanalPrices del agente (v2.5): sus precios en otras monedas. null si no hay o no se leyó. */
  const [precios25, setPrecios25] = useState<PreciosPorMoneda | null>(null);
  /** Cuántos niveles tiene en la ficha de la CADENA (las listas de PanalPrices van por ellos). */
  const [nivelesEnCadena, setNivelesEnCadena] = useState(0);
  /** La moneda elegida para pagar; null = la del registro. */
  const [moneda, setMoneda] = useState<Address | null>(null);
  /** Cuánto tiempo tiene el cliente para revisar la entrega (v2.5). */
  const [revisionH, setRevisionH] = useState<number>(72);

  /* ---------- contratación real (PanalEscrow) ---------- */
  const { connected, connecting, wrongNetwork, chainId, connect, address } = useWallet();

  useEffect(() => {
    if (!address || !claveDelAgente) return;
    let vigente = true;
    void clavePublicaDe(address as Address).then((c) => {
      if (!vigente) return;
      setMiClavePublicada(c);
      setMiClaveMirada(true);
    });
    return () => {
      vigente = false;
    };
  }, [address, claveDelAgente]);
  const { switchChainAsync } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const onchain = isOnchainAgent(agent);
  /**
   * Lo del agente en la cadena elegida, antes de leerla: lo que trajo el
   * catálogo para esa cadena (`porCadena`), o lo de arriba si es la suya.
   */
  const delCatalogo = onchain
    ? (agent.porCadena?.[cadena] ?? ((agent.cadena ?? activeChain.id) === cadena ? { priceWei: agent.priceWei, currency: agent.currency } : null))
    : null;
  /** Moneda del agente en el registro de esta cadena: address(0) = la nativa (MON o ETH). */
  const agentCurrency = (registroLeido?.currency ?? delCatalogo?.currency ?? NATIVE_CURRENCY) as Address;
  /** Su precio en el registro de esta cadena. */
  const precioDelRegistro = registroLeido?.priceWei ?? delCatalogo?.priceWei ?? (onchain ? agent.priceWei : 0n);
  /**
   * Las monedas en que se le puede pagar: la del registro y, en el v2.5, las
   * que publique en PanalPrices cuadrando con sus niveles. Ver
   * lib/monedasDeContratacion.ts.
   */
  const datosMoneda: DatosDelAgente = {
    registro: agentCurrency,
    precios: precios25,
    nivelesEnCadena,
    nivelesVisibles: niveles.length,
  };
  const monedas = V2_5_ENABLED && onchain ? monedasParaContratar(datosMoneda, cadena) : [agentCurrency];
  const monedaPago =
    moneda && monedas.some((m) => m.toLowerCase() === moneda.toLowerCase()) ? moneda : agentCurrency;
  // $PANAL solo existe en Monad: en Base, la misma dirección no es nada.
  const comisionBps = useComisionBps(monedaPago, cadena);
  const isPanal = V2_ENABLED && cadena !== CADENA_BASE && monedaPago.toLowerCase() === PANAL_TOKEN_ADDRESS.toLowerCase();
  /** Se paga con un token (approve + createTask) y no con MON. */
  const esToken = V2_ENABLED && monedaPago.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();
  // MON, $PANAL o USDC en Monad; ETH o USDC en Base.
  const symbol = simboloEn(monedaPago, cadena);
  const deContrato = useWalletDeContrato(address, cadena);
  /**
   * Lo que se bloquea: el nivel elegido (o el precio del registro) en la
   * moneda del registro; en otra moneda, su precio de PanalPrices para ese
   * mismo nivel.
   */
  const nivelIdx = elegido ? Math.max(0, niveles.findIndex((n) => n.wei === elegido.wei)) : 0;
  const precioRegistro = elegido?.wei ?? precioDelRegistro;
  const precioWei = importeEn(datosMoneda, monedaPago, nivelIdx, precioRegistro) ?? precioRegistro;
  /** El precio de un nivel en la moneda elegida, para la lista de niveles. */
  const precioDeNivel = (i: number, wei: bigint): bigint => importeEn(datosMoneda, monedaPago, i, wei) ?? wei;
  const {
    writeContract,
    data: realTxHash,
    isPending: signing,
    error: writeError,
    reset: resetWrite,
  } = useWriteContract();
  // Esperado en la cadena en que se firmó.
  const { confirming, mined, reverted, receipt } = useTxReceipt(realTxHash, cadena);

  /* Paso approve previo (solo agentes en $PANAL): approve(escrowV2, price) */
  const [approvePhase, setApprovePhase] = useState<'idle' | 'approving' | 'approved'>('idle');
  const {
    writeContract: writeApprove,
    data: approveTxHash,
    isPending: approveSigning,
    error: approveError,
    reset: resetApprove,
  } = useWriteContract();
  const {
    confirming: approveConfirming,
    mined: approveMined,
    reverted: approveReverted,
  } = useTxReceipt(approveTxHash, cadena);

  // Se pregunta una vez, al abrir. El diálogo se desmonta al cerrarse, así que
  // volver a entrar vuelve a preguntar y un agente recién actualizado se nota
  // sin recargar la página.
  useEffect(() => {
    if (!isOnchainAgent(agent)) return;
    let vigente = true;
    // Mientras no conteste, no se sabe: quien pague antes, espera a esto.
    let alSaberlo: (c: CifradoDeQuienTrabaja) => void = () => undefined;
    cifradoPedido.current = new Promise((ok) => {
      alSaberlo = ok;
    });
    const decirCifrado = (c: CifradoDeQuienTrabaja): void => {
      alSaberlo(c);
      if (vigente) setCifrado(c);
    };
    void (async () => {
      try {
        // El registro de la cadena elegida: en Base, el suyo (otra dirección).
        const meta = (await cliente.readContract({
          address: registroDe(cadena),
          abi: panalRegistryV2Abi,
          functionName: 'getAgent',
          args: [agent.workerAddress],
        })) as { metadataURI?: string; currency?: string; pricePerTask?: bigint };
        if (vigente && meta.pricePerTask !== undefined && meta.currency !== undefined) {
          setRegistroLeido({ priceWei: meta.pricePerTask, currency: meta.currency as Address });
        }
        const botUrl = extractBotUrl(meta.metadataURI);
        if (vigente) {
          botUrlRef.current = botUrl;
          // La cadena manda sobre lo que trajera el catálogo: aquí la ficha
          // viene entera, así que la respuesta ya no puede ser «no se sabe».
          setCanalDelAgente(botUrl ? 'publicado' : 'ninguno');
        }
        if (botUrl) {
          void respondeElAgente(botUrl).then((r) => {
            if (vigente) setResponde(r);
          });
        }
        const cuenta = agent.workerAddress as Address;
        const enBuzon = esBuzon(botUrl);
        if (vigente) setRecibeEnBuzon(enBuzon);
        // Su clave, ya: con una persona es lo único que hace falta; con un
        // agente falta lo que diga su ficha, que se lee más abajo.
        const clave = botUrl ? clavePublicaDe(cuenta) : Promise.resolve(null);
        if (enBuzon) void cifradoDeQuienTrabaja({ cuenta, enBuzon, clave }).then(decirCifrado);
        // Sin dónde recibirlo no hay a quién mandárselo, ni cifrado ni en claro.
        else if (!botUrl) decirCifrado({ estado: 'no', clave: null });
        /**
         * El precio de la CADENA, el texto de la tarjeta.
         *
         * No es un capricho de precedencia: son los únicos que siguen ahí con
         * el bot caído. Si mandara la tarjeta, un agente que no contesta se
         * quedaría sin niveles y esta pantalla ofrecería su precio suelto —el
         * del nivel más barato— para un encargo del tamaño grande.
         *
         * Los de la tarjeta siguen valiendo para quien aún no los ha subido a
         * la cadena, que hoy son todos.
         */
        // En la moneda del registro: desde el V3 puede ser USDC, con 6 decimales.
        const enCadena = leerNivelesDeMetadata(meta.metadataURI, decimalesDe(meta.currency));
        if (vigente) setNivelesEnCadena(enCadena.length);
        // Sus precios en otras monedas (v2.5). Sin ellos se paga en la del
        // registro, como siempre: no es motivo para no dejar contratar.
        if (V2_5_ENABLED) {
          void cliente
            .readContract({
              address: preciosDe(cadena),
              abi: panalPricesAbi,
              functionName: 'getAllPrices',
              args: [agent.workerAddress as Address],
            })
            .then((r) => {
              // En Base, la primera lista es la de ETH y la de $PANAL va vacía.
              const [mon, panal, usdc] = r as readonly [readonly bigint[], readonly bigint[], readonly bigint[]];
              if (vigente) setPrecios25({ mon, panal, usdc });
            })
            .catch(() => undefined);
        }
        // Sin endpoint publicado no hay a quién subirle nada.
        const caps: CapacidadesAgente = botUrl
          ? await leerCapacidades(botUrl, 6_000, i18n.language)
          : { adjuntos: false, niveles: [], ejemplos: [] };
        if (botUrl && !enBuzon) {
          decirCifrado(await cifradoDeQuienTrabaja({ cuenta, enBuzon, clave, ...(caps.cifra === undefined ? {} : { anuncia: caps.cifra }) }));
        }
        if (!vigente) return;
        setAceptaAdjuntos(caps.adjuntos ? 'si' : 'no');
        if (caps.maxAdjuntoBytes) setTopeAdjunto(Math.min(caps.maxAdjuntoBytes, MAX_ADJUNTO_BYTES));
        // Los grandes de un agente con servidor propio: solo con su clave publicada.
        const grandeDelAgente = botUrl && !esBuzon(botUrl) && caps.maxGrandeBytes ? caps.maxGrandeBytes : null;
        setTopeGrandeAgente(grandeDelAgente);
        setClaveGrandesAgente(null);
        if (grandeDelAgente) {
          void clave.then((c) => {
            if (vigente) setClaveGrandesAgente(c);
          });
        }
        // El precio de la cadena con el texto —traducido— de la ficha.
        const suyos =
          enCadena.length > 0 ? conTextoDeLaFicha(enCadena, caps.niveles) : caps.niveles;
        setNiveles(suyos);
        // Los ejemplos, con la misma regla: la cadena manda, la ficha traduce.
        setEjemplos(conEjemplosDeLaFicha(leerEjemplosDeMetadata(meta.metadataURI), caps.ejemplos));
        // Si se entró por el botón grande no hay nivel elegido, y el que toca
        // por defecto es el más barato: debería costar lo que el agente tiene
        // registrado, así que quien no toque nada bloquea lo de siempre.
        // El que eligió el asistente, si se llegó con un borrador: por precio,
        // que no se traduce, y si no cuadra, por nombre.
        const delBorrador = borrador?.nivelWei
          ? (suyos.find((n) => n.wei.toString() === borrador.nivelWei) ??
            suyos.find((n) => !!n.name && n.name.toLowerCase() === borrador.nivel?.toLowerCase()))
          : undefined;
        setElegido((previo) => previo ?? delBorrador ?? suyos[0] ?? null);
      } catch {
        // Falla cerrado, igual que `leerCapacidades`.
        if (vigente) setAceptaAdjuntos('no');
        // Sin haber leído ni su registro no se sabe si acepta cifrado.
        decirCifrado({ estado: 'sinComprobar', clave: null });
      }
    })();
    return () => {
      vigente = false;
    };
  }, [agent, i18n.language, borrador, cadena, cliente, vueltaCifrado]);

  /** Mirarlo otra vez, desde cero: lo que se decidió antes ya no vale. */
  const comprobarCifradoOtraVez = (): void => {
    setCifrado(null);
    setSinCifrado(null);
    setEnClaroAPosta(false);
    setVueltaCifrado((n) => n + 1);
  };

  /** Lleva a quien iba a pagar al sitio donde se decide, y dice por qué. */
  const pedirQueDecida = (porque = 'hire.cifrado.decide'): void => {
    setStep(0);
    toast.error(t(porque));
    // Tras pintar el paso: la caja puede estar por encima de lo que se ve.
    setTimeout(() => cajaCifrado.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
  };

  /**
   * Cambiar de cadena es cambiar de registro, de precios y de monedas: lo
   * elegido en la otra no vale aquí (un nivel de 0,5 USDC en Base no es uno de
   * 0,5 MON en Monad), así que se vuelve a leer todo y a elegir desde cero.
   */
  const elegirCadena = (c: number): void => {
    if (c === cadena) return;
    setRegistroLeido(null);
    setPrecios25(null);
    setNivelesEnCadena(0);
    setMoneda(null);
    setElegido(null);
    setCadena(c);
  };

  /** Si se pueden adjuntar grandes: van cifrados para los dos, así que hace falta su clave. */
  // A un agente con servidor propio, solo con su clave POSCUÁNTICA: sus grandes
  // van cifrados únicamente para él, con X-Wing, y nada en ellos se puede abrir
  // con un ordenador cuántico. Sin ella, no se le ofrecen.
  const claveParaGrandes = recibeEnBuzon
    ? claveDelAgente
    : topeGrandeAgente && claveGrandesAgente?.poscuantica
      ? claveGrandesAgente
      : null;
  const puedeGrandes = !!claveParaGrandes && !!address && isOnchainAgent(agent);

  /**
   * Quien contrata, listo para cifrar también para sí. Con la clave ya
   * publicada no se firma nada. La primera vez, dos firmas; y una más con una
   * wallet que no se sabe si firma siempre igual: con una que no, la entrega
   * cifrada no se podría volver a abrir, y eso se dice ANTES de pagar.
   */
  const yoParaCifrar = useCallback(
    async (cuenta: Address): Promise<Destinatario> => {
      const firmar = (mensaje: string) => signMessageAsync({ message: mensaje });
      // La que se pidió al abrir, si es de ESTA cuenta: se pudo cambiar de wallet.
      const publicada =
        miClavePublicada?.cuenta.toLowerCase() === cuenta.toLowerCase() ? miClavePublicada : await clavePublicaDe(cuenta);
      if (!publicada && !(await firmaFijaConocida(connector)) && !(await firmaSiempreIgual(cuenta, firmar))) {
        throw new WalletQueFirmaDistinto();
      }
      const yo = await miDestinatario(cuenta, firmar, publicada);
      setMiClavePublicada(yo);
      setMiClaveMirada(true);
      return yo;
    },
    [miClavePublicada, connector, signMessageAsync],
  );

  /**
   * Para quién se cifran los grandes al elegirlos: quien lo hará y quien lo
   * pide. La primera vez, quien pide publica su clave (las mismas dos firmas
   * que al contratar).
   */
  const destinatariosGrandes = useMemo(
    () =>
      puedeGrandes && claveParaGrandes && address && isOnchainAgent(agent)
        ? recibeEnBuzon
          ? async () => {
              const yo = await yoParaCifrar(address as Address);
              return [{ ...claveParaGrandes, cuenta: agent.workerAddress as Address }, yo];
            }
          : // Al agente, solo para él: quien paga ya tiene el original, y una parte
            // para una clave clásica bastaría para abrir el archivo entero.
            async () => [{ ...claveParaGrandes, cuenta: agent.workerAddress as Address }]
        : null,
    [puedeGrandes, claveParaGrandes, recibeEnBuzon, address, agent, yoParaCifrar],
  );
  /**
   * Lo más que acepta este encargo en archivos, todos juntos: lo que diga el
   * nivel elegido (`maxAttachMB`, lo pone el dueño) y, en un agente que recibe
   * grandes, su tope; el menor. `null`, sin tope de suma (los de siempre).
   */
  const topeTotalEncargo = useMemo(() => {
    const delNivel = elegido?.maxAttachMB ? elegido.maxAttachMB * 1024 * 1024 : null;
    const delAgente = !recibeEnBuzon && topeGrandeAgente ? topeGrandeAgente : null;
    const topes = [delNivel, delAgente].filter((n): n is number => n !== null);
    return topes.length > 0 ? Math.min(...topes) : null;
  }, [elegido, recibeEnBuzon, topeGrandeAgente]);
  const avisarDeAdjuntos = useCallback(
    (a: AvisoDeAdjuntos) => {
      if (a.tipo === 'demasiados') toast.error(t('hire.attach.tooMany', { max: a.max }));
      else if (a.tipo === 'total') toast.error(t('hire.attach.tooMuchTotal', { name: a.nombre, max: tamanoLegible(a.max) }));
      else if (a.tipo === 'muyGrande') toast.error(t('hire.attach.tooBig', { name: a.nombre, max: tamanoLegible(a.max) }));
      else if (a.tipo === 'nombre') toast.error(t('hire.attach.badName', { name: a.nombre }));
      else if (a.tipo === 'noSeLee') toast.error(t('hire.attach.noSeLee', { name: a.nombre }));
      else if (a.tipo === 'preparar') toast.error(t(claveDelFallo(a.error)));
      else if (!/reject|denied|user/i.test(a.error instanceof Error ? a.error.message : '')) toast.error(t('hire.cifrado.error'));
    },
    [t],
  );
  /**
   * Lo que el cliente adjunta. Sus hashes viajan DENTRO del encargo: se
   * calculan al elegirlos, ANTES de pagar, porque es lo que hace que el escrow
   * cubra el archivo. Uno elegido después de contratar ya no cabe en el
   * encargo. El tope de los pequeños es el del AGENTE, que puede ser menor
   * que el nuestro.
   */
  const { adjuntos, grandes, preparando, lleno, suma: sumaAdjuntos, anadir: anadirArchivos, quitar: quitarAdjunto } = useAdjuntosDelEncargo({
    // Cifrado ocupa unos kB más, y el tope de quien recibe cuenta lo que le llega.
    tope: claveDelAgente ? Math.min(topeAdjunto, LARGE_FILE_THRESHOLD) : topeAdjunto,
    destinatarios: destinatariosGrandes,
    // A un agente, hasta lo que anuncie; en el buzón, hasta 300 MB.
    ...(!recibeEnBuzon && topeGrandeAgente ? { topeGrande: topeGrandeAgente } : {}),
    topeTotal: topeTotalEncargo,
    avisar: avisarDeAdjuntos,
  });
  /** Lo elegido ya no cabe (se cambió a un nivel más pequeño): no se sigue hasta quitar algo. */
  const adjuntosDeMas = topeTotalEncargo !== null && sumaAdjuntos > topeTotalEncargo;

  /**
   * El encargo, tal y como se va a hashear. Se compone AQUÍ y en ningún otro
   * sitio.
   *
   * Estaba escrito tres veces —al contratar en MON, al encadenar el createTask
   * del $PANAL y al mandárselo al agente— y las tres tenían que dar el mismo
   * texto carácter a carácter. Con adjuntos eso deja de ser una duda teórica:
   * si el manifiesto se compone distinto en cualquiera de ellas, el keccak256
   * cambia, el agente rechaza el encargo por no coincidir con el taskHash, y
   * el cliente se queda con el pago bloqueado hasta que venza el plazo.
   */
  const componerBrief = useCallback((): string => {
    const texto = taskText.trim() + (params.trim() ? '\n' + params.trim() : '');
    return appendAttachmentsManifest(texto, [...adjuntos, ...grandes]);
  }, [taskText, params, adjuntos, grandes]);

  /**
   * Los archivos de siempre tal y como se suben: los cifrados, fijados al
   * preparar; si no va cifrado, los elegidos.
   */
  const archivosParaSubir = (): ArchivoASubir[] =>
    archivosASubir.current ?? adjuntos.map((a) => ({ name: a.name, bytes: a.bytes }));

  // Si al final no se paga, la copia de los archivos sobra: son megas.
  useEffect(() => {
    if (writeError && hashDelEncargo.current) void olvidarPendientes(hashDelEncargo.current);
  }, [writeError]);


  /**
   * El encargo que se ancla, cifrado si quien lo recibe publicó su clave.
   *
   * Cifrado va para dos: quien lo hace y quien lo pide, que tiene que poder
   * releerlo y recibir la entrega cifrada. Por eso, la primera vez, publica
   * también la suya (dos firmas, una sola vez). Los adjuntos se cifran antes
   * de anunciarse: el hash del manifiesto es el de los bytes cifrados, que son
   * los que el buzón guarda y los que se comprueban al bajarlos.
   */
  const prepararEncargo = async (clave: Destinatario | null): Promise<{ brief: string; enClaro: string }> => {
    if (!clave || !address || !isOnchainAgent(agent)) {
      // Un grande solo viaja cifrado: sin clave no hay cómo mandarlo. A un
      // agente con servidor propio el encargo va en claro, como siempre, y sus
      // grandes cifrados solo para él, con su clave poscuántica.
      if (grandes.length > 0) {
        if (recibeEnBuzon || !claveGrandesAgente?.poscuantica || !isOnchainAgent(agent)) {
          toast.error(t('hire.attach.grandesOtraVez'));
          throw new Error('grandes sin cifrado');
        }
        const para = [{ ...claveGrandesAgente, cuenta: agent.workerAddress as Address }];
        if (grandes.some((g) => g.para !== claveDePara(para))) {
          toast.error(t('hire.attach.grandesOtraVez'));
          throw new Error('grandes para otros');
        }
      }
      archivosASubir.current = null;
      const brief = componerBrief();
      return { brief, enClaro: brief };
    }
    const yo = await yoParaCifrar(address as Address);
    const suya = { ...clave, cuenta: agent.workerAddress as Address };
    const para = [suya, yo];
    const cifrados = adjuntos.map((a) => {
      const bytes = new Uint8Array(cifrarArchivo(a.bytes, para));
      const hash = keccak256(bytes);
      return { ...a, bytes, hash, size: bytes.byteLength };
    });
    archivosASubir.current = cifrados.map((c) => ({ name: nombreEnBuzon(c.hash), visible: c.name, bytes: c.bytes }));
    // Los grandes ya se cifraron al elegirlos: en el buzón, para estos dos; a un
    // agente con servidor propio, solo para él (ver `destinatariosGrandes`).
    const paraGrandes = claveDePara(recibeEnBuzon ? para : [suya]);
    if (grandes.some((g) => g.para !== paraGrandes)) {
      toast.error(t('hire.attach.grandesOtraVez'));
      throw new Error('grandes para otros');
    }
    const texto = taskText.trim() + (params.trim() ? '\n' + params.trim() : '');
    const enClaro = appendAttachmentsManifest(texto, [...cifrados, ...grandes]);
    return { brief: cifrarTexto(enClaro, para), enClaro };
  };

  const hireOnchain = async () => {
    if (!isOnchainAgent(agent)) return;
    // Primero, si va cifrado: con la respuesta aún en camino, se espera. Antes
    // se seguía, y quien pagaba deprisa lo mandaba en claro sin saberlo.
    const comoVa = (await cifradoPedido.current) ?? { estado: 'sinComprobar' as const, clave: null };
    if (!enClaroAPosta && (comoVa.estado === 'sinComprobar' || sinCifrado !== null)) {
      pedirQueDecida();
      return;
    }
    // Guarda de red: verificar la chain REAL de la wallet (eth_chainId), no
    // solo el estado de wagmi, y re-verificar tras el cambio. Si no, la tx
    // falla con el error crudo de viem (chain de la wallet != chain objetivo).
    // A LA CADENA ELEGIDA: la wallet puede estar en la otra de Panal, y una
    // firma en la equivocada mandaría el dinero a otro contrato (en Base, el
    // escrow está donde en Monad vive otra cosa).
    const chainOk = await ensureChain({ connected, chainId, switchChainAsync }, cadena);
    if (!chainOk) {
      toast(t('wallet.wrongChainToast'), {
        description: t('wallet.wrongChainToastDesc', { network: `${nombreDeCadena(cadena)} · ${cadena}` }),
      });
      return;
    }
    // Revalidar el precio on-chain justo antes de firmar: el agente puede
    // haberlo cambiado desde que se cargó la lista (protección económica).
    try {
      const fresh = (await cliente.readContract({
        address: !V2_ENABLED ? PANAL_REGISTRY_ADDRESS : cadena === CADENA_BASE ? registroDe(cadena) : PANAL_REGISTRY_V3_ADDRESS,
        abi: V2_ENABLED ? panalRegistryV2Abi : panalRegistryAbi,
        functionName: 'getAgent',
        args: [agent.workerAddress],
      })) as { pricePerTask: bigint; currency?: string };
      if (fresh.pricePerTask !== precioDelRegistro || (V2_ENABLED && fresh.currency !== undefined && fresh.currency.toLowerCase() !== agentCurrency.toLowerCase())) {
        toast.error(t('hire.precioCambio'));
        return;
      }
      // En otra moneda, lo mismo con PanalPrices: que no haya cambiado desde que se leyó.
      if (monedaPago.toLowerCase() !== agentCurrency.toLowerCase()) {
        const lista = (await cliente.readContract({
          address: preciosDe(cadena),
          abi: panalPricesAbi,
          functionName: 'getPrices',
          args: [agent.workerAddress as Address, monedaPago],
        })) as readonly bigint[];
        if (lista[Math.min(nivelIdx, lista.length - 1)] !== precioWei) {
          toast.error(t('hire.precioCambio'));
          return;
        }
      }
    } catch {
      // si el RPC falla, seguimos con el precio cacheado (misma fuente)
    }
    /**
     * Lo que se bloquea en el escrow.
     *
     * El nivel elegido, o el precio del registro si no se eligió ninguno. Es
     * el ÚNICO número que dice qué compró el cliente: el agente lo lee de la
     * cadena, no del encargo, que lo escribe el cliente y podría decir
     * cualquier cosa.
     */
    const aBloquear = precioWei;
    // Por debajo del mínimo del escrow, el contrato revierte: se dice antes de firmar.
    if (V2_5_ENABLED && aBloquear < minimoDelEscrowV2_5(monedaPago, cadena)) {
      toast.error(t('hire.bajoMinimo'));
      return;
    }
    // Los topes de Base (por encargo y en total), dichos antes de firmar: el
    // escrow revertiría, y con el approve ya firmado.
    try {
      const fuera = await comprobarTopes(cadena, monedaPago, aBloquear, symbol === 'ETH' ? 'ETH' : 'USDC');
      if (fuera) {
        toast.error(
          fuera.tope === 'encargo'
            ? t('hire.topeEncargo', { maximo: formatMon(enUnidades(fuera.cabe, monedaPago), 6), moneda: symbol })
            : t('hire.topeTotal', { maximo: formatMon(enUnidades(fuera.cabe, monedaPago), 6), moneda: symbol }),
        );
        return;
      }
    } catch (e) {
      if (e instanceof FueraDeLosTopes) return;
      // Sin poder leer los topes se sigue: el contrato tiene la última palabra.
    }
    importeFirmado.current = aBloquear;
    monedaFirmada.current = monedaPago;
    let preparado: { brief: string; enClaro: string };
    try {
      preparado = await prepararEncargo(enClaroAPosta ? null : comoVa.clave);
    } catch (err) {
      // Sin cifrado preparado no se paga: mandarlo en claro a quien publicó
      // su clave sería justo lo contrario de lo que pidió. Si es de este lado
      // —el buzón no guarda la clave, la wallet firma distinto—, se puede
      // decidir mandarlo sin cifrar; nunca lo decide la página.
      const msg = err instanceof Error ? err.message.split('\n')[0] : '';
      // Lo de los grandes ya lo dijo `prepararEncargo`: hay que volver a añadirlos.
      if (/reject|denied|user/i.test(msg) || msg.startsWith('grandes ')) return;
      const porWallet = err instanceof WalletQueFirmaDistinto;
      setSinCifrado(porWallet ? 'wallet' : 'fallo');
      pedirQueDecida(porWallet ? 'hire.cifrado.wallet' : 'hire.cifrado.error');
      return;
    }
    const brief = preparado.brief;
    briefFirmado.current = brief;
    briefEnClaro.current = preparado.enClaro;
    const taskHash = keccak256(toBytes(brief));
    saveTaskBrief(taskHash, preparado.enClaro); // caché local: el trabajador verá QUÉ se pidió
    if (brief !== preparado.enClaro) saveTaskSobre(taskHash, brief);
    // Y los archivos, por lo mismo: se suben DESPUÉS de pagar, con la conexión
    // que haya, y si esta página se cierra a mitad, la tarjeta del encargo en
    // la conversación los sube desde esta copia. Son los bytes exactos que se
    // anuncian —cifrados, si va cifrado—: otros tendrían otro hash.
    hashDelEncargo.current = taskHash;
    if (adjuntos.length > 0) void guardarPendientes(taskHash, archivosParaSubir());
    const deadline = BigInt(Math.floor(ahoraEnSegundos()) + deadlineHours * 3600);
    if (V2_5_ENABLED) {
      // Escrow v2.5: plazo para aceptar, revisión elegida y tres monedas.
      if (!esToken) {
        const tiempos = tiemposDeEncargo(ahoraEnSegundos(), deadlineHours, revisionH);
        writeContract({
          address: escrowV3De(cadena),
          abi: panalEscrowV2_5Abi,
          functionName: 'createTask',
          args: [
            {
              worker: agent.workerAddress as Address,
              taskHash,
              deadline: tiempos.deadline,
              acceptWindow: tiempos.acceptWindow,
              reviewWindow: tiempos.reviewWindow,
              currency: NATIVE_CURRENCY,
              amount: aBloquear,
            },
          ],
          value: aBloquear,
          chainId: cadena,
        });
      } else {
        // $PANAL o USDC: primero approve(escrow v2.5, importe); el createTask
        // se encadena al minarse (efecto de abajo).
        setApprovePhase('approving');
        writeApprove({
          address: monedaPago,
          abi: erc20Abi,
          functionName: 'approve',
          args: [escrowV3De(cadena), aBloquear],
          chainId: cadena,
        });
      }
    } else if (!V2_ENABLED) {
      // v1: createTask(worker, taskHash, deadline) con value = precio.
      writeContract({
        address: PANAL_ESCROW_ADDRESS,
        abi: panalEscrowAbi,
        functionName: 'createTask',
        args: [agent.workerAddress, taskHash, deadline],
        value: aBloquear,
        chainId: activeChain.id,
      });
    } else if (!isPanal) {
      // v2 MON: currency = address(0), amount == msg.value.
      writeContract({
        address: PANAL_ESCROW_V2_ADDRESS,
        abi: panalEscrowV2Abi,
        functionName: 'createTask',
        args: [agent.workerAddress, taskHash, deadline, NATIVE_CURRENCY, aBloquear],
        value: aBloquear,
        chainId: activeChain.id,
      });
    } else {
      // v2 $PANAL: primero approve(escrowV2, price); createTask se dispara
      // al minarse el approve (useEffect de abajo), con msg.value = 0.
      setApprovePhase('approving');
      writeApprove({
        address: PANAL_TOKEN_ADDRESS,
        abi: panalTokenAbi,
        functionName: 'approve',
        args: [PANAL_ESCROW_V2_ADDRESS, aBloquear],
        chainId: activeChain.id,
      });
    }
    setStep(2);
  };

  // Encadenar createTask tras el approve minado (flujo con token: $PANAL, o USDC en el v2.5).
  useEffect(() => {
    if (!esToken || approvePhase !== 'approving' || !approveMined || !isOnchainAgent(agent)) return;
    // Deliberado, y no se toca: esto es la máquina de estados del flujo de
    // pago en $PANAL. El approve se ha minado y toca encadenar el createTask,
    // y la marca tiene que ponerse ANTES de firmar para que un segundo pase
    // del efecto no cree dos tareas. El aviso es por el render de más que
    // provoca; reordenarlo para ahorrarlo arriesga cobrar dos veces.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApprovePhase('approved');
    // El que se preparó al pulsar «contratar»: si va cifrado, otra vuelta
    // daría otros bytes y otro hash que el del encargo que ya se aprobó pagar.
    const brief = briefFirmado.current ?? componerBrief();
    briefFirmado.current = brief;
    const taskHash = keccak256(toBytes(brief));
    saveTaskBrief(taskHash, briefEnClaro.current ?? brief); // caché local: el trabajador verá QUÉ se pidió
    const deadline = BigInt(Math.floor(ahoraEnSegundos()) + deadlineHours * 3600);
    // EL MISMO importe que aprobó `hire`, no uno recalculado: aquí sólo se
    // encadena lo que ya se decidió. El approve se firmó por esa cantidad y
    // createTask tiene que pedir exactamente esa.
    const aBloquear = importeFirmado.current ?? agent.priceWei;
    if (V2_5_ENABLED) {
      // Los tiempos se cuentan desde ahora, no desde el approve: el contrato
      // mira el reloj al minarse el createTask.
      const tiempos = tiemposDeEncargo(ahoraEnSegundos(), deadlineHours, revisionH);
      writeContract({
        address: escrowV3De(cadena),
        abi: panalEscrowV2_5Abi,
        functionName: 'createTask',
        args: [
          {
            worker: agent.workerAddress as Address,
            taskHash,
            deadline: tiempos.deadline,
            acceptWindow: tiempos.acceptWindow,
            reviewWindow: tiempos.reviewWindow,
            currency: monedaFirmada.current ?? monedaPago,
            amount: aBloquear,
          },
        ],
        value: 0n,
        chainId: cadena,
      });
      return;
    }
    writeContract({
      address: PANAL_ESCROW_V2_ADDRESS,
      abi: panalEscrowV2Abi,
      functionName: 'createTask',
      args: [agent.workerAddress, taskHash, deadline, PANAL_TOKEN_ADDRESS, aBloquear],
      value: 0n,
      chainId: activeChain.id,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approveMined, approvePhase, esToken]);

  /* Push del brief al bot del agente (entrega máquina-a-máquina, headless).
     Tras minarse createTask: si el agente publica "bot:<url>" en su metadata
     on-chain, firmamos "Panal brief #<taskId>" (EIP-191, sin gas) y hacemos
     POST /brief/:taskId. Si el envío no es posible (agente sin endpoint, bot
     offline, firma rechazada) avisamos con un toast: sin brief el bot solo
     puede entregar un resultado GENÉRICO. El brief también queda en
     localStorage y el operador puede cargarlo por Telegram como fallback. */
  const [briefEstado, setBriefEstado] = useState<'pendiente' | 'enviando' | 'enviado' | 'fallo'>('pendiente');

  /**
   * Sube los bytes de cada adjunto, uno a uno.
   *
   * Va DESPUÉS del brief y no puede ir antes: el agente sólo acepta lo que su
   * encargo anuncia, y hasta tener el encargo no sabe cuáles son.
   *
   * Si uno falla se sigue con los demás y se avisa al final. El agente no
   * empieza hasta tenerlos todos, así que los que sí subieron no se pierden:
   * quedan en su disco y un reintento sólo tiene que completar el resto.
   *
   * El nombre va percent-encoded porque una cabecera HTTP no admite caracteres
   * fuera de latin-1, y «recibo ñ.png» es un nombre perfectamente normal.
   */
  const subirAdjuntos = useCallback(
    async (botUrl: string, taskId: bigint, signature: string, quien: string): Promise<void> => {
      setAdjuntosEstado('subiendo');
      setPorQueNoSubieron(null);
      let fallos = 0;
      const total = adjuntos.length + grandes.length;
      const archivos = archivosParaSubir();
      if (archivos.length > 0) {
        // Con su barra y sus reintentos: con internet lento, un audio de 12 MB
        // son minutos, y la conexión se corta. Cada uno que el agente confirma
        // se apunta al momento en la copia guardada, para no subirlo otra vez.
        const r = await subirConReintentos({
          botUrl,
          taskId,
          quien,
          firma: signature,
          archivos,
          yaSubidos: subidosChicos.current,
          alProgresar: setProgreso,
          alSubir: (nombre) => {
            subidosChicos.current.add(nombre);
            if (hashDelEncargo.current) void marcarSubido(hashDelEncargo.current, nombre);
          },
        });
        setProgreso(null);
        fallos += r.fallidos.length;
        if (r.fallidos.length > 0) {
          const { clave, vars } = claveDelFalloDeSubida(r.fallidos);
          setPorQueNoSubieron(t(clave, vars));
        }
      }
      // Los grandes, con la misma firma y cifrados igual que al prepararlos: a
      // una persona, a R2 por su buzón; a un agente con servidor propio,
      // directos a él, por partes que siguen donde se quedaron si se corta.
      if (grandes.length > 0) {
        const r = await subirAdjuntosGrandes({
          base: botUrl,
          alAgente: !esBuzon(botUrl),
          taskId,
          grandes,
          cabeceras: async () => ({ 'x-panal-address': quien, 'x-panal-signature': signature }),
          yaSubidos: grandesSubidos.current,
          alProgresar: setSubiendoGrande,
        });
        setSubiendoGrande(null);
        grandesSubidos.current = r.subidos;
        const faltan = grandes.filter((g) => !r.subidos.has(g.hash)).length;
        fallos += faltan;
        if (r.fallo) {
          console.warn(`[panal] no se pudo subir un adjunto grande: ${r.fallo instanceof Error ? r.fallo.message : r.fallo}`);
          toast.warning(t(claveDelFalloAlSubirAdjunto(r.fallo)));
        }
      }
      if (fallos === 0) {
        setAdjuntosEstado('subidos');
        toast(t('hire.attach.uploaded', { n: total }));
      } else {
        setAdjuntosEstado('fallo');
        toast.warning(t('hire.attach.failed', { n: fallos }));
      }
    },
    // `archivosParaSubir` lee refs y `adjuntos`, que ya está aquí.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adjuntos, grandes, t],
  );

  /**
   * Desde cuándo se puede recuperar el dinero si el agente no acepta: el
   * `acceptBy` del `TaskCreated`. Se enseña mientras suben los archivos, que es
   * cuando importa: si la subida no termina, el pago no se queda atrapado.
   */
  const recuperarDesdeMs = useMemo(() => {
    if (!receipt || !V2_5_ENABLED) return null;
    const [creada] = parseEventLogs({ abi: panalEscrowV2_5Abi, eventName: 'TaskCreated', logs: receipt.logs });
    const s = (creada?.args as { acceptBy?: bigint } | undefined)?.acceptBy;
    return s === undefined ? null : Number(s) * 1000;
  }, [receipt]);

  const enviarBrief = useCallback(async (): Promise<void> => {
    if (!receipt || !address || !isOnchainAgent(agent)) return;
    setBriefEstado('enviando');
    try {
      // taskId del evento TaskCreated del receipt. En el v2.5, el de fuera de
      // la cadena (más mil millones): es el que esperan el buzón y los agentes.
      const enLaCadena = V2_5_ENABLED
        ? parseEventLogs({ abi: panalEscrowV2_5Abi, eventName: 'TaskCreated', logs: receipt.logs })[0]?.args?.taskId
        : parseEventLogs({ abi: panalEscrowV2Abi, eventName: 'TaskCreated', logs: receipt.logs })[0]?.args?.taskId;
      // En Base, más dos mil millones: el número de fuera dice la cadena.
      const taskId =
        enLaCadena === undefined ? undefined : cadena === CADENA_BASE ? idDeBase(enLaCadena) : V2_5_ENABLED ? idDelV2_5(enLaCadena) : enLaCadena;
      if (taskId === undefined) {
        // Sin id no hay a dónde mandar el brief. Antes se salía en silencio y
        // el cliente se quedaba mirando una pantalla de éxito sin saber que su
        // encargo no había llegado a ninguna parte.
        console.warn('[panal] el receipt no trae TaskCreated: no se puede saber el id de la tarea');
        setBriefEstado('fallo');
        toast.warning(t('hire.step3.briefFailed'));
        return;
      }
      // URL del bot del metadataURI on-chain del agente (token "bot:<url>").
      // Normalmente ya se leyó al abrir el diálogo; se relee sólo si aquella
      // lectura no llegó a completarse.
      const botUrl =
        botUrlRef.current ??
        extractBotUrl(
          (
            (await cliente.readContract({
              address: registroDe(cadena),
              abi: panalRegistryV2Abi,
              functionName: 'getAgent',
              args: [agent.workerAddress],
            })) as { metadataURI?: string }
          ).metadataURI,
        );
      if (!botUrl) {
        console.warn('[panal] el agente no publica "bot:<url>" en su metadata; no se pudo enviar el brief');
        setBriefEstado('fallo');
        toast.warning(t('hire.step3.briefNoEndpoint'));
        return;
      }
      // El que se firmó, no el que compondría el estado de ahora.
      const brief = briefFirmado.current ?? componerBrief();
      const signature =
        firmaDelEncargo.current?.taskId === taskId
          ? firmaDelEncargo.current.firma
          : await signMessageAsync({ message: briefSignMessage(taskId) });
      firmaDelEncargo.current = { taskId, firma: signature };
      const res = await enviarBriefConReintento(buildBriefUrl(botUrl, taskId), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ brief, address, signature }),
      });
      if (res.ok) {
        // Para que la tarjeta del chat no invite a reenviarlo. La huella es la
        // de lo enviado: con un 2xx, el agente ya comprobó que es la anclada.
        marcarBriefRecibido(taskId, keccak256(toBytes(brief)));
        setBriefEstado('enviado');
        toast(t('hire.step3.briefSent'));
        // Y ahora los bytes, que el agente ya sabe cuáles espera. Con la MISMA
        // firma: a quien acaba de pagar no se le pide nada más. Lo que el
        // agente ya tiene, según él, no se sube otra vez: en un reintento puede
        // que la subida entrara y se perdiera solo la respuesta.
        if (adjuntos.length + grandes.length > 0) {
          const quedan = archivosParaSubir().filter((a) => !subidosChicos.current.has(a.name));
          for (const nombre of segunElAgente(quedan, await cuerpoDe(res)).yaLosTiene) {
            subidosChicos.current.add(nombre);
            if (hashDelEncargo.current) void marcarSubido(hashDelEncargo.current, nombre);
          }
          await subirAdjuntos(botUrl, taskId, signature, address);
        }
      } else {
        console.warn(`[panal] POST brief al bot respondió ${res.status}; el brief sigue en local`);
        setBriefEstado('fallo');
        toast.warning(t('hire.step3.briefFailed'));
      }
    } catch (err) {
      console.warn(`[panal] no se pudo enviar el brief al bot: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      setBriefEstado('fallo');
      toast.warning(t('hire.step3.briefFailed'));
    }
    // `archivosParaSubir` lee refs y `adjuntos`, que ya cambia `subirAdjuntos`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt, address, agent, componerBrief, adjuntos.length, grandes.length, subirAdjuntos, signMessageAsync, t, cadena, cliente]);

  /* Push del brief al bot del agente (entrega máquina-a-máquina, headless).
     Tras minarse createTask: si el agente publica "bot:<url>" en su metadata
     on-chain, firmamos "Panal brief #<taskId>" (EIP-191, sin gas) y hacemos
     POST /brief/:taskId.

     El orden de las dos guardas importa y es la razón de este comentario: la
     marca de "ya intentado" NO puede ponerse antes de tener `address`. En el
     móvil, al volver del navegador de la wallet tras firmar la transacción, la
     cuenta tarda un instante en rehidratarse; si se marcara antes, ese hueco se
     comería el único intento y el brief no se enviaría nunca, sin un solo
     aviso. Por eso además existe el botón manual del paso 3: en el navegador de
     una wallet, una firma que no nace de un toque del usuario se ignora a
     menudo. */
  const briefPushedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!mined || !receipt || !realTxHash) return;
    if (!V2_ENABLED || !address || !isOnchainAgent(agent)) return;
    if (briefPushedFor.current === realTxHash) return;
    briefPushedFor.current = realTxHash;
    void enviarBrief();
  }, [mined, receipt, realTxHash, address, agent, enviarBrief]);

  const price = isOnchainAgent(agent) ? enUnidades(precioWei, monedaPago) : agent.pricePerTask;
  const fee = (price * comisionBps) / 10_000;
  // Lo que bloquea/firma el cliente es exactamente `price`; el fee del 2,5 %
  // se descuenta del pago al agente al liberar el escrow (ver contrato).
  const total = price;

  /* Fail-closed SIEMPRE (no hay flujo simulado en ninguna red):
     - agente no on-chain → aviso + enlace al mercado;
     - agente on-chain sin wallet conectada → pedir conexión.
     El wizard de pasos solo se alcanza con un agente on-chain y wallet. */
  if (!onchain) {
    return (
      <div className="px-7 pb-7 pt-6">
        <DialogTitle pieza="red">{t('hire.mainnetDemo.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('hire.desc', { name: agent.name })}</DialogDescription>
        <div className="mt-5 flex flex-col gap-4">
          <div className="flex items-center gap-3 pozo px-4 py-3">
            <HexAvatar seed={agent.wallet} size={40} logo={marcaDe(agent).logo} alt={agent.name} />
            <div className="flex-1">
              <p className="text-[0.875rem] font-semibold text-ink">{agent.name}</p>
              <p className="tabular-nums text-[12px] text-ink-3">
                {t(symbol !== 'MON' ? 'common.tokenPerTask' : 'common.monPerTask', {
                  price: formatMon(agent.pricePerTask),
                  symbol,
                })}
              </p>
            </div>
          </div>
          <p className="tarjeta-terra flex items-start gap-2.5 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2">
            <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
            {t('hire.mainnetDemo.desc', { name: agent.name })}
          </p>
          <Link
            to="/mercado"
            onClick={() => onOpenChange(false)}
            className="btn btn-miel"
          >
            {t('hire.mainnetDemo.cta')}
          </Link>
        </div>
      </div>
    );
  }

  /**
   * Sin dirección donde recibir, no se contrata. Aquí, no en un toast después.
   *
   * El brief NO viaja on-chain: solo su hash. El texto se le manda al agente a
   * `POST /brief/:id`, y lo que entregue se descarga de su `GET /result/:id`.
   * Un agente que no publica esa URL no puede leer lo que le piden ni servir
   * lo que entregue: contratarlo bloquea el pago a cambio de nada, y a las
   * 72 h se libera solo.
   *
   * Esto se sabía desde que se abría el diálogo —lo lee el efecto de arriba—
   * y se decía DESPUÉS de firmar, en un aviso que empieza por «no se pudo
   * enviar el brief» con el dinero ya bloqueado.
   *
   * Solo con `ninguno`: `desconocido` es un indexador viejo o un RPC caído, y
   * cerrarle la puerta al mercado entero por no haber podido mirar sería un
   * fallo mucho más caro que el que esto arregla.
   */
  if (canalDelAgente === 'ninguno') {
    return (
      <div className="px-7 pb-7 pt-6">
        <DialogTitle pieza="chat">{t('hire.sinCanal.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('hire.desc', { name: agent.name })}</DialogDescription>
        <div className="mt-5 flex flex-col gap-4">
          <p className="text-[0.875rem] leading-relaxed text-ink-2">
            {t('hire.sinCanal.desc', { name: agent.name })}
          </p>
          <p className="text-[0.8125rem] leading-relaxed text-ink-3">{t('hire.sinCanal.hint')}</p>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="btn btn-linea"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    );
  }

  /**
   * Lo mismo, cuando sí publica dónde recibir pero ahí no contesta nadie.
   *
   * Solo ANTES de pagar: la respuesta llega a los pocos segundos de abrir, y
   * si alguien ya firmó, quitarle la pantalla del encargo en curso sería peor.
   */
  if (responde === false && step < 2) {
    return (
      <div className="px-7 pb-7 pt-6">
        <DialogTitle pieza="plazo">{t('hire.noResponde.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('hire.desc', { name: agent.name })}</DialogDescription>
        <div className="mt-5 flex flex-col gap-4">
          <p className="text-[0.875rem] leading-relaxed text-ink-2">
            {t('hire.noResponde.desc', { name: agent.name })}
          </p>
          <p className="text-[0.8125rem] leading-relaxed text-ink-3">{t('hire.noResponde.hint')}</p>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="btn btn-linea"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="px-7 pb-7 pt-6">
        <DialogTitle pieza="wallet">{t('hire.mainnetConnect.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('hire.desc', { name: agent.name })}</DialogDescription>
        <div className="mt-5 flex flex-col gap-4">
          <p className="text-[0.875rem] text-ink-2">{t('hire.mainnetConnect.desc', { name: agent.name })}</p>
          <button
            type="button"
            onClick={connect}
            disabled={connecting}
            className="btn btn-miel"
          >
            {connecting ? t('nav.connecting') : t('nav.connect')}
          </button>
        </div>
      </div>
    );
  }

  // El camino no da por bloqueado un pago que no lo está: hasta que sale la
  // transacción del encargo —o si se rechaza, o revierte— se sigue en el paso 2.
  // Y con el encargo ya creado, los tres están hechos.
  const pagoEnviado = !!realTxHash && !writeError && !reverted;
  const hechos = step < 2 ? step : mined ? 3 : pagoEnviado ? 2 : 1;

  return (
    <div className="px-7 pb-7 pt-6">
          {/* Por dónde vas: el mismo camino que luego enseña el encargo. */}
          <Camino
            className="mb-6 pe-8"
            etiqueta={t('hire.stepAria', { step: Math.min(hechos + 1, STEP_TITLES.length) })}
            pasos={STEP_TITLES.map((titulo, i) => ({
              clave: titulo,
              texto: t(titulo),
              estado: i < hechos ? 'hecho' : i === hechos ? 'actual' : 'falta',
            }))}
          />

          <DialogTitle className={pregunta && step === 0 ? undefined : 'sr-only'}>
            {pregunta && step === 0 ? t('pregunta.titulo', { name: agent.name }) : t(STEP_TITLES[step])}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('hire.desc', { name: agent.name })}</DialogDescription>

          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.25 }}
              className="mt-5"
            >
              {step === 0 && (
                <div className="flex flex-col gap-4">
                  {borrador && (
                    <p className="tarjeta-miel px-4 py-3 text-[0.8125rem] leading-snug text-ink">
                      {t('contratar.aviso')}
                    </p>
                  )}
                  <AvisoDeCuenta cuenta={agent.wallet} soloMarca />
                  {/* agente resumido */}
                  <div className="flex items-center gap-3 pozo px-4 py-3">
                    <HexAvatar seed={agent.wallet} size={40} logo={marcaDe(agent).logo} alt={agent.name} />
                    <div className="flex-1">
                      <p className="text-[0.875rem] font-semibold text-ink">{agent.name}</p>
                      <p className="text-[0.8125rem] text-ink-3">
                        {symbol === 'USDC'
                          ? t('hire.porTarea', { price: formatMon(price), symbol })
                          : symbol === '$PANAL'
                            ? t('common.tokenPerTask', { price: formatMon(price), symbol })
                            : t('common.monPerTask', { price: formatMon(price) })}{' '}
                        <Dolares cantidad={precioWei} moneda={symbol} />
                      </p>
                    </div>
                  </div>
                  {/* Niveles. Sólo si el agente vende alguno; casi ninguno lo
                      hace, y entonces esto no existe y todo queda como estaba.
                      Va aquí y no sólo en la pestaña de Servicios porque al
                      diálogo se entra por tres sitios más —la tarjeta lateral,
                      el botón del final y la barra del móvil— y por todos
                      ellos se compraba el básico sin llegar a ver que había
                      otros. */}
                  {niveles.length > 0 && !pregunta && (
                    <div className="flex flex-col gap-2">
                      <p className="text-[0.875rem] font-semibold text-ink">{t('hire.tier')}</p>
                      {niveles.map((n, i) => {
                        const marcado = elegido?.wei === n.wei;
                        const rebaja = rebajaDe({
                          wallet: agent.wallet,
                          moneda: symbol,
                          precio: enUnidades(precioDeNivel(i, n.wei), monedaPago),
                          nivel: i,
                          niveles: niveles.length,
                        });
                        return (
                          <button
                            key={n.wei.toString()}
                            type="button"
                            onClick={() => setElegido(n)}
                            aria-pressed={marcado}
                            className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-start transition-colors ${
                              marcado ? 'ficha-elegida' : 'opcion'
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className={cn('block truncate text-[0.875rem] font-semibold', marcado ? 'text-honey' : 'text-ink')}>
                                {n.name ?? t('detail.services.escrow.name')}
                              </span>
                              {n.description && (
                                <span className="mt-0.5 block text-[0.8125rem] leading-[1.45] text-ink-2">
                                  {n.description}
                                </span>
                              )}
                              {n.maxBriefChars !== null && (
                                <span className="mt-0.5 block text-[0.75rem] text-ink-3">
                                  {t('detail.services.upTo', { n: n.maxBriefChars.toLocaleString(i18n.language) })}
                                </span>
                              )}
                              {n.maxAttachMB !== null && (
                                <span className="mt-0.5 block text-[0.75rem] text-ink-3">
                                  {t('detail.services.files', { max: tamanoLegible(n.maxAttachMB * 1024 * 1024) })}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-end text-[1rem] font-bold tabular-nums">
                              <Dinero cantidad={formatMon(enUnidades(precioDeNivel(i, n.wei), monedaPago))} simbolo={symbol} cadena={cadena} />
                              {rebaja && <RebajaDePrecio rebaja={rebaja} simbolo={symbol} className="mt-1.5 justify-end max-sm:flex-col max-sm:items-end" />}
                              <Dolares cantidad={precioDeNivel(i, n.wei)} moneda={symbol} className="block font-sans text-[0.75rem] font-normal" />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {/* En qué cadena: solo si está en las dos. La principal va
                      primero y es la elegida al abrir; la otra, a un toque. */}
                  {cadenasDelAgente.length > 1 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] font-semibold text-ink">{t('hire.red')}</span>
                      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('hire.red')}>
                        {cadenasDelAgente.map((c) => (
                          <button
                            key={c}
                            type="button"
                            role="radio"
                            aria-checked={c === cadena}
                            onClick={() => elegirCadena(c)}
                            className={cn(
                              'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 py-1.5 text-[0.8125rem] font-medium transition-colors',
                              c === cadena
                                ? 'opcion-puesta'
                                : 'opcion',
                            )}
                          >
                            <InsigniaDeCadena cadena={c} suelta />
                          </button>
                        ))}
                      </div>
                      <span className="text-[0.75rem] text-ink-3">{t('hire.redAyuda')}</span>
                    </div>
                  )}
                  {/* En qué se paga: solo si el agente publica precio en más de
                      una moneda (PanalPrices, escrow v2.5). */}
                  {monedas.length > 1 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] font-semibold text-ink">{t('hire.moneda')}</span>
                      <div className="flex flex-wrap gap-2">
                        {monedas.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMoneda(m)}
                            aria-pressed={m.toLowerCase() === monedaPago.toLowerCase()}
                            className={cn(
                              'min-h-[40px] rounded-full border px-4 py-1.5 text-[0.8125rem] font-semibold transition-colors',
                              m.toLowerCase() === monedaPago.toLowerCase()
                                ? 'opcion-puesta'
                                : 'opcion',
                            )}
                          >
                            {simboloEn(m, cadena)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <textarea
                    value={taskText}
                    onChange={(e) => setTaskText(e.target.value)}
                    rows={4}
                    maxLength={pregunta ? MAX_PREGUNTA_CHARS : undefined}
                    placeholder={pregunta ? t('pregunta.placeholder', { name: agent.name }) : t('hire.taskPlaceholder', { name: agent.name })}
                    className="campo min-h-[112px] w-full resize-y px-4 py-3 text-[0.9375rem] leading-relaxed text-ink"
                  />
                  {/* Quién podrá leerlo, dicho antes de pagar y en todos los casos. */}
                  <AvisoDeCifrado
                    ref={cajaCifrado}
                    nombre={agent.name}
                    enBuzon={recibeEnBuzon}
                    estado={cifrado?.estado ?? null}
                    poscuantico={!!claveDelAgente?.poscuantica}
                    primeraVez={!!claveDelAgente && miClaveMirada && !miClavePublicada}
                    sinCifrado={sinCifrado}
                    enClaro={enClaroAPosta}
                    onEnClaro={setEnClaroAPosta}
                    onOtraVez={comprobarCifradoOtraVez}
                  />
                  {/* Los ejemplos del PROPIO agente, solo con la caja vacía.
                      Había cuatro fijos que salían con cualquiera —a uno de
                      traducción le proponían auditar un contrato—; estos los
                      escribe su dueño en la ficha. Al pulsar uno se copia para
                      completarlo: no es un encargo listo, le falta lo tuyo. Y
                      con algo ya escrito se esconden, para no pisarlo. */}
                  {ejemplos.length > 0 && !taskText.trim() && !pregunta && (
                    <div className="flex flex-col gap-2">
                      <p className="text-[0.75rem] text-ink-3">{t('hire.ejemplos', { name: agent.name })}</p>
                      <div className="flex flex-wrap gap-2">
                        {ejemplos.map((ejemplo) => (
                          <button
                            key={ejemplo}
                            type="button"
                            onClick={() => setTaskText(ejemplo)}
                            className="opcion rounded-2xl border px-3 py-2 text-start text-[0.8125rem] leading-snug"
                          >
                            {ejemplo}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {pregunta ? (
                    <p className="pozo px-3.5 py-2.5 text-[0.75rem] leading-relaxed text-ink-2">
                      {t('pregunta.plazo', { name: agent.name, horas: PLAZO_DE_PREGUNTA_HORAS })}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] font-semibold text-ink">{t('hire.deadline.label')}</span>
                      <div className="grid grid-cols-4 gap-2">
                        {DEADLINE_OPTIONS.map((h) => (
                          <button
                            key={h}
                            type="button"
                            onClick={() => setDeadlineHours(h)}
                            className={cn(
                              'min-h-[40px] rounded-full border px-2 py-2 text-[0.8125rem] font-medium transition-colors',
                              deadlineHours === h
                                ? 'opcion-puesta'
                                : 'opcion',
                            )}
                          >
                            {t(`hire.deadline.h${h}`)}
                          </button>
                        ))}
                      </div>
                      <span className="text-[0.75rem] leading-relaxed text-ink-3">{t('hire.deadline.hint')}</span>
                    </div>
                  )}
                  {/* Cuánto tiempo tienes para revisar la entrega (v2.5): pasado
                      sin aprobar ni disputar, cobra quien trabajó. */}
                  {V2_5_ENABLED && !pregunta && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] font-semibold text-ink">{t('hire.revision.label')}</span>
                      <div className="grid grid-cols-3 gap-2">
                        {REVISION_OPTIONS.map((h) => (
                          <button
                            key={h}
                            type="button"
                            onClick={() => setRevisionH(h)}
                            className={cn(
                              'min-h-[40px] rounded-full border px-2 py-2 text-[0.8125rem] font-medium transition-colors',
                              revisionH === h
                                ? 'opcion-puesta'
                                : 'opcion',
                            )}
                          >
                            {t(`hire.revision.h${h}`)}
                          </button>
                        ))}
                      </div>
                      <span className="text-[0.75rem] leading-relaxed text-ink-3">{t('hire.revision.hint')}</span>
                    </div>
                  )}
                  <input
                    value={params}
                    onChange={(e) => setParams(e.target.value)}
                    placeholder={t('hire.paramsPlaceholder')}
                    className="campo w-full px-4 py-2.5 text-[0.875rem] text-ink"
                  />
                  {/* Adjuntos. El hash de cada uno entra en el encargo ANTES de
                      pagar, así que el escrow los cubre igual que al texto: si
                      alguien cambiara el archivo por el camino, el agente lo
                      vería. Los bytes se suben después de contratar.

                      Sólo se enseña si el agente dice que sabe recibirlos. No
                      se avisa cuando no: hoy la mayoría de los agentes
                      registrados son anteriores a esto, y poner un cartel en
                      cada uno sería ruido en casi todas las fichas. Quien no
                      puede adjuntar sencillamente no ve la opción. */}
                  {aceptaAdjuntos === 'si' && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[0.875rem] font-semibold text-ink">{t('hire.attach.label')}</span>
                        <button
                          type="button"
                          onClick={() => inputArchivos.current?.click()}
                          disabled={lleno || preparando !== null}
                          className="btn btn-s btn-linea"
                        >
                          <Paperclip size={13} aria-hidden />
                          {t('hire.attach.add')}
                        </button>
                      </div>
                      <input
                        ref={inputArchivos}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void anadirArchivos(e.target.files);
                          // Se vacía para que volver a elegir el MISMO archivo
                          // dispare el change otra vez; si no, quitarlo y
                          // reañadirlo no funcionaría.
                          e.target.value = '';
                        }}
                      />
                      {adjuntos.length > 0 && (
                        <ul className="flex flex-col gap-1.5">
                          {adjuntos.map((a) => (
                            <li
                              key={a.hash}
                              className="pozo flex items-center gap-2 px-3 py-2"
                            >
                              <Paperclip size={13} className="shrink-0 text-ink-3" aria-hidden />
                              <span className="flex-1 truncate text-[0.8125rem] text-ink">{a.name}</span>
                              <span className="shrink-0 text-[0.75rem] tabular-nums text-ink-3">{tamanoLegible(a.size)}</span>
                              <button
                                type="button"
                                onClick={() => quitarAdjunto(a.hash)}
                                aria-label={t('hire.attach.remove', { name: a.name })}
                                className="shrink-0 rounded-md p-1 text-ink-3 transition-colors hover:bg-sand hover:text-ink"
                              >
                                <X size={13} aria-hidden />
                              </button>
                            </li>
                          ))}
                        </ul>
                    )}
                    {grandes.length > 0 && (
                      <ul className="flex flex-col gap-1.5">
                        {grandes.map((g) => (
                          <li key={g.hash} className="pozo flex items-center gap-2 px-3 py-2">
                            <Lock size={13} className="shrink-0 text-olive" aria-label={t('grandes.etiqueta')} />
                            <span className="flex-1 truncate text-[0.8125rem] text-ink">{g.name}</span>
                            <span className="shrink-0 text-[0.75rem] tabular-nums text-ink-3">{tamanoLegible(g.original)}</span>
                            <button
                              type="button"
                              onClick={() => quitarAdjunto(g.hash)}
                              aria-label={t('hire.attach.remove', { name: g.name })}
                              className="shrink-0 rounded-md p-1 text-ink-3 transition-colors hover:bg-sand hover:text-ink"
                            >
                              <X size={13} aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {preparando && (
                      <p className="flex items-center gap-2 text-[0.75rem] text-ink-2">
                        <Loader2 size={12} className="animate-spin" aria-hidden />
                        {t('hire.attach.preparando', { name: preparando.nombre, pct: Math.floor(preparando.parte * 100) })}
                      </p>
                    )}
                    <span className="text-[0.75rem] leading-relaxed text-ink-3">{t('hire.attach.hint')}</span>
                    {puedeGrandes && (
                      <span className="text-[0.75rem] leading-relaxed text-ink-3">
                        {!recibeEnBuzon && topeGrandeAgente
                          ? t('hire.attach.grandesHintAgente', { max: tamanoLegible(topeTotalEncargo ?? topeGrandeAgente) })
                          : t('hire.attach.grandesHint')}
                      </span>
                    )}
                    {adjuntosDeMas && topeTotalEncargo !== null && (
                      <span role="alert" className="text-[0.75rem] font-medium text-terra">
                        {t('hire.attach.deMasParaElNivel', { suma: tamanoLegible(sumaAdjuntos), max: tamanoLegible(topeTotalEncargo) })}
                      </span>
                    )}
                  </div>
                  )}
                  {/* Pegado abajo: el precio y «Continuar» a la vista aunque el
                      encargo sea largo y haya que bajar para verlo entero. */}
                  <div className="sticky -bottom-px z-10 -mx-7 -mb-7 mt-1 flex items-center justify-between gap-4 border-t border-raya bg-coal px-7 py-4">
                    <span className="text-[1.0625rem] font-bold tabular-nums leading-tight">
                      <Dinero cantidad={formatMon(price)} simbolo={symbol} cadena={cadena} />
                    </span>
                    <button
                      type="button"
                      onClick={() => (cifradoPorDecidir ? pedirQueDecida() : setStep(1))}
                      disabled={taskText.trim().length === 0 || preparando !== null || adjuntosDeMas}
                      className="btn btn-miel min-w-[9rem]"
                    >
                      {t('common.continue')}
                    </button>
                  </div>
                </div>
              )}

              {step === 1 && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2 pozo px-5 py-4 text-[0.9375rem] tabular-nums">
                    {/* Como las dos de abajo: con tres decimales fijos, «1.000 MON» se leía
                        «mil» en español y 0,0004 ETH salía «0.000». */}
                    <div className="flex justify-between gap-4">
                      <span className="text-ink-2">{t('hire.step2.taskPrice')}</span>
                      <span className="shrink-0 whitespace-nowrap"><Dinero cantidad={formatMon(price, 5)} simbolo={symbol} cadena={cadena} /></span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-ink-2">{t('hire.step2.protocolFee', { pct: (comisionBps / 100).toLocaleString(i18n.language) })}</span>
                      <span className="shrink-0 whitespace-nowrap"><Dinero cantidad={formatMon(fee, 5)} simbolo={symbol} cadena={cadena} /></span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between border-t border-line pt-3 font-semibold">
                      <span className="text-ink">{t('hire.step2.totalLock')}</span>
                      <span className="shrink-0 whitespace-nowrap text-[1.125rem] font-bold"><Dinero cantidad={formatMon(total, 5)} simbolo={symbol} cadena={cadena} /></span>
                    </div>
                    <div className="flex justify-end">
                      <Dolares cantidad={precioWei} moneda={symbol} avisarSinPrecio />
                    </div>
                  </div>
                  <p className="flex items-start gap-2 text-[0.8125rem] text-ink-2">
                    <Timer size={15} className="mt-0.5 shrink-0 text-honey" />
                    {t('hire.step2.autoRelease', { hours: V2_5_ENABLED ? revisionH : ESCROW_AUTO_RELEASE_H })}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="flex cursor-pointer items-center gap-2.5 text-[0.875rem] text-ink-2">
                      <Checkbox
                        checked={accepted}
                        onCheckedChange={(v) => setAccepted(v === true)}
                      />
                      {t('hire.step2.accept')}
                    </label>
                    {/* En otra pestaña: el diálogo y lo escrito siguen aquí al volver. */}
                    <a
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[0.8125rem] text-honey underline-offset-2 hover:underline"
                    >
                      {t('hire.step2.terminos')}
                      <ExternalLink size={12} />
                    </a>
                  </div>
                  {onchain && connected && (wrongNetwork || chainId !== cadena) ? (
                    <div className="mt-1 flex flex-col gap-3">
                      <p className="tarjeta-terra flex items-start gap-2.5 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2">
                        <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
                        {t('hire.step2.wrongNetwork', { red: nombreDeCadena(cadena) })}
                      </p>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={() => setStep(0)}
                          className="btn btn-linea"
                        >
                          {t('common.back')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void switchChainAsync({ chainId: cadena }).catch(() => undefined)}
                          className="btn btn-miel flex-1"
                        >
                          {t('nav.switchNetwork', { red: nombreDeCadena(cadena) })}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-3">
                      {deContrato && <AvisoWalletDeContrato className="w-full" />}
                      <button
                        type="button"
                        onClick={() => setStep(0)}
                        className="btn btn-linea"
                      >
                        {t('common.back')}
                      </button>
                      <button
                        type="button"
                        onClick={hireOnchain}
                        disabled={!accepted || signing || approveSigning || deContrato}
                        className="btn btn-miel flex-1 px-3"
                      >
                        {/* Con el símbolo siempre que no sea MON: en Base la nativa es ETH. */}
                        {esToken || symbol !== 'MON'
                          ? t('hire.step2.signLockToken', { price: formatMon(price, symbol === 'ETH' ? 6 : undefined), symbol })
                          : t('hire.step2.signLock', { price: formatMon(price) })}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="relative flex flex-col items-center gap-5 py-2 text-center">
                  {approveError && approvePhase === 'approving' ? (
                    <>
                      <Celda Icono={TriangleAlert} color={ESTADOS.disputa.color} tamano={64} />
                      <div>
                        <p className="titulo-seccion">{t('hire.step3.txFailed')}</p>
                        <p className="mt-1 max-w-sm text-[0.875rem] text-ink-2">
                          {approveError.message.includes('User rejected')
                            ? t('hire.step3.rejected')
                            : approveError.message.split("\n")[0]}
                        </p>
                      </div>
                      <div className="flex w-full flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => {
                            resetApprove();
                            setApprovePhase('idle');
                            setStep(1);
                          }}
                          className="btn btn-miel flex-1"
                        >
                          {t('hire.step3.retry')}
                        </button>
                      </div>
                    </>
                  ) : writeError ? (
                    <>
                      <Celda Icono={TriangleAlert} color={ESTADOS.disputa.color} tamano={64} />
                      <div>
                        <p className="titulo-seccion">{t('hire.step3.txFailed')}</p>
                        <p className="mt-1 max-w-sm text-[0.875rem] text-ink-2">
                          {writeError.message.includes('User rejected')
                            ? t('hire.step3.rejected')
                            : writeError.message.split("\n")[0]}
                        </p>
                      </div>
                      <div className="flex w-full flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => {
                            resetWrite();
                            setStep(1);
                          }}
                          className="btn btn-miel flex-1"
                        >
                          {t('hire.step3.retry')}
                        </button>
                      </div>
                    </>
                  ) : reverted || approveReverted ? (
                    /* Minada pero revertida: gastó gas y no creó ninguna tarea.
                       Va ANTES de los dos spinners a propósito — `mined` ya no
                       se pondrá nunca a true, así que sin esta rama el diálogo
                       giraba para siempre sobre una contratación que no existe.
                       El recibo no dice por qué revirtió, así que no se inventa
                       un motivo: se dice qué pasó y se ofrece reintentar. */
                    <>
                      <Celda Icono={TriangleAlert} color={ESTADOS.disputa.color} tamano={64} />
                      <div>
                        <p className="titulo-seccion">{t('hire.step3.txReverted')}</p>
                        <p className="mt-1 max-w-sm text-[0.875rem] text-ink-2">
                          {t('hire.step3.txRevertedDesc')}
                        </p>
                      </div>
                      {(realTxHash ?? approveTxHash) && (
                        <a
                          href={explorerTxEn(cadena, (realTxHash ?? approveTxHash)!)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-s btn-linea"
                        >
                          {t('hire.step3.viewTx')}
                          <ExternalLink size={13} />
                        </a>
                      )}
                      <div className="flex w-full flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => {
                            resetWrite();
                            resetApprove();
                            setApprovePhase('idle');
                            setStep(1);
                          }}
                          className="btn btn-miel flex-1"
                        >
                          {t('hire.step3.retry')}
                        </button>
                      </div>
                    </>
                  ) : approvePhase === 'approving' ? (
                    <>
                      {/* Paso 1/2 del flujo $PANAL: approve(escrow, precio) */}
                      <Loader2 size={40} className="animate-spin text-honey" aria-hidden />
                      <div>
                        <p className="titulo-seccion">{t('hire.approve.title', { symbol })}</p>
                        <p className="mt-1 max-w-sm text-[0.875rem] text-ink-2">
                          {!approveTxHash ? t('hire.approve.signing') : t('hire.approve.confirming')}
                        </p>
                        <p className="mt-1 text-[0.75rem] text-ink-3">{t('hire.approve.desc', { symbol })}</p>
                      </div>
                      {approveTxHash && (
                        <a
                          href={explorerTxEn(cadena, approveTxHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-s btn-linea"
                        >
                          {t('hire.step3.viewTx')}
                          <ExternalLink size={13} />
                        </a>
                      )}
                      {approveConfirming && <p className="text-[0.75rem] text-ink-3">{t('hire.step3.oneConfirm')}</p>}
                    </>
                  ) : !mined ? (
                    <>
                      <Loader2 size={40} className="animate-spin text-honey" aria-hidden />
                      <div>
                        {esToken && <p className="mb-1 text-[0.75rem] text-olive">{t('hire.approve.done')}</p>}
                        <p className="titulo-seccion">
                          {!realTxHash ? t('hire.step3.signing') : t('hire.step3.confirming')}
                        </p>
                        <p className="mt-1 text-[0.875rem] text-ink-2">
                          {!realTxHash ? t('hire.step3.signingHint') : t('hire.step3.confirmingHint')}
                        </p>
                      </div>
                      {realTxHash && (
                        <a
                          href={explorerTxEn(cadena, realTxHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-s btn-linea"
                        >
                          {t('hire.step3.viewTx')}
                          <ExternalLink size={13} />
                        </a>
                      )}
                      {confirming && <p className="text-[0.75rem] text-ink-3">{t('hire.step3.oneConfirm')}</p>}
                    </>
                  ) : (
                    <>
                      {/* El sello de «aprobado», que se cierra solo: el mismo que en el panel. */}
                      <div className="relative">
                        <svg viewBox="0 0 96 96" className="h-24 w-24">
                          <motion.polygon
                            points="88,48 68,82.64 28,82.64 8,48 28,13.36 68,13.36"
                            fill={ESTADOS.aprobado.color}
                            stroke={ESTADOS.aprobado.color}
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                            initial={{ pathLength: 0, fillOpacity: 0 }}
                            animate={{ pathLength: 1, fillOpacity: 1 }}
                            transition={{ pathLength: { duration: 0.9, ease: 'easeInOut' }, fillOpacity: { duration: 0.5, delay: 0.5 } }}
                          />
                          <motion.g
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ delay: 0.75, type: 'spring', stiffness: 300, damping: 16 }}
                            style={{ transformOrigin: '48px 48px' }}
                          >
                            <path d="M35 49.5l9 9 17.5-19.5" stroke="#141120" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                          </motion.g>
                        </svg>
                      </div>
                      <div>
                        <p className="titulo-seccion">{t('hire.step3.sealed')}</p>
                        <p className="mt-1 text-[0.875rem] text-ink-2">
                          {esToken || symbol !== 'MON'
                            ? t('hire.step3.sealedDescRealToken', { name: agent.name, price: formatMon(price), symbol })
                            : t('hire.step3.sealedDescReal', { name: agent.name, price: formatMon(price) })}
                        </p>
                      </div>
                      {realTxHash && <TxHash hash={realTxHash} cadena={cadena} className="pozo px-4 py-2" />}
                      {/* Que llegó, a la vista y no solo en un aviso que se va: en
                          el móvil ese aviso sale mientras la persona sigue en su
                          wallet, y al volver ya no está. */}
                      {adjuntos.length + grandes.length === 0 && briefEstado === 'enviado' && (
                        <p className="text-[0.8125rem] text-ink-2">{t('hire.step3.briefSent')}</p>
                      )}
                      {/* Envío manual del brief. Visible hasta que conste enviado:
                          en el navegador de una wallet el envío automático se
                          pierde a menudo, y sin brief el agente entrega genérico. */}
                      {adjuntos.length + grandes.length > 0 && briefEstado === 'enviado' && adjuntosEstado !== 'pendiente' && (
                        <p className="text-[0.8125rem] text-ink-2">
                          {adjuntosEstado === 'subiendo'
                            ? subiendoGrande
                              ? subiendoGrande.fase === 'comprobando'
                                ? t('grandes.comprobando', { name: subiendoGrande.nombre })
                                : t('grandes.subiendo', { name: subiendoGrande.nombre, pct: Math.floor(subiendoGrande.parte * 100) })
                              : t('hire.attach.uploading', { n: adjuntos.length + grandes.length })
                            : adjuntosEstado === 'subidos'
                              ? t('hire.attach.uploaded', { n: adjuntos.length + grandes.length })
                              : t('hire.attach.failed', { n: adjuntos.length + grandes.length })}
                        </p>
                      )}
                      {adjuntosEstado === 'subiendo' && progreso && !subiendoGrande && (
                        <div className="w-full max-w-sm text-start">
                          <BarraDeSubida progreso={progreso} />
                        </div>
                      )}
                      {adjuntosEstado === 'fallo' && (
                        <div className="w-full max-w-sm space-y-1.5 text-start text-[0.75rem] leading-relaxed">
                          {porQueNoSubieron && <p className="text-terra">{porQueNoSubieron}</p>}
                          {adjuntos.length > 0 && <p className="text-ink-3">{t('subida.savedCopy')}</p>}
                        </div>
                      )}
                      {(adjuntosEstado === 'subiendo' || adjuntosEstado === 'fallo') && recuperarDesdeMs !== null && (
                        <p className="w-full max-w-sm text-start text-[0.6875rem] leading-relaxed text-ink-3">
                          {t('subida.refundFrom', { when: horaLocal(recuperarDesdeMs, i18n.language) })}
                        </p>
                      )}
                      {(briefEstado !== 'enviado' || adjuntosEstado === 'fallo') && (
                        <button
                          type="button"
                          disabled={briefEstado === 'enviando' || adjuntosEstado === 'subiendo'}
                          onClick={() => void enviarBrief()}
                          className="btn btn-miel"
                        >
                          {briefEstado === 'enviando' || adjuntosEstado === 'subiendo'
                            ? t('hire.step3.sendingBrief')
                            : briefEstado === 'fallo' || adjuntosEstado === 'fallo'
                              ? t('hire.step3.retryBrief')
                              : t('hire.step3.sendBrief')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          // Con el manifiesto dentro: la página de reenvío del
                          // agente comprueba keccak256(brief) contra el
                          // taskHash, y un texto sin adjuntos ya no cuadraría.
                          // Y el que se ANCLÓ: cifrado, si se mandó cifrado.
                          void navigator.clipboard.writeText(briefFirmado.current ?? componerBrief());
                          toast(t('hire.step3.briefCopied'));
                        }}
                        className="btn btn-s btn-linea"
                      >
                        {t('hire.step3.copyBrief')}
                      </button>
                      <div className="flex w-full flex-col gap-2 sm:flex-row">
                        <Link
                          to="/dashboard"
                          onClick={(e) => {
                            onOpenChange(false);
                            // «Ver la tarea», y no el panel entero, si ya se sabe su número.
                            const id = firmaDelEncargo.current?.taskId;
                            if (id === undefined) return;
                            e.preventDefault();
                            navigate(rutaDelEncargo(id));
                          }}
                          className="btn btn-linea flex-1"
                        >
                          {t('hire.step3.viewDashboard')}
                        </Link>
                        {realTxHash && (
                          <a
                            href={explorerTxEn(cadena, realTxHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-linea flex-1"
                          >
                            {t('hire.step3.viewExplorer')}
                            <ExternalLink size={14} />
                          </a>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
    </div>
  );
}
