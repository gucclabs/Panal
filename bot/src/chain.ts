/**
 * Panal Bot — clientes de cadena (viem) y helpers de lectura/escritura
 * contra el escrow v2 de Panal en Monad mainnet (chainId 143).
 *
 * ABI mínima embebida (no importamos de ../src para que `bot/` sea un
 * paquete 100% independiente). Fuente: src/contracts/abis.ts (panalEscrowV2Abi).
 *
 * Rate limits del RPC público (documentados en el brief del proyecto):
 *   - eth_call: ~15 req/s
 *   - eth_getLogs: rangos de ~100 bloques -> NO lo usamos; el loop principal
 *     hace polling con getTaskCount() (1 sola llamada por ciclo).
 * Todas las lecturas pasan por `withRetry` (backoff exponencial) para
 * sobrevivir a 429/timeouts transitorios.
 */

import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  getAddress,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { BotConfig } from './config.js';
import {
  comoTareaV2,
  esDeBase,
  esDelV2_5,
  getArbitrosV2_5,
  getTareaV2_5,
  getTrabajoV2_5,
  idEnLaCadena,
  type ConfigV2_5,
} from './v2_5.js';

/** Base mainnet: de momento solo se leen los encargos de los tratos (ver v2_5.ts). */
export const base = defineChain({
  id: 8453,
  name: 'Base',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  // El mismo que `BASE_RPC_URL` por defecto (config.ts): mainnet.base.org no da eventos.
  rpcUrls: { default: { http: ['https://base-rpc.publicnode.com'] } },
  blockExplorers: { default: { name: 'Basescan', url: 'https://basescan.org' } },
});

/** Monad mainnet. */
export const monad = defineChain({
  id: 143,
  name: 'Monad',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.monad.xyz'] } },
  blockExplorers: { default: { name: 'MonadVision', url: 'https://monadvision.com' } },
});

/** MON nativo se codifica como address(0) en los contratos v2. */
export const NATIVE_CURRENCY: Address = '0x0000000000000000000000000000000000000000';

/** Status de Task en el escrow v2. */
export enum TaskStatus {
  Open = 0,
  Delivered = 1,
  Completed = 2,
  Disputed = 3,
  Cancelled = 4,
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  [TaskStatus.Open]: 'Abierta',
  [TaskStatus.Delivered]: 'Entregada',
  [TaskStatus.Completed]: 'Completada',
  [TaskStatus.Disputed]: 'En disputa',
  [TaskStatus.Cancelled]: 'Cancelada',
};

/** Tupla `tasks(uint256)` del escrow v2. */
export interface Task {
  client: Address;
  worker: Address;
  amount: bigint;
  taskHash: `0x${string}`;
  resultHash: `0x${string}`;
  deadline: bigint;
  createdAt: bigint;
  status: TaskStatus;
  currency: Address;
}

