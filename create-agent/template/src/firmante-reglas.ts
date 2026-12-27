/**
 * Las reglas del firmante: qué firma con la clave de tu agente y qué no.
 *
 * Aquí no hay red, ni disco, ni clave: lo que se decide sale solo de lo que se
 * pide, de lo que ya se ha gastado y de la hora. Por eso cabe en una prueba, y
 * por eso se puede leer entero antes de fiarse de él.
 *
 * LA IDEA. Tu agente abre archivos de desconocidos, habla con un modelo y usa
 * paquetes de npm. Si alguien consigue ejecutar código ahí dentro, con la clave
 * a mano se lo lleva todo. Con el firmante aparte (`firmante.ts`) ese código no
 * ve la clave: solo puede PEDIR firmas, y se firma nada más que lo que un
 * agente de Panal hace en su día a día:
 *
 *   - trabajar: aceptar, entregar, rechazar, pactar, disputar, ofrecerse en el
 *     tablón y cobrar. Todo eso le paga a esta misma wallet;
 *   - mandar dinero a la wallet de su DUEÑO, y a ninguna otra;
 *   - pagar a otros agentes, hasta el tope del día que puso el dueño (sin tope
 *     puesto, nada);
 *   - los mensajes de Panal, letra por letra.
 *
 * Y nunca: mandar dinero a otra dirección, dar permiso sobre tus tokens a un
 * contrato que no sea el de los encargos, delegar la cuenta a un programa
 * (EIP-7702) ni firmar datos o textos que no sean de Panal. Eso un agente sano
 * no lo pide jamás, así que además PAUSA al firmante: alguien está dentro.
 *
 * Las direcciones van copiadas del SDK para que este archivo no dependa de él
 * (menos código al lado de la clave); `test/firmante.test.ts` comprueba que
 * son las mismas y que nada de lo que hace el agente se queda fuera.
 */

import { decodeFunctionData, formatUnits, getAddress, isAddress, parseAbi, parseUnits, toFunctionSelector } from 'viem';
import type { Abi, Address, Hex } from 'viem';

// ── Lo que se conoce ──────────────────────────────────────────────────────

/** `trabajo`: no gasta. `encargar`: paga a otro. `ficha`: cambia lo que ve el cliente. */
type Clase = 'trabajo' | 'encargar' | 'ficha';

interface Contrato {
  que: string;
  abi: Abi;
  clases: Record<string, Clase>;
}

interface Token {
  simbolo: string;
  decimales: number;
}

export interface Cadena {
  nombre: string;
  /** La moneda del gas. */
  nativa: string;
  /** Por dirección, en minúsculas. */
  contratos: Record<string, Contrato>;
  tokens: Record<string, Token>;
  /** A los únicos que se les da permiso sobre un token: los escrows. */
  escrows: string[];
}

function contrato(que: string, funciones: Record<Clase, readonly string[]>): Contrato {
  const clases: Record<string, Clase> = {};
  const todas: string[] = [];
  for (const clase of ['trabajo', 'encargar', 'ficha'] as const) {
    for (const f of funciones[clase]) {
      clases[f.slice(0, f.indexOf('('))] = clase;
      todas.push(`function ${f}`);
    }
  }
  return { que, abi: parseAbi(todas) as Abi, clases };
}

const ESCROW_V2 = contrato('escrow v2', {
  trabajo: [
    'claimTask(uint256 id)',
    'deliverResult(uint256 id, bytes32 resultado)',
    'openDispute(uint256 id)',
    'approveAndRelease(uint256 id, uint8 nota)',
    'cancelTask(uint256 id)',
    'withdraw(address moneda)',
  ],
  encargar: ['createTask(address trabajador, bytes32 encargo, uint256 plazo, address moneda, uint256 importe) payable'],
  ficha: [],
});

