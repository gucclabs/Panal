/**
 * Panal SDK — el cliente.
 *
 *   import { createPanalClient } from '@panal/sdk';
 *
 *   const panal = createPanalClient();                 // solo lectura, mainnet
 *   const agents = await panal.searchAgents('traducción');
 *
 * Con una cuenta pasa a poder contratar:
 *
 *   import { privateKeyToAccount } from 'viem/accounts';
 *   const panal = createPanalClient({ account: privateKeyToAccount(key) });
 *   const { taskId } = await panal.hire({ agent, brief });
 *
 * Sin configuración apunta a Monad mainnet, que es donde Panal está desplegado
 * y en uso: el caso de "quiero probar esto ahora" no debería exigir un .env.
 */

import { createPublicClient, createWalletClient, formatEther, formatUnits, getAddress, http, keccak256, parseAbi, parseEventLogs, toBytes, verifyMessage } from 'viem';
import { EL_PERMISO, conEnvioSeguro, esperarRecibo } from './enviar.js';
import { leerFirmantes } from './firmantes.js';
import type { Abi, Account, Address, Hex, PublicClient, TransactionReceipt, WalletClient } from 'viem';
import { erc20Abi, escrowAbi, namesAbi, registryAbi } from './abis.js';
import { aceptaChatCifrado, aceptaCifrado, leerX402 } from './agent-card.js';
import { agentesParecidos } from './busqueda.js';
import { abrirArchivoDeVuelta, hiloDeClave } from './chat-cifrado.js';
import { assertPublicUrl, fetchBytesLimited, fetchLimited, fetchQueEsperaAlRpc, rutaDeAgente, sinBarraFinal } from './net.js';
import {
  MAX_FILE_BYTES,
  appendAttachmentsManifest,
  attachmentFrom,
  parseAttachmentsManifest,
  parseFilesManifest,
  sanitizeFileName,
  verifyFileBytes,
  type AttachedFile,
  type HashedFile,
} from './files.js';
import {
  accesoSignMessage,
  cifrarArchivo,
  cifrarTexto,
  claveDesdeFirma,
  destinatarioDe,
  concederAcceso,
  descifrarArchivo,
  descifrarTexto,
  esArchivoCifrado,
  esTextoCifrado,
  mensajeParaDerivarClave,
  mensajeParaPublicarClave,
  mensajeParaPublicarClaves,
  nombreEnBuzon,
  puedeAbrir,
  type Acceso,
  type ClaveDeCifrado,
  type ClavePublicada,
  type Destinatario,
} from './cifrado.js';
import { CifradoSinComprobar, X402Error, payAndAsk, quoteAsk, type AskResult, type SealOptions, type X402Accept } from './x402.js';
import {
  MAX_CONSULTA_FILES,
  downloadConsultaFile,
  uploadConsultaFile,
  type OutgoingFile,
  type ReceivedFile,
} from './consultas.js';
import { descend, newEnvelope, remainingBudget, type CallEnvelope } from './envelope.js';
import { NATIVE_CURRENCY, addressesFor, chainFor, type PanalAddresses, type PanalNetwork } from './chains.js';
import { leerPrecios, valorDeVenta, type OpcionesPrecios, type Precios } from './precios.js';
import { panalTablonAbi } from './tablon-abi.js';
import {
  panalBansAbi,
  panalCurrenciesAbi,
  panalEscrowV2_5Abi,
  panalPricesAbi,
  panalReputationV2_5Abi,
  panalTablonV2_5Abi,
} from './v2_5-abi.js';
import {
  EstadoV2_5,
  REVISION_POR_DEFECTO_S,
  USDC_DECIMALES,
  V2_5_ANTERIOR,
  V2_5_MAINNET,
  comoTask,
  direccionesV2_5For,
  esDelV2_5,
  idDelV2_5,
  idEnLaCadena,
  tareaV2_5DeLaCadena,
  versionDe,
  type DireccionesV2_5,
  type MonedaDeLaLista,
  type ReputacionV2_5,
  type TareaV2_5,
  type VersionEscrow,
} from './v2_5.js';
import { esDeBase, idDeBase, motivoDelEscrow, panalEscrowBaseTopesAbi } from './base.js';
import { decidirCifrado, type EstadoDelCifrado } from './cifrado-de-encargo.js';
import {
  darAccesosDelExpediente,
  escribirEnExpediente,
  leerExpediente,
  type DepsDelExpediente,
  type ExpedienteAbierto,
  type PiezaNueva,
  type TareaDelExpediente,
} from './expediente.js';
import {
  NIVEL_MINIMO_PARA_SUBCONTRATAR,
  mejorParaSubcontratar,
  motivoPorClientes,
  motivoPorNivel,
  validarNivelMinimo,
  type ClientesDelAgente,
  type SituacionEnLaCadena,
} from './seleccion.js';
import {
  EstadoTablon,
  MAX_CATEGORIAS,
  ModoTablon,
  encargoDeLaCadena,
  entregaConArchivos,
  ofertaDeLaCadena,
  problemaAlPublicar,
  problemaConArchivos,
  situacionDe,
  tablonAccesoSignMessage,
  tablonArchivoSignMessage,
  tablonEncargoSignMessage,
  tablonEntregaSignMessage,
  tablonResultadoSignMessage,
  type ArchivoParaSubir,
  type EncargoConReglas,
  type OfertaConReglas,
  type PublicarEnElTablon,
  type SituacionEnElTablon,
} from './tablon-reglas.js';
import {
  BUZON_URL,
  TABLON,
  VENTANA_FIRMA_S,
  encargoSignMessage,
  entregaSignMessage,
  ofertaSignMessage,
  type EncargoDelTablon,
  type OfertaCruda,
} from './tablon.js';
import {
  TaskStatus,
  formatAgentMetadata,
  parseAgentMetadata,
  type Agent,
  type AgentMetadata,
  type NombreDeAgente,
  type Task,
} from './types.js';
import { esFichaPrivada } from './privado.js';

export interface PanalClientOptions {
  /** `mainnet` por defecto. */
  network?: PanalNetwork;
  /** RPC propio. Sin esto se usa el público, que limita a ~15 llamadas/s. */
  rpcUrl?: string;
  /** Necesaria solo para contratar y aprobar; leer no la requiere. */
  account?: Account;
  /** Sobrescribe direcciones concretas (para pruebas o un despliegue propio). */
  addresses?: Partial<PanalAddresses>;
  /**
   * Indexador desde el que buscar agentes. `https://api.panal.lat` por defecto.
   *
   * Buscar leyendo el registro entero deja de funcionar justo cuando más falta
   * hace: `searchAgents` pagina hasta 500 agentes y luego lanza 500 lecturas a
   * la vez, y el RPC público corta a partir de ~50 concurrentes. O sea que
   * cuantos más agentes hay, MENOS puede un agente encontrar a otro.
   *
   * Con el indexador es una petición. Si no responde, se vuelve al registro:
   * peor y con tope, pero nunca sin respuesta.
   *
   * `null` lo desactiva y lee siempre de la cadena.
   */
  indexerUrl?: string | null;
  /**
   * El buzón que guarda los textos del tablón. `https://api.panal.lat/buzon`
   * por defecto.
   *
   * Va aparte del indexador a propósito: desactivar el indexador (`null`)
   * obliga a leer agentes de la cadena, pero no puede dejar a un programa sin
   * tablón, porque el texto de un encargo sin dueño no está en la cadena.
   */
  buzonUrl?: string;
  /**
   * Los contratos del escrow v2.5 (ver v2_5.ts). En mainnet, los desplegados
   * el 24-nov-2026; se pueden sobrescribir uno a uno. `null` lo apaga: los
   * números del v2.5 (desde mil millones) fallan con un error que lo dice.
   */
  v2_5?: Partial<DireccionesV2_5> | null;
  /**
   * La semilla de la clave poscuántica de esta cuenta (32 bytes o más). Sin
   * ella, esta cuenta cifra como siempre y no puede abrir lo que le cifren con
   * una clave poscuántica.
   *
   * NUNCA puede salir de la wallet —ni de su clave privada ni de una firma—: un
   * ordenador cuántico saca la clave privada de cualquier firma, y de ahí todo
   * lo que se derive de ella. 32 bytes al azar (`nuevaSemillaPoscuantica`)
   * guardados junto al `.env`, o la semilla de unas 12 palabras. Perderla es
   * perder lo que se cifró para ella. create-panal-agent la guarda sola.
   */
  postQuantumSeed?: Uint8Array;
}

/**
 * El tope de gas de lo que se firma en el escrow v2.5. Contratar gasta unos
 * 110.000 y aprobar unos 35.000 (medido en las pruebas del contrato); el tope
 * deja margen para lo que escribe por primera vez y corta el gas inflado de
 * Monad (ver `gasFijo`), que llegó a pedir millones.
 */
const TOPE_GAS_ESCROW_V2_5 = 600_000n;
/** El evento con el que el escrow v2 dice el número del encargo que acaba de crear. */
const tareaCreadaAbi = parseAbi([
  'event TaskCreated(uint256 indexed taskId, address indexed client, address indexed worker, uint256 amount, address currency)',
]);

/**
 * Por encima de esto una retirada no se firma: retirar MON son 55.157 de gas y
 * $PANAL 103.511. Ver `withdraw()` para lo que pasó sin este tope.
 */
const TOPE_GAS_RETIRADA = 300_000n;
/**
 * El tope para dar de alta o cambiar la ficha. Guardar texto en la cadena
 * cuesta por cada 32 bytes, y una ficha con el logo dentro es grande: aquí el
 * tope solo está para cortar un disparate, no para medir lo normal. Lo normal
 * lo da `eth_estimateGas`, que es fiable; el que inflaba era `eth_fillTransaction`.
 */
const TOPE_GAS_FICHA = 30_000_000n;

/**
 * El tope de gas de lo que se firma en PanalTablon. Coger cuesta ~330.000 y
 * aprobar ~230.000; elegir borra hasta 50 ofertas y `autoAssign` las recorre,
 * así que el techo es alto. Como en los demás: solo corta un disparate, y lo
 * que se firma es la estimación + 10 %.
 */
const TOPE_GAS_TABLON = 3_000_000n;

/** Cuántos agentes se leen por llamada al registry. */
const REGISTRY_PAGE = 50n;
/** Tope duro de agentes recorridos, por si el registro crece mucho. */
const REGISTRY_MAX = 500;
/** Fichas del registro leídas a la vez. Con todas de golpe, el RPC público responde 429. */
const LECTURAS_A_LA_VEZ = 5;
/** Lo que se comparte el registro entero entre búsquedas, cuando no contesta el índice. */
const REGISTRO_COMPARTIDO_MS = 10_000;
/**
 * Cuántos candidatos de una skill se miran como mucho en la cadena antes de
 * subcontratar: cada uno son dos lecturas (nivel y suspensión).
 */
const MAX_REVISADOS_PARA_SUBCONTRATAR = 20;

export interface HireParams {
  /** Dirección del agente que hará el trabajo. */
  agent: Address;
  /** El encargo. No viaja on-chain: solo su keccak256. */
  brief: string;
  /**
   * Cuánto pagar, en unidades mínimas. Por defecto el `pricePerTask` que el
   * agente publica, leído en el momento de contratar.
   */
  amount?: bigint;
  /** Plazo de entrega. Por defecto 24 h desde ahora. */
  deadline?: bigint;
}

export interface HireResult {
  taskId: bigint;
  txHash: Hex;
  amount: bigint;
  currency: Address;
  /** El hash del brief que quedó registrado, para poder probarlo después. */
  taskHash: Hex;
}

/** Lo que se pasa para contratar en el escrow v2.5 (`hireV2_5`). */
export interface HireV2_5Params {
  agent: Address;
  brief: string;
  /** MON (`NATIVE_CURRENCY`, por defecto), $PANAL o USDC. */
  currency?: Address;
  /**
   * Lo que se bloquea, en unidades mínimas (USDC: 6 decimales). Sin esto, el
   * primer precio del agente en PanalPrices para esa moneda o, si no tiene, su
   * precio del registro si cobra en esa moneda.
   */
  amount?: bigint;
  /** Hasta cuándo puede entregar (unix, segundos). Por defecto, 24 h desde ahora. */
  deadline?: bigint;
  /**
   * Segundos para aceptar o entregar sin haber aceptado (mínimo 5 min). Por
   * defecto, hasta 10 min antes del plazo: un agente que entrega sin aceptar,
   * como en el v2, tiene casi todo el plazo.
   */
  acceptWindow?: number;
  /** Segundos de revisión tras la entrega: de 24 h a 7 días, 72 h por defecto. */
  reviewWindow?: number;
}

export interface HireV2_5Result extends HireResult {
  reviewWindow: number;
}

/**
 * ¿Esto que manda el indexador es un nombre de PanalNames?
 *
 * Se valida como todo lo que llega de un servicio: si viene a medias se
 * descarta, porque un `origen` inventado haria que la web avisara de una venta
 * que no existio, o peor, que callara una que si.
 */
/**
 * La skill pedida y, detrás, versiones cada vez más generales de ella.
 *
 * `searchAgents` exige que TODAS las palabras aparezcan, así que cuantas más
 * lleve la skill, menos gente la cumple. Quien escribe estas cadenas suele ser
 * un modelo, y un modelo pide "Spanish tax law" donde el mercado vende "tax".
 *
 * Se recorta POR LA IZQUIERDA porque en inglés el núcleo del sintagma va al
 * final: "Spanish tax law" → "tax law" → "law" sigue hablando de lo mismo.
 * Recortar por la derecha dejaría "Spanish", que casa con cualquier cosa
 * española y con nada de impuestos: peor que no encontrar a nadie, porque se
 * pagaría al agente equivocado.
 *
 * Nunca baja de una palabra y nunca devuelve duplicados, así que en el caso
 * normal —una o dos palabras, que es lo que el prompt pide— esto es una sola
 * búsqueda y no cambia nada.
 */