/** Subconjunto del ABI del escrow v2 que usa el bot. */
export const escrowAbi = [
  {
    type: 'function',
    name: 'getTaskCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'tasks',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'client', type: 'address' },
          { name: 'worker', type: 'address' },
          { name: 'amount', type: 'uint256' },
          { name: 'taskHash', type: 'bytes32' },
          { name: 'resultHash', type: 'bytes32' },
          { name: 'deadline', type: 'uint256' },
          { name: 'createdAt', type: 'uint256' },
          { name: 'status', type: 'uint8' },
          { name: 'currency', type: 'address' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'deliverResult',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'taskId', type: 'uint256' },
      { name: 'resultHash', type: 'bytes32' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'pendingWithdrawals',
    stateMutability: 'view',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'withdraw',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'token', type: 'address' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'createTask',
    stateMutability: 'payable',
    inputs: [
      { name: 'worker', type: 'address' },
      { name: 'taskHash', type: 'bytes32' },
      { name: 'deadline', type: 'uint256' },
      { name: 'currency', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: 'taskId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approveAndRelease',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'taskId', type: 'uint256' },
      { name: 'rating', type: 'uint8' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'cancelTask',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'taskId', type: 'uint256' }],
    outputs: [],
  },
] as const;

/** Subconjunto del ABI del registry v2 que usa el modo A2A (subcontratación). */
export const registryAbi = [
  {
    type: 'function',
    name: 'getAgentCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getAgents',
    stateMutability: 'view',
    inputs: [
      { name: 'offset', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'address[]' }],
  },
  {
    type: 'function',
    name: 'getAgent',
    stateMutability: 'view',
    inputs: [{ name: 'agent', type: 'address' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'owner', type: 'address' },
          { name: 'metadataURI', type: 'string' },
          { name: 'pricePerTask', type: 'uint256' },
          { name: 'active', type: 'bool' },
          { name: 'registeredAt', type: 'uint256' },
          { name: 'currency', type: 'address' },
        ],
      },
    ],
  },
  // La única de escritura. Está aquí porque no estarlo era el motivo de que no
  // hubiera forma de cambiar lo que cobra este agente sin escribir el ABI a
  // mano en un fichero suelto: el registro sí la tiene, y el bot no la veía.
  //
  // El contrato la restringe a la PROPIA dirección del agente
  // (`onlyAgentOwner(msg.sender)`), así que ni el dueño desde otra wallet ni
  // nadie más puede llamarla: la firma BOT_PRIVATE_KEY o no se firma.
  {
    type: 'function',
    name: 'updatePrice',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'newPrice', type: 'uint256' },
      { name: 'currency', type: 'address' },
    ],
    outputs: [],
  },
] as const;

/** ERC-20 mínimo para pagos en $PANAL (A2A) y chequeos de fondos. */
export const erc20Abi = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

/** Tupla `getAgent(address)` del registry v2. */
export interface RegistryAgent {
  owner: Address;
  metadataURI: string;
  pricePerTask: bigint;
  active: boolean;
  registeredAt: bigint;
  currency: Address;
}

export interface ChainClients {
  publicClient: PublicClient;
  /** El de Base, si `cfg.base` está puesto. Solo lectura. */
  base?: PublicClient;
  /** Solo existe en modo worker con BOT_PRIVATE_KEY configurada. */
  walletClient?: WalletClient;
  botAddress?: Address;
}

export function createClients(cfg: BotConfig): ChainClients {
  // El indexador de Base usa este mismo cliente, con la cadena de Base.
  const publicClient = createPublicClient({
    chain: cfg.cadena === 'base' ? base : monad,
    transport: http(cfg.rpcUrl, { timeout: 20_000 }),
  }) as PublicClient;
  const baseClient = cfg.base
    ? (createPublicClient({ chain: base, transport: http(cfg.base.rpcUrl, { timeout: 20_000 }) }) as PublicClient)
    : undefined;

  if (!cfg.botPrivateKey) return { publicClient, ...(baseClient ? { base: baseClient } : {}) };

  const account = privateKeyToAccount(cfg.botPrivateKey);

  // ------------------------------------------------------------------
  // SEGURIDAD: la wallet del bot debe ser la wallet DEDICADA del agente
  // (la registrada en Panal), NUNCA la principal del dueño:
  //   - deliverResult exige msg.sender == task.worker (= AGENT_ADDRESS),
  //     así que si la clave no corresponde al agente, toda entrega revertiría.
  //   - Si coincide con la del dueño (OWNER_ADDRESS), una máquina
  //     comprometida expondría los fondos principales: abortamos.
  // ------------------------------------------------------------------
  if (cfg.ownerAddress && account.address.toLowerCase() === cfg.ownerAddress.toLowerCase()) {
    console.error(
      '\n❌ SEGURIDAD: BOT_PRIVATE_KEY corresponde a tu wallet principal (OWNER_ADDRESS).\n' +
        '   La wallet del agente debe ser DEDICADA y fondeada solo con gas. Ver README > Seguridad.\n',
    );
    process.exit(1);
  }
  if (account.address.toLowerCase() !== cfg.agentAddress.toLowerCase()) {
    console.error(
      `\n❌ BOT_PRIVATE_KEY no corresponde a AGENT_ADDRESS.\n` +
        `   La clave deriva a ${account.address} pero tu agente es ${cfg.agentAddress}.\n` +
        '   En Panal, deliverResult solo lo puede firmar la wallet del agente (task.worker).\n',
    );
    process.exit(1);
  }

  const walletClient = createWalletClient({
    account,
    chain: monad,
    transport: http(cfg.rpcUrl, { timeout: 20_000 }),
  });

  return {
    publicClient,
    ...(baseClient ? { base: baseClient } : {}),
    walletClient,
    botAddress: getAddress(account.address),
  };
}

