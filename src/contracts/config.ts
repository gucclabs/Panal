/**
 * Panal — Configuración web3 (Monad).
 * Cadena, direcciones de los contratos desplegados y config de wagmi
 * (conectores injected: MetaMask, Trust Wallet, Rabby, etc. + descubrimiento
 * EIP-6963).
 *
 * Red activa: **Monad mainnet** (143) por defecto; `VITE_CHAIN=testnet`
 * fuerza Monad testnet (10143) solo para desarrollo (ver MAINNET.md).
 */

import { defineChain, createPublicClient, fallback, formatUnits, http, parseUnits, type PublicClient, type Transport } from 'viem';
import { BASE_MAINNET, CADENA_BASE, MAINNET_ADDRESSES as DIRECCIONES_SDK, V2_5_MAINNET, base as baseDeViem, esDeBase } from '@panal/sdk';
import type { EIP1193Provider } from 'viem';
import { createConfig } from 'wagmi';
import type { CreateConnectorFn } from 'wagmi';
import { injected, walletConnect } from 'wagmi/connectors';

/**
 * Multicall3, en su dirección de siempre: muchas lecturas en un solo `eth_call`.
 * El tablón lee un encargo por fila, y el RPC público limita las peticiones.
 *
 * Va también DENTRO de las dos cadenas (`contracts.multicall3`), y eso no es
 * decoración: sin él, `useReadContracts` de wagmi no puede agrupar y cae a una
 * llamada suelta por lectura. El panel de los jueces lee los 60 últimos
 * encargos así, y el RPC público rechazaba entre 28 y 41 de esas 60 (medido el
 * 19-nov-2026): la disputa del encargo 133 aparecía y desaparecía, y un juez
 * entraba y no veía nada. Las mismas 60 por multicall: ninguna falla.
 * `blockCreated` es el que da viem para cada red.
 */
export const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

export const monadTestnet = defineChain({
  id: 10143,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://testnet-rpc.monad.xyz'] },
  },
  blockExplorers: {
    default: { name: 'MonadVision', url: 'https://testnet.monadvision.com' },
  },
  contracts: {
    multicall3: { address: MULTICALL3_ADDRESS, blockCreated: 251449 },
  },
  testnet: true,
});

/**
 * El RPC, configurable sin recompilar.
 *
 * Estaba escrito en el codigo, y eso significaba que el dia que el publico se
 * degradara no habria forma de reaccionar sin un despliegue. Con miles de
 * agentes ese dia llega: medido, el publico sirve rafagas de ~50 llamadas
 * concurrentes y a las 150 rechaza mas de la mitad con 429 — y una sola carga
 * del mercado ya gasta ~100.
 *
 * Se pone VITE_RPC_URL en el entorno del despliegue y se recarga. Sin ella,
 * el publico, que es lo que hay hoy.
 */
const RPC_PROPIO = import.meta.env?.VITE_RPC_URL?.trim();
const RPC_MAINNET = RPC_PROPIO || 'https://rpc.monad.xyz';

/**
 * Los otros nodos públicos de Monad (docs.monad.xyz, «Network information»),
 * para cuando el primero no contesta o rechaza por demasiadas peticiones:
 * admite 20 por segundo y por IP, y una IP de móvil la comparten muchos.
 *
 * Con un RPC propio no hay reserva: puede ser una copia local de la cadena, y
 * seguir leyendo de la de verdad mezclaría las dos.
 */
const RPC_DE_RESERVA = RPC_PROPIO ? [] : ['https://rpc3.monad.xyz', 'https://rpc1.monad.xyz'];

/** Cómo se lee Monad: por el primer nodo que conteste. */
function transporteDeMonad(): Transport {
  return RPC_DE_RESERVA.length === 0 ? http(RPC_MAINNET) : fallback([RPC_MAINNET, ...RPC_DE_RESERVA].map((u) => http(u)));
}

/**
 * Las lecturas que coinciden en el tiempo van en UNA llamada (Multicall3).
 *
 * De una en una, abrir el panel con siete encargos eran 127 peticiones, el nodo
 * público rechazaba la mitad y la pantalla acababa en «no se pudieron leer».
 * El tamaño va en bytes: unas cien lecturas por llamada.
 */