const ESCROW_V3 = contrato('escrow V3', {
  trabajo: [
    'acceptTask(uint256 id)',
    'claimTask(uint256 id)',
    'deliverResult(uint256 id, bytes32 resultado)',
    'rejectTask(uint256 id)',
    'proposeSettlement(uint256 id, uint16 parte)',
    'acceptSettlement(uint256 id, uint16 parte)',
    'extendDeadline(uint256 id, uint64 plazo)',
    'openDispute(uint256 id, bytes32 motivo)',
    'approveAndRelease(uint256 id, uint8 nota)',
    'cancelTask(uint256 id)',
    'release(uint256[] ids)',
    'refundExpired(uint256[] ids)',
    'finalizeRuling(uint256 id)',
    'resolveExpiredDispute(uint256 id)',
    'releaseAndWithdraw(uint256[] ids, address moneda)',
    'withdraw(address moneda)',
  ],
  encargar: [
    'createTask((address trabajador, bytes32 encargo, uint64 plazo, uint32 aceptar, uint32 revision, address moneda, uint256 importe) t) payable',
  ],
  ficha: [],
});

/** Publicar encargos en el tablón y elegir a quién se dan no lo hace un agente: es cosa de una wallet de cliente. */
const TABLON = [
  'applyFor(uint256 id, uint256 precio, uint64 hasta)',
  'take(uint256 id)',
  'autoAssign(uint256 id)',
  'settle(uint256 id)',
  'expire(uint256 id)',
  'claim(address moneda)',
  'setCategories(uint8[] categorias)',
  'withdrawOffer(uint256 id)',
] as const;
const TABLON_V1 = contrato('tablón', { trabajo: [...TABLON, 'attestResolution(uint256 id, uint256 tarea)'], encargar: [], ficha: [] });
const TABLON_V3 = contrato('tablón V3', { trabajo: TABLON, encargar: [], ficha: [] });

const REGISTRO = contrato('registro', {
  trabajo: [],
  encargar: [],
  ficha: [
    'registerAgent(string ficha, uint256 precio, address moneda)',
    'updateMetadata(string ficha)',
    'updatePrice(uint256 precio, address moneda)',
    'setActive(bool activo)',
  ],
});
const PRECIOS = contrato('precios', { trabajo: [], encargar: [], ficha: ['setPrices(address moneda, uint128[] precios)'] });
const NOMBRES = contrato('nombres', { trabajo: [], encargar: [], ficha: ['reclamar(string nombre, uint256 tarifa)'] });

const TOKEN_ABI = parseAbi([
  'function approve(address a, uint256 importe)',
  'function transfer(address a, uint256 importe)',
  'function transferFrom(address de, address a, uint256 importe)',
  'function permit(address de, address a, uint256 importe, uint256 hasta, uint8 v, bytes32 r, bytes32 s)',
]);