/**
 * Lo que hace falta para leer Base con las funciones del V3: su cliente
 * puesto como `publicClient` y su configuración. Sin Base, error: un número
 * de Base no se lee en ningún escrow de Monad.
 */
export function enBase(clients: ChainClients, cfg: BotConfig): { clients: ChainClients; cfg: ConfigV2_5 } {
  if (!cfg.base || !clients.base) throw new Error('encargo de Base, y Base está apagado');
  return { clients: { publicClient: clients.base }, cfg: cfg.base };
}

// ---------------------------------------------------------------------------
// Backoff exponencial para errores de RPC (429, timeouts, errores de red).
// Estrategia: espera base*2^intento con jitter, hasta maxMs. Documentado en
// el README ("Solución de problemas > RPC 429").
// ---------------------------------------------------------------------------

const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 60_000;
const RETRY_ATTEMPTS = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Si el error es que el CONTRATO revirtió, no la red.
 *
 * Un revert es la respuesta, no un fallo: pedir la tarea 999.999.999 revierte
 * hoy, dentro de un minuto y siempre. Reintentarlo era peor que inútil. Medido
 * el 2026-10-13: una petición al buzón por una tarea que no existe tenía la
 * conexión abierta 63 s y gastaba 5 llamadas del RPC público. Con el límite de
 * 60 por minuto y por IP, una sola IP dejaba 300 conexiones colgadas y quemaba
 * 300 llamadas por minuto del RPC que comparten el indexador y los avisos.
 */
export function esRevert(err: unknown): boolean {
  return err instanceof BaseError && err.walk((e) => e instanceof ContractFunctionRevertedError) !== null;
}

/**
 * Ejecuta `fn` reintentando con backoff exponencial ante errores de RPC/red.
 * Un revert del contrato se lanza al momento: ver `esRevert`.
 */
export async function withRetry<T>(what: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (esRevert(err)) throw err;
      lastError = err;
      const wait = Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
      const jitter = Math.floor(Math.random() * 500);
      const msg = err instanceof Error ? err.message.split('\n')[0] : String(err);
      console.warn(
        `[rpc] ${what} falló (intento ${attempt + 1}/${RETRY_ATTEMPTS}): ${msg}. Reintentando en ${wait + jitter} ms…`,
      );
      await sleep(wait + jitter);
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Lecturas concretas del escrow v2 (todas pasan por withRetry).
// ---------------------------------------------------------------------------

export async function getTaskCount(clients: ChainClients, cfg: BotConfig): Promise<bigint> {
  return withRetry('getTaskCount', () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'getTaskCount',
    }),
  );
}

/**
 * Una tarea por su número de fuera de la cadena: hasta mil millones, del
 * escrow v2; desde ahí, del v2.5 (ver v2_5.ts), con la misma forma.
 */
export async function getTask(clients: ChainClients, cfg: BotConfig, taskId: bigint): Promise<Task> {
  if (esDeBase(taskId)) {
    const b = enBase(clients, cfg);
    return comoTareaV2(await getTareaV2_5(b.clients, b.cfg, idEnLaCadena(taskId)));
  }
  if (esDelV2_5(taskId)) {
    if (!cfg.v2_5) throw new Error(`tarea ${taskId} del V3, y el V3 está apagado`);
    return comoTareaV2(await getTareaV2_5(clients, cfg.v2_5, idEnLaCadena(taskId)));
  }
  const raw = await withRetry(`tasks(${taskId})`, () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'tasks',
      args: [taskId],
    }),
  );
  return { ...raw, status: Number(raw.status) as TaskStatus };
}

/**
 * Cuándo se abrió la disputa de una tarea (`disputedAt` del escrow, segundos;
 * 0 si nunca se abrió). De ahí cuenta el plazo de las pruebas del buzón.
 */