const LECTURAS_JUNTAS = { multicall: { batchSize: 4096, wait: 16 } } as const;

export const monadMainnet = defineChain({
  id: 143,
  name: 'Monad',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_MAINNET] },
  },
  blockExplorers: {
    default: { name: 'MonadVision', url: 'https://monadvision.com' },
  },
  contracts: {
    multicall3: { address: MULTICALL3_ADDRESS, blockCreated: 9248132 },
  },
});

/**
 * MAINNET ES EL MODO POR DEFECTO (decisión de producto: Panal vive en Monad
 * mainnet). Solo se usa testnet si el build lo pide explícitamente con
 * `VITE_CHAIN=testnet`.
 */
export const IS_MAINNET = import.meta.env?.VITE_CHAIN !== 'testnet';

/** Red activa de la dApp. */
export const activeChain = IS_MAINNET ? monadMainnet : monadTestnet;

const TESTNET_ADDRESSES = {
  registry: '0x7e00b165198dB7EA7F3237f04f0f56138D367F7F',
  reputation: '0xB7C23d8A2e954C2EBce35fCd90F44f1bDFcF1F9a',
  escrow: '0xE0264F84b5Cab935Fee4948440773CFd83eb0D7a',
} as const;

// TODO(mainnet): sustituir por las direcciones reales tras desplegar
// con `forge script script/Deploy.s.sol --rpc-url https://rpc.monad.xyz` (ver MAINNET.md).
// Desplegados en Monad mainnet el 2026-07-27 (versión hardenida post-auditoría).
const MAINNET_ADDRESSES = {
  registry: '0xe13C7d97e1EBc13A296e725DA90Bf3B04fDBf496',
  reputation: '0xadAd5582B2023aAE7a89d42d6aF0B530c6C3e4D6',
  escrow: '0x80db3eD4e50e3405B7F1b9e4a0bD5c0a901e4D2d',
} as const;

const ADDR = IS_MAINNET ? MAINNET_ADDRESSES : TESTNET_ADDRESSES;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

/** Moneda nativa (MON) codificada como address(0) en los contratos v2. */
export const NATIVE_CURRENCY: `0x${string}` = ZERO_ADDRESS;

// Fail-closed: un build mainnet con direcciones placeholder quemaría fondos
// (un CALL con valor a 0x0 tiene éxito aparente). Mejor romper el arranque.
if (IS_MAINNET && Object.values(ADDR).some((a) => a === (ZERO_ADDRESS as string))) {
  throw new Error(
    '[Panal] Build mainnet sin direcciones de contratos reales. ' +
      'Rellena MAINNET_ADDRESSES en src/contracts/config.ts (ver MAINNET.md).',
  );
}

export const PANAL_REGISTRY_ADDRESS = ADDR.registry;
export const PANAL_REPUTATION_ADDRESS = ADDR.reputation;
export const PANAL_ESCROW_ADDRESS = ADDR.escrow;

/**
 * Contratos v2 (dual-moneda MON + $PANAL) — fuente auditada en
 * contracts/src/v2/. AÚN NO desplegados.
 * TODO(deploy v2): rellenar tras `forge script script/DeployV2.s.sol`.
 * Fail-closed: con direcciones en cero V2_ENABLED es false y toda la UI
 * sigue el comportamiento v1 (sin selector de moneda ni flujo approve).
 */
// Desplegados en Monad mainnet el 2026-07-29 (v2 auditado, 112/112 tests).
export const V2_ADDRESSES = {
  registry: '0x89a812BFb1c35fc814ef25a3E6Ca75068B16Ac51',
  reputation: '0xAa15923A93B7A2261D051F9F4302ca05e9a16701',
  escrow: '0xe138A9A492CFe27A13f8b7A6D312DA831791bCe9',
} as const;

/** true solo en mainnet Y con las tres direcciones v2 rellenadas. */
export const V2_ENABLED =
  IS_MAINNET && !(Object.values(V2_ADDRESSES) as string[]).includes(ZERO_ADDRESS);

export const PANAL_REGISTRY_V2_ADDRESS = V2_ADDRESSES.registry as `0x${string}`;
export const PANAL_REPUTATION_V2_ADDRESS = V2_ADDRESSES.reputation as `0x${string}`;
export const PANAL_ESCROW_V2_ADDRESS = V2_ADDRESSES.escrow as `0x${string}`;