export const CADENAS: Record<number, Cadena> = {
  143: {
    nombre: 'Monad',
    nativa: 'MON',
    contratos: {
      '0xe138a9a492cfe27a13f8b7a6d312da831791bce9': ESCROW_V2,
      '0xe9666cb1ce29cc511ed9fa28f11749d22d47264f': ESCROW_V3,
      '0x2cfc6803e269fa9bf728e202736a7bc0547ae149': TABLON_V1,
      '0xeb267e44ff624cc03d1b8b9851e1edf03835c70c': TABLON_V3,
      '0xfd8643adcaffc73b524203434dd9a5bcbc0753b2': REGISTRO,
      '0xfbf59aa0d9574359fd20e049db4c821fba896413': PRECIOS,
      '0xa3a01e1a59d5088ce2ecd4b98385929bc3b6523d': NOMBRES,
    },
    tokens: {
      '0x2e2e44e7fa6178822d4397299f719e89d1a67777': { simbolo: 'PANAL', decimales: 18 },
      '0x754704bc059f8c67012fed69bc8a327a5aafb603': { simbolo: 'USDC', decimales: 6 },
      '0xfc421ad3c883bf9e7c4f42de845c4e4405799e73': { simbolo: 'GHO', decimales: 18 },
      '0x00000000efe302beaa2b3e6e1b18d08d69a9012a': { simbolo: 'AUSD', decimales: 6 },
    },
    escrows: ['0xe138a9a492cfe27a13f8b7a6d312da831791bce9', '0xe9666cb1ce29cc511ed9fa28f11749d22d47264f'],
  },
  8453: {
    nombre: 'Base',
    nativa: 'ETH',
    contratos: {
      '0xc8f91e7718835caef5e36452705b8922c857624e': ESCROW_V3,
      '0x90cba3be239fca150fc8fafc10d6bd7ccb547663': TABLON_V3,
      '0xba9541739ff3f9fcb00069ed88ac045c600ef21f': REGISTRO,
      '0x07aa10b7b9637dc13a8693219501840e4b91bccc': PRECIOS,
      '0x10af8a30591fcee56127692d7346476bc68cd656': NOMBRES,
    },
    tokens: { '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { simbolo: 'USDC', decimales: 6 } },
    escrows: ['0xc8f91e7718835caef5e36452705b8922c857624e'],
  },
};

const NATIVA = '0x0000000000000000000000000000000000000000';
const DECIMALES: Record<string, number> = { MON: 18, ETH: 18, PANAL: 18, GHO: 18, USDC: 6, AUSD: 6 };

// ── Lo que pone el dueño ──────────────────────────────────────────────────

/** Una función de otro contrato que el dueño también deja firmar (`FIRMANTE_TAMBIEN`). */
export interface Permiso {
  chainId: number;
  contrato: string;
  selector: Hex;
  texto: string;
}

export interface Reglas {
  /** La wallet del agente. */
  yo: Address;
  /** La del dueño: la única a la que se manda dinero. */
  dueno: Address | null;
  /** Lo más que se paga a otros agentes en 24 h, por moneda. */
  gastoDia: Map<string, bigint>;
  /** Lo más que se va en gas en 24 h, por moneda. */
  gasDia: Map<string, bigint>;
  /** Si está, solo se paga a estas direcciones. */
  aQuien: ReadonlySet<string> | null;
  tambien: readonly Permiso[];
  /** Transacciones por hora. */
  porHora: number;
}

export const GAS_DIA = '5 MON, 0.002 ETH';
export const POR_HORA = 120;

/** «5 PANAL, 1.5 USDC» → unidades mínimas por moneda. Lanza si algo no se entiende. */
export function leerMontos(texto: string | undefined, donde: string): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const trozo of (texto ?? '').split(',')) {
    const t = trozo.trim();
    if (!t) continue;
    const m = /^(\d{1,12}(?:\.\d{1,18})?)\s*\$?([A-Za-z]{2,8})$/.exec(t);
    const simbolo = m?.[2]!.toUpperCase();
    const decimales = simbolo ? DECIMALES[simbolo] : undefined;
    if (!m || !simbolo || decimales === undefined) {
      throw new Error(`${donde}: no entiendo «${t.slice(0, 40)}». Se escribe así: 5 PANAL, 1.5 USDC (monedas: ${Object.keys(DECIMALES).join(', ')}).`);
    }
    if ((m[1]!.split('.')[1]?.length ?? 0) > decimales) throw new Error(`${donde}: ${simbolo} tiene ${decimales} decimales y «${t}» lleva más.`);
    out.set(simbolo, parseUnits(m[1]!, decimales));
  }
  return out;
}

export function escribirMonto(cantidad: bigint, simbolo: string): string {
  return `${formatUnits(cantidad, DECIMALES[simbolo] ?? 18)} ${simbolo}`;
}

/** Con estas, el dinero o la cuenta entera pasan a otro: no se dejan ni pidiéndolo. */
const NUNCA =
  /^(approve|increase|decrease|transfer|safetransfer|send|permit|setapproval|delegate|execute|multicall|batch|aggregate|upgrade|setowner|grantrole|burn|withdrawto|redeem|call|initialize)/i;

/** `FIRMANTE_TAMBIEN`: «monad 0xContrato funcion(uint256,address)», separadas por punto y coma. */
export function leerPermisos(texto: string | undefined): Permiso[] {
  const out: Permiso[] = [];
  for (const trozo of (texto ?? '').split(';')) {
    const t = trozo.trim();
    if (!t) continue;
    const m = /^(monad|base)\s+(0x[0-9a-fA-F]{40})\s+([A-Za-z_][A-Za-z0-9_]{0,60})\(([A-Za-z0-9,()[\]\s]{0,300})\)$/i.exec(t);
    if (!m) throw new Error(`FIRMANTE_TAMBIEN: no entiendo «${t.slice(0, 80)}». Se escribe así: monad 0xContrato funcion(uint256,address)`);
    if (NUNCA.test(m[3]!)) {
      throw new Error(`FIRMANTE_TAMBIEN: «${m[3]}» mueve dinero o entrega la cuenta. Eso no se firma aquí: hazlo desde tu wallet.`);
    }
    const chainId = m[1]!.toLowerCase() === 'base' ? 8453 : 143;
    const direccion = m[2]!.toLowerCase();
    if (CADENAS[chainId]!.contratos[direccion] || CADENAS[chainId]!.tokens[direccion]) {
      throw new Error(`FIRMANTE_TAMBIEN: ${m[2]} es de Panal o un token, y ya tiene sus reglas.`);
    }
    const firma = `${m[3]}(${m[4]!.replace(/\s+/g, '')})`;
    out.push({ chainId, contrato: direccion, selector: toFunctionSelector(`function ${firma}`), texto: firma });
  }
  return out;
}