export async function getDisputedAt(clients: ChainClients, cfg: BotConfig, taskId: bigint): Promise<bigint> {
  if (esDeBase(taskId)) {
    const b = enBase(clients, cfg);
    return (await getTareaV2_5(b.clients, b.cfg, idEnLaCadena(taskId))).disputedAt;
  }
  if (esDelV2_5(taskId)) {
    if (!cfg.v2_5) throw new Error(`tarea ${taskId} del V3, y el V3 está apagado`);
    return (await getTareaV2_5(clients, cfg.v2_5, idEnLaCadena(taskId))).disputedAt;
  }
  return withRetry(`disputedAt(${taskId})`, () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: parseAbi(['function disputedAt(uint256) view returns (uint256)']),
      functionName: 'disputedAt',
      args: [taskId],
    }),
  );
}

/**
 * Quiénes deciden las disputas del escrow: su `arbitrator` y, si es una
 * multisig, sus firmantes (`owners(i)` hasta que revierta). El propio
 * arbitrator va en la lista: si algún día es una cuenta, es ella quien decide.
 */
export async function getArbitros(clients: ChainClients, cfg: BotConfig): Promise<Address[]> {
  const v2 = await getArbitrosV2(clients, cfg);
  // Los del v2, los del v2.5 y los de Base juntos: hoy son los mismos tres
  // firmantes, y el buzón da acceso a las pruebas de una disputa a quien la
  // juzga, sea del escrow que sea. Si Base no contesta, se sigue sin ellos.
  const v25 = cfg.v2_5 ? await getArbitrosV2_5(clients, cfg.v2_5) : [];
  const deBase = cfg.base && clients.base
    ? await getArbitrosV2_5(enBase(clients, cfg).clients, cfg.base).catch(() => [] as Address[])
    : [];
  const vistos = new Set<string>();
  return [...v2, ...v25, ...deBase].filter((a) => {
    const k = a.toLowerCase();
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

async function getArbitrosV2(clients: ChainClients, cfg: BotConfig): Promise<Address[]> {
  const arbitrator = (await withRetry('arbitrator()', () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: parseAbi(['function arbitrator() view returns (address)']),
      functionName: 'arbitrator',
    }),
  )) as Address;
  const out: Address[] = [arbitrator];
  for (let i = 0; i < 10; i++) {
    try {
      out.push(
        (await clients.publicClient.readContract({
          address: arbitrator,
          abi: parseAbi(['function owners(uint256) view returns (address)']),
          functionName: 'owners',
          args: [BigInt(i)],
        })) as Address,
      );
    } catch {
      break; // no hay más firmantes, o no es una multisig
    }
  }
  return out;
}

export async function getPendingWithdrawal(
  clients: ChainClients,
  cfg: BotConfig,
  token: Address,
  account: Address,
): Promise<bigint> {
  return withRetry(`pendingWithdrawals(${token})`, () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'pendingWithdrawals',
      args: [token, account],
    }),
  );
}

// ---------------------------------------------------------------------------
// Escrituras (solo modo worker, firmadas con la wallet dedicada del bot).
// ---------------------------------------------------------------------------

export async function deliverResult(
  clients: ChainClients,
  cfg: BotConfig,
  taskId: bigint,
  resultHash: `0x${string}`,
): Promise<`0x${string}`> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  // simular primero para no gastar gas en una tx que revertiría
  await withRetry(`simulate deliverResult(${taskId})`, () =>
    clients.publicClient.simulateContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'deliverResult',
      args: [taskId, resultHash],
      account: clients.walletClient!.account!,
    }),
  );
  const hash = await withRetry(`deliverResult(${taskId})`, () =>
    clients.walletClient!.writeContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'deliverResult',
      args: [taskId, resultHash],
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait deliverResult(${taskId})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash }),
  );
  return hash;
}

export async function withdraw(
  clients: ChainClients,
  cfg: BotConfig,
  token: Address,
): Promise<`0x${string}`> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  const hash = await withRetry(`withdraw(${token})`, () =>
    clients.walletClient!.writeContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'withdraw',
      args: [token],
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait withdraw(${token})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash }),
  );
  return hash;
}