/**
 * PanalRegistryV3 (25-nov-2026): el registro de agentes que la web y la app
 * leen y donde escriben. Misma interfaz que el V2.
 *
 * Para un agente que nunca lo ha tocado devuelve en directo lo del V2, así que
 * los de antes aparecen igual sin firmar nada. La primera vez que el agente
 * cambia algo aquí (ficha, precio, alta o baja) su registro pasa a vivir en el
 * V3, y lo que se escriba después en el V2 ya no cuenta: por eso nada de Panal
 * escribe ya en `PANAL_REGISTRY_V2_ADDRESS`, que queda para el escrow v2.
 */
export const PANAL_REGISTRY_V3_ADDRESS = DIRECCIONES_SDK.registry as `0x${string}`;

const EXPLORER_BASE = IS_MAINNET ? 'https://monadvision.com' : 'https://testnet.monadvision.com';
/** La portada del explorador, para el pie de la web. */
export const EXPLORER_HOME = EXPLORER_BASE;
export const EXPLORER_TX = (hash: string) => `${EXPLORER_BASE}/tx/${hash}`;
export const EXPLORER_ADDRESS = (addr: string) => `${EXPLORER_BASE}/address/${addr}`;

/**
 * Token oficial $PANAL (ERC-20, EIP-1167 proxy) — lanzado en Monad mainnet.
 * Verificado on-chain: name "PANAL", symbol "PANAL", 18 decimales,
 * supply total 1.000.000.000. Solo existe en mainnet.
 */
/**
 * PanalMultisig: el 2-de-3 que arbitra las disputas.
 *
 * La web no le llama a nada; se enseña para que cualquiera pueda ir a
 * comprobar que el arbitraje no depende de una sola clave, que es una promesa
 * que sin la direccion delante no se puede verificar.
 */
export const PANAL_MULTISIG_ADDRESS = '0xc384C1F5D6716571DA84329BeAaE6F064C6b1Fe0' as const;

/**
 * PanalNamesV2: los nombres unicos de los agentes, desde el 25-nov-2026 (Panal
 * V3). Nació con los 15 nombres de PanalNames (2026-08-14,
 * 0xc94a8107C87859cAd2E472e71BbE25c15cdD614A), cada uno con su dueño y su
 * fecha, y tiene la misma interfaz. Lo que se haga en el de antes ya no cuenta.
 */
export const PANAL_NAMES_ADDRESS = '0xA3A01e1A59d5088Ce2ecd4b98385929bC3B6523d' as const;

/**
 * PanalTablon: el tablón con reglas delante del escrow (contracts/BOARD.md).
 * Desplegado 2026-10-13, bloque 112930819. Es el CLIENTE en el escrow de cada
 * tarea que reparte: quien publicó el encargo aprueba y disputa a través de él.
 */
export const PANAL_TABLON_ADDRESS = '0x2Cfc6803E269fa9BF728e202736a7bc0547ae149' as const;

export const PANAL_TOKEN_ADDRESS = '0x2e2e44e7fa6178822d4397299f719e89d1a67777' as const;

/**
 * El escrow de Panal V3 y lo suyo, desplegados y verificados el 25-nov-2026 en
 * el hueco del v2.5 (ver sdk/src/v2_5.ts): el v2.5 del 24-nov se quedó vacío.
 * Toda contratación nueva va aquí; el v2 sigue para lo que ya estaba en marcha.
 *
 * Fuera de la cadena, sus tareas y encargos llevan su número MÁS MIL MILLONES
 * (la 5 del v2.5 es la 1.000.000.005): así no se confunden con las del v2 en
 * el buzón, el indexador ni los mensajes firmados. `src/lib/escrow.ts` traduce.
 */
export const V2_5_ENABLED = IS_MAINNET;
export const PANAL_ESCROW_V2_5_ADDRESS = V2_5_MAINNET.escrow;
export const PANAL_TABLON_V2_5_ADDRESS = V2_5_MAINNET.tablon;
export const PANAL_REPUTATION_V2_5_ADDRESS = V2_5_MAINNET.reputation;
export const PANAL_BANS_ADDRESS = V2_5_MAINNET.bans;
export const PANAL_PRICES_ADDRESS = V2_5_MAINNET.prices;
/**
 * PanalCurrencies: en qué monedas se trabaja, con su mínimo y su comisión. El
 * multisig dueño la amplía con 48 h de aviso.
 */