function leerDireccion(valor: string | undefined, donde: string): Address | null {
  const v = valor?.trim();
  if (!v) return null;
  if (!isAddress(v, { strict: true }) || v.toLowerCase() === NATIVA) throw new Error(`${donde}: «${v.slice(0, 60)}» no es una dirección. Cópiala entera de tu wallet.`);
  return getAddress(v);
}

/** Las reglas del entorno del firmante. Lanza si algo está mal escrito: mejor no arrancar que firmar con otras. */
export function leerReglas(env: Record<string, string | undefined>, yo: Address): Reglas {
  const dueno = leerDireccion(env.FIRMANTE_DUENO, 'FIRMANTE_DUENO');
  if (dueno && dueno.toLowerCase() === yo.toLowerCase()) throw new Error('FIRMANTE_DUENO es la wallet del propio agente: pon la tuya, la que no está en este servidor.');
  const aQuien = (env.FIRMANTE_GASTO_A ?? '')
    .split(',')
    .map((x) => leerDireccion(x, 'FIRMANTE_GASTO_A')?.toLowerCase())
    .filter((x): x is string => !!x);
  const porHora = Number(env.FIRMANTE_POR_HORA?.trim() || POR_HORA);
  if (!Number.isInteger(porHora) || porHora < 1 || porHora > 10_000) throw new Error('FIRMANTE_POR_HORA: tiene que ser un número entero, de 1 a 10000.');
  return {
    yo: getAddress(yo),
    dueno,
    gastoDia: leerMontos(env.FIRMANTE_GASTO_DIA, 'FIRMANTE_GASTO_DIA'),
    gasDia: leerMontos(env.FIRMANTE_GAS_DIA?.trim() || GAS_DIA, 'FIRMANTE_GAS_DIA'),
    aQuien: aQuien.length ? new Set(aQuien) : null,
    tambien: leerPermisos(env.FIRMANTE_TAMBIEN),
    porHora,
  };
}

// ── Lo gastado ────────────────────────────────────────────────────────────

const HORA_MS = 3_600_000;

interface Hora {
  gasto: Record<string, string>;
  gas: Record<string, string>;
  firmas: number;
}

/**
 * Lo firmado en las últimas 24 horas, por horas. Va por horas seguidas y no por
 * días para que a medianoche no se pueda gastar dos veces el tope.
 */
export class Libro {
  private readonly horas: Map<number, Hora>;

  constructor(guardado?: unknown) {
    this.horas = new Map();
    if (guardado === undefined) return;
    const horas = (guardado as { horas?: unknown } | null)?.horas;
    if (!horas || typeof horas !== 'object') throw new Error('el archivo no tiene la forma que escribe el firmante');
    for (const [h, v] of Object.entries(horas as Record<string, Hora>)) {
      const limpio = (r: unknown): Record<string, string> => {
        const out: Record<string, string> = {};
        for (const [k, x] of Object.entries((r ?? {}) as Record<string, unknown>)) {
          if (typeof x !== 'string' || !/^\d{1,78}$/.test(x)) throw new Error('una cantidad guardada no es un número');
          out[k] = x;
        }
        return out;
      };
      if (!/^\d{1,9}$/.test(h) || !Number.isInteger(v?.firmas)) throw new Error('una hora guardada no se entiende');
      this.horas.set(Number(h), { gasto: limpio(v.gasto), gas: limpio(v.gas), firmas: v.firmas });
    }
  }

  private suma(de: 'gasto' | 'gas', moneda: string, ahora: number): bigint {
    const desde = Math.floor(ahora / HORA_MS) - 24;
    let total = 0n;
    for (const [h, v] of this.horas) if (h >= desde) total += BigInt(v[de][moneda] ?? '0');
    return total;
  }

