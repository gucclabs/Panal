/**
 * Con qué cuenta firma este agente.
 *
 * Sin configurar nada, con la clave del `.env` (`AGENT_PRIVATE_KEY`), como
 * siempre. Con `FIRMANTE=<socket>` la clave no está en este proceso: cada firma
 * se le pide al firmante (`firmante.ts`), que decide si la da. Para el resto
 * del agente y para el SDK es una cuenta de viem normal.
 *
 * Y entonces la `AGENT_PRIVATE_KEY` del `.env` es otra cosa: la clave de una
 * wallet que no es de nadie, un cebo (`guardia.ts`).
 */

import { request } from 'node:http';
import { BaseError } from 'viem';
import type { Address, Hex, LocalAccount, SignableMessage } from 'viem';
import { privateKeyToAccount, toAccount } from 'viem/accounts';
import type { EstadoDelFirmante } from './firmante.js';

const ES_CLAVE = /^0x[0-9a-fA-F]{64}$/;

/** El firmante ha dicho que no, y por qué. De viem, para que se lea también dentro de sus errores. */
export class FirmaNegada extends BaseError {
  override name = 'FirmaNegada';
  readonly grave: boolean;
  constructor(por: string, grave: boolean) {
    super(`el firmante no lo firma: ${por}`);
    this.grave = grave;
  }
}

/** La puerta al firmante desde el agente. */
export class Firmante {
  readonly socket: string;
  private readonly plazoMs: number;

  constructor(socket: string, plazoMs = 10_000) {
    this.socket = socket;
    this.plazoMs = plazoMs;
  }

  private pedir(method: 'GET' | 'POST', path: string, cuerpo?: unknown): Promise<Record<string, unknown>> {
    return new Promise((bien, mal) => {
      const p = request({ socketPath: this.socket, method, path, timeout: this.plazoMs, headers: { 'content-type': 'application/json' } }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (d: string) => (texto += d));
        res.on('error', mal);
        res.on('end', () => {
          let r: Record<string, unknown>;
          try {
            r = JSON.parse(texto) as Record<string, unknown>;
          } catch {
            return mal(new Error(`el firmante contestó algo que no se entiende (${res.statusCode})`));
          }
          if (res.statusCode === 200) return bien(r);
          const por = typeof r.error === 'string' ? r.error : `respondió ${res.statusCode}`;
          mal(res.statusCode === 403 ? new FirmaNegada(por, r.grave === true) : new Error(`el firmante no pudo: ${por}`));
        });
      });
      p.on('timeout', () => p.destroy(new Error('el firmante no contesta')));
      p.on('error', (err: NodeJS.ErrnoException) =>
        mal(err.code === 'ENOENT' || err.code === 'ECONNREFUSED' ? new Error(`el firmante no está en marcha (${this.socket})`) : err),
      );
      p.end(cuerpo === undefined ? undefined : JSON.stringify(cuerpo));
    });
  }

  async estado(): Promise<EstadoDelFirmante> {
    return (await this.pedir('GET', '/estado')) as unknown as EstadoDelFirmante;
  }

  /** Lo para hasta que lo reanude el dueño. Reanudarlo desde aquí no se puede. */
  async pausar(por: string): Promise<void> {
    await this.pedir('POST', '/pausa', { por: por.slice(0, 500) });
  }

  private async firma(path: string, cuerpo: unknown): Promise<Hex> {
    const { firma } = await this.pedir('POST', path, cuerpo);
    if (typeof firma !== 'string' || !firma.startsWith('0x')) throw new Error('el firmante no devolvió una firma');
    return firma as Hex;
  }

  /** Lo que no se puede ni pedir, se dice igual: si un agente lo intenta, el dueño tiene que saberlo. */
  private otra(que: string): Promise<never> {
    return this.firma('/otra', { que }) as Promise<never>;
  }

  /** La cuenta del agente, con la firma en el otro lado. */
  cuenta(yo: Address): LocalAccount {
    return toAccount({
      address: yo,
      signMessage: ({ message }: { message: SignableMessage }) =>
        typeof message === 'string' ? this.firma('/mensaje', { mensaje: message }) : this.otra('un mensaje en bytes'),
      signTransaction: (async (tx: Record<string, unknown>) => {
        const raro = ['authorizationList', 'blobs', 'blobVersionedHashes'].find((c) => tx[c] !== undefined);
        if (raro) return this.otra(`una transacción con ${raro}`);
        const tipo = tx.type ?? 'eip1559';
        if (tipo !== 'eip1559' || !tx.to) return this.otra(tx.to ? `una transacción de tipo ${String(tipo)}` : 'crear un contrato');
        const n = (v: unknown): string => BigInt((v as bigint | undefined) ?? 0n).toString();
        return this.firma('/transaccion', {
          chainId: Number(tx.chainId),
          nonce: Number(tx.nonce ?? 0),
          to: tx.to,
          value: n(tx.value),
          data: tx.data ?? '0x',
          gas: n(tx.gas),
          maxFeePerGas: n(tx.maxFeePerGas),
          maxPriorityFeePerGas: n(tx.maxPriorityFeePerGas),
        });
      }) as never,
      signTypedData: (async (d: {
        domain?: { name?: string; version?: string; chainId?: number | bigint; verifyingContract?: Address; salt?: unknown };
        primaryType?: string;
        message?: Record<string, unknown>;
      }) => {
        const { domain = {}, message: m = {} } = d;
        if (d.primaryType !== 'Permit' || domain.salt !== undefined || !domain.verifyingContract || m.spender === undefined || m.value === undefined) {
          return this.otra(`datos de tipo ${String(d.primaryType).slice(0, 60)} para ${String(domain.verifyingContract ?? domain.name ?? 'nadie').slice(0, 80)}`);
        }
        return this.firma('/permiso', {
          chainId: Number(domain.chainId ?? 0),
          token: domain.verifyingContract,
          nombre: domain.name ?? '',
          version: domain.version ?? '',
          owner: m.owner,
          spender: m.spender,
          value: String(m.value),
          nonce: String(m.nonce),
          deadline: String(m.deadline),
        });
      }) as never,
    });
  }
}