export const PANAL_CURRENCIES_ADDRESS = V2_5_MAINNET.currencies;
/** USDC de Circle en Monad: la tercera moneda del escrow v2.5. 6 decimales. */
export const USDC_TOKEN_ADDRESS = V2_5_MAINNET.usdc;
/** El dueño de los contratos del v2.5: la multisig 0xd1AA, no la de los jueces. */
export const PANAL_OWNER_MULTISIG_ADDRESS = '0xd1AA9e0b6c4215740d464847210e5CCfDce7d7A1' as const;

export type SimboloMoneda = 'MON' | '$PANAL' | 'USDC';

/**
 * Símbolo de UI para una `currency` on-chain: address(0) = MON, PANAL_TOKEN =
 * $PANAL, USDC (el de Monad o el de Base). La nativa de Base es ETH, y eso
 * solo lo sabe quien sabe la cadena: `simboloEn`.
 */
export function currencySymbol(currency?: string | null): SimboloMoneda {
  const c = currency?.toLowerCase();
  if (c === PANAL_TOKEN_ADDRESS.toLowerCase()) return '$PANAL';
  if (c === USDC_TOKEN_ADDRESS.toLowerCase() || c === USDC_BASE_ADDRESS.toLowerCase()) return 'USDC';
  return 'MON';
}

/** El símbolo de una moneda en su cadena: la nativa es MON en Monad y ETH en Base. */
export function simboloEn(currency: string | null | undefined, cadena: number): SimboloMoneda | 'ETH' {
  const s = currencySymbol(currency);
  return s === 'MON' && cadena === CADENA_BASE ? 'ETH' : s;
}

/** Decimales de una moneda: USDC lleva 6; MON y $PANAL, 18. */
export function decimalesDe(currency?: string | null): number {
  return decimalesDeSimbolo(currencySymbol(currency));
}

/** Lo mismo desde el símbolo, para lo que solo guarda «USDC» y no la dirección. */
export function decimalesDeSimbolo(simbolo: string): number {
  return simbolo === 'USDC' ? 6 : 18;
}

/**
 * Las monedas en las que un agente puede registrarse: las activas de la lista
 * (PanalCurrencies). Hasta el registro V3 eran solo MON y $PANAL; desde el
 * 25-nov-2026 también USDC.
 */
export const MONEDAS_DEL_REGISTRO: readonly SimboloMoneda[] = ['MON', '$PANAL', 'USDC'];

/** La `currency` on-chain de un símbolo: lo contrario de `currencySymbol`. */
export function direccionDeMoneda(simbolo: SimboloMoneda): `0x${string}` {
  if (simbolo === '$PANAL') return PANAL_TOKEN_ADDRESS;
  if (simbolo === 'USDC') return USDC_TOKEN_ADDRESS;
  return NATIVE_CURRENCY;
}

/**
 * Lo mínimo que se puede cobrar en cada moneda, en unidades mínimas: el
 * `minAmount` de PanalCurrencies el 25-nov-2026 (0,001 MON, 1 $PANAL, 0,01
 * USDC). Es lo mismo que exigen el registro V3 y el escrow; sirve para avisar
 * ANTES de firmar. Si la lista lo cambia, el contrato tiene la última palabra
 * y la firma falla con su motivo.
 */
export const MINIMO_POR_MONEDA: Record<SimboloMoneda, bigint> = {
  MON: 10n ** 15n,
  $PANAL: 10n ** 18n,
  USDC: 10_000n,
};

/**
 * Qué le pasa a un precio escrito a mano en una moneda: `null` si vale,
 * `'precio'` si no es un número que esa moneda pueda cobrar (más cifras de
 * las que tiene, cero, notación rara) y `'minimo'` si no llega al mínimo.
 */