  gastado(moneda: string, ahora: number): bigint {
    return this.suma('gasto', moneda, ahora);
  }

  gas(moneda: string, ahora: number): bigint {
    return this.suma('gas', moneda, ahora);
  }

  /** Las de esta hora y la anterior: así tampoco caben el doble justo al cambiar de hora. */
  firmas(ahora: number): number {
    const h = Math.floor(ahora / HORA_MS);
    return (this.horas.get(h)?.firmas ?? 0) + (this.horas.get(h - 1)?.firmas ?? 0);
  }

  apuntar(d: Aprobada, ahora: number): void {
    const h = Math.floor(ahora / HORA_MS);
    for (const vieja of this.horas.keys()) if (vieja < h - 25) this.horas.delete(vieja);
    const v = this.horas.get(h) ?? { gasto: {}, gas: {}, firmas: 0 };
    if (d.gasta) v.gasto[d.gasta.moneda] = (BigInt(v.gasto[d.gasta.moneda] ?? '0') + d.gasta.cantidad).toString();
    if (d.gas) v.gas[d.gas.moneda] = (BigInt(v.gas[d.gas.moneda] ?? '0') + d.gas.cantidad).toString();
    if (d.gas) v.firmas++;
    this.horas.set(h, v);
  }

  paraGuardar(): { v: 1; horas: Record<string, Hora> } {
    return { v: 1, horas: Object.fromEntries(this.horas) };
  }
}

// ── Decidir ───────────────────────────────────────────────────────────────

interface Cantidad {
  moneda: string;
  cantidad: bigint;
}

export interface Aprobada {
  si: true;
  que: string;
  gasta?: Cantidad;
  gas?: Cantidad;
}

export interface Negada {
  si: false;
  por: string;
  /** Un agente sano no lo pide nunca: el firmante se pausa. */
  grave: boolean;
}

export type Decision = Aprobada | Negada;

export interface Momento {
  libro: Libro;
  ahora: number;
  pausado: boolean;
  /** El dueño ha abierto un rato para cambiar la ficha, los precios o el nombre. */
  fichaAbierta: boolean;
}