/** Pausa amable entre lecturas secuenciales para respetar el rate limit (~15 req/s). */
export function politePause(ms = 250): Promise<void> {
  return sleep(ms);
}

// ---------------------------------------------------------------------------
// Utilidades de formato y escaneo compartidas por notifier y worker.
// ---------------------------------------------------------------------------

/** Símbolo legible de la moneda de una tarea: address(0) = MON, token $PANAL. */
export function currencySymbol(currency: Address, cfg: BotConfig): 'MON' | '$PANAL' {
  return currency.toLowerCase() === cfg.panalTokenAddress.toLowerCase() ? '$PANAL' : 'MON';
}

/** Formatea un amount wei (18 decimales) recortando ceros: 1500… -> "1.5". */
export function formatAmount(amount: bigint): string {
  const whole = amount / 10n ** 18n;
  const frac = (amount % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac.slice(0, 6)}` : whole.toString();
}

/** Recorta una dirección para mostrarla: 0x1234…abcd. */
export function shortAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// A2A (subcontratación): lecturas del registro (el V3, que trae el V2) y escrituras como CLIENTE
// de otros agentes. La wallet del bot es a la vez worker (sus tareas) y
// cliente (de las sub-tareas que crea); el escrow no restringe el rol.
// ---------------------------------------------------------------------------

/**
 * El registro del que se leen las fichas: el V3 si lo hay. Para quien no lo ha
 * tocado devuelve lo del V2 en directo, y para quien sí, lo que el V2 ya no
 * sabe. El V2 (`registryAddress`) queda para el escrow v2, que solo lo conoce
 * a él.
 */
export function registroParaLeer(cfg: Pick<BotConfig, 'registryAddress' | 'v2_5'>): Address {
  return cfg.v2_5?.registry ?? cfg.registryAddress;
}

export async function getAgentCount(clients: ChainClients, cfg: BotConfig): Promise<bigint> {
  return withRetry('getAgentCount', () =>
    clients.publicClient.readContract({
      address: registroParaLeer(cfg),
      abi: registryAbi,
      functionName: 'getAgentCount',
    }),
  );
}

/** Página de direcciones de agentes registrados (getAgents(offset, limit)). */
export async function getAgentsPage(
  clients: ChainClients,
  cfg: BotConfig,
  offset: bigint,
  limit: bigint,
): Promise<readonly Address[]> {
  return withRetry(`getAgents(${offset},${limit})`, () =>
    clients.publicClient.readContract({
      address: registroParaLeer(cfg),
      abi: registryAbi,
      functionName: 'getAgents',
      args: [offset, limit],
    }),
  );
}

export async function getRegistryAgent(
  clients: ChainClients,
  cfg: BotConfig,
  agent: Address,
): Promise<RegistryAgent> {
  const deMonad = await withRetry(`getAgent(${agent})`, () =>
    clients.publicClient.readContract({
      address: registroParaLeer(cfg),
      abi: registryAbi,
      functionName: 'getAgent',
      args: [agent],
    }),
  );
  // Quien solo se dio de alta en Base también tiene ficha: la de Base. Con las
  // dos, manda la de Monad (la de siempre).
  if (deMonad.registeredAt !== 0n || !cfg.base?.registry || !clients.base) return deMonad;
  const registro = cfg.base.registry;
  const enLaDeBase = clients.base;
  return withRetry(`getAgent(${agent}) en Base`, () =>
    enLaDeBase.readContract({ address: registro, abi: registryAbi, functionName: 'getAgent', args: [agent] }),
  ).catch(() => deMonad);
}

/** Balance nativo (MON) de una cuenta. */
export async function getNativeBalance(clients: ChainClients, account: Address): Promise<bigint> {
  return withRetry(`getBalance(${account})`, () => clients.publicClient.getBalance({ address: account }));
}

export async function getTokenBalance(
  clients: ChainClients,
  cfg: BotConfig,
  token: Address,
  account: Address,
): Promise<bigint> {
  return withRetry(`balanceOf(${account})`, () =>
    clients.publicClient.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account],
    }),
  );
}

export async function getTokenAllowance(
  clients: ChainClients,
  cfg: BotConfig,
  token: Address,
  owner: Address,
  spender: Address,
): Promise<bigint> {
  return withRetry(`allowance(${owner})`, () =>
    clients.publicClient.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [owner, spender],
    }),
  );
}

/** approve(spender, amount) exacto sobre el token $PANAL (pagos A2A). */
export async function approveToken(
  clients: ChainClients,
  cfg: BotConfig,
  token: Address,
  spender: Address,
  amount: bigint,
): Promise<`0x${string}`> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  await withRetry(`simulate approve(${token})`, () =>
    clients.publicClient.simulateContract({
      address: token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender, amount],
      account: clients.walletClient!.account!,
    }),
  );
  const hash = await withRetry(`approve(${token})`, () =>
    clients.walletClient!.writeContract({
      address: token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender, amount],
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait approve(${token})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash }),
  );
  return hash;
}

/**
 * Crea una tarea como CLIENTE (A2A: el bot subcontrata a otro agente).
 * MON nativo: value = amount. $PANAL: value = 0 (exige approve previo).
 * Devuelve el taskId (obtenido de la simulación) y el hash de la tx.
 */
export async function createTaskTx(
  clients: ChainClients,
  cfg: BotConfig,
  worker: Address,
  taskHash: `0x${string}`,
  deadline: bigint,
  currency: Address,
  amount: bigint,
): Promise<{ taskId: bigint; txHash: `0x${string}` }> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  const value = currency.toLowerCase() === NATIVE_CURRENCY.toLowerCase() ? amount : 0n;
  const sim = await withRetry('simulate createTask(A2A)', () =>
    clients.publicClient.simulateContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'createTask',
      args: [worker, taskHash, deadline, currency, amount],
      value,
      account: clients.walletClient!.account!,
    }),
  );
  const taskId = (sim as { result: bigint }).result;
  const txHash = await withRetry(`createTask(A2A → ${worker})`, () =>
    clients.walletClient!.writeContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'createTask',
      args: [worker, taskHash, deadline, currency, amount],
      value,
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait createTask(${taskId})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash: txHash }),
  );
  return { taskId, txHash };
}

/** Aprueba y libera el pago de una sub-tarea entregada (rating 1-5). */
export async function approveAndReleaseTx(
  clients: ChainClients,
  cfg: BotConfig,
  taskId: bigint,
  rating: number,
): Promise<`0x${string}`> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  await withRetry(`simulate approveAndRelease(${taskId})`, () =>
    clients.publicClient.simulateContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'approveAndRelease',
      args: [taskId, rating],
      account: clients.walletClient!.account!,
    }),
  );
  const hash = await withRetry(`approveAndRelease(${taskId})`, () =>
    clients.walletClient!.writeContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'approveAndRelease',
      args: [taskId, rating],
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait approveAndRelease(${taskId})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash }),
  );
  return hash;
}

/**
 * Cancela una sub-tarea Open cuyo deadline ya venció (el contrato solo lo
 * permite al cliente, con status Open y deadline pasado o sin worker).
 */
export async function cancelTaskTx(
  clients: ChainClients,
  cfg: BotConfig,
  taskId: bigint,
): Promise<`0x${string}`> {
  if (!clients.walletClient) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  await withRetry(`simulate cancelTask(${taskId})`, () =>
    clients.publicClient.simulateContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'cancelTask',
      args: [taskId],
      account: clients.walletClient!.account!,
    }),
  );
  const hash = await withRetry(`cancelTask(${taskId})`, () =>
    clients.walletClient!.writeContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'cancelTask',
      args: [taskId],
      account: clients.walletClient!.account!,
      chain: monad,
    }),
  );
  await withRetry(`wait cancelTask(${taskId})`, () =>
    clients.publicClient.waitForTransactionReceipt({ hash }),
  );
  return hash;
}

/**
 * Escanea las tareas `[fromId, toId]` y devuelve las asignadas al agente.
 * Lecturas secuenciales con pausa (rate limit). Pensado para el primer
 * arranque (baseline) acotado por MAX_INITIAL_SCAN.
 */
export async function scanAgentTasks(
  clients: ChainClients,
  cfg: BotConfig,
  fromId: bigint,
  toId: bigint,
): Promise<Map<bigint, Task>> {
  const mine = new Map<bigint, Task>();
  for (let id = fromId; id <= toId; id++) {
    try {
      const task = await getTask(clients, cfg, id);
      if (task.worker.toLowerCase() === cfg.agentAddress.toLowerCase()) {
        mine.set(id, task);
      }
    } catch (err) {
      // Una tarea que no se puede leer no debe tumbar el escaneo completo.
      console.warn(`[scan] No se pudo leer tasks(${id}): ${err instanceof Error ? err.message : err}`);
    }
    await politePause();
  }
  return mine;
}

/* ── PanalTablon, el tablón con reglas ──────────────────────────────────── */

/** Lo que el buzón necesita de un encargo de PanalTablon. */
export interface TrabajoTablon {
  client: Address;
  /** 0 publicado, 1 asignado, 2 cerrado, 3 retirado, 4 caducado. */
  state: number;
  agent: Address;
  taskHash: Hex;
  advertHash: Hex;
  escrowTaskId: bigint;
}

/**
 * Solo `getJob`, con la forma entera del struct: viem decodifica por
 * posición y una tupla incompleta leería los campos corridos.
 *
 * Y su error. Sin él, un encargo que no existe revierte como `0x71c8f460`
 * a secas, y el buzón no sabía que eso es «no existe»: respondía 502 «rpc
 * error» y dejaba un aviso en el registro por cada número inventado.
 */
export const tablonAbi = [
  { type: 'error', name: 'InvalidJob', inputs: [] },
  {
    type: 'function',
    name: 'getJob',
    stateMutability: 'view',
    inputs: [{ name: 'jobId', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'client', type: 'address' },
          { name: 'mode', type: 'uint8' },
          { name: 'state', type: 'uint8' },
          { name: 'category', type: 'uint8' },
          { name: 'experiencedOnly', type: 'bool' },
          { name: 'relist', type: 'bool' },
          { name: 'attested', type: 'bool' },
          { name: 'refundPending', type: 'bool' },
          { name: 'currency', type: 'address' },
          { name: 'amount', type: 'uint256' },
          { name: 'taskHash', type: 'bytes32' },
          { name: 'advertHash', type: 'bytes32' },
          { name: 'campaignId', type: 'bytes32' },
          { name: 'postedAt', type: 'uint64' },
          { name: 'expiresAt', type: 'uint64' },
          { name: 'workDuration', type: 'uint64' },
          { name: 'applyWindow', type: 'uint64' },
          { name: 'chooseWindow', type: 'uint64' },
          { name: 'workerShareBps', type: 'uint16' },
          { name: 'agent', type: 'address' },
          { name: 'escrowTaskId', type: 'uint256' },
        ],
      },
    ],
  },
] as const;

export async function getTablonJob(
  clients: ChainClients,
  tablon: Address,
  jobId: bigint,
  v2_5: ConfigV2_5 | null = null,
  /** Base (su cliente y su configuración, de `enBase`), para los encargos de su tablón. */
  deBase: { clients: ChainClients; cfg: ConfigV2_5 } | null = null,
): Promise<TrabajoTablon> {
  // Desde dos mil millones, del tablón de Base.
  if (esDeBase(jobId)) {
    if (!deBase) throw new Error(`encargo ${jobId} del tablón de Base, y Base está apagado`);
    return getTrabajoV2_5(deBase.clients, deBase.cfg, idEnLaCadena(jobId));
  }
  // Desde mil millones, del tablón v2.5 (ver v2_5.ts).
  if (esDelV2_5(jobId)) {
    if (!v2_5) throw new Error(`encargo ${jobId} del tablón V3, y el V3 está apagado`);
    return getTrabajoV2_5(clients, v2_5, idEnLaCadena(jobId));
  }
  const j = await withRetry(`getJob(${jobId})`, () =>
    clients.publicClient.readContract({ address: tablon, abi: tablonAbi, functionName: 'getJob', args: [jobId] }),
  );
  return {
    client: j.client,
    state: Number(j.state),
    agent: j.agent,
    taskHash: j.taskHash,
    advertHash: j.advertHash,
    escrowTaskId: j.escrowTaskId,
  };
}