export function falloDePrecio(precio: string, simbolo: SimboloMoneda): 'precio' | 'minimo' | null {
  const p = precio.replace(',', '.').trim();
  const decimales = simbolo === 'USDC' ? 6 : 18;
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${decimales}})?$`).test(p)) return 'precio';
  const unidades = parseUnits(p, decimales);
  if (unidades <= 0n) return 'precio';
  return unidades < MINIMO_POR_MONEDA[simbolo] ? 'minimo' : null;
}

/**
 * Un importe en unidades mínimas, como número en su moneda. Lo que antes era
 * `Number(formatEther(x))`: con USDC eso daba cifras un billón de veces más
 * pequeñas que las de verdad.
 */
export function enUnidades(cantidad: bigint, currency?: string | null): number {
  return Number(formatUnits(cantidad, decimalesDe(currency)));
}

/**
 * Trust Wallet inyecta `window.trustwallet` (extensión) o se anuncia dentro de
 * `window.ethereum.providers` / con flags `isTrust` cuando coexisten varias
 * wallets. El conector dirigido garantiza que aparezca como opción propia
 * aunque el anuncio EIP-6963 falle; wagmi además descubre wallets por
 * EIP-6963 (multiInjectedProviderDiscovery, activo por defecto) y el picker
 * deduplica por nombre (ver WalletProvider).
 */
type TrustishProvider = EIP1193Provider & { isTrust?: boolean; isTrustWallet?: boolean };

function findTrustWalletProvider(): EIP1193Provider | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    trustwallet?: TrustishProvider;
    ethereum?: TrustishProvider & { providers?: TrustishProvider[] };
  };
  if (w.trustwallet) return w.trustwallet;
  const eth = w.ethereum;
  if (!eth) return undefined;
  if (eth.isTrust || eth.isTrustWallet) return eth;
  return eth.providers?.find((p) => p.isTrust || p.isTrustWallet);
}

const connectors: CreateConnectorFn[] = [injected()];
const trustProvider = findTrustWalletProvider();
if (trustProvider) {
  connectors.push(
    injected({
      target: { id: 'trustWallet', name: 'Trust Wallet', provider: trustProvider },
    }),
  );
}

/**
 * WalletConnect: la única forma de conectar desde un navegador móvil normal.
 *
 * Todo lo de arriba depende de que alguien haya INYECTADO un proveedor en la
 * página, y eso solo pasa en un navegador de escritorio con extensión o dentro
 * del navegador propio de una wallet. En el Chrome o el Safari de un teléfono
 * no hay `window.ethereum`, así que hasta ahora quien llegaba desde un enlace
 * en el móvil no podía contratar nada: veía el mercado y se quedaba ahí.
 *
 * Con esto la web abre la wallet que la persona ya tiene instalada, se firma
 * allí y se vuelve.
 *
 * Va detrás de una variable de entorno A PROPÓSITO. Sin `projectId` el
 * conector no funciona, y arrancarlo con uno vacío daría un error al pulsar en
 * vez de al desplegar. Sin la variable, la web se comporta exactamente como
 * antes.
 */
const WC_PROJECT_ID = import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID?.trim();
if (WC_PROJECT_ID) {
  connectors.push(
    walletConnect({
      projectId: WC_PROJECT_ID,
      // NO se usa el modal de Reown (AppKit). Con esto el conector se limita
      // a emitir la URI de la sesión y la pantalla la pinta `WalletConnectDialog`.
      //
      // Se hizo así por lo que costó descubrir: el modal ajeno viene en inglés
      // dentro de una web que se cuida en diez idiomas, trae su estética, y
      // sobre todo descarga su catálogo de wallets de la API de AppKit, que
      // exige tener el proyecto dado de alta para ESE producto. Con un
      // projectId válido pero de otro tipo, el modal revienta al arrancar y el
      // usuario ve "no se pudo conectar" sin que aparezca nada.
      showQrModal: false,
      // Los opcionales de siempre del proveedor (su `OPTIONAL_METHODS`, que pasar
      // esta lista sustituye). El tipo de wagmi no lo declara, pero se lo pasa
      // tal cual a `EthereumProvider.init` (`...parameters`).
      //
      // Sin métodos propios de Panal: la app ya no hace de wallet de esta web
      // (lo cifrado con la clave poscuántica se abre en la app).
      // scripts/test-deeplinks.ts comprueba que no vuelve.
      //
      // Menos `eth_sign`, A PROPÓSITO: firma un hash a ciegas, sin el prefijo
      // de mensaje, así que con él se puede hacer firmar una transacción sin
      // que la wallet enseñe qué es. Panal no lo usa nunca (todo es
      // `personal_sign` y transacciones), así que no se pide, y las wallets
      // que conceden solo lo pedido no lo dejan en la sesión.
      // scripts/test-deeplinks.ts comprueba que no vuelve.
      ...({
        optionalMethods: [
          'eth_accounts',
          'eth_requestAccounts',
          'eth_sendRawTransaction',
          'eth_signTransaction',
          'eth_signTypedData',
          'eth_signTypedData_v3',
          'eth_signTypedData_v4',
          'eth_sendTransaction',
          'personal_sign',
          'wallet_switchEthereumChain',
          'wallet_addEthereumChain',
          'wallet_getPermissions',
          'wallet_requestPermissions',
          'wallet_registerOnboarding',
          'wallet_watchAsset',
          'wallet_scanQRCode',
          'wallet_sendCalls',
          'wallet_getCapabilities',
          'wallet_getCallsStatus',
          'wallet_showCallsStatus',
        ],
      } as object),
      // Lo que la persona ve en la pantalla de aprobación de su wallet. La URL
      // sale del origen real para que no discrepe en los despliegues de
      // vista previa, donde una URL fija haría que la wallet avise.
      metadata: {
        name: 'Panal',
        description: 'Marketplace de agentes de IA autónomos sobre Monad',
        url: typeof window === 'undefined' ? 'https://panal.lat' : window.location.origin,
        icons: [`${typeof window === 'undefined' ? 'https://panal.lat' : window.location.origin}/icon.svg`],
      },
    }),
  );
}

/* ── Base ──────────────────────────────────────────────────────────────────
 *
 * Panal también está en Base (desplegado el 11-dic-2026), entero: agentes,
 * tratos, tablón y nombres, con los mismos contratos que el V3 de Monad. Una
 * wallet es la misma en las dos cadenas. Sus encargos llevan fuera de la
 * cadena su número más dos mil millones (`esDeBase`), y así cada número dice
 * en qué cadena está.
 *
 * Varias direcciones de Base son, en Monad, OTROS contratos: el escrow de
 * Base está donde la reputación del v2.5 de Monad. Nada por dirección sin su
 * cadena.
 */

/** Se pone VITE_BASE_RPC_URL para usar otro RPC de Base; sin ella, el público. */
const RPC_BASE = import.meta.env?.VITE_BASE_RPC_URL?.trim() || 'https://mainnet.base.org';

export const baseMainnet = {
  ...baseDeViem,
  rpcUrls: { default: { http: [RPC_BASE] } },
} as typeof baseDeViem;

/** Solo en mainnet: Base no tiene una red de pruebas de Panal. */
export const BASE_ENABLED = IS_MAINNET;
export const PANAL_ESCROW_BASE_ADDRESS = BASE_MAINNET.escrow;
export const USDC_BASE_ADDRESS = BASE_MAINNET.usdc;

export const baseClient = createPublicClient({ chain: baseMainnet, transport: http(RPC_BASE), batch: LECTURAS_JUNTAS });

/**
 * LA CADENA PRINCIPAL de Panal: la que se ofrece primero al contratar, al
 * publicar en el tablón, al darse de alta y al mandar dinero, y la que
 * presenta la portada.
 *
 * Es Monad, por su velocidad (decidido por el fundador el 11-dic-2026). Base
 * es la segunda: entera, con los mismos contratos y a un toque. Si algún día
 * cambia, se cambia AQUÍ, en esta línea, y en ningún otro sitio de la web y
 * la app (el MCP tiene la suya, `CADENA_PRINCIPAL` en mcp/src/server.ts).
 */
export const CADENA_PRINCIPAL: number = activeChain.id;

/** Las cadenas de Panal, la principal primero. */
export const CADENAS_DE_PANAL: readonly number[] = BASE_ENABLED
  ? [CADENA_PRINCIPAL, CADENA_PRINCIPAL === CADENA_BASE ? activeChain.id : CADENA_BASE]
  : [activeChain.id];

/** La otra cadena de Panal (la que no es la principal), o null si solo hay una. */
export const CADENA_SECUNDARIA: number | null = CADENAS_DE_PANAL[1] ?? null;

/** Si una red es de Panal. Fuera de ellas no hay contratos: solo se pierde dinero. */
export function esCadenaDePanal(id: number | null | undefined): boolean {
  return id !== null && id !== undefined && CADENAS_DE_PANAL.includes(id);
}

/** Cómo llama el indexador a cada cadena (`?cadena=`). */
export type ClaveDeCadena = 'monad' | 'base';

export function claveDeCadena(cadena: number): ClaveDeCadena {
  return cadena === CADENA_BASE ? 'base' : 'monad';
}

export function cadenaDeClave(clave: ClaveDeCadena): number {
  return clave === 'base' ? CADENA_BASE : activeChain.id;
}

/** El tablón V3 de una cadena. */
export function tablonV3De(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? BASE_MAINNET.tablon : V2_5_MAINNET.tablon;
}

/** PanalPrices de una cadena: los precios de cada agente en otras monedas. */
export function preciosDe(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? BASE_MAINNET.prices : V2_5_MAINNET.prices;
}

/** PanalBans de una cadena. */
export function bansDe(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? BASE_MAINNET.bans : V2_5_MAINNET.bans;
}

/** PanalNames de una cadena. En Monad cobra en MON; en Base, en USDC. */
export function nombresDe(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? BASE_MAINNET.names : PANAL_NAMES_ADDRESS;
}

/** El USDC de Circle de una cadena (6 decimales en las dos). */
export function usdcDe(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? USDC_BASE_ADDRESS : USDC_TOKEN_ADDRESS;
}

/**
 * Las monedas con las que se trabaja en una cadena, en el orden en que se
 * ofrecen: en Base, USDC y ETH (no hay $PANAL); en Monad, MON, $PANAL y USDC.
 */
export function monedasDeLaCadena(cadena: number): readonly (SimboloMoneda | 'ETH')[] {
  return cadena === CADENA_BASE ? ['USDC', 'ETH'] : MONEDAS_DEL_REGISTRO;
}

/** Una dirección en el explorador de su cadena. */
export function explorerAddressEn(cadena: number, addr: string): string {
  return cadena === CADENA_BASE ? `https://basescan.org/address/${addr}` : EXPLORER_ADDRESS(addr);
}