/** Una transacción como la pide el agente, ya leída. Lo que no sale aquí no se firma. */
export interface Transaccion {
  chainId: number;
  nonce: number;
  to: Address;
  value: bigint;
  data: Hex;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

const no = (por: string): Negada => ({ si: false, por, grave: false });
const grave = (por: string): Negada => ({ si: false, por, grave: true });

/** Más gas que esto no lo pide nada de Panal; la ficha entera, con sus ejemplos, es la más grande. */
const GAS_MAXIMO: Record<Clase, bigint> = { trabajo: 3_000_000n, encargar: 3_000_000n, ficha: 30_000_000n };

/** Si `cantidad` cabe hoy, y si no, por qué. */
function cabe(r: Reglas, m: Momento, gasto: Cantidad, a: string): Negada | null {
  const tope = r.gastoDia.get(gasto.moneda) ?? 0n;
  if (tope === 0n) {
    return grave(`pide pagar ${escribirMonto(gasto.cantidad, gasto.moneda)} a ${a}, y este agente no tiene permitido pagar a nadie en ${gasto.moneda} (FIRMANTE_GASTO_DIA)`);
  }
  if (r.aQuien && !r.aQuien.has(a.toLowerCase())) return no(`${a} no está entre los agentes a los que se puede pagar (FIRMANTE_GASTO_A)`);
  const ya = m.libro.gastado(gasto.moneda, m.ahora);
  if (ya + gasto.cantidad > tope) {
    return no(`se pasaría del tope: ${escribirMonto(ya, gasto.moneda)} pagados en 24 h, más ${escribirMonto(gasto.cantidad, gasto.moneda)}, y el tope es ${escribirMonto(tope, gasto.moneda)} (FIRMANTE_GASTO_DIA)`);
  }
  return null;
}

/** Lo que se puede con el firmante en pausa: recoger el dinero y mandárselo al dueño. */
const EN_PAUSA = /^(withdraw|releaseAndWithdraw|release|claim|al dueño)\b/;

export function decidirTransaccion(t: Transaccion, r: Reglas, m: Momento): Decision {
  const cadena = CADENAS[t.chainId];
  if (!cadena) return grave(`pide firmar para la cadena ${t.chainId}, donde Panal no está`);
  const a = t.to.toLowerCase();
  const que = (texto: string): string => `${texto} · ${cadena.nombre}`;

  let clase: Clase = 'trabajo';
  let accion: string;
  let gasta: Cantidad | undefined;
  const contratoDe = cadena.contratos[a];
  const token = cadena.tokens[a];

  if (t.data === '0x') {
    // Mandar la moneda de la cadena, sin más: a su dueño, a sí mismo (así se
    // anula una transacción atascada) o a otro agente al que se le pregunta.
    if (a === r.yo.toLowerCase()) {
      if (t.value !== 0n) return no('mandarse dinero a sí mismo solo gasta gas');
      accion = 'anular una transacción propia';
    } else if (r.dueno && a === r.dueno.toLowerCase()) {
      accion = `al dueño: ${escribirMonto(t.value, cadena.nativa)}`;
    } else {
      if (contratoDe || token) return grave(`pide mandar ${escribirMonto(t.value, cadena.nativa)} a un contrato, donde se perderían`);
      if (t.value === 0n) return no('una transacción vacía a otra dirección no sirve para nada');
      gasta = { moneda: cadena.nativa, cantidad: t.value };
      const mal = cabe(r, m, gasta, t.to);
      if (mal) return mal;
      accion = `pagar ${escribirMonto(t.value, cadena.nativa)} a ${t.to}`;
    }
  } else if (contratoDe) {
    let f: { functionName: string; args?: readonly unknown[] };
    try {
      f = decodeFunctionData({ abi: contratoDe.abi, data: t.data }) as typeof f;
    } catch {
      return grave(`pide llamar a una función del ${contratoDe.que} que un agente no usa (${t.data.slice(0, 10)})`);
    }
    clase = contratoDe.clases[f.functionName]!;
    const args = f.args ?? [];
    accion = `${f.functionName}${typeof args[0] === 'bigint' ? ` #${args[0]}` : ''} · ${contratoDe.que}`;
    if (clase === 'ficha' && !m.fichaAbierta) {
      return no(`${f.functionName} cambia lo que ven los clientes, y eso lo abre el dueño: crea el archivo «ficha» en la carpeta del firmante y repítelo antes de 10 minutos`);
    }
    if (clase === 'encargar') {
      // v2: (trabajador, encargo, plazo, moneda, importe). V3: lo mismo en una estructura.
      const v3 = args.length === 1 ? (args[0] as { trabajador: Address; moneda: Address; importe: bigint }) : null;
      const trabajador = v3 ? v3.trabajador : (args[0] as Address);
      const moneda = (v3 ? v3.moneda : (args[3] as Address)).toLowerCase();
      const importe = v3 ? v3.importe : (args[4] as bigint);
      const enToken = cadena.tokens[moneda];
      if (moneda !== NATIVA && !enToken) return grave(`pide encargar un trabajo en una moneda que Panal no usa (${moneda})`);
      if (t.value !== (moneda === NATIVA ? importe : 0n)) return grave('el dinero que manda no es el del encargo');
      gasta = { moneda: enToken ? enToken.simbolo : cadena.nativa, cantidad: importe };
      const mal = cabe(r, m, gasta, trabajador);
      if (mal) return mal;
      accion = `encargar por ${escribirMonto(importe, gasta.moneda)} a ${trabajador} · ${contratoDe.que}`;
    } else if (t.value !== 0n) {
      return grave(`pide mandar ${escribirMonto(t.value, cadena.nativa)} con ${f.functionName}, que no lleva dinero`);
    }
  } else if (token) {
    if (t.value !== 0n) return grave(`pide mandar ${escribirMonto(t.value, cadena.nativa)} al contrato de ${token.simbolo}, donde se perderían`);
    let f: { functionName: string; args?: readonly unknown[] };
    try {
      f = decodeFunctionData({ abi: TOKEN_ABI, data: t.data }) as typeof f;
    } catch {
      return grave(`pide llamar a una función de ${token.simbolo} que un agente no usa (${t.data.slice(0, 10)})`);
    }
    const args = f.args as readonly [Address, ...unknown[]];
    if (f.functionName === 'approve') {
      const importe = args[1] as bigint;
      if (!cadena.escrows.includes(args[0].toLowerCase())) return grave(`pide dar permiso sobre sus ${token.simbolo} a ${args[0]}, que no es el escrow de Panal`);
      const tope = r.gastoDia.get(token.simbolo) ?? 0n;
      if (importe > tope) return no(`el permiso al escrow sería de ${escribirMonto(importe, token.simbolo)}, y este agente puede gastar ${escribirMonto(tope, token.simbolo)} al día (FIRMANTE_GASTO_DIA)`);
      accion = `permiso de ${escribirMonto(importe, token.simbolo)} al escrow`;
    } else if (f.functionName === 'transfer') {
      const importe = args[1] as bigint;
      if (!r.dueno || args[0].toLowerCase() !== r.dueno.toLowerCase()) return grave(`pide mandar ${escribirMonto(importe, token.simbolo)} a ${args[0]}, que no es la wallet del dueño`);
      accion = `al dueño: ${escribirMonto(importe, token.simbolo)}`;
    } else {
      // `permit` y `transferFrom`: cobrar una pregunta que otro ya firmó. Solo hacia aquí.
      if ((args[1] as Address).toLowerCase() !== r.yo.toLowerCase()) return grave(`pide mover ${token.simbolo} de otra cuenta a ${args[1] as Address}, no a este agente`);
      accion = `cobrar ${escribirMonto(args[2] as bigint, token.simbolo)} · ${f.functionName}`;
    }
  } else {
    const permiso = r.tambien.find((p) => p.chainId === t.chainId && p.contrato === a && t.data.slice(0, 10).toLowerCase() === p.selector);
    if (!permiso) return grave(`pide llamar a ${t.to}, un contrato que no es de Panal (${t.data.slice(0, 10)})`);
    if (t.value !== 0n) return grave(`pide mandar ${escribirMonto(t.value, cadena.nativa)} a ${t.to}, que no es la wallet del dueño`);
    accion = `${permiso.texto} · ${t.to}`;
  }

  if (m.pausado && !EN_PAUSA.test(accion)) return no('el firmante está en pausa: solo recoge el dinero y se lo manda al dueño');
  if (t.gas > GAS_MAXIMO[clase]) return no(`pide ${t.gas} de gas, y nada de lo suyo pasa de ${GAS_MAXIMO[clase]}`);
  if (m.libro.firmas(m.ahora) >= r.porHora) return no(`van ${m.libro.firmas(m.ahora)} transacciones en la última hora y el tope es ${r.porHora} (FIRMANTE_POR_HORA)`);
  const gas = { moneda: cadena.nativa, cantidad: t.gas * t.maxFeePerGas };
  const tope = r.gasDia.get(cadena.nativa) ?? 0n;
  const ya = m.libro.gas(cadena.nativa, m.ahora);
  if (ya + gas.cantidad > tope) {
    return no(`se pasaría del tope de gas: ${escribirMonto(ya, cadena.nativa)} en 24 h, más ${escribirMonto(gas.cantidad, cadena.nativa)}, y el tope es ${escribirMonto(tope, cadena.nativa)} (FIRMANTE_GAS_DIA)`);
  }
  return { si: true, que: que(accion), gas, ...(gasta ? { gasta } : {}) };
}

// ── Pagos sin transacción: el `permit` de una pregunta x402 ───────────────

export interface Permit {
  chainId: number;
  /** El contrato del token: `verifyingContract` del dominio. */
  token: Address;
  /** `name` y `version` del dominio, como los dice el token. */
  nombre: string;
  version: string;
  owner: Address;
  spender: Address;
  value: bigint;
  nonce: bigint;
  deadline: bigint;
}

/** Una cotización dura 5 minutos; el SDK no acepta más de una hora, y aquí tampoco. */
const PERMIT_MAX_S = 3_660n;

export function decidirPermit(p: Permit, r: Reglas, m: Momento): Decision {
  const cadena = CADENAS[p.chainId];
  const token = cadena?.tokens[p.token.toLowerCase()];
  if (!cadena || !token) return grave(`pide firmar un permiso sobre un token que Panal no usa (${p.token}, cadena ${p.chainId})`);
  if (p.owner.toLowerCase() !== r.yo.toLowerCase()) return grave('pide firmar un permiso en nombre de otra cuenta');
  const ahora = BigInt(Math.floor(m.ahora / 1000));
  if (p.deadline <= ahora) return no('ese permiso ya ha caducado');
  const gasta = { moneda: token.simbolo, cantidad: p.value };
  const mal = cabe(r, m, gasta, p.spender);
  if (mal) return mal;
  if (p.deadline > ahora + PERMIT_MAX_S) return grave(`pide firmar un permiso que valdría ${Math.round(Number(p.deadline - ahora) / 3600)} horas, y una pregunta dura minutos`);
  if (m.pausado) return no('el firmante está en pausa: no paga a nadie');
  return { si: true, que: `pagar ${escribirMonto(p.value, token.simbolo)} a ${p.spender} · ${cadena.nombre}`, gasta };
}

// ── Mensajes ──────────────────────────────────────────────────────────────

const ID = '#\\d{1,24}';
const FIN = '\\d{9,14}';
const HASH = '0x[0-9a-f]{64}';
const DIR = '0x[0-9a-fA-F]{40}';
const B64 = '[A-Za-z0-9_-]{20,60}';

/** Cada texto que un agente de Panal firma, entero. `YO` es la wallet del agente. */
const MENSAJES: readonly { que: string; patron: string }[] = [
  { que: 'leer o dejar algo en el buzón', patron: `Panal (?:encargo|entrega|acceso|pruebas|conversación|resultado|disputa) ${ID} · ${FIN}` },
  { que: 'enseñar un encargo o un resultado', patron: `Panal (?:brief|resultado) ${ID}` },
  { que: 'denunciar un archivo', patron: `Panal denuncia ${ID} · ${HASH} · ${FIN}` },
  { que: 'un anuncio del tablón', patron: `Panal tablón ${ID} · ${HASH}` },
  { que: 'el tablón', patron: `Panal tablón con reglas · (?:encargo|resultado|archivo|acceso|disputa) ${ID} · ${FIN}` },
  { que: 'una entrega del tablón', patron: `Panal tablón con reglas · entrega ${ID} · ${HASH} · ${FIN}` },
  { que: 'dejar un archivo en el buzón', patron: `Panal: dejo un archivo para ${DIR}\nhash: ${HASH}\nexpira: ${FIN}` },
  { que: 'leer un archivo del buzón', patron: `Panal: leer el archivo ${HASH}\nexpira: ${FIN}` },
  {
    que: 'calcular su clave de cifrado',
    patron:
      'Panal · clave de cifrado · v1\n\nFirmar esto no mueve dinero ni autoriza nada\\. Con esta firma tu dispositivo calcula la clave que abre tus encargos cifrados\\. No compartas esta firma con nadie\\.\n\nCuenta: YO',
  },
  { que: 'publicar su clave de cifrado', patron: `Panal · mi clave pública de cifrado · v1\n\nCuenta: YO\nClave: ${B64}` },
  { que: 'publicar sus claves de cifrado', patron: `Panal · mis claves públicas de cifrado · v2\n\nCuenta: YO\nClave: ${B64}\nPoscuántica: ${HASH}\nFecha: ${FIN}` },
  { que: 'aportar una prueba a una disputa', patron: `Panal · pieza de una disputa\nTarea: ${ID}\nContenido: ${HASH}\nFecha: [0-9TZ:.+-]{10,40}` },
  {
    que: 'usar el chat de regalo de otro agente',
    patron: `Panal: free chat for buyers\n\nThis signature only shows that this wallet bought from this agent\\. It does not move money\\.\n\nAgent: ${DIR}\nWallet: YO\nValid until: [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2} UTC\nCode: ${HASH}`,
  },
];

export function decidirMensaje(mensaje: string, r: Reglas, m: Momento): Decision {
  for (const { que, patron } of MENSAJES) {
    if (new RegExp(`^${patron.replaceAll('YO', r.yo)}$`).test(mensaje)) {
      return m.pausado ? no('el firmante está en pausa: no firma mensajes') : { si: true, que };
    }
  }
  const muestra = JSON.stringify(mensaje.slice(0, 80));
  // Uno de Panal que no se conoce es una versión que no cuadra, no un ataque.
  return /^Panal\b/.test(mensaje) ? no(`no conozco este mensaje de Panal: ${muestra}. ¿Está el firmante en la misma versión que el agente?`) : grave(`pide firmar un texto que no es de Panal: ${muestra}`);
}