export interface CuentaDelAgente {
  account: LocalAccount;
  /** Si firma otro proceso; `null` si la clave está aquí. */
  firmante: Firmante | null;
  /** El estado del firmante al empezar. */
  estado: EstadoDelFirmante | null;
  /** La wallet de la clave que quedó a la vista en el `.env`, si hay firmante. */
  cebo: Address | null;
}

/**
 * La cuenta con la que firma el agente. Lanza si no se puede tener ninguna, con
 * lo que hay que hacer: quien arranca lo enseña y sale.
 */
export async function cuentaDelAgente(
  env: Record<string, string | undefined> = process.env,
  o: { esperaMs?: number; pausaMs?: number } = {},
): Promise<CuentaDelAgente> {
  const clave = env.AGENT_PRIVATE_KEY?.trim() ?? '';
  const socket = env.FIRMANTE?.trim();
  if (!socket) {
    if (!ES_CLAVE.test(clave)) throw new Error('Falta AGENT_PRIVATE_KEY (0x + 64 hex) en el .env. Copia .env.example y rellénalo.');
    return { account: privateKeyToAccount(clave as Hex), firmante: null, estado: null, cebo: null };
  }

  const firmante = new Firmante(socket);
  // Al encender la máquina arrancan los dos a la vez: se le da un rato.
  const hasta = Date.now() + (o.esperaMs ?? 30_000);
  let estado: EstadoDelFirmante;
  for (;;) {
    try {
      estado = await firmante.estado();
      break;
    } catch (err) {
      if (Date.now() >= hasta) {
        throw new Error(`No llego al firmante: ${err instanceof Error ? err.message : err}. Arráncalo (npm run firmante) o quita FIRMANTE del .env.`, { cause: err });
      }
      await new Promise((r) => setTimeout(r, o.pausaMs ?? 1_000));
    }
  }
  const cebo = ES_CLAVE.test(clave) ? privateKeyToAccount(clave as Hex).address : null;
  if (cebo && cebo.toLowerCase() === estado.yo.toLowerCase()) {
    throw new Error(
      'La clave de verdad sigue en el .env, y con ella ahí el firmante no protege nada. Quítala (o cámbiala por la de una wallet vacía, que sirve de cebo) y arranca otra vez.',
    );
  }
  return { account: firmante.cuenta(estado.yo), firmante, estado, cebo };
}

/** La cuenta, o el motivo por el que no hay ninguna y fuera: para `server.ts` y los programas que se lanzan a mano. */
export async function cuentaOSalir(esperaMs = 3_000): Promise<CuentaDelAgente> {
  try {
    return await cuentaDelAgente(process.env, { esperaMs });
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