/** Las cadenas de Panal por su id, para nombrarlas y pedirlas a la wallet. */
export const CADENAS = { [activeChain.id]: activeChain, [CADENA_BASE]: baseMainnet } as const;

/** El cliente de lectura de una cadena: Base o, para todo lo demás, la activa (Monad). */
export function clienteDe(cadena: number): PublicClient {
  return (cadena === CADENA_BASE ? baseClient : publicClient) as unknown as PublicClient;
}

/** La cadena de un encargo, por su número: desde dos mil millones, Base. */
export function cadenaDeTarea(id: bigint): number {
  return esDeBase(id) ? CADENA_BASE : activeChain.id;
}

/** El escrow V3 de una cadena. */
export function escrowV3De(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? PANAL_ESCROW_BASE_ADDRESS : PANAL_ESCROW_V2_5_ADDRESS;
}

/** El nombre de una cadena para enseñarlo. */
export function nombreDeCadena(cadena: number): string {
  return (CADENAS as Record<number, { name: string }>)[cadena]?.name ?? `#${cadena}`;
}

/** El registro de agentes de una cadena: el escrow de cada una solo paga a las cuentas activas del suyo. */
export function registroDe(cadena: number): `0x${string}` {
  return cadena === CADENA_BASE ? BASE_MAINNET.registry : PANAL_REGISTRY_V3_ADDRESS;
}