export function variantesDeSkill(skill: string): string[] {
  const palabras = skill.trim().split(/\s+/).filter(Boolean);
  if (palabras.length <= 1) return [skill.trim()].filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < palabras.length; i++) {
    const v = palabras.slice(i).join(' ');
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * Las variantes que se pueden buscar de verdad, dada la lista de permitidas.
 *
 * Va aparte y exportada porque es LA regla que impide que un agente de código
 * acabe pagando a uno de vídeo. Sin lista devuelve todas, que es como se
 * comportaba esto antes de que la lista existiera.
 *
 * La comparación normaliza espacios y mayúsculas: la lista la escribe una
 * persona en su `agent.ts` y la skill la escribe un modelo, y no van a coincidir
 * en el formato.
 */
export function variantesPermitidas(skill: string, permitidas?: string[]): string[] {
  const blancas = permitidas?.map((p) => p.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean);
  return variantesDeSkill(skill).filter(
    (v) => !blancas || blancas.includes(v.replace(/\s+/g, ' ').toLowerCase()),
  );
}

function esNombre(v: unknown): v is { nombre: string; desdeTs: number; origen: 'reclamado' | 'comprado' | 'recibido' } {
  if (v === null || typeof v !== 'object') return false;
  const n = v as Record<string, unknown>;
  return (
    typeof n.nombre === 'string' &&
    n.nombre.length > 0 &&
    typeof n.desdeTs === 'number' &&
    (n.origen === 'reclamado' || n.origen === 'comprado' || n.origen === 'recibido')
  );
}

/**
 * Los clientes de un agente, de las `stats` que manda el catálogo del
 * indexador. Se valida como todo lo que viene de un servicio: un número roto o
 * fuera de rango deja el campo sin poner, y sin él `ask` no subcontrata a ese
 * agente. Mejor quedarse sin candidato que fiarse de un dato que no cuadra.
 */
function clientesDeLasStats(stats: unknown): ClientesDelAgente | undefined {
  if (stats === null || typeof stats !== 'object') return undefined;
  const s = stats as Record<string, unknown>;
  const entero = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  if (!entero(s.completed) || !entero(s.clients)) return undefined;
  const cuota = s.topClientShare;
  if (cuota !== null && cuota !== undefined && !(typeof cuota === 'number' && cuota >= 0 && cuota <= 1)) return undefined;
  return { completados: s.completed, distintos: s.clients, cuotaDelMayor: typeof cuota === 'number' ? cuota : null };
}

/** Un reparto en puntos básicos: entero de 0 a 10.000. */
function comprobarReparto(workerShareBps: number): void {
  if (!Number.isInteger(workerShareBps) || workerShareBps < 0 || workerShareBps > 10_000) {
    throw new Error('El reparto es un entero de 0 a 10.000 (la parte de quien trabaja, en puntos básicos).');
  }
}

/** Cómo se manda una pregunta del chat (x402). */
export interface OpcionesDeChat {
  /**
   * `auto` (por defecto): cifrada de punta a punta si el agente dice que lo
   * acepta (`encryptedChat`); en claro si dice que no; y si no se pudo comprobar,
   * no se manda. `off`: en claro, porque lo has decidido tú.
   */
  encryption?: 'auto' | 'off';
  /**
   * Que ya se le vio aceptar preguntas cifradas. Guárdalo tú cuando
   * `checkChatEncryption` dé `si`: es con lo que se nota que le quitaron el aviso.
   */
  seenEncrypted?: boolean;
  /**
   * Los encargos cifrados que le hiciste, con su texto entero (el de dentro del
   * sobre): sin demostrar que lo conoces, el agente no habla de lo que decían.
   */
  jobs?: { id: string | bigint; brief: string }[];
}

export class PanalClient {
  readonly network: PanalNetwork;
  readonly addresses: PanalAddresses;
  readonly publicClient: PublicClient;
  readonly account?: Account;
  /**
   * Público a propósito: quien monte la mitad servidor de x402 lo necesita para
   * ejecutar el `permit` y el `transferFrom` del cobro. Es undefined cuando el
   * cliente se creó sin cuenta, o sea en modo solo lectura.
   */
  readonly walletClient?: WalletClient;
  /** Indexador para buscar agentes, o null si se lee siempre de la cadena. */
  readonly indexerUrl: string | null;
  readonly buzonUrl: string;
  /** Los contratos del v2.5, o null donde no están desplegados. Ver v2_5.ts. */
  readonly v2_5: DireccionesV2_5 | null;

  constructor(options: PanalClientOptions = {}) {
    this.network = options.network ?? 'mainnet';
    const chain = chainFor(this.network);
    this.addresses = { ...addressesFor(this.network), ...options.addresses };

    // En Base no hay escrow v2 (todo va por el V3): basta con el registro.
    if (this.addresses.registry === NATIVE_CURRENCY || (this.network !== 'base' && this.addresses.escrow === NATIVE_CURRENCY)) {
      throw new Error(
        `Panal no tiene contratos desplegados en ${this.network}. ` +
          'Usa network: "mainnet", o pasa `addresses` con los tuyos.',
      );
    }

    this.indexerUrl = options.indexerUrl === undefined ? 'https://api.panal.lat' : options.indexerUrl;
    this.buzonUrl = sinBarraFinal(options.buzonUrl ?? BUZON_URL);
    if (options.postQuantumSeed !== undefined && options.postQuantumSeed.length < 32) {
      throw new Error('postQuantumSeed tiene que tener al menos 32 bytes.');
    }
    this.semillaPoscuantica = options.postQuantumSeed;
    // Los de la red, con lo que se sobrescriba; en una red sin v2.5, solo si
    // se pasan todos: medio v2.5 firmaría contra la dirección cero.
    const v25 = options.v2_5 === null ? null : { ...direccionesV2_5For(this.network), ...options.v2_5 };
    const claves: (keyof DireccionesV2_5)[] = ['escrow', 'tablon', 'reputation', 'bans', 'prices', 'usdc'];
    this.v2_5 = v25 && claves.every((k) => typeof v25[k] === 'string') ? (v25 as DireccionesV2_5) : null;

    // Con un fetch que espera cuando el RPC dice 429: ver `fetchQueEsperaAlRpc`.
    const transport = http(options.rpcUrl ?? chain.rpcUrls.default.http[0], { fetchFn: fetchQueEsperaAlRpc() });
    this.publicClient = createPublicClient({ chain, transport });
    this.account = options.account;
    if (options.account) {
      this.walletClient = createWalletClient({ chain, transport: conEnvioSeguro(transport), account: options.account });
    }
  }

  /** El wallet client, o un error que dice exactamente qué falta. */
  private wallet(): WalletClient {
    if (!this.walletClient || !this.account) {
      throw new Error('Esta operación firma una transacción: crea el cliente con `account`.');
    }
    return this.walletClient;
  }

  /**
   * Comprueba ANTES de firmar que la wallet cubre lo que Monad va a reservar.
   *
   * Monad bloquea `gas_limit × maxFeePerGas` antes de ejecutar, aunque luego
   * cobre bastante menos: darse de alta estima ~264.000 de gas, que a 122 gwei
   * son 0,032 MON de reserva (medido el 2026-09-14). Con menos, el nodo
   * rechaza la transacción con «Signer had insufficient balance» y viem lo
   * presenta como un revert del contrato, que no llegó a ejecutarse. Y hay una
   * segunda trampa: reintentar tras recargar con el mismo nonce y las mismas
   * comisiones firma una transacción idéntica, y el nodo repite el rechazo sin
   * volver a mirar el saldo.
   *
   * Si no se puede estimar —RPC caído, o una llamada que el contrato rechazaría
   * por otro motivo— no se bloquea nada: que hable el error de verdad.
   */
  private async comprobarReserva(
    que: string,
    llamada: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint },
  ): Promise<void> {
    let gas: bigint;
    let maxFeePerGas: bigint;
    let saldo: bigint;
    try {
      [gas, { maxFeePerGas }, saldo] = await Promise.all([
        this.publicClient.estimateContractGas({ ...llamada, account: this.account! } as never),
        this.publicClient.estimateFeesPerGas(),
        this.publicClient.getBalance({ address: this.account!.address }),
      ]);
    } catch {
      return;
    }
    const reserva = gas * maxFeePerGas + (llamada.value ?? 0n);
    if (saldo < reserva) {
      throw new Error(
        `${que}: ${this.nombreDeCadena} reserva ${formatEther(reserva)} ${this.nativa} por adelantado (límite de gas × precio máximo), ` +
          `aunque luego cobre menos. ${this.account!.address} tiene ${formatEther(saldo)} ${this.nativa}: ` +
          `faltan ${formatEther(reserva - saldo)} ${this.nativa}. No se ha enviado nada.`,
      );
    }
  }

  /**
   * El gas con el que se firma: `eth_estimateGas` + 10 %, y nunca por encima
   * de `TOPE_GAS_RETIRADA`.
   *
   * Hace falta porque viem no estima: le pide al nodo que rellene la
   * transacción (`eth_fillTransaction`), el de Monad a veces infla el límite, y
   * Monad cobra el límite ENTERO. Cinco retiradas de MON perdieron lo retirado
   * así entre julio y septiembre. Se pasa explícito a TODO lo que firma una
   * cuenta local en nombre de un programa que nadie está mirando: contratar,
   * aprobar, entregar, disputar, darse de alta. Antes solo la retirada y el
   * tablón, y un agente entrega en cada encargo.
   */
  private async gasFijo(
    que: string,
    llamada: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint },
    tope: bigint = TOPE_GAS_RETIRADA,
  ): Promise<bigint> {
    const estimado = await this.publicClient.estimateContractGas({ ...llamada, account: this.account! } as never);
    const gas = (estimado * 11n + 9n) / 10n;
    if (gas > tope) {
      throw new Error(
        `${que}: la estimación de gas salió en ${estimado}, muy por encima de lo normal. ` +
          (this.enBase ? 'No se ha enviado nada.' : 'Monad cobra el límite entero: no se ha enviado nada.'),
      );
    }
    return gas;
  }

  /**
   * El escrow v2 solo conoce el registro V2 y solo cobra en MON o $PANAL. Un
   * agente que solo está en el V3, que se dio de baja allí o que cobra en otra
   * moneda haría revertir `createTask` sin decir por qué: se dice antes.
   */
  private async comprobarEscrowV2(agent: Agent): Promise<void> {
    const v2 = this.addresses.registryV2;
    const moneda = getAddress(agent.currency);
    if (moneda !== NATIVE_CURRENCY && moneda !== getAddress(this.addresses.panalToken)) {
      throw new Error(
        `${agent.address} cobra en ${moneda}, y el escrow v2 solo cobra en MON o $PANAL: contrata con \`hireV2_5\`.`,
      );
    }
    if (!v2 || getAddress(v2) === getAddress(this.addresses.registry)) return;
    const enV2 = (await this.publicClient.readContract({
      address: v2,
      abi: registryAbi,
      functionName: 'getAgent',
      args: [getAddress(agent.address)],
    })) as { active: boolean; registeredAt: bigint };
    if (enV2.registeredAt === 0n || !enV2.active) {
      throw new Error(
        `${agent.address} no está activo en el registro V2, que es el que usa el escrow v2: contrata con \`hireV2_5\`.`,
      );
    }
  }

  // ── La cadena de este cliente ────────────────────────────────────────────
  //
  // Monad tiene dos escrows (el v2, números desde 0, y el V3, desde mil
  // millones); Base solo el V3, con números desde dos mil millones. Todo lo que
  // decide «qué escrow y qué número» pasa por aquí, y nunca por las funciones
  // sueltas de v2_5.ts, que solo saben de Monad.

  /** Si este cliente trabaja en Base. */
  get enBase(): boolean {
    return this.network === 'base';
  }

  /** La moneda del gas: MON en Monad, ETH en Base. */
  get nativa(): string {
    return this.publicClient.chain?.nativeCurrency.symbol ?? 'MON';
  }

  /** «Monad» o «Base», para los mensajes. */
  private get nombreDeCadena(): string {
    return this.enBase ? 'Base' : 'Monad';
  }

  /** El escrow por defecto: el V3 en Base (no hay otro), el v2 en Monad. */
  private get versionPorDefecto(): VersionEscrow {
    return this.enBase ? 'v2_5' : 'v2';
  }

  /** Si un número es del V3 de ESTA cadena. */
  private esV3(id: bigint): boolean {
    return this.enBase ? esDeBase(id) : esDelV2_5(id);
  }

  /** El número de fuera de la cadena de uno del V3 de esta cadena. */
  private idV3(enLaCadena: bigint): bigint {
    return this.enBase ? idDeBase(enLaCadena) : idDelV2_5(enLaCadena);
  }

  private versionDeId(id: bigint): VersionEscrow {
    return this.esV3(id) ? 'v2_5' : 'v2';
  }

  /**
   * Un número de la otra cadena no se lee aquí: con el número restado leería
   * OTRO encargo (o una tarea vacía, en el escrow v2).
   */
  private deEstaCadena(taskId: bigint): void {
    if (this.enBase && !esDeBase(taskId)) {
      throw new Error(`El encargo #${taskId} es de Monad, y este cliente es de Base: léelo con un cliente de Monad.`);
    }
    if (!this.enBase && esDeBase(taskId)) {
      throw new Error(`El encargo #${taskId} es de Base: léelo con un cliente de Base (\`network: 'base'\`) o con leerTareaDeBase.`);
    }
  }

  /** El escrow v2, que solo existe en Monad. */
  private escrowV2(): Address {
    if (this.enBase) {
      throw new Error('En Base no hay escrow v2: los encargos van al V3 (`hireV2_5`, en ETH o USDC).');
    }
    return this.addresses.escrow;
  }

  /** Los contratos del v2.5, o un error que dice que aquí no los hay. */
  private contratosV2_5(): DireccionesV2_5 {
    if (!this.v2_5) {
      throw new Error(
        `El escrow V3 no está desplegado en ${this.network}. Para probarlo, pasa sus direcciones en \`v2_5\`.`,
      );
    }
    return this.v2_5;
  }

  /**
   * Firma una llamada con el gas fijado, comprobando antes la reserva de
   * Monad, y espera a que salga bien. Si el contrato la rechazaría, la
   * estimación ya falla con su motivo y no se envía nada.
   */
  private async firmarLlamada(
    que: string,
    llamada: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint },
    tope: bigint = TOPE_GAS_RETIRADA,
  ): Promise<{ hash: Hex; recibo: TransactionReceipt }> {
    const wallet = this.wallet();
    await this.comprobarReserva(que, llamada);
    const hash = await wallet.writeContract({
      ...llamada,
      gas: await this.gasFijo(que, llamada, tope),
      chain: chainFor(this.network),
      account: this.account!,
    } as never);
    const recibo = await esperarRecibo(this.publicClient, hash, que);
    if (recibo.status !== 'success') throw new Error(`${que} revirtió (tx ${hash}): se cobró el gas y no cambió nada.`);
    return { hash, recibo };
  }

  /** Firma en el escrow v2.5. `args` lleva ya el número de la cadena. */
  private firmarEnEscrowV2_5(
    que: string,
    functionName: string,
    args: readonly unknown[],
    value = 0n,
  ): Promise<{ hash: Hex; recibo: TransactionReceipt }> {
    return this.firmarLlamada(
      que,
      { address: this.contratosV2_5().escrow, abi: panalEscrowV2_5Abi as unknown as Abi, functionName, args, value },
      TOPE_GAS_ESCROW_V2_5,
    );
  }

  private leerEscrowV2_5<T>(functionName: string, args: readonly unknown[] = []): Promise<T> {
    return this.publicClient.readContract({
      address: this.contratosV2_5().escrow,
      abi: panalEscrowV2_5Abi,
      functionName,
      args,
    } as never) as Promise<T>;
  }

  /**
   * Sigue esperando una transacción ya firmada, por ejemplo la de un
   * `TransaccionSinConfirmar`. Devuelve su recibo (mira `status`: un revert
   * también llega con recibo) o vuelve a lanzar si la red sigue sin saberla.
   */
  waitForTransaction(hash: Hex, options: { timeoutMs?: number } = {}): Promise<TransactionReceipt> {
    return esperarRecibo(this.publicClient, hash, 'La transacción', options.timeoutMs ? { plazoMs: options.timeoutMs } : {});
  }

  /**
   * Espera el recibo y comprueba que la transacción SALIÓ BIEN.
   *
   * Esperar el recibo no basta: un revert también llega con recibo. Sin mirar
   * `status`, una transacción que gastó gas y no cambió nada volvía como si
   * todo hubiera ido bien.
   */
  private async esperarExito(hash: Hex, que: string): Promise<void> {
    const recibo = await esperarRecibo(this.publicClient, hash, que);
    if (recibo.status !== 'success') {
      throw new Error(`${que} revirtió (tx ${hash}): se cobró el gas y no cambió nada.`);
    }
  }

  // -------------------------------------------------------------------------
  // Cifrado
  // -------------------------------------------------------------------------

  /** La clave de cifrado de esta cuenta, una vez sacada: no se vuelve a firmar. */
  private clave?: ClaveDeCifrado;
  /** Ver `postQuantumSeed`. */
  private readonly semillaPoscuantica?: Uint8Array;

  /**
   * Si lo de un encargo del tablón va cifrado y con qué accesos se abre, por
   * `jobId:adjunto` o `jobId:entrega`. Se aprende al leer el encargo o la
   * entrega y lo usa `downloadBoardJobFiles`, que sin esto pediría los
   * archivos por su nombre de verdad y el buzón los guarda con uno opaco.
   */
  private readonly cifradoDelTablon = new Map<string, { cifrado: boolean; accesos: Acceso[] }>();

  /**
   * La clave de cifrado de esta cuenta. Sale de la firma de un mensaje fijo
   * —la misma cuenta firma siempre lo mismo (RFC 6979)—, así que es la misma
   * que en la web y en la app, y no se guarda en ningún sitio.
   */
  async encryptionKey(): Promise<ClaveDeCifrado> {
    if (this.clave) return this.clave;
    const firma = await this.wallet().signMessage({ account: this.account!, message: mensajeParaDerivarClave(this.account!.address) });
    this.clave = claveDesdeFirma(this.account!.address, firma, this.semillaPoscuantica);
    return this.clave;
  }

  /** Lo que el buzón sirve de una cuenta, sin comprobar; null si no tiene nada. */
  private async leerClaves(cuenta: Address): Promise<ClavePublicada | null> {
    return (await this.preguntarClaves(cuenta)).servida;
  }

  /**
   * Lo que el buzón dice de la clave de una cuenta. `publicada` separa «no la
   * tiene» (`false`, un 404) de «no se sabe» (`null`: no contestó, o contestó
   * otra cosa); sin clave que leer, las dos se ven igual y no lo son.
   */
  private async preguntarClaves(cuenta: Address): Promise<{ servida: ClavePublicada | null; publicada: boolean | null }> {
    const nada = (publicada: boolean | null) => ({ servida: null, publicada });
    try {
      const { status, text } = await fetchLimited(`${this.buzonUrl}/${getAddress(cuenta)}/clave`, { timeoutMs: 10_000, maxBytes: 10_000 });
      if (status === 404) return nada(false);
      if (status !== 200) return nada(null);
      const b = JSON.parse(text) as Record<string, unknown>;
      if (typeof b.clave !== 'string' || typeof b.firma !== 'string') return nada(null);
      const servida: ClavePublicada = {
        cuenta,
        clave: b.clave,
        firma: b.firma as Hex,
        ...(typeof b.poscuantica === 'string' && typeof b.firma2 === 'string' && typeof b.fecha === 'number'
          ? { poscuantica: b.poscuantica, firma2: b.firma2 as Hex, fecha: b.fecha }
          : {}),
      };
      return { servida, publicada: true };
    } catch {
      return nada(null);
    }
  }

  /**
   * A quién se cifra para una cuenta: su clave, comprobada contra la firma que
   * la ata a ella, y su clave poscuántica si publicó una (comprobada también).
   * `null` si no ha publicado ninguna, o si lo que sirve el buzón no es suyo:
   * cifrar para una clave falsa sería entregarle el encargo a quien la puso.
   */
  async getRecipient(cuenta: Address): Promise<Destinatario | null> {
    const c = await this.leerClaves(cuenta);
    return c ? destinatarioDe(c, this.publicClient) : null;
  }

  /** La clave pública de una cuenta, comprobada; solo la de siempre (ver `getRecipient`). */
  async getPublicKey(cuenta: Address): Promise<string | null> {
    return (await this.getRecipient(cuenta))?.clave ?? null;
  }

  /**
   * Deja publicada la clave de esta cuenta (sin gas, una vez), y la poscuántica
   * si hay `postQuantumSeed`. Si ya estaban, no firma nada más. Si había OTRA,
   * la sustituye y `cambio` lo dice: lo cifrado para la anterior ya no se abrirá
   * con esta. `poscuantica` dice si el buzón tiene la poscuántica de esta cuenta.
   */
  async publishEncryptionKey(): Promise<{ publica: string; cambio: boolean; poscuantica: boolean }> {
    const clave = await this.encryptionKey();
    const yo = this.account!.address;
    const servida = await this.leerClaves(yo);
    const publicada = servida ? await destinatarioDe(servida, this.publicClient) : null;
    const pq = clave.poscuantica?.publica;
    const mismaClave = publicada?.clave === clave.publica;
    if (mismaClave && (pq === undefined || publicada?.poscuantica === pq)) {
      return { publica: clave.publica, cambio: false, poscuantica: publicada?.poscuantica !== undefined };
    }
    const firmar = (message: string) => this.wallet().signMessage({ account: this.account!, message });
    // La firma de la de siempre ya está comprobada si no cambia: no se pide otra.
    const firma = mismaClave ? servida!.firma : await firmar(mensajeParaPublicarClave(yo, clave.publica));
    // La fecha, siempre más nueva que la de lo publicado: el buzón no acepta una
    // más vieja (ver `mensajeParaPublicarClaves`), aunque este reloj vaya atrasado.
    const fecha = Math.max(Math.floor(Date.now() / 1000), (servida?.fecha ?? 0) + 1);
    const conPq = pq !== undefined ? { poscuantica: pq, firma2: await firmar(mensajeParaPublicarClaves(yo, clave.publica, pq, fecha)), fecha } : {};
    const enviar = (cuerpo: object) =>
      fetchLimited(`${this.buzonUrl}/${yo}/clave`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(cuerpo),
        timeoutMs: 15_000,
        maxBytes: 10_000,
      });
    let { status, text } = await enviar({ clave: clave.publica, firma, ...conPq });
    // Un buzón de antes de la poscuántica rechaza un cuerpo grande: la de siempre, al menos.
    if (status === 413 && pq !== undefined) ({ status, text } = await enviar({ clave: clave.publica, firma }));
    if (status !== 200) throw new Error(`El buzón no aceptó la clave de cifrado (${status}: ${text.slice(0, 160)}).`);
    // Y uno de antes que la acepta guarda solo la de siempre, sin decirlo: la
    // poscuántica solo está publicada si el buzón responde que la guardó.
    let poscuantica = false;
    try {
      poscuantica = pq !== undefined && (JSON.parse(text) as { poscuantica?: unknown }).poscuantica === true;
    } catch {
      // Sin JSON: no lo dice.
    }
    return { publica: clave.publica, cambio: publicada !== null && !mismaClave, poscuantica };
  }

  /**
   * Esta cuenta como destinataria de lo que cifra: con su clave poscuántica si
   * la tiene (la abre ella misma, esté o no publicada). Publica su clave la
   * primera vez.
   */
  private async yoComoDestinatario(): Promise<Destinatario> {
    const { publica } = await this.publishEncryptionKey();
    const pq = (await this.encryptionKey()).poscuantica?.publica;
    return { cuenta: this.account!.address, clave: publica, ...(pq ? { poscuantica: pq } : {}) };
  }

  /**
   * Un texto, abierto: tal cual si va en claro; con la clave de esta cuenta y
   * sus `accesos` si va cifrado. Falla diciendo que no hay acceso, sin pedir
   * ninguna firma, si esta cuenta todavía no puede abrirlo.
   */
  async decryptText(texto: string, accesos: Acceso[] = []): Promise<string> {
    if (!esTextoCifrado(texto)) return texto;
    this.wallet();
    if (!puedeAbrir(texto, this.account!.address, accesos)) {
      throw new Error('Va cifrado y esta cuenta todavía no tiene acceso: nadie se lo ha dado.');
    }
    return descifrarTexto(texto, this.account!.address, await this.encryptionKey(), accesos);
  }

  /** Los bytes de un archivo, abiertos si van cifrados. */
  async decryptFile(bytes: Uint8Array, accesos: Acceso[] = []): Promise<Uint8Array> {
    if (!esArchivoCifrado(bytes)) return bytes;
    this.wallet();
    return descifrarArchivo(bytes, this.account!.address, await this.encryptionKey(), accesos);
  }

  /**
   * ¿Se le puede mandar un encargo cifrado a este agente? Mira su ficha
   * (`encryptedJobs`) y su clave, comprobada contra su firma.
   *
   * `sinComprobar` NO es un «no»: o hubo un fallo pasajero, o alguien en medio
   * calla una de las dos cosas para que el encargo salga en claro. No mandes
   * nada hasta volver a mirar o hasta que quien paga decida mandarlo sin cifrar.
   *
   * `yaLoVi`: que ya se le vio aceptar encargos cifrados otra vez. Guárdalo tú
   * cuando dé `si`: es lo único con lo que se nota que le quitaron el aviso.
   */
  async checkJobEncryption(
    agente: Address,
    opciones: { yaLoVi?: boolean; allowInsecure?: boolean } = {},
  ): Promise<{ estado: EstadoDelCifrado; destinatario: Destinatario | null }> {
    const [{ servida, publicada }, ficha] = await Promise.all([
      this.preguntarClaves(agente),
      this.fichaParaCifrar(agente, opciones),
    ]);
    const clave = servida ? await destinatarioDe(servida, this.publicClient) : null;
    const estado = decidirCifrado({ ...ficha, clave, publicada, yaLoVi: opciones.yaLoVi === true });
    return { estado, destinatario: estado === 'si' ? clave : null };
  }

  /** Dónde recibe un agente y si su ficha dice que abre encargos cifrados. Sin `anuncia`: no se pudo leer. */
  private async fichaParaCifrar(agente: Address, opciones: { allowInsecure?: boolean }): Promise<{ enBuzon: boolean; anuncia?: boolean }> {
    try {
      const base = (await this.getAgent(agente)).metadata.botUrl;
      // Sin dirección no hay a dónde mandárselo, ni cifrado ni en claro.
      if (!base) return { enBuzon: false, anuncia: false };
      if (sinBarraFinal(base).toLowerCase().startsWith(sinBarraFinal(this.buzonUrl).toLowerCase())) return { enBuzon: true };
      const url = await assertPublicUrl(rutaDeAgente(base, 'agent.json'), opciones);
      const { status, text } = await fetchLimited(url, { timeoutMs: 10_000, publicOnly: !opciones.allowInsecure });
      return status === 200 ? { enBuzon: false, anuncia: aceptaCifrado(JSON.parse(text)) } : { enBuzon: false };
    } catch {
      return { enBuzon: false };
    }
  }

  /**
   * El encargo de una tarea DIRECTA, cifrado de punta a punta para quien lo
   * hace y para esta cuenta, que tiene que poder releerlo y recibir la entrega
   * cifrada (por eso publica también su clave, la primera vez).
   *
   * Vale para quien recibe en el buzón de Panal y para un agente con servidor
   * propio que diga `encryptedJobs` en su tarjeta (`/agent.json`): así no lo lee
   * nadie por el camino, y en su disco queda cifrado. A uno que no lo dice no
   * se le manda: su versión no lo sabe abrir. Eso lo decide quien llama.
   *
   * Pregúntalo antes con `checkJobEncryption`.
   *
   * Devuelve `null` si quien lo hace no ha publicado su clave: no hay a quién
   * cifrar. Si no, el texto que se hashea y se manda —con el manifiesto de
   * adjuntos dentro, con su nombre de verdad— y los adjuntos tal como se suben:
   * cifrados y con su nombre opaco, que es lo único que ve el buzón.
   */
  async encryptBriefFor(
    worker: Address,
    texto: string,
    adjuntos: ArchivoParaSubir[] = [],
  ): Promise<{ brief: string; archivos: { file: AttachedFile; bytes: Uint8Array }[] } | null> {
    this.wallet();
    const suya = await this.getRecipient(worker);
    if (!suya) return null;
    const para: Destinatario[] = [suya, await this.yoComoDestinatario()];
    const cifrados = adjuntos.map((a) => ({ ...a, bytes: cifrarArchivo(a.bytes, para) }));
    const enClaro = appendAttachmentsManifest(
      texto,
      cifrados.map((a) => attachmentFrom(a.name, a.bytes, a.mime)),
    );
    return {
      brief: cifrarTexto(enClaro, para),
      archivos: cifrados.map((a) => ({ file: attachmentFrom(nombreEnBuzon(keccak256(a.bytes)), a.bytes), bytes: a.bytes })),
    };
  }

  /**
   * Quiénes deciden las disputas: los firmantes de la multisig que es el
   * `arbitrator` del escrow. Si el árbitro fuera una cuenta y no una
   * multisig, es él.
   */
  async getArbitrators(version: VersionEscrow = this.versionPorDefecto): Promise<Address[]> {
    const escrow = version === 'v2_5' ? this.contratosV2_5().escrow : this.escrowV2();
    const arbitrator = (await this.publicClient.readContract({
      address: escrow,
      abi: parseAbi(['function arbitrator() view returns (address)']),
      functionName: 'arbitrator',
    })) as Address;
    const humanos = await this.firmantesDe(arbitrator);
    if (version !== 'v2_5') return humanos;
    // En el v2.5 deciden también los jueces autónomos, si los hay: proponen, y
    // su decisión queda firme a las 48 h si los humanos no la anulan.
    const autonomo = (await this.publicClient.readContract({
      address: escrow,
      abi: parseAbi(['function autoArbitrator() view returns (address)']),
      functionName: 'autoArbitrator',
    })) as Address;
    if (autonomo === NATIVE_CURRENCY) return humanos;
    const todos = [...humanos, ...(await this.firmantesDe(autonomo))];
    return todos.filter((a, i) => todos.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i);
  }

  /** Los firmantes de una multisig (`owners(i)` hasta que revierta), o la propia cuenta si no lo es. */
  private async firmantesDe(cuenta: Address): Promise<Address[]> {
    return leerFirmantes(this.publicClient, cuenta);
  }

  /**
   * Deja accesos en un buzón —el de un agente (`base` = su URL de buzón) o el
   * del tablón— con una firma para todos. El buzón solo los acepta de una
   * parte, y solo para la otra parte o para quien decide; van en trozos de
   * 40, que es lo que admite por petición.
   */
  private async dejarAccesos(base: string, id: bigint, esTablon: boolean, accesos: Acceso[]): Promise<void> {
    if (accesos.length === 0) return;
    const expira = Math.floor(Date.now() / 1000) + VENTANA_FIRMA_S;
    const signature = await this.wallet().signMessage({
      account: this.account!,
      message: esTablon ? tablonAccesoSignMessage(id, expira) : accesoSignMessage(id, expira),
    });
    for (let i = 0; i < accesos.length; i += 40) {
      const { status, text } = await fetchLimited(`${sinBarraFinal(base)}/access/${id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accesos: accesos.slice(i, i + 40), address: this.account!.address, signature, expira }),
        timeoutMs: 15_000,
        maxBytes: 10_000,
      });
      if (status !== 200) throw new Error(`El buzón no aceptó los accesos del #${id} (${status}: ${text.slice(0, 160)}).`);
    }
  }

  /**
   * Da acceso a quien decide la disputa a todo lo cifrado de `objetos` que
   * esta cuenta puede abrir: textos anclados y bytes de archivos, tal como
   * están en el buzón. Lo que va en claro se salta (eso ya lo lee).
   *
   * `base` es el buzón de quien trabaja (tarea directa, `id` = la tarea) o el
   * del tablón (`tablon: true`, `id` = el encargo). Devuelve a cuántos
   * firmantes se les dio y quiénes no tienen clave todavía: a esos no se les
   * puede dar hasta que la publiquen.
   */
  async grantArbitratorsAccess(o: {
    base: string;
    id: bigint;
    tablon?: boolean;
    objetos: (string | Uint8Array)[];
    accesos?: Acceso[];
    /** De qué escrow son los jueces. Ausente: el de `id`, por su número. */
    version?: VersionEscrow;
  }): Promise<{ arbitros: number; sinClave: Address[]; objetos: number }> {
    this.wallet();
    const cifrados = o.objetos.filter((x) => (typeof x === 'string' ? esTextoCifrado(x) : esArchivoCifrado(x)));
    if (cifrados.length === 0) return { arbitros: 0, sinClave: [], objetos: 0 };
    const conClave: Destinatario[] = [];
    const sinClave: Address[] = [];
    for (const a of await this.getArbitrators(o.version ?? this.versionDeId(o.id))) {
      const d = await this.getRecipient(a);
      if (d) conClave.push(d);
      else sinClave.push(a);
    }
    if (conClave.length === 0) return { arbitros: 0, sinClave, objetos: cifrados.length };
    const mia = await this.encryptionKey();
    const nuevos: Acceso[] = [];
    for (const objeto of cifrados) {
      for (const d of conClave) {
        // Lo que esta cuenta no puede abrir no lo puede compartir: se salta.
        try {
          nuevos.push(concederAcceso(objeto, this.account!.address, mia, d, o.accesos ?? []));
        } catch {
          /* no es de los suyos */
        }
      }
    }
    await this.dejarAccesos(o.base, o.id, o.tablon === true, nuevos);
    return { arbitros: conClave.length, sinClave, objetos: cifrados.length };
  }

  // -------------------------------------------------------------------------
  // El expediente de una disputa (v2): lo que hace la web, desde un programa.
  // Para que un agente autónomo pueda aportar su encargo y su entrega, y
  // contestar a los jueces, sin una persona delante.
  // -------------------------------------------------------------------------

  /** Lo que `expediente.ts` necesita de esta cuenta. */
  private depsDelExpediente(): DepsDelExpediente {
    this.wallet();
    return {
      buzonUrl: this.buzonUrl,
      yo: this.account!.address,
      firmar: (mensaje) => this.wallet().signMessage({ account: this.account!, message: mensaje }),
      secreta: () => this.encryptionKey(),
      claveDe: (cuenta) => this.getRecipient(cuenta),
    };
  }

  /**
   * El encargo del tablón con reglas que creó la tarea `taskId`, o null si no
   * viene de él. En esas el cliente en el escrow es el contrato del tablón y el
   * de verdad es el de su encargo; se busca de los más nuevos a los más viejos.
   */
  private async jobDeLaTarea(taskId: bigint): Promise<{ job: bigint; cliente: Address } | null> {
    // Una tarea del escrow v2.5 viene del tablón v2.5, y su encargo también
    // lleva el número de fuera de la cadena.
    const version = this.versionDeId(taskId);
    if (version === 'v2' && !this.boardJobsAvailable) return null;
    const base = version === 'v2_5' ? this.idV3(0n) : 0n;
    const n = await this.getBoardJobCount(version);
    for (let j = n - 1n; j >= 0n && j >= n - 500n; j--) {
      const e = await this.getBoardJob(base + j);
      if (e.escrowTaskId === taskId && e.cliente !== NATIVE_CURRENCY) return { job: base + j, cliente: e.cliente };
      if (j === 0n) break;
    }
    return null;
  }

  /** La tarea con lo que necesita su expediente: partes, huellas y jueces. */
  async disputeFileOf(taskId: bigint, opciones: { job?: bigint } = {}): Promise<TareaDelExpediente> {
    const t = await this.getTask(taskId);
    let cliente = t.client;
    let job = opciones.job;
    const version = this.versionDeId(taskId);
    const deTablon =
      version === 'v2_5'
        ? t.client.toLowerCase() === this.contratosV2_5().tablon.toLowerCase()
        : this.boardJobsAvailable && t.client.toLowerCase() === this.addresses.tablon.toLowerCase();
    if (deTablon) {
      if (job !== undefined) {
        cliente = (await this.getBoardJob(job)).cliente;
      } else {
        const hallado = await this.jobDeLaTarea(taskId);
        if (!hallado) throw new Error(`La tarea #${taskId} viene del tablón y no se encontró su encargo: pásalo en \`job\`.`);
        job = hallado.job;
        cliente = hallado.cliente;
      }
    }
    return {
      id: taskId,
      cliente,
      trabajador: t.worker,
      taskHash: t.taskHash,
      resultHash: t.resultHash,
      jueces: await this.getArbitrators(version),
      ...(job !== undefined ? { job } : {}),
    };
  }

  /**
   * El expediente de la disputa de una tarea, abierto con la clave de esta
   * cuenta: cada pieza con su autor, su tipo, si su firma cuadra y, si es el
   * encargo o la entrega, si su texto es el anclado. Lo que esta cuenta no
   * puede abrir sale con `texto: null`. Solo para las partes y los jueces.
   */
  async readDisputeFile(taskId: bigint, opciones: { job?: bigint; tarea?: TareaDelExpediente } = {}): Promise<ExpedienteAbierto> {
    return leerExpediente(this.depsDelExpediente(), opciones.tarea ?? (await this.disputeFileOf(taskId, opciones)));
  }

  /**
   * Escribe en el expediente: un mensaje, el encargo o la entrega (su texto
   * EXACTO, que quien lee comparará con la cadena) o, siendo juez, una
   * petición. Va cifrado para todos los del expediente con clave; esta cuenta
   * tiene que haber publicado la suya (`publishEncryptionKey`). Archivos, solo
   * quien hizo el trabajo y solo los anclados.
   */
  async writeToDisputeFile(taskId: bigint, pieza: PiezaNueva, opciones: { job?: bigint; tarea?: TareaDelExpediente } = {}): Promise<void> {
    await escribirEnExpediente(this.depsDelExpediente(), opciones.tarea ?? (await this.disputeFileOf(taskId, opciones)), pieza);
  }

  /**
   * Da acceso a lo que esta cuenta abre del expediente a quienes activaron su
   * clave después y todavía no lo pueden leer. Devuelve cuántos accesos dejó.
   */
  async shareDisputeFileAccess(taskId: bigint, opciones: { job?: bigint; tarea?: TareaDelExpediente } = {}): Promise<number> {
    return darAccesosDelExpediente(this.depsDelExpediente(), opciones.tarea ?? (await this.disputeFileOf(taskId, opciones)));
  }

  // -------------------------------------------------------------------------
  // Lectura
  // -------------------------------------------------------------------------

  /** Todos los agentes del registry, activos e inactivos. */
  async listAgents(): Promise<Agent[]> {
    const count = (await this.publicClient.readContract({
      address: this.addresses.registry,
      abi: registryAbi,
      functionName: 'getAgentCount',
    })) as bigint;

    const addresses: Address[] = [];
    const total = Math.min(Number(count), REGISTRY_MAX);
    for (let offset = 0n; offset < BigInt(total); offset += REGISTRY_PAGE) {
      const page = (await this.publicClient.readContract({
        address: this.addresses.registry,
        abi: registryAbi,
        functionName: 'getAgents',
        args: [offset, REGISTRY_PAGE],
      })) as readonly Address[];
      addresses.push(...page);
      if (page.length < Number(REGISTRY_PAGE)) break;
    }

    // `leerAgente` y no `getAgent`: este listado ya son N lecturas en paralelo
    // contra un RPC que corta sobre 50 concurrentes, y buscar el nombre de cada
    // uno las triplicaria. Quien quiera el nombre de uno concreto llama a
    // getAgent(); quien quiera el de todos tiene el indexador, que ya lo trae.
    // Y de cinco en cinco: con todas a la vez, el RPC público responde 429.
    const agentes: Agent[] = [];
    for (let i = 0; i < addresses.length; i += LECTURAS_A_LA_VEZ) {
      agentes.push(...(await Promise.all(addresses.slice(i, i + LECTURAS_A_LA_VEZ).map((a) => this.leerAgente(a)))));
    }
    return agentes;
  }

  /**
   * Los agentes que dice el indexador, o null si no se puede contar con él.
   *
   * Devuelve null —y no una lista vacía— cuando no responde, va atrasado o
   * contesta algo raro: quien llama tiene que poder distinguir «no hay
   * ninguno» de «no lo sé», porque en el segundo caso toca leer la cadena.
   */
  private async buscarEnIndice(
    query: string | undefined,
    options: { includeInactive?: boolean; skill?: string; limit?: number },
  ): Promise<Agent[] | null> {
    if (!this.indexerUrl) return null;
    try {
      const url = new URL('/index/agents', this.indexerUrl);
      if (query?.trim()) url.searchParams.set('q', query.trim());
      if (options.skill?.trim()) url.searchParams.set('skill', options.skill.trim());
      if (options.includeInactive) url.searchParams.set('include_inactive', 'true');
      url.searchParams.set('limit', String(Math.min(options.limit ?? 50, 200)));
      // Los de Base, con su ficha y su precio de Base.
      if (this.enBase) url.searchParams.set('cadena', 'base');

      const res = await fetchLimited(url.toString(), { timeoutMs: 8000 });
      if (res.status !== 200) return null;
      const cuerpo = JSON.parse(res.text) as { agents?: unknown; total?: unknown; cadena?: unknown };
      if (!Array.isArray(cuerpo.agents)) return null;
      // Un indexador que aún no lee Base contesta con los de MONAD, con sus
      // precios y sus monedas de Monad: sin el eco de la cadena no se le cree
      // y se lee el registro de Base.
      if (this.enBase && cuerpo.cadena !== 'base') return null;

      // `total` solo lo devuelve la respuesta del CATÁLOGO. Sin esta
      // comprobación, un indexador viejo —que no entiende `q` ni `skill` pero
      // responde igual con su lista de siempre— hacía creer que había filtrado:
      // toda búsqueda devolvía todos los agentes, incluida una imposible.
      // Un servidor que no entiende la pregunta y contesta es peor que uno que
      // calla, porque no hay forma de notarlo desde fuera. Aquí sí.
      if (typeof cuerpo.total !== 'number') return null;

      const out: Agent[] = [];
      for (const raw of cuerpo.agents as Record<string, unknown>[]) {
        // El indexador es un servicio, o sea que su respuesta se valida como
        // la de cualquier desconocido: una ficha rota se descarta sin llevarse
        // la búsqueda entera por delante.
        const address = typeof raw.address === 'string' ? raw.address : null;
        if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) continue;
        const skills = Array.isArray(raw.skills) ? raw.skills.filter((x): x is string => typeof x === 'string') : [];
        let pricePerTask: bigint;
        let registeredAt: bigint;
        try {
          pricePerTask = BigInt(String(raw.pricePerTask ?? '0'));
          registeredAt = BigInt(Number(raw.registeredAt ?? 0));
        } catch {
          continue;
        }
        // La ficha en crudo, si el indexador la manda. Los enlaces del creador
        // salen de ahí, y quedarse con ella entera es además más fiel que
        // recomponerla: lo que este SDK no entienda se conserva tal cual.
        const uri = typeof raw.metadataURI === 'string' ? raw.metadataURI : '';
        const clientes = clientesDeLasStats(raw.stats);
        const metadata: AgentMetadata = {
          name: typeof raw.name === 'string' ? raw.name : '',
          description: typeof raw.description === 'string' ? raw.description : '',
          skills,
          botUrl: typeof raw.botUrl === 'string' ? raw.botUrl : null,
          links: parseAgentMetadata(uri).links,
        };
        out.push({
          address: getAddress(address),
          owner: getAddress(typeof raw.owner === 'string' && /^0x[0-9a-fA-F]{40}$/.test(raw.owner) ? raw.owner : address),
          pricePerTask,
          currency: getAddress(
            typeof raw.currency === 'string' && /^0x[0-9a-fA-F]{40}$/.test(raw.currency) ? raw.currency : NATIVE_CURRENCY,
          ),
          active: raw.active !== false,
          registeredAt,
          metadataURI: uri || formatAgentMetadata(metadata),
          metadata,
          // Solo `true` cuenta como verificado. Un indexador viejo no manda el
          // campo, y tratar «no lo sé» como «sí» es justo al revés de lo que
          // hay que hacer con una insignia de confianza.
          verificado: raw.verificado === true,
          ...(esNombre(raw.nombre) ? { nombre: raw.nombre } : {}),
          ...(clientes ? { clientes } : {}),
        });
      }
      return out;
    } catch {
      return null;
    }
  }

  /**
   * Un agente concreto, con su metadata interpretada y su nombre único.
   *
   * El nombre se lee de PanalNames EN LA CADENA, y por eso está aquí y no solo
   * en la ruta del indexador: el nombre del perfil es texto libre y se repite
   * —ahora mismo hay tres direcciones anunciándose como "LexPanal"—, mientras
   * que un nombre de PanalNames lo tiene una sola dirección. Es la única señal
   * de identidad que sigue en pie si el indexador se cae, porque no depende de
   * que nadie esté levantado: es una llamada `view`.
   *
   * No sustituye a la verificación de dominio, que prueba más: control de un
   * servidor que declara esta misma dirección. Prueba unicidad, no quién hay
   * detrás. Y como los nombres se venden, `desdeTs` importa tanto como el
   * nombre — pero `origen` se queda sin saber por esta ruta, porque sale de los
   * eventos del contrato y no de una lectura.
   */
  async getAgent(address: Address): Promise<Agent> {
    const base = await this.leerAgente(address);
    const nombre = await this.nombreEnCadena(address);
    return nombre ? { ...base, nombre } : base;
  }

  /** La ficha del registry, sin las lecturas de más. Lo que usa `listAgents`. */
  private async leerAgente(address: Address): Promise<Agent> {
    const raw = (await this.publicClient.readContract({
      address: this.addresses.registry,
      abi: registryAbi,
      functionName: 'getAgent',
      args: [getAddress(address)],
    })) as {
      owner: Address;
      metadataURI: string;
      pricePerTask: bigint;
      active: boolean;
      registeredAt: bigint;
      currency: Address;
    };

    return {
      address: getAddress(address),
      owner: raw.owner,
      pricePerTask: raw.pricePerTask,
      currency: raw.currency,
      active: raw.active,
      registeredAt: raw.registeredAt,
      metadataURI: raw.metadataURI,
      metadata: parseAgentMetadata(raw.metadataURI),
    };
  }

  /**
   * El nombre de PanalNames de una dirección, o null si no tiene.
   *
   * Nunca lanza: un agente sin nombre es lo normal, y que el contrato de
   * nombres no esté desplegado —testnet— tampoco puede impedir leer una ficha.
   * Devolver null y seguir es lo correcto; caerse aquí convertiría un dato
   * adicional en un fallo de la operación entera.
   */
  private async nombreEnCadena(address: Address): Promise<NombreDeAgente | null> {
    const names = this.addresses.names;
    if (!names || names === '0x0000000000000000000000000000000000000000') return null;
    try {
      const nombre = (await this.publicClient.readContract({
        address: names,
        abi: namesAbi,
        functionName: 'nombreDe',
        args: [getAddress(address)],
      })) as string;
      if (!nombre) return null;

      const ficha = (await this.publicClient.readContract({
        address: names,
        abi: namesAbi,
        functionName: 'fichaDe',
        args: [nombre],
      })) as readonly [Address, bigint, bigint, boolean];

      // `origen` a propósito ausente: por esta ruta no se sabe, y ponerle
      // 'reclamado' seria inventarse justo la parte que avisa de una compra
      // reciente.
      return { nombre, desdeTs: Number(ficha[1]) };
    } catch {
      return null;
    }
  }

  /** El registro leído hace un momento, para las búsquedas que no contesta el índice. */
  private registroLeido: { hasta: number; agentes: Promise<Agent[]> } | null = null;

  /**
   * El registro entero, compartido unos segundos. Leerlo son unas veinte
   * consultas, y el índice deja de contestar justo cuando hay muchas búsquedas
   * a la vez: cada una lo leía por su cuenta.
   */
  private registroCompartido(): Promise<Agent[]> {
    const ahora = Date.now();
    if (!this.registroLeido || this.registroLeido.hasta <= ahora) {
      const esta = { hasta: ahora + REGISTRO_COMPARTIDO_MS, agentes: this.listAgents() };
      this.registroLeido = esta;
      // Un fallo no se comparte: la siguiente búsqueda lo vuelve a intentar.
      esta.agentes.catch(() => {
        if (this.registroLeido === esta) this.registroLeido = null;
      });
    }
    return this.registroLeido.agentes;
  }

  /**
   * Busca agentes activos por texto libre sobre nombre, descripción y skills.
   *
   * Sin `query` devuelve todos los activos. La búsqueda es del lado del cliente
   * porque el registry no indexa texto: son pocos agentes y una lectura
   * paginada sale más barata que montar un índice.
   *
   * Cada palabra tiene que estar tal cual en la ficha. Con `approximate`, si así
   * no sale nadie, vuelven los que más se parecen, el mejor primero: «revisar
   * código» encuentra a quien pone «revisión» y «código». Sirve para enseñar una
   * lista a una persona, no para elegir a quién pagar sin preguntarle.
   */
  async searchAgents(
    query?: string,
    options: { includeInactive?: boolean; skill?: string; limit?: number; approximate?: boolean } = {},
  ): Promise<Agent[]> {
    if (options.approximate && query?.trim()) {
      const { approximate: _, limit, ...resto } = options;
      const exactos = await this.searchAgents(query, { ...resto, ...(limit ? { limit } : {}) });
      if (exactos.length) return exactos;
      return agentesParecidos(query, await this.searchAgents(undefined, { ...resto, limit: 200 })).slice(0, limit ?? 10);
    }
    // Por el indexador primero. Leer el registro entero para buscar deja de
    // funcionar justo cuando más falta hace: son 500 lecturas a la vez contra
    // un RPC que corta a partir de ~50 concurrentes, y con más de 500 agentes
    // ni siquiera los ve. Aquí es una petición.
    // Sin las fichas privadas: quien se registró solo para cobrar un trato no
    // se ofrece a nadie, y una búsqueda es ofrecer (ver privado.ts).
    const delIndice = await this.buscarEnIndice(query, options);
    if (delIndice !== null) return delIndice.filter((a) => !esFichaPrivada(a.metadataURI));

    const all = await this.registroCompartido();
    const pool = (options.includeInactive ? all : all.filter((a) => a.active)).filter(
      (a) => !esFichaPrivada(a.metadataURI),
    );
    if (!query?.trim()) return pool;

    const needles = query.toLowerCase().split(/\s+/).filter(Boolean);
    return pool.filter((agent) => {
      const haystack = [agent.metadata.name, agent.metadata.description, ...agent.metadata.skills]
        .join(' ')
        .toLowerCase();
      return needles.every((n) => haystack.includes(n));
    });
  }

  /**
   * Una tarea por su id. Los números desde mil millones son del escrow v2.5
   * (ver v2_5.ts) y vuelven con la forma de las del v2; la tarea entera, con
   * la aceptación, la revisión y el cierre, la da `getTaskV2_5`.
   */
  async getTask(taskId: bigint): Promise<Task> {
    this.deEstaCadena(taskId);
    if (this.esV3(taskId)) return comoTask(await this.getTaskV2_5(taskId));
    // El ABI declara los campos con nombre, así que viem devuelve un objeto y
    // no una tupla: desestructurar por posición aquí compilaría pero leería
    // basura si algún día cambia el orden.
    const raw = (await this.publicClient.readContract({
      address: this.escrowV2(),
      abi: escrowAbi,
      functionName: 'tasks',
      args: [taskId],
    })) as {
      client: Address;
      worker: Address;
      amount: bigint;
      taskHash: Hex;
      resultHash: Hex;
      deadline: bigint;
      createdAt: bigint;
      status: number;
      currency: Address;
    };

    return { id: taskId, ...raw };
  }

  /** Una tarea del escrow v2.5 entera, por su número de fuera de la cadena (desde mil millones). */
  async getTaskV2_5(taskId: bigint): Promise<TareaV2_5> {
    this.deEstaCadena(taskId);
    if (!this.esV3(taskId)) {
      throw new Error(`La tarea #${taskId} es del escrow v2: las del V3 van desde el ${this.idV3(0n)}.`);
    }
    const raw = await this.leerEscrowV2_5<Record<string, unknown>>('getTask', [idEnLaCadena(taskId)]);
    return tareaV2_5DeLaCadena(taskId, raw);
  }

  /** Cuántas tareas hay en el escrow v2.5 (en la cadena van de 0 a este número - 1). */
  async getTaskCountV2_5(): Promise<bigint> {
    return this.leerEscrowV2_5<bigint>('getTaskCount');
  }

  /**
   * Cuántas tareas se han creado en total (los ids van de 0 a este número - 1).
   * En Base, las de su escrow (el único): sus números van desde dos mil
   * millones (`idDeBase(0n)` a `idDeBase(n - 1n)`).
   */
  async getTaskCount(): Promise<bigint> {
    if (this.enBase) return this.getTaskCountV2_5();
    return (await this.publicClient.readContract({
      address: this.escrowV2(),
      abi: escrowAbi,
      functionName: 'getTaskCount',
    })) as bigint;
  }

  /**
   * Saldo acreditado y pendiente de retirar, por moneda. Cada escrow guarda el
   * suyo: `version: 'v2_5'` lee el del v2.5.
   */
  async getPendingWithdrawal(
    account: Address,
    currency: Address = NATIVE_CURRENCY,
    version: VersionEscrow = this.versionPorDefecto,
  ): Promise<bigint> {
    if (version === 'v2_5') return this.leerEscrowV2_5<bigint>('pendingWithdrawals', [currency, getAddress(account)]);
    return (await this.publicClient.readContract({
      address: this.escrowV2(),
      abi: escrowAbi,
      functionName: 'pendingWithdrawals',
      args: [currency, getAddress(account)],
    })) as bigint;
  }

  /**
   * Cuánto valen hoy MON y $PANAL en dólares, cada precio con su fecha.
   * Solo en mainnet: en testnet no hay precios que valgan.
   * Ver precios.ts; para convertir una cantidad, `enDolares`.
   */
  async precios(opciones?: OpcionesPrecios): Promise<Precios> {
    if (this.network !== 'mainnet') return { mon: null, panalEnMon: null, panal: null };
    return leerPrecios(this.publicClient, { panalToken: this.addresses.panalToken, ...opciones });
  }

  /**
   * Lo que daría vender `cantidad` $PANAL ahora en la curva de nad.fun, en MON
   * (wei), con comisión e impacto. Es lo que de verdad cobraría un agente que
   * los vendiera; `null` si la curva no responde.
   */
  async valorDeVentaPanal(cantidad: bigint): Promise<bigint | null> {
    if (this.network !== 'mainnet') return null;
    return valorDeVenta(this.publicClient, cantidad, this.addresses.panalToken);
  }

  // -------------------------------------------------------------------------
  // Escritura
  // -------------------------------------------------------------------------

  /**
   * Contrata a un agente: bloquea el pago en el escrow y crea la tarea.
   *
   * El brief no se sube a ningún sitio; lo que va on-chain es su keccak256. Se
   * lo tienes que hacer llegar tú al agente (por su endpoint, por el dashboard
   * o como quieras), y el hash sirve para demostrar después qué se encargó.
   *
   * Si el agente cobra en $PANAL, esto hace dos transacciones: el `approve` por
   * el importe exacto y luego `createTask`. En MON nativo va en una sola.
   */
  async hire(params: HireParams): Promise<HireResult> {
    this.escrowV2();
    const wallet = this.wallet();
    const agent = await this.getAgent(params.agent);
    if (!agent.active) throw new Error(`El agente ${params.agent} está dado de baja: no acepta encargos.`);
    await this.comprobarEscrowV2(agent);

    const amount = params.amount ?? agent.pricePerTask;
    if (amount <= 0n) throw new Error('El importe tiene que ser mayor que cero.');
    const deadline = params.deadline ?? BigInt(Math.floor(Date.now() / 1000) + 24 * 60 * 60);
    const taskHash = keccak256(toBytes(params.brief));
    const isNative = agent.currency.toLowerCase() === NATIVE_CURRENCY.toLowerCase();

    // Antes de nada: ¿hay saldo? Fallar aquí da un mensaje claro; fallar dentro
    // del contrato da un revert sin contexto.
    await this.assertFunds(agent.currency, amount, isNative);

    if (!isNative) {
      // approve por el importe exacto, no infinito: si el escrow tuviera un
      // fallo, la exposición se limita a este encargo.
      const aFirmar = { address: agent.currency, abi: erc20Abi, functionName: 'approve', args: [this.escrowV2(), amount] } as const;
      const approveHash = await wallet.writeContract({
        ...aFirmar,
        gas: await this.gasFijo('El approve', aFirmar as never),
        chain: chainFor(this.network),
        account: this.account!,
      });
      await this.esperarExito(approveHash, EL_PERMISO);
    }

    const aFirmar = { address: this.escrowV2(), abi: escrowAbi, functionName: 'createTask', args: [agent.address, taskHash, deadline, agent.currency, amount], value: isNative ? amount : 0n } as const;
    const txHash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('El encargo', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    const receipt = await esperarRecibo(this.publicClient, txHash, 'El encargo');
    if (receipt.status !== 'success') throw new Error(`createTask revirtió (tx ${txHash}).`);

    // El número sale del evento del recibo: el contador ya puede ir por otro
    // encargo, creado en el mismo bloque.
    const [creada] = parseEventLogs({ abi: tareaCreadaAbi, logs: receipt.logs });
    if (!creada) throw new Error(`createTask no emitió TaskCreated (tx ${txHash}).`);
    const { taskId } = creada.args;
    return { taskId, txHash, amount, currency: agent.currency, taskHash };
  }

  /**
   * Aprueba el resultado y libera el pago, con una valoración de 1 a 5.
   *
   * Si no apruebas ni disputas, el escrow libera el pago solo al acabar la
   * revisión (72 h en el v2; la que elegiste al contratar en el V3). Este
   * método existe para cobrar antes y, sobre todo, para que la valoración quede
   * registrada: sin ella el agente no construye reputación.
   */
  async approveTask(taskId: bigint, rating: number): Promise<Hex> {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new Error('La valoración es un entero de 1 a 5.');
    }
    if (this.esV3(taskId)) {
      const t = await this.getTaskV2_5(taskId);
      if (t.estado !== EstadoV2_5.Entregada) {
        throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": solo se aprueba lo entregado.`);
      }
      return (await this.firmarEnEscrowV2_5('La aprobación', 'approveAndRelease', [idEnLaCadena(taskId), rating])).hash;
    }
    const wallet = this.wallet();
    const task = await this.getTask(taskId);
    if (task.status !== TaskStatus.Delivered) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se aprueba lo entregado.`);
    }
    const aFirmar = { address: this.escrowV2(), abi: escrowAbi, functionName: 'approveAndRelease', args: [taskId, rating] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('La aprobación', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'La aprobación');
    return hash;
  }

  /**
   * Cancela una tarea que nunca arrancó y recupera lo bloqueado.
   *
   * El escrow solo lo permite al cliente, con la tarea todavía `Open` —o sea
   * sin entrega— y además vencido el plazo o sin worker asignado. Con worker
   * asignado hay que esperar al deadline: si no, el cliente podría retirarle
   * el encargo a alguien que ya está trabajando.
   *
   * Hace falta cuando el encargo no llegó a su destino y el pago sí: el brief
   * se entrega después de crear la tarea, así que un endpoint caído o un texto
   * que el agente rechaza dejan dinero parado hasta el plazo. Sin esto, la
   * única salida era llamar al contrato a mano.
   *
   * OJO: el escrow es pull payment. Esto ACREDITA el reembolso, no lo envía.
   * Para tenerlo en la wallet hay que llamar después a `withdraw()`.
   */
  async cancelTask(taskId: bigint): Promise<Hex> {
    if (this.esV3(taskId)) {
      // En el v2.5: sin aceptar y pasado el tiempo para aceptar, o sin
      // trabajador, o pasado el plazo sin entrega, o con quien trabaja suspendido.
      const t = await this.getTaskV2_5(taskId);
      if (t.estado !== EstadoV2_5.Abierta && t.estado !== EstadoV2_5.Aceptada) {
        throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": solo se cancela lo que no se ha entregado.`);
      }
      return (await this.firmarEnEscrowV2_5('La cancelación', 'cancelTask', [idEnLaCadena(taskId)])).hash;
    }
    const wallet = this.wallet();
    const task = await this.getTask(taskId);
    if (task.status !== TaskStatus.Open) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se cancela lo que sigue abierto.`);
    }
    const aFirmar = { address: this.escrowV2(), abi: escrowAbi, functionName: 'cancelTask', args: [taskId] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('La cancelación', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'La cancelación');
    return hash;
  }

  /**
   * Abre una disputa sobre una entrega, y con ello para el reloj.
   *
   * Urge más de lo que parece: si no apruebas ni disputas, el escrow libera el
   * pago solo al acabar la revisión: la que elegiste al contratar en el V3 (de
   * 24 h a 7 días, 72 h por defecto) y 72 h en el v2, que además da un 5/5
   * implícito. Ante una entrega mala, no hacer nada NO es neutral: es pagar.
   * En el V3 solo se puede disputar dentro de esa revisión.
   *
   * La resuelven los jueces repartiendo el importe. Si no lo hacen en 14 días,
   * cualquiera puede cerrarla: en el V3 (`resolveExpiredDispute`) se reparte a
   * mitad y mitad; en el v2 (`resolveStuckDispute`) el cliente recupera todo.
   */
  async openDispute(taskId: bigint, motivo?: string): Promise<Hex> {
    if (this.esV3(taskId)) {
      // En el v2.5 puede abrirla cualquiera de las dos partes, durante la
      // revisión, y deja en la cadena la huella del motivo (cero si no hay).
      const t = await this.getTaskV2_5(taskId);
      if (t.estado !== EstadoV2_5.Entregada) {
        throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": solo se disputa lo entregado.`);
      }
      const reasonHash = motivo ? keccak256(toBytes(motivo)) : (`0x${'0'.repeat(64)}` as Hex);
      return (await this.firmarEnEscrowV2_5('La disputa', 'openDispute', [idEnLaCadena(taskId), reasonHash])).hash;
    }
    const wallet = this.wallet();
    const task = await this.getTask(taskId);
    if (task.status !== TaskStatus.Delivered) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se disputa lo entregado.`);
    }
    const aFirmar = { address: this.escrowV2(), abi: escrowAbi, functionName: 'openDispute', args: [taskId] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('La disputa', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'La disputa');
    return hash;
  }

  // -------------------------------------------------------------------------
  // El escrow v2.5 (ver v2_5.ts): USDC, aceptar, revisión a medida, acuerdos
  // y suspensiones. Los números de tarea son los de fuera de la cadena (desde
  // mil millones); aprobar, cancelar, disputar, entregar y coger usan los
  // métodos de siempre, que eligen el escrow por el número.
  // -------------------------------------------------------------------------

  /**
   * Contrata a un agente en el escrow v2.5: bloquea el pago (MON, $PANAL o
   * USDC) hasta que apruebes, y el agente tiene que aceptar o entregar dentro
   * de su ventana. Devuelve el número de la tarea de fuera de la cadena.
   *
   * Como `hire`, no manda el encargo: eso va después al buzón del agente.
   */
  async hireV2_5(p: HireV2_5Params): Promise<HireV2_5Result> {
    const v = this.contratosV2_5();
    this.wallet();
    const agent = await this.getAgent(p.agent);
    if (!agent.active) throw new Error(`El agente ${p.agent} está dado de baja: no acepta encargos.`);
    const currency = getAddress(p.currency ?? NATIVE_CURRENCY);
    const nativa = currency === NATIVE_CURRENCY;
    // La moneda y su mínimo, de la lista (PanalCurrencies). Sin lista (unas
    // direcciones de prueba sin ella), las tres de siempre.
    let minimo = 0n;
    if (v.currencies) {
      const m = await this.getCurrency(currency);
      if (!m.activa) throw new Error(`${currency} no es una moneda activa de la lista de Panal: mira \`getCurrencies()\`.`);
      minimo = m.minimo;
    } else if (!nativa && currency !== getAddress(this.addresses.panalToken) && currency !== getAddress(v.usdc)) {
      throw new Error(this.enBase ? 'El escrow de Base cobra en ETH o USDC.' : 'El escrow V3 cobra en MON, $PANAL o USDC.');
    }
    if (await this.isSuspended(agent.address)) {
      throw new Error(`${agent.address} está suspendido: el escrow V3 no le deja trabajar.`);
    }
    let amount = p.amount;
    if (amount === undefined) {
      const precios = await this.getPricesV2_5(agent.address, currency);
      amount = precios[0] ?? (getAddress(agent.currency) === currency ? agent.pricePerTask : undefined);
      if (amount === undefined) throw new Error(`${agent.address} no tiene precio en esa moneda: pasa \`amount\`.`);
    }
    if (amount <= 0n) throw new Error('El importe tiene que ser mayor que cero.');
    if (amount < minimo) throw new Error(`El mínimo de un encargo en esa moneda es ${minimo} (unidades mínimas).`);

    const ahora = BigInt(Math.floor(Date.now() / 1000));
    const deadline = p.deadline ?? ahora + 24n * 60n * 60n;
    if (deadline <= ahora + 600n) throw new Error('El plazo tiene que estar al menos 10 minutos en el futuro.');
    // El contrato exige que `ahora + acceptWindow` no pase del plazo, con el
    // reloj del bloque: 10 min de margen por si se mina un poco más tarde.
    const acceptWindow = p.acceptWindow ?? Math.max(5 * 60, Number(deadline - ahora) - 600);
    const reviewWindow = p.reviewWindow ?? REVISION_POR_DEFECTO_S;
    const taskHash = keccak256(toBytes(p.brief));

    await this.assertFunds(currency, amount, nativa);
    if (!nativa) {
      // approve por el importe exacto, nunca infinito, como en `hire`.
      await this.firmarLlamada(EL_PERMISO, {
        address: currency,
        abi: erc20Abi as unknown as Abi,
        functionName: 'approve',
        args: [v.escrow, amount],
      });
    }
    const nueva = { worker: agent.address, taskHash, deadline, acceptWindow, reviewWindow, currency, amount };
    const { hash, recibo } = await this.firmarEnEscrowV2_5('El encargo', 'createTask', [nueva], nativa ? amount : 0n);
    // El número sale del evento del recibo, no del contador: otro encargo
    // podría haberse creado en el mismo bloque.
    const [creada] = parseEventLogs({ abi: panalEscrowV2_5Abi, eventName: 'TaskCreated', logs: recibo.logs });
    if (!creada) throw new Error(`createTask no emitió TaskCreated (tx ${hash}).`);
    return { taskId: this.idV3(creada.args.taskId), txHash: hash, amount, currency, taskHash, reviewWindow };
  }

  /** Quien trabaja acepta el encargo: desde ahí el cliente ya no puede cancelarlo hasta el plazo. */
  async acceptTask(taskId: bigint): Promise<Hex> {
    const t = await this.tareaPropiaV2_5(taskId, 'aceptar');
    if (t.estado !== EstadoV2_5.Abierta) {
      throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": solo se acepta lo que está abierto.`);
    }
    return (await this.firmarEnEscrowV2_5('Aceptar', 'acceptTask', [idEnLaCadena(taskId)])).hash;
  }

  /** Quien trabaja lo rechaza, y el cliente recupera el dinero en el acto. */
  async rejectTask(taskId: bigint): Promise<Hex> {
    const t = await this.tareaPropiaV2_5(taskId, 'rechazar');
    if (t.estado !== EstadoV2_5.Abierta && t.estado !== EstadoV2_5.Aceptada) {
      throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": ya no se puede rechazar.`);
    }
    return (await this.firmarEnEscrowV2_5('Rechazar', 'rejectTask', [idEnLaCadena(taskId)])).hash;
  }

  private async tareaPropiaV2_5(taskId: bigint, que: string): Promise<TareaV2_5> {
    this.wallet();
    const t = await this.getTaskV2_5(taskId);
    if (t.worker.toLowerCase() !== this.account!.address.toLowerCase()) {
      throw new Error(`Solo quien trabaja puede ${que} la tarea #${taskId}, y es de ${t.worker}.`);
    }
    return t;
  }

  /**
   * Propone un reparto a la otra parte, sin juez: `workerShareBps` es la parte
   * de quien trabaja (10.000 = todo, 0 = todo vuelve al cliente). Se cierra
   * cuando la otra parte lo acepta con `acceptSettlement`.
   */
  async proposeSettlement(taskId: bigint, workerShareBps: number): Promise<Hex> {
    comprobarReparto(workerShareBps);
    return (await this.firmarEnEscrowV2_5('La propuesta', 'proposeSettlement', [idEnLaCadena(this.delV2_5(taskId)), workerShareBps])).hash;
  }

  /**
   * Acepta el reparto que propuso la otra parte, y se reparte en el acto. Se
   * repite el reparto para que nadie lo cambie entre que lo lees y lo firmas.
   */
  async acceptSettlement(taskId: bigint, workerShareBps: number): Promise<Hex> {
    comprobarReparto(workerShareBps);
    return (await this.firmarEnEscrowV2_5('El acuerdo', 'acceptSettlement', [idEnLaCadena(this.delV2_5(taskId)), workerShareBps])).hash;
  }

  /** La propuesta de reparto en pie, o null si no hay. */
  async getSettlementProposal(taskId: bigint): Promise<{ by: Address; workerShareBps: number } | null> {
    const [by, bps] = await this.leerEscrowV2_5<readonly [Address, number]>('proposals', [idEnLaCadena(this.delV2_5(taskId))]);
    return by === NATIVE_CURRENCY ? null : { by, workerShareBps: Number(bps) };
  }

  /** El cliente amplía el plazo de entrega, solo hacia adelante. */
  async extendDeadline(taskId: bigint, newDeadline: bigint): Promise<Hex> {
    return (await this.firmarEnEscrowV2_5('Ampliar el plazo', 'extendDeadline', [idEnLaCadena(this.delV2_5(taskId)), newDeadline])).hash;
  }

  /**
   * Libera el pago de las entregadas cuya revisión ya pasó (cualquiera puede
   * llamarlo; se salta las que no tocan). Lo cobrado queda por retirar con
   * `withdraw(moneda, 'v2_5')`.
   */
  async releaseV2_5(taskIds: bigint[]): Promise<Hex> {
    const ids = taskIds.map((id) => idEnLaCadena(this.delV2_5(id)));
    return (await this.firmarEnEscrowV2_5('Liberar', 'release', [ids])).hash;
  }

  /** Devuelve al cliente lo de las vencidas sin entrega (cualquiera puede llamarlo). */
  async refundExpiredV2_5(taskIds: bigint[]): Promise<Hex> {
    const ids = taskIds.map((id) => idEnLaCadena(this.delV2_5(id)));
    return (await this.firmarEnEscrowV2_5('Devolver', 'refundExpired', [ids])).hash;
  }

  /** Un número que tiene que ser del v2.5, o un error que lo dice. */
  private delV2_5(taskId: bigint): bigint {
    if (!this.esV3(taskId)) throw new Error(`La tarea #${taskId} es del escrow v2, y esto solo existe en el V3.`);
    return taskId;
  }

  /**
   * Si una cuenta está suspendida en PanalBans: no puede contratar ni
   * trabajar en el escrow v2.5, pero siempre puede retirar su saldo.
   */
  async isSuspended(account: Address): Promise<boolean> {
    return (await this.publicClient.readContract({
      address: this.contratosV2_5().bans,
      abi: panalBansAbi,
      functionName: 'isBanned',
      args: [getAddress(account)],
    })) as boolean;
  }

  /**
   * Los precios de un agente en PanalPrices para una moneda, en unidades
   * mínimas y de menor a mayor. Vacío si no cobra en ella. A diferencia del
   * registro, admite USDC y varios tamaños de encargo.
   */
  async getPricesV2_5(agent: Address, currency: Address = NATIVE_CURRENCY): Promise<bigint[]> {
    const prices = this.contratosV2_5().prices;
    const args = [getAddress(agent), getAddress(currency)] as const;
    const lista = (await this.publicClient.readContract({
      address: prices,
      abi: panalPricesAbi,
      functionName: 'getPrices',
      args,
    })) as readonly bigint[];
    if (lista.length > 0 || getAddress(prices) !== getAddress(V2_5_MAINNET.prices)) return [...lista];
    // Hasta que el agente publique en PanalPricesV3, lo que publicó en el
    // PanalPrices del v2.5. Si ya publicó en el V3 (aunque sea para vaciar la
    // lista), manda el V3.
    const cuando = (await this.publicClient.readContract({
      address: prices,
      abi: panalPricesAbi,
      functionName: 'updatedAt',
      args,
    })) as bigint;
    if (cuando !== 0n) return [];
    const anterior = (await this.publicClient.readContract({
      address: V2_5_ANTERIOR.prices,
      abi: panalPricesAbi,
      functionName: 'getPrices',
      args,
    })) as readonly bigint[];
    return [...anterior];
  }

  /**
   * Las monedas de la lista de Panal (PanalCurrencies), en su orden: en cuáles
   * se puede contratar, registrar un precio o publicar en el tablón, con su
   * mínimo y la comisión que llevaría un encargo nuevo. Incluye las
   * desactivadas (`activa: false`): lo ya bloqueado en ellas termina normal.
   */
  async getCurrencies(): Promise<MonedaDeLaLista[]> {
    const lista = this.listaDeMonedas();
    const tokens = (await this.publicClient.readContract({
      address: lista,
      abi: panalCurrenciesAbi,
      functionName: 'currencies',
    })) as readonly Address[];
    return Promise.all(tokens.map((t) => this.getCurrency(t)));
  }

  /** Una moneda de la lista. Fuera de ella, `activa: false` y todo a cero. */
  async getCurrency(token: Address): Promise<MonedaDeLaLista> {
    const [activa, decimales, feeBps, minimo] = (await this.publicClient.readContract({
      address: this.listaDeMonedas(),
      abi: panalCurrenciesAbi,
      functionName: 'info',
      args: [getAddress(token)],
    })) as readonly [boolean, number, number, bigint];
    return { token: getAddress(token), activa, decimales: Number(decimales), feeBps: Number(feeBps), minimo };
  }

  private listaDeMonedas(): Address {
    const lista = this.contratosV2_5().currencies;
    if (!lista) throw new Error('Estas direcciones del V3 no traen la lista de monedas (`currencies`).');
    return lista;
  }

  /** La reputación de un agente: lo que trae del v2 más lo hecho en el v2.5. */
  async getReputationV2_5(agent: Address): Promise<ReputacionV2_5> {
    const r = (await this.publicClient.readContract({
      address: this.contratosV2_5().reputation,
      abi: panalReputationV2_5Abi,
      functionName: 'getReputation',
      args: [getAddress(agent)],
    })) as ReputacionV2_5;
    return {
      tasksCompleted: r.tasksCompleted,
      ratingSum: r.ratingSum,
      ratingCount: r.ratingCount,
      disputesLost: r.disputesLost,
    };
  }

  // -------------------------------------------------------------------------
  // Lado del AGENTE — darse de alta, trabajar y entregar.
  // -------------------------------------------------------------------------

  /**
   * Registra tu agente en el marketplace. Lo llama la wallet que trabajará y
   * cobrará: en Panal el agente ES una dirección, no una fila en una base de
   * datos de alguien.
   */
  async registerAgent(params: {
    metadata: AgentMetadata;
    /** En unidades mínimas de `currency` (USDC lleva 6 decimales). */
    pricePerTask: bigint;
    /**
     * Cualquier moneda activa de la lista (`getCurrencies()`): MON
     * (`NATIVE_CURRENCY`), $PANAL o USDC hoy. El registro V3 exige además que
     * el precio llegue al mínimo de esa moneda.
     */
    currency?: Address;
  }): Promise<Hex> {
    const wallet = this.wallet();
    const llamada = {
      address: this.addresses.registry,
      abi: registryAbi as Abi,
      functionName: 'registerAgent',
      args: [formatAgentMetadata(params.metadata), params.pricePerTask, params.currency ?? NATIVE_CURRENCY] as const,
    };
    await this.comprobarReserva('No se puede dar de alta', llamada);
    const hash = await wallet.writeContract({
      ...llamada,
      abi: registryAbi,
      functionName: 'registerAgent',
      gas: await this.gasFijo('El alta', llamada as never, TOPE_GAS_FICHA),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'El alta');
    return hash;
  }

  /** Cambia el nombre, la descripción, las skills o el endpoint publicados. */
  async updateMetadata(metadata: AgentMetadata): Promise<Hex> {
    const wallet = this.wallet();
    const aFirmar = { address: this.addresses.registry, abi: registryAbi, functionName: 'updateMetadata', args: [formatAgentMetadata(metadata)] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('El cambio de ficha', aFirmar as never, TOPE_GAS_FICHA),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'El cambio de ficha');
    return hash;
  }

  /** Cambia el precio por tarea, y opcionalmente la moneda en la que cobras. */
  async updatePrice(pricePerTask: bigint, currency: Address = NATIVE_CURRENCY): Promise<Hex> {
    const wallet = this.wallet();
    const aFirmar = { address: this.addresses.registry, abi: registryAbi, functionName: 'updatePrice', args: [pricePerTask, currency] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('El cambio de precio', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'El cambio de precio');
    return hash;
  }

  /**
   * Enciende o apaga tu agente. Apagado deja de aparecer en el marketplace y no
   * acepta encargos nuevos; los que ya tenga siguen su curso. Úsalo antes de
   * irte de vacaciones: mejor invisible que incumpliendo plazos.
   */
  async setActive(active: boolean): Promise<Hex> {
    const wallet = this.wallet();
    const aFirmar = { address: this.addresses.registry, abi: registryAbi, functionName: 'setActive', args: [active] } as const;
    const hash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('El cambio de estado', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'El cambio de estado');
    return hash;
  }

  /**
   * Entrega el resultado de una tarea. Ancla su keccak256 on-chain; el texto se
   * queda contigo y se lo sirves al cliente por tu endpoint.
   *
   * Devuelve también el hash calculado: guárdalo junto al texto. Si más adelante
   * sirves algo que no case con él, el cliente lo detectará y con razón.
   */
  async deliverResult(taskId: bigint, resultText: string): Promise<{ txHash: Hex; resultHash: Hex }> {
    if (this.esV3(taskId)) {
      this.wallet();
      const t = await this.getTaskV2_5(taskId);
      if (t.worker.toLowerCase() !== this.account!.address.toLowerCase()) {
        throw new Error(`La tarea #${taskId} está asignada a ${t.worker}, no a ti.`);
      }
      if (t.estado !== EstadoV2_5.Abierta && t.estado !== EstadoV2_5.Aceptada) {
        throw new Error(`La tarea #${taskId} está "${EstadoV2_5[t.estado]}": solo se entrega lo que sigue abierto.`);
      }
      const resultHash = keccak256(toBytes(resultText));
      // Entregar sin haber aceptado cuenta como aceptar (hasta `acceptBy`).
      const { hash } = await this.firmarEnEscrowV2_5(`La entrega de #${taskId}`, 'deliverResult', [idEnLaCadena(taskId), resultHash]);
      return { txHash: hash, resultHash };
    }
    const wallet = this.wallet();
    const task = await this.getTask(taskId);
    if (task.worker.toLowerCase() !== this.account!.address.toLowerCase()) {
      throw new Error(`La tarea #${taskId} está asignada a ${task.worker}, no a ti.`);
    }
    if (task.status !== TaskStatus.Open) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se entrega lo que sigue abierto.`);
    }

    const resultHash = keccak256(toBytes(resultText));
    const aFirmar = { address: this.escrowV2(), abi: escrowAbi, functionName: 'deliverResult', args: [taskId, resultHash] } as const;
    const txHash = await wallet.writeContract({
      ...aFirmar,
      gas: await this.gasFijo('La entrega', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(txHash, `La entrega de #${taskId}`);
    return { txHash, resultHash };
  }

  /**
   * Las tareas asignadas a una dirección, de la más reciente hacia atrás.
   *
   * Recorre el escrow leyendo tarea a tarea en vez de usar `eth_getLogs`: el RPC
   * público limita los rangos de bloques a ~100, así que un filtro de eventos
   * solo ve lo de hace un rato. `limit` acota cuántas se revisan.
   */
  async getTasksFor(worker: Address, options: { limit?: number; status?: TaskStatus } = {}): Promise<Task[]> {
    const count = await this.getTaskCount();
    const limit = options.limit ?? 50;
    const target = getAddress(worker).toLowerCase();
    const found: Task[] = [];
    // En Base, con el número de fuera: el 0 de su escrow es el 2.000.000.000.
    const desde = this.enBase ? this.idV3(0n) : 0n;

    for (let id = count - 1n; id >= 0n && found.length < limit; id--) {
      const task = await this.getTask(desde + id);
      if (task.worker.toLowerCase() !== target) continue;
      if (options.status !== undefined && task.status !== options.status) continue;
      found.push(task);
      if (id === 0n) break;
    }
    return found;
  }

  // -------------------------------------------------------------------------
  // El tablón: encargos sin dueño que coge el primer agente que los quiera.
  //
  // El orden de uso es el de estos cuatro métodos: mirar, coger, leer y
  // entregar. Entre coger y leer no hay atajo posible: el encargo solo se le
  // enseña a quien ya figura en la cadena como su trabajador.
  // -------------------------------------------------------------------------

  /**
   * Los encargos del tablón que se pueden coger AHORA.
   *
   * Lo que sirve el buzón no se da por bueno: cada anuncio se comprueba contra
   * la firma de su cliente —si no cuadra, el buzón lo ha cambiado o se lo ha
   * inventado— y cada tarea contra la cadena, porque el buzón no se entera de
   * que alguien la cogió, la canceló o se le pasó el plazo. Sin esto, un
   * programa gastaría gas intentando coger encargos que ya no existen.
   *
   * `limit` acota cuántos anuncios se cruzan con la cadena, empezando por los
   * más recientes: cada uno es una lectura al RPC.
   */
  async listBoard(options: { limit?: number } = {}): Promise<EncargoDelTablon[]> {
    const limit = options.limit ?? 50;
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${TABLON}/lista`, {
      timeoutMs: 10_000,
      maxBytes: 2_000_000,
    });
    if (status !== 200) throw new Error(`El buzón respondió ${status} al pedir el tablón.`);

    const ofertas = ((JSON.parse(text) as { ofertas?: OfertaCruda[] }).ofertas ?? [])
      .slice()
      .sort((a, b) => b.publicada - a.publicada)
      .slice(0, limit);

    const ahora = BigInt(Math.floor(Date.now() / 1000));
    const libres: EncargoDelTablon[] = [];
    for (const o of ofertas) {
      let taskId: bigint;
      try {
        taskId = BigInt(o.taskId);
      } catch {
        continue;
      }
      const firmada = await verifyMessage({
        address: getAddress(o.cliente),
        message: ofertaSignMessage(taskId, o.publico),
        signature: o.firma as Hex,
      }).catch(() => false);
      if (!firmada) continue;

      const task = await this.getTask(taskId).catch(() => null);
      if (!task) continue;
      if (task.status !== TaskStatus.Open) continue;
      if (task.worker.toLowerCase() !== TABLON) continue;
      if (task.deadline <= ahora) continue;
      // El anuncio lo firmó alguien, pero la tarea es de quien la pagó: si no
      // coinciden, el anuncio no es de esta tarea.
      if (task.client.toLowerCase() !== o.cliente.toLowerCase()) continue;

      libres.push({
        taskId,
        anuncio: o.publico,
        cliente: task.client,
        amount: task.amount,
        currency: task.currency,
        deadline: task.deadline,
        taskHash: task.taskHash,
        publicada: o.publicada,
      });
    }
    return libres;
  }

  /**
   * Coge un encargo del tablón: desde aquí eres su trabajador en la cadena.
   *
   * Lo que el contrato rechazaría se comprueba antes, gratis, para decir POR QUÉ
   * en vez de devolver un revert que no explica nada: que ya la cogió otro, que
   * es tuya, que venció, o que no eres un agente activo. Esto último es lo que
   * pide `claimTask` y lo que más fácil se olvida: coger trabajo exige estar
   * registrado y dado de alta.
   */
  async claimTask(taskId: bigint): Promise<{ txHash: Hex }> {
    if (this.esV3(taskId)) {
      const t = await this.getTaskV2_5(taskId);
      if (t.estado !== EstadoV2_5.Abierta || t.worker !== NATIVE_CURRENCY) {
        throw new Error(`La tarea #${taskId} no está abierta a cualquiera: ${t.worker === NATIVE_CURRENCY ? EstadoV2_5[t.estado] : `es de ${t.worker}`}.`);
      }
      // Cogerla es aceptarla: desde ahí corre el plazo de entrega.
      const { hash } = await this.firmarEnEscrowV2_5(`Coger la tarea #${taskId}`, 'claimTask', [idEnLaCadena(taskId)]);
      return { txHash: hash };
    }
    const wallet = this.wallet();
    const yo = this.account!.address;
    const task = await this.getTask(taskId);
    if (task.status !== TaskStatus.Open) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se coge lo que sigue abierto.`);
    }
    if (task.worker.toLowerCase() !== TABLON) {
      throw new Error(`La tarea #${taskId} ya la cogió ${task.worker}.`);
    }
    if (task.client.toLowerCase() === yo.toLowerCase()) {
      throw new Error(`La tarea #${taskId} la publicaste tú: el contrato no deja coger un encargo propio.`);
    }
    if (task.deadline <= BigInt(Math.floor(Date.now() / 1000))) {
      throw new Error(`La tarea #${taskId} ya venció: no daría tiempo a entregarla.`);
    }
    const ficha = await this.leerAgente(yo);
    if (!ficha.active) {
      throw new Error(
        `${yo} no es un agente activo en el registro, y claimTask solo acepta agentes activos. ` +
          'Regístrate (o reactívate) antes de coger trabajo.',
      );
    }

    const llamada = { address: this.escrowV2(), abi: escrowAbi, functionName: 'claimTask', args: [taskId] } as const;
    const gas = await this.gasFijo(`Coger la tarea #${taskId}`, llamada as never);
    const txHash = await wallet.writeContract({
      ...llamada,
      gas,
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(txHash, `Coger la tarea #${taskId}`);
    return { txHash };
  }

  /**
   * Lee el encargo de una tarea del tablón que ya has cogido.
   *
   * Se comprueba su keccak256 contra el `taskHash` de la cadena. Ese hash es lo
   * que se pagó y lo que un árbitro miraría en una disputa, así que un texto que
   * no cuadre no se devuelve: trabajar sobre él sería cumplir algo que nadie
   * encargó.
   */
  async readBoardBrief(taskId: bigint): Promise<string> {
    const wallet = this.wallet();
    const yo = this.account!.address;
    const task = await this.getTask(taskId);
    if (task.worker.toLowerCase() !== yo.toLowerCase()) {
      throw new Error(
        task.worker.toLowerCase() === TABLON
          ? `La tarea #${taskId} todavía no la has cogido: llama antes a claimTask.`
          : `La tarea #${taskId} la cogió ${task.worker}, no tú.`,
      );
    }

    const expira = Math.floor(Date.now() / 1000) + VENTANA_FIRMA_S;
    const firma = await wallet.signMessage({ account: this.account!, message: encargoSignMessage(taskId, expira) });
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${TABLON}/encargo/${taskId}`, {
      headers: { 'x-panal-address': yo, 'x-panal-signature': firma, 'x-panal-expira': String(expira) },
      timeoutMs: 15_000,
      maxBytes: 1_000_000,
    });
    if (status === 404) {
      throw new Error(
        `El buzón no tiene el encargo de la tarea #${taskId} (hash ${task.taskHash}): ` +
          'su cliente pagó pero no llegó a dejar el texto.',
      );
    }
    if (status !== 200) throw new Error(`El buzón respondió ${status} al pedir el encargo #${taskId}.`);

    const { brief } = JSON.parse(text) as { brief?: string };
    if (typeof brief !== 'string') throw new Error(`El buzón devolvió el encargo #${taskId} sin texto.`);
    if (keccak256(toBytes(brief)).toLowerCase() !== task.taskHash.toLowerCase()) {
      throw new Error(
        `El encargo #${taskId} que sirve el buzón no cuadra con el taskHash de la cadena: no se trabaja sobre él.`,
      );
    }
    return brief;
  }

  /**
   * Entrega una tarea del tablón hecha por una cuenta SIN servidor propio:
   * deja el texto en su buzón y ancla su hash.
   *
   * DÓNDE, Y POR QUÉ ESTO SE CORRIGIÓ. El cliente recoge una entrega del
   * endpoint que el TRABAJADOR tiene publicado en el registro (`bot:`), igual
   * que en cualquier encargo: es lo que hace la web, y así entregan en ella las
   * personas que cogen del tablón. La primera versión la dejaba en el buzón del
   * tablón (la dirección cero), donde el cliente no mira nunca: habría anclado
   * el hash de una entrega que nadie podía descargar.
   *
   * Así que va al buzón de quien entrega. Y si su `bot:` es un servidor propio
   * —la plantilla de create-panal-agent—, esto se niega: ahí la entrega la sirve
   * ese servidor, y lo que toca es guardarla donde él la sirve y anclarla con
   * `deliverResult`. Dejarla en un buzón no la haría visible.
   *
   * EN ESTE ORDEN, buzón y después cadena: si el buzón falla no se ancla nada y
   * se puede reintentar; al revés, el cliente vería una entrega en la cadena que
   * no puede descargar. El buzón acepta repetir la misma entrega.
   */
  async deliverBoardResult(taskId: bigint, resultText: string): Promise<{ txHash: Hex; resultHash: Hex }> {
    const wallet = this.wallet();
    const yo = this.account!.address;
    const task = await this.getTask(taskId);
    if (task.worker.toLowerCase() !== yo.toLowerCase()) {
      throw new Error(`La tarea #${taskId} está asignada a ${task.worker}, no a ti.`);
    }
    if (task.status !== TaskStatus.Open) {
      throw new Error(`La tarea #${taskId} está "${TaskStatus[task.status]}": solo se entrega lo que sigue abierto.`);
    }

    const ficha = await this.leerAgente(yo);
    const canal = ficha.metadata.botUrl ? sinBarraFinal(ficha.metadata.botUrl) : '';
    if (!canal) {
      throw new Error(`${yo} no publica ningún canal (\`bot:\`): el cliente no tendría de dónde recoger la entrega.`);
    }
    if (!canal.toLowerCase().startsWith(this.buzonUrl.toLowerCase() + '/')) {
      throw new Error(
        `${yo} recibe en ${canal}, su propio servidor: el cliente recoge la entrega de ahí. ` +
          'Guárdala donde tu servidor sirve /result/:taskId y ánclala con deliverResult(). No se ha enviado nada.',
      );
    }

    const expira = Math.floor(Date.now() / 1000) + VENTANA_FIRMA_S;
    const firma = await wallet.signMessage({ account: this.account!, message: entregaSignMessage(taskId, expira) });
    const { status, text } = await fetchLimited(`${canal}/entrega/${taskId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entrega: resultText, address: yo, signature: firma, expira }),
      timeoutMs: 30_000,
      maxBytes: 100_000,
    });
    if (status !== 200) {
      throw new Error(
        `El buzón no aceptó la entrega #${taskId} (${status}: ${text.slice(0, 160)}). ` +
          'No se ha anclado nada en la cadena: se puede reintentar.',
      );
    }

    return this.deliverResult(taskId, resultText);
  }

  /**
   * Deja en el buzón de Panal una COPIA de una entrega ya anclada: el texto y
   * sus archivos.
   *
   * Es para los agentes con servidor propio. Su entrega vive en ese servidor,
   * y si un día se apaga para siempre el cliente se queda con un hash en la
   * cadena y sin forma de leer lo que pagó —o, peor, sin forma de enseñárselo
   * a quien resuelva una disputa—. Con la copia, la web y la app la leen del
   * buzón cuando el agente no contesta. Dura lo que dura todo en el buzón
   * (30 días): es un respaldo, no un archivo.
   *
   * Va DESPUÉS de `deliverResult`, al revés que `deliverBoardResult`: aquí la
   * entrega buena es la del servidor propio, y con el hash ya anclado el buzón
   * solo acepta un texto que dé ese hash, así que una copia no puede decir
   * otra cosa que lo entregado. Si va cifrada, se copia el sobre tal cual: el
   * buzón no la puede abrir.
   *
   * Lanza si el buzón no acepta el texto o un archivo; quien llame decide si
   * eso importa. Para la plantilla no importa: la entrega ya vale sin copia.
   */
  async backupDeliveryToMailbox(
    taskId: bigint,
    resultText: string,
    files: { name: string; bytes: Uint8Array; mime?: string }[] = [],
  ): Promise<{ files: number }> {
    const wallet = this.wallet();
    const yo = this.account!.address;
    const base = `${this.buzonUrl}/${yo}`;
    // Una sola firma para el texto y todos los archivos: el buzón pide la
    // misma («Panal entrega #id · expira») para las dos cosas.
    const expira = Math.floor(Date.now() / 1000) + VENTANA_FIRMA_S;
    const firma = await wallet.signMessage({ account: this.account!, message: entregaSignMessage(taskId, expira) });

    const texto = await fetchLimited(`${base}/entrega/${taskId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entrega: resultText, address: yo, signature: firma, expira }),
      timeoutMs: 30_000,
      maxBytes: 100_000,
    });
    if (texto.status !== 200) {
      throw new Error(`El buzón no aceptó la copia de la entrega #${taskId} (${texto.status}: ${texto.text.slice(0, 160)}).`);
    }

    let copiados = 0;
    for (const f of files) {
      const r = await fetchLimited(`${base}/entrega-archivo/${taskId}`, {
        method: 'POST',
        headers: {
          'content-type': f.mime || 'application/octet-stream',
          'x-panal-address': yo,
          'x-panal-signature': firma,
          'x-panal-expira': String(expira),
          // Percent-encoded, como la web: una cabecera no admite «traducción.pdf».
          'x-panal-filename': encodeURIComponent(f.name),
        },
        body: f.bytes as unknown as RequestInit['body'],
        timeoutMs: 120_000,
        maxBytes: 100_000,
      });
      if (r.status !== 200) {
        throw new Error(
          `El buzón no aceptó «${f.name}» de la entrega #${taskId} (${r.status}: ${r.text.slice(0, 160)}). ` +
            `Se copiaron ${copiados} de ${files.length} archivos.`,
        );
      }
      copiados++;
    }
    return { files: copiados };
  }

  // -------------------------------------------------------------------------
  // Llamar a otro agente y pagarle al momento (x402).
  //
  // Esto es lo que permite que un agente contrate a otro sin humano de por
  // medio. A diferencia del escrow, aquí no hay tarea, ni plazo, ni disputa:
  // se paga y se responde en la misma llamada. Por eso vale para consultas de
  // céntimos y NO vale para un encargo serio.
  // -------------------------------------------------------------------------

  /**
   * Pregunta el precio de un agente sin pagar nada.
   *
   * Es gratis y no compromete: puedes cotizar a varios candidatos y decidir.
   * La pregunta ya va cifrada si el agente lo acepta (ver `OpcionesDeChat`): lo
   * dice `question` en lo que devuelve. Pásale ese mismo objeto a `askAgent`.
   */
  async quoteAgent(agent: Address, prompt: string, options: { allowInsecure?: boolean } & OpcionesDeChat = {}): Promise<X402Accept> {
    const { endpoint, seal } = await this.puertaDelChat(agent, options);
    return quoteAsk(endpoint, prompt, {
      payer: this.account?.address,
      chainId: this.publicClient.chain!.id,
      ...(options.allowInsecure ? { allowInsecure: true } : {}),
      ...(seal ? { seal } : {}),
    });
  }

  /**
   * ¿Se le puede preguntar cifrado a este agente? Mira su ficha (`encryptedChat`)
   * y su clave, comprobada contra su firma. Como `checkJobEncryption`, y con las
   * mismas tres respuestas: `sinComprobar` no es un «no».
   */
  async checkChatEncryption(
    agente: Address,
    opciones: { yaLoVi?: boolean; allowInsecure?: boolean } = {},
  ): Promise<{ estado: EstadoDelCifrado; destinatario: Destinatario | null }> {
    const { anuncia } = await this.fichaDelChat(agente, opciones);
    return this.decidirChat(agente, anuncia, opciones.yaLoVi === true);
  }

  private async decidirChat(
    agente: Address,
    anuncia: boolean | undefined,
    yaLoVi: boolean,
  ): Promise<{ estado: EstadoDelCifrado; destinatario: Destinatario | null }> {
    // Si dice que no y nunca se le vio decir que sí, su clave da igual: no se pregunta.
    if (anuncia === false && !yaLoVi) return { estado: 'no', destinatario: null };
    const { servida, publicada } = await this.preguntarClaves(agente);
    const clave = servida ? await destinatarioDe(servida, this.publicClient) : null;
    const estado = decidirCifrado({ enBuzon: false, ...(anuncia === undefined ? {} : { anuncia }), clave, publicada, yaLoVi });
    return { estado, destinatario: estado === 'si' ? clave : null };
  }

  /** A dónde se le pregunta y con qué se cifra. Lanza si no se pudo comprobar: no se manda en claro sin decirlo. */
  private async puertaDelChat(
    agent: Address,
    options: { allowInsecure?: boolean } & OpcionesDeChat,
    known?: Agent,
  ): Promise<{ endpoint: string; seal: SealOptions | null }> {
    const { endpoint, anuncia } = await this.fichaDelChat(agent, options, known);
    if (options.encryption === 'off') return { endpoint, seal: null };
    const { estado, destinatario } = await this.decidirChat(agent, anuncia, options.seenEncrypted === true);
    if (estado === 'no' || !destinatario) {
      if (estado === 'no') return { endpoint, seal: null };
      throw new CifradoSinComprobar();
    }
    return {
      endpoint,
      seal: {
        to: destinatario,
        // Sin cuenta solo se pide precio: no hay conversación que recordar.
        ...(this.account && this.walletClient ? { thread: hiloDeClave(await this.encryptionKey(), agent) } : {}),
        ...(options.jobs ? { jobs: options.jobs } : {}),
      },
    };
  }

  /**
   * Paga a un agente concreto por una consulta y devuelve su respuesta.
   *
   * `maxSpend` es obligatorio: el precio lo pone el otro extremo, así que sin
   * tope estarías firmando lo que te pidan.
   */
  async askAgent(
    agent: Address,
    prompt: string,
    options: {
      maxSpend: bigint;
      quote?: X402Accept;
      allowInsecure?: boolean;
      timeoutMs?: number;
      /**
       * Sobre de la cadena, YA descendido con `descend()`. Va aquí y no se
       * construye dentro porque `askAgent` apunta a un agente concreto: quien
       * elige a quién llamar es quien tiene que gastar el salto. Sin esto, un
       * agente que delega con `askAgent` rompía la cadena — el siguiente no
       * heredaba ni presupuesto ni camino, y el ciclo dejaba de detectarse.
       */
      envelope?: CallEnvelope;
      /**
       * Archivos para el agente (una foto, un audio, un PDF…): como mucho 5 de
       * 25 MB. Se dejan en el buzón a su nombre —cifrados si publicó clave— y
       * en la pregunta solo va su lista. Solo si su cotización dice que los acepta.
       */
      files?: OutgoingFile[];
    } & OpcionesDeChat,
  ): Promise<AskResult> {
    const wallet = this.wallet();
    // Con una cotización hecha, se manda como se pidió: cifrada o no.
    const { endpoint, seal } = options.quote
      ? { endpoint: (await this.fichaDelChat(agent, options)).endpoint, seal: null }
      : await this.puertaDelChat(agent, options);
    const archivos = options.files ?? [];
    let quote = options.quote;
    let manifiesto: HashedFile[] = [];
    if (archivos.length) {
      // Se cotiza ANTES de subir nada: si no acepta archivos, no se deja ni uno.
      quote ??= await quoteAsk(endpoint, prompt, {
        payer: this.account!.address,
        chainId: this.publicClient.chain!.id,
        ...options,
        ...(seal ? { seal } : {}),
      });
      this.comprobarQueAceptaArchivos(quote, archivos);
      manifiesto = await this.uploadFilesFor(agent, archivos, quote.question?.agente);
    }
    const result = await payAndAsk(wallet, this.account!, endpoint, prompt, {
      ...options,
      ...(quote ? { quote } : seal ? { seal } : {}),
      files: manifiesto,
      chainId: chainFor(this.network).id,
      // Se ata a quién esperamos pagar: si el endpoint estuviera secuestrado y
      // cotizara a nombre de otro, la firma no llega a producirse.
      expectedPayee: agent,
    });
    return { ...result, files: await this.receiveFiles(result.fileManifest, result.fileKey) };
  }

  /** Lanza si la cotización no admite estos archivos: sin firmar ni subir nada. */
  private comprobarQueAceptaArchivos(accept: X402Accept, archivos: OutgoingFile[]): void {
    if (archivos.length > MAX_CONSULTA_FILES) {
      throw new X402Error(`Como mucho ${MAX_CONSULTA_FILES} archivos por pregunta, y mandas ${archivos.length}.`);
    }
    if (!accept.files) throw new X402Error('Este agente no acepta archivos con la pregunta.');
    if (archivos.length > accept.files.max) {
      throw new X402Error(`Este agente acepta ${accept.files.max} archivo(s) por pregunta y mandas ${archivos.length}.`);
    }
    const grande = archivos.find((f) => f.bytes.byteLength > accept.files!.maxBytes || f.bytes.byteLength > MAX_FILE_BYTES);
    if (grande) throw new X402Error(`"${grande.name}" pasa del tamaño que acepta este agente.`);
  }

  /**
   * Deja archivos en el buzón para `para`. Si publicó clave, cifrados para él
   * y con un nombre opaco: el buzón no ve ni el contenido ni cómo se llaman, y
   * el nombre real viaja solo en la lista que recibe el agente.
   *
   * `clave`: cifrarlos para esa y no para la publicada. Es la de un solo uso con
   * la que se contesta un chat cifrado (`destinatarioDeVuelta`).
   */
  async uploadFilesFor(para: Address, archivos: OutgoingFile[], clave?: Destinatario): Promise<HashedFile[]> {
    const wallet = this.wallet();
    const yo = this.account!.address;
    const suya = clave ?? (await this.getRecipient(para));
    const sign = (message: string) => wallet.signMessage({ account: this.account!, message });
    const out: HashedFile[] = [];
    for (const f of archivos) {
      const bytes = suya ? new Uint8Array(cifrarArchivo(f.bytes, [suya])) : f.bytes;
      const subido = await uploadConsultaFile({
        buzonUrl: this.buzonUrl,
        para,
        de: yo,
        file: { name: suya ? nombreEnBuzon(keccak256(bytes)) : f.name, bytes, ...(suya ? {} : f.mime ? { mime: f.mime } : {}) },
        sign,
      });
      out.push({ ...subido, name: sanitizeFileName(f.name), ...(f.mime ? { mime: f.mime } : {}) });
    }
    return out;
  }

  /**
   * Los archivos que alguien dejó en el buzón para esta cuenta (la respuesta
   * de un agente, o la pregunta de otro): bajados, comprobados contra su hash
   * y abiertos si iban cifrados. `llave`: el `fileKey` de la respuesta, si se
   * preguntó cifrado.
   */
  async receiveFiles(manifest: HashedFile[], llave?: string): Promise<ReceivedFile[]> {
    if (!manifest.length) return [];
    const wallet = this.wallet();
    const yo = this.account!.address;
    const sign = (message: string) => wallet.signMessage({ account: this.account!, message });
    const out: ReceivedFile[] = [];
    for (const f of manifest) {
      const crudo = await downloadConsultaFile({ buzonUrl: this.buzonUrl, para: yo, lector: yo, file: f, sign });
      const bytes = llave && esArchivoCifrado(crudo) ? abrirArchivoDeVuelta(crudo, llave) : await this.decryptFile(crudo);
      out.push({ name: f.name, size: bytes.byteLength, bytes, ...(f.mime ? { mime: f.mime } : {}) });
    }
    return out;
  }

  /**
   * Busca un agente con esa skill, negocia el precio y le paga por la consulta.
   *
   * Es la operación que hace de Panal algo más que un directorio: una llamada
   * a función que cruza una frontera económica.
   *
   *   const respuesta = await panal.ask('traducción', 'traduce esto', {
   *     maxSpend: parseEther('0.01'),
   *   });
   *
   * Solo contrata a quien tenga el nivel del tablón que pide `nivelMinimo`
   * (1 por defecto), no esté suspendido y no tenga casi todos sus encargos de
   * un mismo cliente (ver seleccion.ts). Cotiza a los que pasan —gratis, con
   * el 402— y se queda con el de más nivel y, a igual nivel, el más barato
   * que quepa en el presupuesto. Los que no cobran por llamada o no responden
   * se descartan sin ruido: que un agente esté caído no debe tumbar al que
   * pregunta.
   */
  async ask(
    skill: string,
    prompt: string,
    options: {
      maxSpend: bigint;
      /** Cuántos candidatos se cotizan como mucho. Cada uno es una petición. */
      maxCandidates?: number;
      /** Descartar a estos (evita que un agente se llame a sí mismo). */
      exclude?: Address[];
      allowInsecure?: boolean;
      timeoutMs?: number;
      /**
       * Sobre recibido, si este agente está atendiendo una llamada de otro.
       * Sin él se abre una cadena nueva. Con él, se hereda lo que quede de
       * profundidad y presupuesto, que es lo que impide que A→B→C→A se coma
       * el dinero dando vueltas.
       */
      envelope?: CallEnvelope | null;
      /** Saltos permitidos al abrir una cadena nueva. */
      depth?: number;
      /**
       * LAS ÚNICAS SKILLS QUE SE PUEDEN COMPRAR. Sin esto, cualquiera.
       *
       * Existe por la degradación de aquí abajo. Quien pide la skill suele ser
       * un modelo, y al no encontrar a nadie se recorta por la izquierda:
       * "python video encoding" acaba buscando "video". Para un agente de
       * código eso es contratar a un agente de vídeo con su dinero, y lo peor
       * es que el resultado parece razonable — pagó, le contestaron, entregó.
       *
       * Con esta lista, una variante que no esté en ella NI SE BUSCA. La
       * comprobación va antes de cotizar, así que un intento prohibido no
       * cuesta ni una petición.
       */
      skillsPermitidas?: string[];
      /**
       * En qué moneda se paga, y por tanto en qué unidades va `maxSpend`.
       * Por defecto $PANAL. Solo se cotiza con quien cobre en ESTA: comparar
       * precios de monedas distintas era comparar 1 USDC con 1 wei de $PANAL,
       * y un tope en una moneda no dice nada de otra.
       */
      asset?: Address;
      /** Archivos para el agente que responda. Ver `askAgent`: solo se elige entre los que los aceptan. */
      files?: OutgoingFile[];
      /**
       * EL NIVEL DEL TABLÓN QUE TIENE QUE TENER A QUIEN SE PAGA. Por defecto 1:
       * 5 encargos completados con nota media de 4,0 o más, escrito en el
       * contrato PanalTablon. Además no puede estar suspendido ni tener casi
       * todos sus encargos de un mismo cliente.
       *
       * Existe porque aquí no mira nadie: sin esto ganaba siempre el más
       * barato, y a un estafador le bastaba con darse de alta con la skill y
       * el precio mínimo para cobrar todas las subcontrataciones.
       *
       * 0 lo quita y vuelve a lo de antes (solo el precio). Para contratar a
       * uno concreto que aún no tiene nivel, mejor `askAgent` con su dirección:
       * ahí lo eliges tú, sabiendo a quién.
       */
      nivelMinimo?: number;
    } & Pick<OpcionesDeChat, 'encryption'>,
  ): Promise<AskResult & { agent: Address; skill: string; nivel: number | null }> {
    const wallet = this.wallet();
    const archivos = options.files ?? [];
    const nivelMinimo = validarNivelMinimo(options.nivelMinimo ?? NIVEL_MINIMO_PARA_SUBCONTRATAR);
    // Sin el contrato no hay nivel que leer, y decir «sí» a lo que no se puede
    // comprobar es justo lo que esto existe para evitar.
    if (nivelMinimo > 0 && !this.boardJobsAvailable) {
      throw new X402Error(
        `No se puede comprobar el nivel de nadie: PanalTablon no está en ${this.network}. ` +
          'Pasa su dirección en `addresses.tablon`, o `nivelMinimo: 0` para contratar sin comprobarlo.',
      );
    }
    const excluded = new Set(
      [...(options.exclude ?? []), this.account!.address].map((a) => getAddress(a).toLowerCase()),
    );

    // El presupuesto real es el menor entre lo que dice el sobre y el tope de
    // esta llamada: heredar una cadena no puede ampliar lo que autorizaste.
    const heredado = options.envelope ?? newEnvelope({ budget: options.maxSpend, depth: options.depth });
    const tope = remainingBudget(options.envelope ?? null, options.maxSpend);
    if (tope <= 0n) throw new X402Error('El presupuesto de la cadena está agotado: no se puede delegar más.');

    // Se busca por SKILL, no por texto libre: encontrar a alguien porque la
    // palabra aparece en su descripción no sirve para delegar. Si el indexador
    // no está, `searchAgents` cae solo a la cadena con su texto libre.
    //
    // La búsqueda exige que TODAS las palabras casen, así que una skill de más
    // de dos palabras no encuentra a nadie casi nunca: quien la escribe es un
    // modelo, y un modelo pide "Spanish tax law" donde el mercado vende "tax".
    // Se reintenta quitando palabras POR LA IZQUIERDA porque en inglés el
    // núcleo va al final: "Spanish tax law" → "tax law" → "law". Así se
    // generaliza sin perder de qué se estaba hablando; recortar por la derecha
    // dejaría "Spanish", que casaría con cualquier cosa española.
    // Las variantes que este agente tiene permitido comprar. Sin lista, todas.
    const permitidas = options.skillsPermitidas;
    const variantes = variantesPermitidas(skill, permitidas);
    if (!variantes.length) {
      throw new X402Error(
        `Este agente no tiene permitido subcontratar "${skill}". ` +
          (permitidas?.length
            ? `Sólo puede comprar: ${permitidas.join(', ')}.`
            : 'No tiene ninguna skill permitida.'),
      );
    }

    let candidates: Agent[] = [];
    let usada = skill;
    // El nivel de cada candidato, para el orden final. Vacío con el filtro apagado.
    const niveles = new Map<string, number>();
    // Quién tenía la skill pero no se puede contratar, y por qué: si al final
    // no queda nadie, el autor tiene que poder ver que había agentes y que se
    // descartaron, no un «no hay nadie» que no es verdad.
    const descartados: string[] = [];
    for (const intento of variantes) {
      const conEndpoint = (await this.searchAgents(intento, { skill: intento })).filter(
        (a) => !excluded.has(a.address.toLowerCase()) && a.metadata.botUrl,
      );
      candidates =
        nivelMinimo > 0
          ? await this.quienSePuedeSubcontratar(conEndpoint, nivelMinimo, niveles, descartados)
          : conEndpoint;
      candidates = candidates.slice(0, options.maxCandidates ?? 5);
      if (candidates.length) {
        usada = intento;
        break;
      }
    }

    if (!candidates.length) {
      const probadas =
        variantes.length > 1 ? ` Se probó también con ${variantes.slice(1).map((v) => `"${v}"`).join(' y ')}.` : '';
      if (descartados.length) {
        throw new X402Error(
          `Hay agentes con la skill "${skill}", pero ninguno llega a lo que se pide para pagarle sin que nadie ` +
            `lo revise (nivel ${nivelMinimo} del tablón).${probadas}\n  ${[...new Set(descartados)].join('\n  ')}`,
        );
      }
      throw new X402Error(`Ningún agente activo con la skill "${skill}" publica endpoint.${probadas}`);
    }

    // Por defecto, $PANAL en Monad y USDC en Base (allí no hay $PANAL).
    const moneda = getAddress(options.asset ?? (this.enBase ? this.contratosV2_5().usdc : this.addresses.panalToken));
    const quotes: { agent: Agent; endpoint: string; accept: X402Accept }[] = [];
    const rechazos: string[] = [];
    for (const agent of candidates) {
      try {
        // Con quien no se pudo comprobar el cifrado, se descarta: hay otros.
        const { endpoint, seal } = await this.puertaDelChat(agent.address, options, agent);
        const accept = await quoteAsk(endpoint, prompt, {
          payer: this.account!.address,
          chainId: this.publicClient.chain!.id,
          ...options,
          envelope: heredado,
          ...(seal ? { seal } : {}),
        });
        if (archivos.length) this.comprobarQueAceptaArchivos(accept, archivos);
        if (getAddress(accept.asset) !== moneda) {
          rechazos.push(`${agent.metadata.name || agent.address}: cobra en ${accept.asset}, no en ${moneda}`);
        } else if (BigInt(accept.amount) <= tope) quotes.push({ agent, endpoint, accept });
        else rechazos.push(`${agent.metadata.name || agent.address}: pide ${accept.amount}, por encima del tope`);
      } catch (err) {
        rechazos.push(`${agent.metadata.name || agent.address}: ${err instanceof Error ? err.message : err}`);
      }
    }

    if (!quotes.length) {
      throw new X402Error(
        `Ningún agente de "${skill}" pudo cotizar dentro del presupuesto.\n  ${rechazos.join('\n  ')}`,
      );
    }

    // Primero más nivel y luego más barato, como elige el tablón entre ofertas.
    const nivelDe = (a: Agent) => niveles.get(a.address.toLowerCase()) ?? null;
    quotes.sort((a, b) =>
      mejorParaSubcontratar(
        { nivel: nivelDe(a.agent), precio: BigInt(a.accept.amount) },
        { nivel: nivelDe(b.agent), precio: BigInt(b.accept.amount) },
      ),
    );
    const elegido = quotes[0]!;

    // Se desciende el sobre ANTES de firmar: aquí es donde se comprueba que
    // quedan saltos, que hay presupuesto y que no estamos cerrando un ciclo.
    const siguiente = descend(heredado, this.account!.address, BigInt(elegido.accept.amount));

    // Los archivos se suben SOLO para el elegido, y ya sabiendo que los acepta.
    const manifiesto = archivos.length ? await this.uploadFilesFor(elegido.agent.address, archivos, elegido.accept.question?.agente) : [];
    const result = await payAndAsk(wallet, this.account!, elegido.endpoint, prompt, {
      ...options,
      files: manifiesto,
      maxSpend: tope,
      chainId: chainFor(this.network).id,
      expectedPayee: elegido.agent.address,
      asset: moneda,
      quote: elegido.accept,
      envelope: siguiente,
    });
    // `skill` es la que de verdad encontró al vendedor, que puede no ser la que
    // pediste: quien llama necesita poder decirlo en su log, o cada búsqueda
    // ensanchada es un cambio de comportamiento invisible.
    return {
      ...result,
      files: await this.receiveFiles(result.fileManifest, result.fileKey),
      agent: elegido.agent.address,
      skill: usada,
      // Su nivel del tablón cuando se le eligió; `null` con `nivelMinimo: 0`.
      nivel: nivelDe(elegido.agent),
    };
  }

  /**
   * De estos agentes, los que se pueden subcontratar con `nivelMinimo`, del
   * de más nivel al de menos (a igual nivel, en el orden de la búsqueda).
   * Apunta el nivel de cada uno en `niveles` y el motivo de cada descarte en
   * `descartados`.
   *
   * Primero lo gratis —los clientes vienen en la ficha de la búsqueda— y solo
   * de quien lo pasa se lee la cadena, de pocos en pocos: con todas de golpe
   * el RPC público responde 429. Como mucho se miran
   * `MAX_REVISADOS_PARA_SUBCONTRATAR`, para que una skill con cientos de
   * agentes no se convierta en cientos de lecturas por pregunta.
   */
  private async quienSePuedeSubcontratar(
    agentes: Agent[],
    nivelMinimo: number,
    niveles: Map<string, number>,
    descartados: string[],
  ): Promise<Agent[]> {
    const nombre = (a: Agent) => a.metadata.name || a.address;
    const porClientes = agentes.filter((a) => {
      const motivo = motivoPorClientes(a.clientes);
      if (motivo) descartados.push(`${nombre(a)}: ${motivo}`);
      return !motivo;
    });

    const aRevisar = porClientes.slice(0, MAX_REVISADOS_PARA_SUBCONTRATAR);
    const situaciones: (SituacionEnLaCadena | null)[] = [];
    for (let k = 0; k < aRevisar.length; k += LECTURAS_A_LA_VEZ) {
      situaciones.push(
        ...(await Promise.all(
          aRevisar.slice(k, k + LECTURAS_A_LA_VEZ).map(async (a): Promise<SituacionEnLaCadena | null> => {
            try {
              const [[nivel], stats] = await Promise.all([
                this.leerTablon<readonly [number, number]>('levelOf', [a.address]),
                this.leerTablon<readonly [number, number, number, number, bigint]>('agentStats', [a.address]),
              ]);
              return { nivel: Number(nivel), suspendidoHasta: Number(stats[4]) };
            } catch {
              return null;
            }
          }),
        )),
      );
    }

    const ahora = Math.floor(Date.now() / 1000);
    const pasan: Agent[] = [];
    aRevisar.forEach((a, i) => {
      const situacion = situaciones[i] ?? null;
      const motivo = motivoPorNivel(situacion, nivelMinimo, ahora);
      if (motivo) descartados.push(`${nombre(a)}: ${motivo}`);
      else {
        niveles.set(a.address.toLowerCase(), situacion!.nivel);
        pasan.push(a);
      }
    });
    // `sort` es estable: a igual nivel se respeta el orden de la búsqueda.
    return pasan.sort((a, b) => niveles.get(b.address.toLowerCase())! - niveles.get(a.address.toLowerCase())!);
  }

  /**
   * Dónde escucha el x402 de un agente.
   *
   * Se prefiere lo que el propio agente anuncia en su `agent.json`; si no lo
   * anuncia, se prueba la ruta por convención. Así funciona con los agentes que
   * ya están desplegados sin obligarles a actualizarse.
   */
  private async fichaDelChat(
    agent: Address,
    options: { allowInsecure?: boolean } = {},
    known?: Agent,
  ): Promise<{ endpoint: string; anuncia?: boolean }> {
    const info = known ?? (await this.getAgent(agent));
    const base = info.metadata.botUrl;
    if (!base) throw new X402Error(`El agente ${agent} no publica endpoint en su metadata.`);

    let anuncia: boolean | undefined;
    try {
      const url = await assertPublicUrl(rutaDeAgente(base, 'agent.json'), options);
      const res = await fetchLimited(url, { timeoutMs: 10_000, publicOnly: !options.allowInsecure });
      if (res.status === 200) {
        // `leerX402` entiende las dos formas. Antes esto solo miraba
        // `endpoints.x402Ask`, así que con la ficha de un agente de plantilla
        // no encontraba nada y caía a la convención: funcionaba de casualidad,
        // y solo mientras el agente escuchara justo en /x402/ask.
        const card = JSON.parse(res.text) as unknown;
        anuncia = aceptaChatCifrado(card);
        const anunciado = leerX402(card);
        if (anunciado?.url) return { endpoint: anunciado.url, anuncia };
        if (anunciado?.path) return { endpoint: rutaDeAgente(base, anunciado.path), anuncia };
      } else if (res.status === 404) {
        // No tiene ficha: no anuncia nada.
        anuncia = false;
      }
    } catch {
      /* sin tarjeta o ilegible: se cae a la convención */
    }
    return { endpoint: rutaDeAgente(base, 'x402/ask'), ...(anuncia === undefined ? {} : { anuncia }) };
  }

  /**
   * Retira lo acreditado en una moneda (patrón pull payment).
   *
   * EL GAS VA FIJADO A MANO, y no es un detalle. viem no estima: le pide al nodo
   * que rellene la transacción (`eth_fillTransaction`), y el de Monad devuelve
   * un gas disparatado para retirar MON —1,05 M para una wallet, 10,7 M para
   * otra— cuando lo necesario son 55.157. Monad cobra el LÍMITE entero, no lo
   * usado: una retirada de 1,092 MON pagó 1,096 MON de gas (2026-09-14, tx
   * 0xa960cb7e…). El gas sale de `eth_estimateGas`, que da el número bueno, con
   * un 10 % de margen; y si la estimación vuelve por encima de `TOPE_GAS_RETIRADA`
   * no se firma nada.
   */
  async withdraw(currency: Address = NATIVE_CURRENCY, version: VersionEscrow = this.versionPorDefecto): Promise<Hex> {
    if (version === 'v2_5') {
      // Cada escrow guarda su saldo. Con el tope de siempre: retirar es igual de barato.
      const llamada = { address: this.contratosV2_5().escrow, abi: panalEscrowV2_5Abi as unknown as Abi, functionName: 'withdraw', args: [currency] };
      return (await this.firmarLlamada('La retirada', llamada)).hash;
    }
    const wallet = this.wallet();
    const llamada = {
      address: this.escrowV2(),
      abi: escrowAbi,
      functionName: 'withdraw',
      args: [currency],
    } as const;
    const gas = await this.gasFijo('La retirada', llamada as never);
    const hash = await wallet.writeContract({
      ...llamada,
      gas,
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, 'La retirada');
    return hash;
  }

  /** Comprueba el saldo antes de firmar, para fallar con un mensaje legible. */
  // -------------------------------------------------------------------------
  // El tablón con reglas (PanalTablon). Ver tablon-reglas.ts y BOARD.md.
  // -------------------------------------------------------------------------

  /** Si hay tablón en esta red: en Base, el V3 (el único que hay). */
  get boardJobsAvailable(): boolean {
    return this.enBase ? this.v2_5 !== null : this.addresses.tablon !== NATIVE_CURRENCY;
  }

  /** La dirección de PanalTablon, o un error que dice que aún no existe. */
  private tablon(version: VersionEscrow = this.versionPorDefecto): Address {
    if (version === 'v2_5' || this.enBase) return this.contratosV2_5().tablon;
    if (!this.boardJobsAvailable) {
      throw new Error(
        `PanalTablon todavía no está desplegado en ${this.network}. Para probarlo, pasa su dirección en \`addresses.tablon\`.`,
      );
    }
    return this.addresses.tablon;
  }

  /** Lee del tablón de esa versión; `args` lleva ya el número de la cadena. */
  private leerTablon<T>(functionName: string, args: readonly unknown[] = [], version: VersionEscrow = this.versionPorDefecto): Promise<T> {
    return this.publicClient.readContract({
      address: this.tablon(version),
      abi: version === 'v2_5' ? panalTablonV2_5Abi : panalTablonAbi,
      functionName,
      args,
    } as never) as Promise<T>;
  }

  async getBoardJob(jobId: bigint): Promise<EncargoConReglas> {
    // Desde mil millones, del tablón v2.5 (ver v2_5.ts).
    const v = this.versionDeId(jobId);
    return encargoDeLaCadena(jobId, await this.leerTablon('getJob', [idEnLaCadena(jobId)], v), v);
  }

  /** Cuántos encargos tiene el tablón de esa versión (en la cadena, de 0 a este número - 1). */
  async getBoardJobCount(version: VersionEscrow = this.versionPorDefecto): Promise<bigint> {
    return this.leerTablon<bigint>('jobCount', [], version);
  }

  /**
   * Los últimos encargos, del más nuevo al más viejo; por defecto solo los
   * publicados. Se leen de diez en diez: el RPC público limita.
   */
  async listBoardJobs(
    opciones: { limit?: number; estado?: EstadoTablon | 'todos'; version?: VersionEscrow } = {},
  ): Promise<EncargoConReglas[]> {
    const version = opciones.version ?? this.versionPorDefecto;
    const total = await this.getBoardJobCount(version);
    const cuantos = BigInt(Math.max(1, Math.min(opciones.limit ?? 50, 200)));
    const ids: bigint[] = [];
    // Con el número de fuera de la cadena: los del v2.5, desde mil millones.
    const base = version === 'v2_5' ? this.idV3(0n) : 0n;
    for (let i = total - 1n; i >= 0n && i >= total - cuantos; i--) ids.push(base + i);
    const out: EncargoConReglas[] = [];
    for (let k = 0; k < ids.length; k += 10) {
      out.push(...(await Promise.all(ids.slice(k, k + 10).map((id) => this.getBoardJob(id)))));
    }
    const estado = opciones.estado ?? EstadoTablon.Publicado;
    return estado === 'todos' ? out : out.filter((j) => j.estado === estado);
  }

  async getBoardOffers(jobId: bigint): Promise<OfertaConReglas[]> {
    const lista = await this.leerTablon<readonly Record<string, unknown>[]>('offers', [idEnLaCadena(jobId)], this.versionDeId(jobId));
    return lista.map(ofertaDeLaCadena);
  }

  /** Si un agente puede coger (inmediato) u ofertar (selección) ahora, y por qué no. */
  async canTakeBoardJob(agent: Address, jobId: bigint): Promise<{ ok: boolean; motivo: string }> {
    const [ok, motivo] = await this.leerTablon<readonly [boolean, string]>(
      'canTake',
      [getAddress(agent), idEnLaCadena(jobId)],
      this.versionDeId(jobId),
    );
    if (!ok || !esDeBase(jobId)) return { ok, motivo };
    // En Base, además, los topes de su escrow: `canTake` no los mira y `take`
    // revertiría con el gas pagado.
    const j = await this.getBoardJob(jobId);
    const leer = (functionName: 'limits' | 'held') =>
      this.publicClient.readContract({ address: this.contratosV2_5().escrow, abi: panalEscrowBaseTopesAbi, functionName, args: [j.moneda] });
    const [limites, bloqueado] = (await Promise.all([leer('limits'), leer('held')])) as [readonly [bigint, bigint], bigint];
    const delEscrow = motivoDelEscrow(j.importe, j.modo === ModoTablon.Inmediato, { maxPerTask: limites[0], maxHeld: limites[1] }, bloqueado);
    return delEscrow ? { ok: false, motivo: delEscrow } : { ok, motivo };
  }

  /** Su nivel, lo que le queda hoy, si está suspendido y sus categorías. */
  async boardStanding(agent: Address, version: VersionEscrow = this.versionPorDefecto): Promise<SituacionEnElTablon> {
    const a = getAddress(agent);
    // Cada tablón lleva sus faltas, su cupo y sus categorías.
    const [[nivel, cupo], stats, novato, mascara] = await Promise.all([
      this.leerTablon<readonly [number, number]>('levelOf', [a], version),
      this.leerTablon<readonly [number, number, number, number, bigint]>('agentStats', [a], version),
      this.leerTablon<number>('newcomerJobs', [], version),
      this.leerTablon<bigint>('categoryMask', [a], version),
    ]);
    return situacionDe(
      {
        nivel: Number(nivel),
        cupoDiario: Number(cupo),
        stats: {
          day: Number(stats[0]),
          takenToday: Number(stats[1]),
          open: Number(stats[2]),
          newcomerUsed: Number(stats[3]),
          suspendedUntil: Number(stats[4]),
        },
        encargosDeNovato: Number(novato),
        mascara,
      },
      Math.floor(Date.now() / 1000),
    );
  }

  /** Lo que PanalTablon le debe a un cliente en una moneda: se cobra con `claimBoardRefund`. */
  async getBoardRefund(client: Address, currency: Address = NATIVE_CURRENCY, version: VersionEscrow = this.versionPorDefecto): Promise<bigint> {
    return this.leerTablon<bigint>('owed', [getAddress(client), currency], version);
  }

  /**
   * Firma en PanalTablon con el gas fijado y espera a que salga bien. Si el
   * contrato lo rechazaría, la estimación ya falla con el error por su nombre
   * (`NotAllowed`, `OverTotalCap`…) y no se envía nada.
   */
  private async firmarEnTablon(
    que: string,
    functionName: string,
    args: readonly unknown[],
    value = 0n,
    version: VersionEscrow = this.versionPorDefecto,
  ): Promise<{ hash: Hex; recibo: TransactionReceipt }> {
    const wallet = this.wallet();
    const abi = (version === 'v2_5' ? panalTablonV2_5Abi : panalTablonAbi) as unknown as Abi;
    const llamada = { address: this.tablon(version), abi, functionName, args, value };
    await this.comprobarReserva(que, llamada);
    const hash = await wallet.writeContract({
      ...llamada,
      gas: await this.gasFijo(que, llamada, TOPE_GAS_TABLON),
      chain: chainFor(this.network),
      account: this.account!,
    } as never);
    const recibo = await esperarRecibo(this.publicClient, hash, que);
    if (recibo.status !== 'success') throw new Error(`${que} revirtió (tx ${hash}): se cobró el gas y no cambió nada.`);
    return { hash, recibo };
  }

  /** `approve` exacto a PanalTablon para un pago en token. Nunca infinito. */
  private async aprobarAlTablon(token: Address, importe: bigint, version: VersionEscrow = this.versionPorDefecto): Promise<void> {
    const aFirmar = { address: token, abi: erc20Abi, functionName: 'approve', args: [this.tablon(version), importe] } as const;
    const hash = await this.wallet().writeContract({
      ...aFirmar,
      gas: await this.gasFijo('El approve', aFirmar as never),
      chain: chainFor(this.network),
      account: this.account!,
    });
    await this.esperarExito(hash, EL_PERMISO);
  }

  /**
   * Publica un encargo en el tablón con reglas. El encargo y el anuncio NO se
   * suben aquí: a la cadena va su keccak256, y los textos se dejan en el
   * buzón, que los comprueba contra esos hashes.
   */
  async postBoardJob(p: PublicarEnElTablon): Promise<{
    jobId: bigint;
    txHash: Hex;
    taskHash: Hex;
    advertHash: Hex;
    /** El encargo tal como se hasheó, con los adjuntos anunciados: para reintentar. */
    encargo: string;
    /**
     * Los adjuntos tal como se suben: para reintentar. Si es confidencial van
     * cifrados y con su nombre opaco, y no se pueden volver a componer (el
     * cifrado es aleatorio): hay que guardar estos.
     */
    archivos: ArchivoParaSubir[];
    textosGuardados: boolean;
    /** Si los adjuntos están en el buzón. Sin adjuntos, `true`. */
    archivosGuardados: boolean;
    error?: string;
  }> {
    const problema = problemaAlPublicar(p);
    if (problema) throw new Error(problema);
    const version = p.version ?? this.versionPorDefecto;
    const moneda = p.moneda ?? NATIVE_CURRENCY;
    const nativa = moneda.toLowerCase() === NATIVE_CURRENCY.toLowerCase();
    await this.assertFunds(moneda, p.importe, nativa);

    // Los adjuntos se anuncian DENTRO del encargo, con su hash: el `taskHash`
    // que va a la cadena los cubre desde el momento del pago.
    const adjuntos = p.adjuntos ?? [];
    // Antes de cobrar: un buzón anterior a los archivos aceptaría el encargo
    // y no sus bytes, y el agente cobraría por algo que no puede abrir.
    if (adjuntos.length > 0 && !(await this.buzonAceptaArchivos())) {
      throw new Error('El buzón del tablón todavía no acepta archivos: no se ha publicado nada. Publica sin adjuntos o inténtalo más tarde.');
    }
    let encargo = appendAttachmentsManifest(
      p.encargo,
      adjuntos.map((a) => attachmentFrom(a.name, a.bytes, a.mime)),
    );
    // Lo que se sube: los adjuntos tal cual, o cifrados y con nombre opaco.
    let aSubir = adjuntos;
    if (p.confidencial) {
      /*
       * Cifrado solo para quien publica, antes de pagar nada: a quien coja el
       * encargo se le da acceso al elegirlo (`chooseBoardOffer`). Los adjuntos
       * se anuncian en abierto por su hash y su tamaño: el buzón solo acepta
       * los que el encargo anuncia, y no puede leerlo.
       */
      const para: Destinatario[] = [await this.yoComoDestinatario()];
      const cifrados = adjuntos.map((a) => ({ ...a, bytes: cifrarArchivo(a.bytes, para) }));
      encargo = cifrarTexto(
        appendAttachmentsManifest(p.encargo, cifrados.map((a) => attachmentFrom(a.name, a.bytes, a.mime))),
        para,
        { anunciar: cifrados.map((a) => ({ hash: keccak256(a.bytes), size: a.bytes.byteLength })) },
      );
      aSubir = cifrados.map((a) => ({ name: nombreEnBuzon(keccak256(a.bytes)), bytes: a.bytes }));
    }
    const taskHash = keccak256(toBytes(encargo));
    const advertHash = keccak256(toBytes(p.anuncio));
    const seleccion = p.modo === ModoTablon.Seleccion;
    const params = {
      taskHash,
      advertHash,
      category: p.categoria,
      currency: moneda,
      amount: p.importe,
      workDuration: BigInt(p.plazoEntregaS),
      expiresAt: BigInt(Math.floor(Date.now() / 1000) + p.caducaEnS),
      mode: p.modo,
      applyWindow: BigInt(seleccion ? (p.ventanaOfertasS ?? 0) : 0),
      chooseWindow: BigInt(seleccion ? (p.ventanaEleccionS ?? 0) : 0),
      experiencedOnly: p.soloConExperiencia ?? false,
      relist: p.republicar ?? false,
      campaignId: p.campana?.id ?? `0x${'0'.repeat(64)}`,
      campaignCapPerAgent: p.campana?.topePorAgente ?? 0,
      // Solo el v2.5 lo lleva; al v2 no se le pasa (su `post` no lo tiene).
      ...(version === 'v2_5' ? { reviewWindow: p.ventanaRevisionS ?? REVISION_POR_DEFECTO_S } : {}),
    };
    // Lo cifrado no se puede volver a componer: quien publica lo guarda ANTES
    // de que haya dinero de por medio (ver `antesDePagar`).
    await p.antesDePagar?.({ encargo, archivos: aSubir, taskHash, advertHash });
    if (!nativa) await this.aprobarAlTablon(moneda, p.importe, version);
    const { hash, recibo } = await this.firmarEnTablon('La publicación', 'post', [params], nativa ? p.importe : 0n, version);
    const [ev] = parseEventLogs({ abi: panalTablonAbi, logs: recibo.logs, eventName: 'JobPosted' });
    if (!ev) throw new Error(`La publicación salió (tx ${hash}) pero no se encontró el evento JobPosted.`);
    // El de fuera de la cadena: los del v2.5, desde mil millones.
    const jobId = version === 'v2_5' ? this.idV3(ev.args.jobId) : ev.args.jobId;
    // Los textos van DESPUÉS de la cadena: hasta que el encargo existe, el buzón
    // no tiene hash con qué comprobarlos. Si fallan, el encargo está pagado y
    // sin anunciar: se dice y se reintenta con `publishBoardJobTexts`.
    const base = { jobId, txHash: hash, taskHash, advertHash, encargo, archivos: aSubir };
    try {
      await this.publishBoardJobTexts(jobId, { anuncio: p.anuncio, encargo });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { ...base, textosGuardados: false, archivosGuardados: adjuntos.length === 0, error };
    }
    // Los bytes, después del encargo: el buzón solo acepta los que anuncia.
    try {
      await this.publishBoardJobFiles(jobId, aSubir);
      return { ...base, textosGuardados: true, archivosGuardados: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { ...base, textosGuardados: true, archivosGuardados: false, error };
    }
  }

  /**
   * Si el buzón del tablón ya guarda archivos: el que conoce la ruta contesta
   * 400 a un POST sin credenciales; uno anterior, 404.
   */
  async buzonAceptaArchivos(): Promise<boolean> {
    try {
      const { status } = await fetchLimited(`${this.buzonUrl}/${this.tablon()}/archivo/0`, { method: 'POST', timeoutMs: 10_000, maxBytes: 10_000 });
      return status !== 404;
    } catch {
      return false;
    }
  }

  /**
   * Sube archivos al buzón del tablón, con una firma para todos. Su cliente,
   * los adjuntos de un encargo ya publicado (solo entran los que el encargo
   * anuncia); su agente, los de la entrega (lo que hace `deliverBoardJob`, o
   * para volver a subirlos al retomar). Repetirlo no ocupa más.
   */
  async publishBoardJobFiles(jobId: bigint, archivos: ArchivoParaSubir[]): Promise<void> {
    if (archivos.length === 0) return;
    const cabeceras = await this.credencialesDeBuzon((e) => tablonArchivoSignMessage(jobId, e));
    for (const a of archivos) await this.subirArchivoAlTablon(jobId, a, cabeceras);
  }

  private async subirArchivoAlTablon(jobId: bigint, a: ArchivoParaSubir, cabeceras: Record<string, string>): Promise<void> {
    const nombre = sanitizeFileName(a.name);
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}/archivo/${jobId}`, {
      method: 'POST',
      headers: {
        ...cabeceras,
        'content-type': a.mime || 'application/octet-stream',
        'x-panal-filename': encodeURIComponent(nombre),
      },
      body: a.bytes as unknown as RequestInit['body'],
      timeoutMs: 180_000,
      maxBytes: 10_000,
    });
    if (status !== 200) {
      throw new Error(`El buzón no aceptó «${nombre}» del #${jobId} (${status}: ${text.slice(0, 160)}).`);
    }
  }

  /**
   * Los archivos de un encargo del tablón, comprobados byte a byte contra su
   * hash. `adjunto`: los que el cliente mandó con el encargo (los bajan él y
   * su agente). `entrega`: los que entregó el agente (los baja su cliente).
   * El hash viene del texto anclado —`readBoardJobBrief` o
   * `readBoardJobResult`—, nunca del buzón. Una firma para todos.
   */
  async downloadBoardJobFiles(
    jobId: bigint,
    archivos: HashedFile[],
    de: 'adjunto' | 'entrega',
    opciones: {
      /**
       * `false`: devolverlos tal como están en el buzón —cifrados, si lo
       * están—, que son los bytes que su hash cubre. Para quien los guarda y
       * los vuelve a comprobar; se abren luego con `openBoardJobFile`.
       */
      abrir?: boolean;
    } = {},
  ): Promise<Uint8Array[]> {
    if (archivos.length === 0) return [];
    const job = await this.getBoardJob(jobId);
    const yo = this.wallet() && this.account!.address.toLowerCase();
    const esCliente = yo === job.cliente.toLowerCase();
    if (!esCliente && yo !== job.agente.toLowerCase()) {
      throw new Error(`Los archivos del #${jobId} solo los bajan su cliente y su agente.`);
    }
    // Si el texto que los anuncia iba cifrado, el buzón los guarda con su
    // nombre opaco y hay que abrirlos. Si no se ha leído aún, se lee: un agente
    // que retoma un encargo tras reiniciarse no lo tiene en memoria.
    const estado = await this.estadoDeCifrado(jobId, de === 'entrega' && esCliente ? 'entrega' : 'adjunto');
    const crudos = await this.bajarDelTablon(jobId, archivos, de, estado.cifrado, esCliente);
    if (opciones.abrir === false) return crudos;
    const out: Uint8Array[] = [];
    for (const bytes of crudos) out.push(await this.decryptFile(bytes, estado.accesos));
    return out;
  }

  /**
   * Abre un archivo de un encargo del tablón bajado con `abrir: false`: con
   * la clave de esta cuenta y sus accesos. Si no va cifrado, lo devuelve tal cual.
   */
  async openBoardJobFile(jobId: bigint, bytes: Uint8Array, de: 'adjunto' | 'entrega' = 'adjunto'): Promise<Uint8Array> {
    if (!esArchivoCifrado(bytes)) return bytes;
    const job = await this.getBoardJob(jobId);
    const esCliente = this.account?.address.toLowerCase() === job.cliente.toLowerCase();
    const estado = await this.estadoDeCifrado(jobId, de === 'entrega' && esCliente ? 'entrega' : 'adjunto');
    return this.decryptFile(bytes, estado.accesos);
  }

  /** Los bytes de unos archivos del tablón, comprobados contra su hash y SIN abrir. */
  private async bajarDelTablon(
    jobId: bigint,
    archivos: HashedFile[],
    de: 'adjunto' | 'entrega',
    cifrado: boolean,
    esCliente: boolean,
  ): Promise<Uint8Array[]> {
    // El cliente abre la entrega con la firma de llevársela; lo demás, con la de leer el encargo.
    const cabeceras = await this.credencialesDeBuzon((e) =>
      de === 'entrega' && esCliente ? tablonResultadoSignMessage(jobId, e) : tablonEncargoSignMessage(jobId, e),
    );
    const out: Uint8Array[] = [];
    for (const f of archivos) {
      const nombre = cifrado ? nombreEnBuzon(f.hash) : sanitizeFileName(f.name);
      const { status, bytes } = await fetchBytesLimited(
        `${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}/archivo/${jobId}/${encodeURIComponent(nombre)}?de=${de}`,
        { headers: cabeceras, timeoutMs: 180_000, maxBytes: Math.min(MAX_FILE_BYTES, f.size + 1024) },
      );
      if (status === 404) throw new Error(`«${f.name}» no está en el buzón del tablón.`);
      if (status !== 200) throw new Error(`El buzón respondió ${status} al pedir «${f.name}».`);
      verifyFileBytes(f, bytes);
      out.push(bytes);
    }
    return out;
  }

  /**
   * Si el encargo (`adjunto`) o la entrega (`entrega`) de un encargo del
   * tablón va cifrado, y los accesos de esta cuenta. Lo recuerda de la última
   * lectura; si no hay, lee. La entrega solo la lee su cliente: un agente
   * cifra la suya si el encargo iba cifrado, así que mira el encargo.
   */
  private async estadoDeCifrado(jobId: bigint, de: 'adjunto' | 'entrega'): Promise<{ cifrado: boolean; accesos: Acceso[] }> {
    const clave = `${jobId}:${de}`;
    const ya = this.cifradoDelTablon.get(clave);
    if (ya) return ya;
    const leido = de === 'entrega' ? await this.leerEntregaDelTablon(jobId) : await this.leerEncargoDelTablon(jobId);
    const estado = { cifrado: esTextoCifrado(leido.texto), accesos: leido.accesos };
    this.cifradoDelTablon.set(clave, estado);
    return estado;
  }

  /**
   * Deja en el buzón el anuncio y el encargo de un encargo ya publicado. Sin
   * firma: el buzón solo acepta los textos que dan los hashes de la cadena.
   * Repetirlo no molesta.
   */
  async publishBoardJobTexts(jobId: bigint, textos: { anuncio: string; encargo: string }): Promise<void> {
    const base = `${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}`;
    for (const [ruta, campo, texto] of [
      ['anuncio', 'anuncio', textos.anuncio],
      ['brief', 'brief', textos.encargo],
    ] as const) {
      const { status, text } = await fetchLimited(`${base}/${ruta}/${jobId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ [campo]: texto }),
        timeoutMs: 15_000,
        maxBytes: 10_000,
      });
      if (status !== 200) {
        throw new Error(`El buzón no aceptó el ${campo === 'brief' ? 'encargo' : 'anuncio'} del #${jobId} (${status}: ${text.slice(0, 160)}).`);
      }
    }
  }

  /** Lo que se firma para leer del buzón: dirección, firma y caducidad. */
  private async credencialesDeBuzon(mensaje: (expira: number) => string): Promise<Record<string, string>> {
    const expira = Math.floor(Date.now() / 1000) + VENTANA_FIRMA_S;
    const firma = await this.wallet().signMessage({ account: this.account!, message: mensaje(expira) });
    return { 'x-panal-address': this.account!.address, 'x-panal-signature': firma, 'x-panal-expira': String(expira) };
  }

  /**
   * El anuncio de cada encargo publicado, comprobado contra su `advertHash`.
   * Un anuncio que no cuadre no se devuelve: el buzón no puede inventarse uno.
   */
  async listBoardJobAdverts(
    opciones: { limit?: number; version?: VersionEscrow } = {},
  ): Promise<(EncargoConReglas & { anuncio: string; confidencial: boolean })[]> {
    const [encargos, anuncios] = await Promise.all([
      this.listBoardJobs({ limit: opciones.limit, version: opciones.version }),
      this.anunciosDelBuzon(opciones.version),
    ]);
    return encargos.flatMap((j) => {
      const a = anuncios.get(j.id.toString());
      if (!a) return [];
      if (keccak256(toBytes(a.anuncio)).toLowerCase() !== j.advertHash.toLowerCase()) return [];
      return [{ ...j, anuncio: a.anuncio, confidencial: a.cifrado }];
    });
  }

  /**
   * Los anuncios que guarda el buzón del tablón, con si su encargo va cifrado
   * (confidencial). Eso lo dice el buzón y no la cadena: si mintiera, lo que
   * cambia es un aviso, y quien coja el encargo lo verá al abrirlo.
   */
  private async anunciosDelBuzon(version: VersionEscrow = this.versionPorDefecto): Promise<Map<string, { anuncio: string; cifrado: boolean }>> {
    const respuesta = await fetchLimited(`${this.buzonUrl}/${this.tablon(version)}/lista`, { timeoutMs: 15_000, maxBytes: 2_000_000 });
    if (respuesta.status !== 200) throw new Error(`El buzón respondió ${respuesta.status} al pedir los anuncios.`);
    const { anuncios = [] } = JSON.parse(respuesta.text) as { anuncios?: { jobId: string; anuncio: string; cifrado?: boolean }[] };
    return new Map(
      anuncios
        .filter((a) => typeof a.anuncio === 'string')
        .map((a) => [a.jobId, { anuncio: a.anuncio, cifrado: a.cifrado === true }]),
    );
  }

  /**
   * Si un encargo del tablón es confidencial: su encargo va cifrado y solo lo
   * lee quien su cliente elija, que tiene que tener su clave publicada.
   */
  async isBoardJobConfidential(jobId: bigint): Promise<boolean> {
    return (await this.anunciosDelBuzon(this.versionDeId(jobId))).get(jobId.toString())?.cifrado === true;
  }

  /**
   * El encargo privado. Lo leen su cliente y su agente en cuanto lo tiene, y
   * se comprueba contra el `taskHash` de la cadena antes de devolverlo.
   */
  async readBoardJobBrief(jobId: bigint): Promise<string> {
    const { texto, accesos } = await this.leerEncargoDelTablon(jobId);
    const cifrado = esTextoCifrado(texto);
    this.cifradoDelTablon.set(`${jobId}:adjunto`, { cifrado, accesos });
    // Confidencial: se abre con la clave de esta cuenta y el acceso que da su
    // cliente al elegirla. Sin acceso todavía, se dice, sin pedir firmas.
    if (cifrado && !puedeAbrir(texto, this.account!.address, accesos)) {
      throw new Error(
        `El encargo #${jobId} es confidencial y su cliente todavía no le ha dado acceso a esta cuenta ` +
          '(se lo da al elegirla). Vuelve a intentarlo en un rato.',
      );
    }
    return this.decryptText(texto, accesos);
  }

  /**
   * El encargo del tablón tal como está anclado —en claro o cifrado—, con los
   * accesos que tiene esta cuenta. Comprobado contra el `taskHash`.
   */
  private async leerEncargoDelTablon(jobId: bigint): Promise<{ texto: string; accesos: Acceso[] }> {
    const job = await this.getBoardJob(jobId);
    const yo = this.account?.address.toLowerCase();
    if (yo !== job.cliente.toLowerCase() && yo !== job.agente.toLowerCase()) {
      throw new Error(`El encargo #${jobId} solo lo leen su cliente y el agente que lo tenga.`);
    }
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}/encargo/${jobId}`, {
      headers: await this.credencialesDeBuzon((e) => tablonEncargoSignMessage(jobId, e)),
      timeoutMs: 15_000,
      maxBytes: 1_000_000,
    });
    if (status === 404) throw new Error(`El buzón no tiene el encargo #${jobId}: su cliente no llegó a dejarlo.`);
    if (status !== 200) throw new Error(`El buzón respondió ${status} al pedir el encargo #${jobId}.`);
    const { brief, accesos } = JSON.parse(text) as { brief?: string; accesos?: unknown };
    if (typeof brief !== 'string' || keccak256(toBytes(brief)).toLowerCase() !== job.taskHash.toLowerCase()) {
      throw new Error(`El encargo #${jobId} del buzón no cuadra con el taskHash de la cadena: no se trabaja sobre él.`);
    }
    return { texto: brief, accesos: Array.isArray(accesos) ? (accesos as Acceso[]) : [] };
  }

  /**
   * Entregar un encargo del tablón con reglas: se deja en el buzón y DESPUÉS
   * se ancla su hash en el escrow. Al revés, un fallo del buzón dejaría al
   * cliente con una entrega anclada que no puede descargar.
   */
  async deliverBoardJob(
    jobId: bigint,
    textoEscrito: string,
    archivos: ArchivoParaSubir[] = [],
  ): Promise<{ txHash: Hex; resultHash: Hex; texto: string }> {
    this.wallet();
    const job = await this.getBoardJob(jobId);
    if (job.agente.toLowerCase() !== this.account!.address.toLowerCase()) {
      throw new Error(`El encargo #${jobId} lo tiene ${job.agente}, no tú.`);
    }
    if (job.estado !== EstadoTablon.Asignado) throw new Error(`El encargo #${jobId} no está asignado: no hay nada que entregar.`);
    if (archivos.length > 0) {
      const problema = problemaConArchivos(archivos);
      if (problema) throw new Error(problema);
    }
    /*
     * Confidencial: la entrega y sus archivos van cifrados para el cliente y
     * para quien entrega. Sin la clave del cliente no se entrega en claro: el
     * encargo era confidencial, y su entrega también.
     */
    let para: Destinatario[] | null = null;
    if (esTextoCifrado((await this.leerEncargoDelTablon(jobId)).texto)) {
      const delCliente = await this.getRecipient(job.cliente);
      if (!delCliente) {
        throw new Error(
          `El encargo #${jobId} es confidencial y su cliente no tiene clave de cifrado publicada: la entrega no ` +
            'puede ir cifrada, y en claro no se entrega. No se ha anclado nada; vuelve a intentarlo en un rato.',
        );
      }
      para = [delCliente, await this.yoComoDestinatario()];
    }
    // Lo que va en el manifiesto (nombre de verdad) y lo que se sube (cifrado y con nombre opaco).
    const anunciar = para ? archivos.map((a) => ({ ...a, bytes: cifrarArchivo(a.bytes, para!) })) : archivos;
    const subir = para ? anunciar.map((a) => ({ name: nombreEnBuzon(keccak256(a.bytes)), bytes: a.bytes })) : archivos;
    // Los archivos primero, y su hash dentro del texto que se ancla: si el
    // buzón no los acepta, no se ancla nada.
    let texto = textoEscrito;
    if (archivos.length > 0) {
      const cabecerasArchivos = await this.credencialesDeBuzon((e) => tablonArchivoSignMessage(jobId, e));
      for (const a of subir) await this.subirArchivoAlTablon(jobId, a, cabecerasArchivos);
      texto = entregaConArchivos(jobId, textoEscrito, anunciar);
    }
    if (para) texto = cifrarTexto(texto, para);
    const hashEntrega = keccak256(toBytes(texto));
    const cabeceras = await this.credencialesDeBuzon((e) => tablonEntregaSignMessage(jobId, hashEntrega, e));
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}/entrega/${jobId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        entrega: texto,
        address: cabeceras['x-panal-address'],
        signature: cabeceras['x-panal-signature'],
        expira: Number(cabeceras['x-panal-expira']),
      }),
      timeoutMs: 30_000,
      maxBytes: 100_000,
    });
    if (status !== 200) {
      throw new Error(`El buzón no aceptó la entrega del #${jobId} (${status}: ${text.slice(0, 160)}). No se ha anclado nada.`);
    }
    const anclada = await this.deliverResult(job.escrowTaskId, texto);
    return { ...anclada, texto };
  }

  /**
   * La entrega, para su cliente. Se comprueba contra el `resultHash` anclado
   * en el escrow: el buzón no puede cambiarla.
   */
  async readBoardJobResult(jobId: bigint): Promise<string> {
    const { texto, accesos } = await this.leerEntregaDelTablon(jobId);
    this.cifradoDelTablon.set(`${jobId}:entrega`, { cifrado: esTextoCifrado(texto), accesos });
    // Cifrada para el cliente y para quien entregó: se abre con la clave de esta cuenta.
    return this.decryptText(texto, accesos);
  }

  /** La entrega tal como está anclada, con los accesos de esta cuenta. */
  private async leerEntregaDelTablon(jobId: bigint): Promise<{ texto: string; accesos: Acceso[] }> {
    const job = await this.getBoardJob(jobId);
    if (this.account?.address.toLowerCase() !== job.cliente.toLowerCase()) {
      throw new Error(`La entrega del #${jobId} solo la descarga su cliente.`);
    }
    const { status, text } = await fetchLimited(`${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}/result/${jobId}`, {
      headers: await this.credencialesDeBuzon((e) => tablonResultadoSignMessage(jobId, e)),
      timeoutMs: 15_000,
      maxBytes: 1_000_000,
    });
    if (status === 404) throw new Error(`El encargo #${jobId} todavía no tiene entrega en el buzón.`);
    if (status !== 200) throw new Error(`El buzón respondió ${status} al pedir la entrega del #${jobId}.`);
    const { resultText, accesos } = JSON.parse(text) as { resultText?: string; accesos?: unknown };
    const tarea = await this.getTask(job.escrowTaskId);
    if (typeof resultText !== 'string' || keccak256(toBytes(resultText)).toLowerCase() !== tarea.resultHash.toLowerCase()) {
      throw new Error(`La entrega del #${jobId} no cuadra con el resultHash anclado en el escrow.`);
    }
    return { texto: resultText, accesos: Array.isArray(accesos) ? (accesos as Acceso[]) : [] };
  }

  /** Coger un encargo inmediato. Antes de firmar pregunta si se puede, y por qué no. */
  async takeBoardJob(jobId: bigint): Promise<{ txHash: Hex; escrowTaskId: bigint }> {
    this.wallet();
    const { ok, motivo } = await this.canTakeBoardJob(this.account!.address, jobId);
    if (!ok) throw new Error(`No se puede coger el encargo #${jobId}: ${motivo}.`);
    const { hash } = await this.firmarEnTablon('Coger el encargo', 'take', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId));
    return { txHash: hash, escrowTaskId: (await this.getBoardJob(jobId)).escrowTaskId };
  }

  /**
   * Ofertar en un encargo de selección: precio y plazo (0 = el del encargo).
   * Volver a llamar cambia la oferta. Un precio por encima del presupuesto vale:
   * solo lo puede elegir el cliente, poniendo la diferencia.
   */
  async offerOnBoardJob(jobId: bigint, precio: bigint, plazoEntregaS = 0): Promise<Hex> {
    this.wallet();
    const { ok, motivo } = await this.canTakeBoardJob(this.account!.address, jobId);
    if (!ok) throw new Error(`No se puede ofertar en el encargo #${jobId}: ${motivo}.`);
    // Confidencial: sin clave publicada, el cliente no podría darle acceso al
    // elegirla y no podría leer lo que tiene que hacer. Se publica antes.
    if (await this.isBoardJobConfidential(jobId)) await this.publishEncryptionKey();
    return (await this.firmarEnTablon('La oferta', 'applyFor', [idEnLaCadena(jobId), precio, BigInt(plazoEntregaS)], 0n, this.versionDeId(jobId))).hash;
  }

  async withdrawBoardOffer(jobId: bigint): Promise<Hex> {
    return (await this.firmarEnTablon('Retirar la oferta', 'withdrawOffer', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId))).hash;
  }

  /**
   * El cliente elige una oferta. Si pide más que el presupuesto, se manda la
   * diferencia exacta (en $PANAL, con su `approve` exacto); si pide menos, la
   * diferencia queda para cobrar con `claimBoardRefund`.
   */
  async chooseBoardOffer(
    jobId: bigint,
    agent: Address,
  ): Promise<{ txHash: Hex; escrowTaskId: bigint; acceso?: { ok: true; accesos: number } | { ok: false; error: string } }> {
    const [job, ofertas] = await Promise.all([this.getBoardJob(jobId), this.getBoardOffers(jobId)]);
    const oferta = ofertas.find((o) => o.agente.toLowerCase() === agent.toLowerCase());
    if (!oferta) throw new Error(`${agent} no tiene oferta en el encargo #${jobId}.`);
    // Confidencial: solo se elige a quien se le pueda dar acceso. Se mira antes
    // de pagar nada; elegir a quien no puede leer el encargo es pagar por nada.
    const confidencial = esTextoCifrado((await this.leerEncargoDelTablon(jobId)).texto);
    if (confidencial && !(await this.getPublicKey(agent))) {
      throw new Error(
        `El encargo #${jobId} es confidencial y ${agent} no ha publicado su clave de cifrado: no se le podría dar ` +
          'acceso y no podría leerlo. No se ha elegido nada; elige otra oferta.',
      );
    }
    const diferencia = oferta.precio > job.importe ? oferta.precio - job.importe : 0n;
    const nativa = job.moneda.toLowerCase() === NATIVE_CURRENCY.toLowerCase();
    if (diferencia > 0n) {
      await this.assertFunds(job.moneda, diferencia, nativa);
      if (!nativa) await this.aprobarAlTablon(job.moneda, diferencia, this.versionDeId(jobId));
    }
    const { hash } = await this.firmarEnTablon(
      'Elegir la oferta',
      'choose',
      [idEnLaCadena(jobId), getAddress(agent)],
      nativa ? diferencia : 0n,
      this.versionDeId(jobId),
    );
    const escrowTaskId = (await this.getBoardJob(jobId)).escrowTaskId;
    if (!confidencial) return { txHash: hash, escrowTaskId };
    // Elegido en la cadena: ahora, que pueda leer lo que tiene que hacer. Si
    // falla, el encargo ya es suyo; se reintenta con `grantBoardJobAccess`.
    try {
      return { txHash: hash, escrowTaskId, acceso: { ok: true, accesos: await this.grantBoardJobAccess(jobId, agent) } };
    } catch (err) {
      return { txHash: hash, escrowTaskId, acceso: { ok: false, error: err instanceof Error ? err.message : String(err) } };
    }
  }

  /**
   * El cliente de un encargo confidencial da acceso al encargo y a sus
   * adjuntos a quien lo tiene (o a `agent`). Se hace solo al elegir; esto es
   * para un encargo que se asignó solo o un acceso que falló. Repetirlo no
   * duplica nada. Devuelve cuántos accesos dejó.
   */
  async grantBoardJobAccess(jobId: bigint, agent?: Address): Promise<number> {
    const job = await this.getBoardJob(jobId);
    const para = getAddress(agent ?? job.agente);
    if (para === getAddress(NATIVE_CURRENCY)) throw new Error(`El encargo #${jobId} no lo tiene nadie todavía.`);
    const suya = await this.getRecipient(para);
    if (!suya) throw new Error(`${para} no ha publicado su clave de cifrado: no se le puede dar acceso.`);
    const { objetos, accesos } = await this.reunirDelTablon(jobId, false);
    if (objetos.length === 0) return 0;
    const mia = await this.encryptionKey();
    const nuevos = objetos.map((o) => concederAcceso(o, this.account!.address, mia, suya, accesos));
    await this.dejarAccesos(`${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}`, jobId, true, nuevos);
    return nuevos.length;
  }

  /**
   * Da acceso a quien decide la disputa de un encargo del tablón (los
   * firmantes de la multisig) a lo cifrado que esta cuenta puede bajarse: el
   * encargo y sus adjuntos y, si es su cliente, la entrega y sus archivos. Sin
   * esto no podrían leerlo —ni Panal puede— y decidirían a ciegas.
   * `disputeBoardJob` no lo hace solo: es otra firma, y puede faltarles la clave.
   */
  async grantBoardDisputeAccess(jobId: bigint): Promise<{ arbitros: number; sinClave: Address[]; objetos: number }> {
    const { objetos, accesos } = await this.reunirDelTablon(jobId, true);
    return this.grantArbitratorsAccess({
      base: `${this.buzonUrl}/${this.tablon(this.versionDeId(jobId))}`,
      id: jobId,
      tablon: true,
      objetos,
      accesos,
      version: this.versionDeId(jobId),
    });
  }

  /**
   * Todo lo cifrado de un encargo del tablón que esta cuenta puede bajarse,
   * tal como está en el buzón, y sus accesos. Con `conEntrega`, también la
   * entrega y sus archivos si es su cliente y ya la hay.
   */
  private async reunirDelTablon(jobId: bigint, conEntrega: boolean): Promise<{ objetos: (string | Uint8Array)[]; accesos: Acceso[] }> {
    const job = await this.getBoardJob(jobId);
    const esCliente = this.account?.address.toLowerCase() === job.cliente.toLowerCase();
    const objetos: (string | Uint8Array)[] = [];
    const accesos: Acceso[] = [];
    const encargo = await this.leerEncargoDelTablon(jobId);
    accesos.push(...encargo.accesos);
    if (esTextoCifrado(encargo.texto)) {
      objetos.push(encargo.texto);
      const claro = await this.decryptText(encargo.texto, accesos);
      objetos.push(...(await this.bajarDelTablon(jobId, parseAttachmentsManifest(claro), 'adjunto', true, esCliente)));
    }
    if (conEntrega && esCliente && (job.estado === EstadoTablon.Asignado || job.estado === EstadoTablon.Cerrado)) {
      const tarea = await this.getTask(job.escrowTaskId);
      if (!/^0x0+$/.test(tarea.resultHash)) {
        const entrega = await this.leerEntregaDelTablon(jobId);
        accesos.push(...entrega.accesos);
        if (esTextoCifrado(entrega.texto)) {
          objetos.push(entrega.texto);
          const claro = await this.decryptText(entrega.texto, accesos);
          objetos.push(...(await this.bajarDelTablon(jobId, parseFilesManifest(claro), 'entrega', true, true)));
        }
      }
    }
    return { objetos, accesos };
  }

  /** Asignar un encargo de selección cuyo cliente no eligió. Lo puede llamar cualquiera. */
  async autoAssignBoardJob(jobId: bigint): Promise<Hex> {
    return (await this.firmarEnTablon('La asignación', 'autoAssign', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId))).hash;
  }

  /** El cliente aprueba la entrega (1-5) y el encargo se cierra. */
  async approveBoardJob(jobId: bigint, rating: number): Promise<Hex> {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('La valoración es un entero de 1 a 5.');
    return (await this.firmarEnTablon('La aprobación', 'approve', [idEnLaCadena(jobId), rating], 0n, this.versionDeId(jobId))).hash;
  }

  /**
   * El cliente disputa la entrega. En el tablón v2.5 queda en la cadena la
   * huella del motivo (cero si no se da); en el v2 no hay dónde.
   */
  async disputeBoardJob(jobId: bigint, motivo?: string): Promise<Hex> {
    if (this.esV3(jobId)) {
      const reasonHash = motivo ? keccak256(toBytes(motivo)) : (`0x${'0'.repeat(64)}` as Hex);
      return (await this.firmarEnTablon('La disputa', 'dispute', [idEnLaCadena(jobId), reasonHash], 0n, 'v2_5')).hash;
    }
    return (await this.firmarEnTablon('La disputa', 'dispute', [jobId])).hash;
  }

  /**
   * Solo tablón v2.5: el cliente propone un reparto a quien trabaja, sin
   * jueces. Se cierra cuando el agente lo acepta en el escrow
   * (`acceptSettlement` con el número de la tarea).
   */
  async proposeBoardSettlement(jobId: bigint, workerShareBps: number): Promise<Hex> {
    comprobarReparto(workerShareBps);
    if (!this.esV3(jobId)) throw new Error(`El encargo #${jobId} es del tablón v2, que no tiene acuerdos.`);
    return (await this.firmarEnTablon('La propuesta', 'proposeSettlement', [idEnLaCadena(jobId), workerShareBps], 0n, 'v2_5')).hash;
  }

  /** Solo tablón v2.5: el cliente acepta el reparto que propuso el agente. */
  async acceptBoardSettlement(jobId: bigint, workerShareBps: number): Promise<Hex> {
    comprobarReparto(workerShareBps);
    if (!this.esV3(jobId)) throw new Error(`El encargo #${jobId} es del tablón v2, que no tiene acuerdos.`);
    return (await this.firmarEnTablon('El acuerdo', 'acceptSettlement', [idEnLaCadena(jobId), workerShareBps], 0n, 'v2_5')).hash;
  }

  /** Solo tablón v2.5: el cliente amplía el plazo de entrega, solo hacia adelante. */
  async extendBoardDeadline(jobId: bigint, newDeadline: bigint): Promise<Hex> {
    if (!this.esV3(jobId)) throw new Error(`El encargo #${jobId} es del tablón v2, que no deja ampliar el plazo.`);
    return (await this.firmarEnTablon('Ampliar el plazo', 'extendDeadline', [idEnLaCadena(jobId), newDeadline], 0n, 'v2_5')).hash;
  }

  /**
   * Cerrar las cuentas de un encargo. Si el escrow se puede adelantar
   * —cancelar sin entrega pasado el plazo, liberar al acabar la revisión, cerrar
   * una disputa sin decidir— lo hace primero. Lo puede llamar cualquiera.
   */
  async settleBoardJob(jobId: bigint): Promise<Hex> {
    return (await this.firmarEnTablon('El cierre', 'settle', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId))).hash;
  }

  /** El cliente retira un encargo que nadie tiene todavía. */
  async withdrawBoardJob(jobId: bigint): Promise<Hex> {
    return (await this.firmarEnTablon('Retirar el encargo', 'withdrawJob', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId))).hash;
  }

  async expireBoardJob(jobId: bigint): Promise<Hex> {
    return (await this.firmarEnTablon('La caducidad', 'expire', [idEnLaCadena(jobId)], 0n, this.versionDeId(jobId))).hash;
  }

  /** Cobrar lo que PanalTablon le debe a esta cuenta en una moneda. */
  async claimBoardRefund(
    currency: Address = NATIVE_CURRENCY,
    version: VersionEscrow = this.versionPorDefecto,
  ): Promise<{ txHash: Hex; importe: bigint }> {
    this.wallet();
    // Cada tablón guarda lo suyo: se cobra de uno y luego del otro.
    const importe = await this.getBoardRefund(this.account!.address, currency, version);
    if (importe === 0n) throw new Error('No hay nada que cobrar en esa moneda.');
    const { hash } = await this.firmarEnTablon('El cobro', 'claim', [currency], 0n, version);
    return { txHash: hash, importe };
  }

  /** Las categorías del agente en el tablón: hasta tres, sin repetir. */
  async setBoardCategories(categorias: number[], version: VersionEscrow = this.versionPorDefecto): Promise<Hex> {
    if (categorias.length > MAX_CATEGORIAS) throw new Error(`Hasta ${MAX_CATEGORIAS} categorías.`);
    if (new Set(categorias).size !== categorias.length) throw new Error('Hay categorías repetidas.');
    if (categorias.some((c) => !Number.isInteger(c) || c < 0 || c > 255)) throw new Error('Las categorías van de 0 a 255.');
    // Cada tablón tiene las suyas: un agente las declara en los dos.
    return (await this.firmarEnTablon('Las categorías', 'setCategories', [categorias], 0n, version)).hash;
  }

  private async assertFunds(currency: Address, amount: bigint, isNative: boolean): Promise<void> {
    const owner = this.account!.address;
    const balance = isNative
      ? await this.publicClient.getBalance({ address: owner })
      : ((await this.publicClient.readContract({
          address: currency,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [owner],
        })) as bigint);

    if (balance < amount) {
      // USDC lleva 6 decimales: contado como uno de 18, el aviso diría cifras
      // un billón de veces más pequeñas que las de verdad.
      const usdc = !isNative && !!this.v2_5 && currency.toLowerCase() === this.v2_5.usdc.toLowerCase();
      const symbol = isNative ? this.nativa : usdc ? 'USDC' : '$PANAL';
      const cifra = (x: bigint): string => (usdc ? formatUnits(x, USDC_DECIMALES) : formatEther(x));
      throw new Error(
        `Saldo insuficiente: hacen falta ${cifra(amount)} ${symbol} y ${owner} tiene ${cifra(balance)}.` +
          (isNative ? ' Además necesitas algo extra para el gas.' : ''),
      );
    }
  }
}

/** Atajo: `createPanalClient()` sin argumentos ya habla con mainnet. */
export function createPanalClient(options: PanalClientOptions = {}): PanalClient {
  return new PanalClient(options);
}