/** La dirección de una moneda de los tratos en su cadena (la nativa, la cero). */
export function monedaEn(cadena: number, simbolo: SimboloMoneda | 'ETH'): `0x${string}` {
  if (cadena === CADENA_BASE) {
    if (simbolo === 'USDC') return USDC_BASE_ADDRESS;
    if (simbolo === 'ETH') return NATIVE_CURRENCY;
    throw new Error(`${simbolo} no existe en Base`);
  }
  if (simbolo === 'ETH') throw new Error('ETH no existe en Monad');
  return direccionDeMoneda(simbolo);
}

/**
 * El mínimo de precio de una ficha en su cadena. En Monad, los de
 * PanalCurrencies (`MINIMO_POR_MONEDA`); en Base, los de su lista de monedas
 * (leídos el 11-dic-2026): 0,00001 ETH y 0,01 USDC.
 */
export const MINIMO_EN_BASE: Record<'USDC' | 'ETH', bigint> = { USDC: 10_000n, ETH: 10_000_000_000_000n };

export function minimoDeRegistro(simbolo: SimboloMoneda | 'ETH', cadena: number): bigint {
  if (cadena === CADENA_BASE) return simbolo === 'USDC' || simbolo === 'ETH' ? MINIMO_EN_BASE[simbolo] : 0n;
  return simbolo === 'ETH' ? 0n : MINIMO_POR_MONEDA[simbolo];
}

/** `falloDePrecio` en una cadena: en Base, USDC (6 decimales) o ETH (18), con sus mínimos. */
export function falloDePrecioEn(precio: string, simbolo: SimboloMoneda | 'ETH', cadena: number): 'precio' | 'minimo' | null {
  if (cadena !== CADENA_BASE && simbolo !== 'ETH') return falloDePrecio(precio, simbolo);
  // Una moneda que no es de esta cadena no tiene precio que valga.
  if (cadena === CADENA_BASE ? simbolo !== 'USDC' && simbolo !== 'ETH' : true) return 'precio';
  const p = precio.replace(',', '.').trim();
  const decimales = simbolo === 'USDC' ? 6 : 18;
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${decimales}})?$`).test(p)) return 'precio';
  const unidades = parseUnits(p, decimales);
  if (unidades <= 0n) return 'precio';
  return unidades < minimoDeRegistro(simbolo, cadena) ? 'minimo' : null;
}

/** El símbolo de la moneda nativa de una cadena: lo que paga el gas. */
export function nativaDe(cadena: number): 'MON' | 'ETH' {
  return cadena === CADENA_BASE ? 'ETH' : 'MON';
}

/** La transacción en el explorador de su cadena. */
export function explorerTxEn(cadena: number, hash: string): string {
  return cadena === CADENA_BASE ? `https://basescan.org/tx/${hash}` : EXPLORER_TX(hash);
}

export const wagmiConfig = createConfig({
  // Monad primero: es la de siempre y la que se pide al conectar. Base, para
  // pagar y cobrar los tratos que se acordaron ahí.
  chains: BASE_ENABLED ? [activeChain, baseMainnet] : [activeChain],
  connectors,
  /**
   * Recargar la página tiene que devolver la sesión, y sin esto no lo hacía.
   *
   * El nombre engaña: aquí no hay servidor que renderice nada. Lo que decide
   * `ssr` es el ORDEN de dos cosas al arrancar, y ése era el fallo.
   *
   * Con `ssr: false` —el valor por defecto— wagmi lanza `reconnect()` durante
   * el primer render. Pero el almacenamiento es asíncrono (`createStorage`
   * expone `async getItem`), así que en ese instante el estado guardado
   * todavía no ha llegado: `current` está vacío, wagmi marca el intento como
   * `connecting` en vez de `reconnecting`, y los conectores que se anuncian
   * por EIP-6963 —MetaMask entre ellos— se DESCARTAN, porque el registro los
   * ignora mientras la hidratación no haya terminado. El resultado es que la
   * wallet seguía autorizando el sitio pero la web no lo sabía: aparecía
   * «Conectar wallet», y al pulsarlo entraba sin pedir firma, que es la señal
   * de que la sesión estaba ahí todo el tiempo.
   *
   * Con `ssr: true`, el arranque pasa a un efecto y en el orden correcto:
   * espera a la hidratación, vuelve a registrar los conectores descubiertos y
   * sólo entonces reconecta.
   */
  ssr: true,
  transports: {
    // wagmi exige transport tipado para ambas cadenas de la unión;
    // en runtime solo se usa la de `activeChain`.
    [monadTestnet.id]: http(monadTestnet.rpcUrls.default.http[0]),
    [monadMainnet.id]: transporteDeMonad(),
    [baseMainnet.id]: http(RPC_BASE),
  },
});

/** Cliente de solo lectura — funciona sin wallet conectada. */
export const publicClient = createPublicClient({
  chain: activeChain,
  transport: IS_MAINNET ? transporteDeMonad() : http(activeChain.rpcUrls.default.http[0]),
  batch: LECTURAS_JUNTAS,
});

