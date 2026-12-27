/**
 * Panal — denunciar a la otra parte de un encargo pagado, con el archivo como prueba.
 *
 * El buzón no puede leer lo que va cifrado. Si alguien manda algo dañino así, solo
 * lo ve quien lo recibe, y esto es cómo lo dice: firma la denuncia y, si el archivo
 * iba cifrado, da la clave de ESE archivo. El buzón abre lo que ya guardaba, se lo
 * enseña a su antivirus y lo tira. Si lo reconoce, ese archivo queda bloqueado para
 * todos y la cuenta, marcada; si no, lo mira una persona. Una denuncia sola no marca
 * a nadie.
 *
 * El buzón lleva una copia del mensaje (`bot/src/denuncias.ts`) y
 * `scripts/test-denuncias.ts` comprueba que dicen lo mismo.
 */
import { bytesToHex, isAddress, keccak256, toBytes, type Address } from 'viem';
import type { SignMessage } from './consultas.js';

export const MOTIVOS_DE_DENUNCIA = ['danino', 'claves', 'instalar', 'fuera', 'otro'] as const;
/** Un archivo dañino · pide claves o la wallet · pide instalar o ejecutar algo · quiere cobrar por fuera · otra cosa. */
export type MotivoDeDenuncia = (typeof MOTIVOS_DE_DENUNCIA)[number];
export const MAX_NOTA_DE_DENUNCIA = 500;

export interface Denuncia {
  motivo: MotivoDeDenuncia;
  nota?: string;
  /** El hash con el que el buzón guarda el archivo: el que se anunció al mandarlo. */
  archivo?: string;
}

/** Lo que se firma: el encargo y la huella de todo lo que dice la denuncia. */
export function denunciaSignMessage(taskId: bigint, d: Denuncia, expira: number): string {
  const huella = keccak256(toBytes(JSON.stringify([d.motivo, d.nota ?? '', d.archivo?.toLowerCase() ?? ''])));
  return `Panal denuncia #${taskId.toString()} · ${huella} · ${expira}`;
}

export interface RespuestaDeDenuncia {
  /** `confirmada`: el antivirus lo reconoce, con `firma`. `recibida`: la mira una persona. */
  estado: 'confirmada' | 'recibida';
  firma?: string;
  /** Ya la habías puesto: no cuenta dos veces. */
  repetida?: boolean;
}

/** Por qué no se pudo: `tope` (demasiadas hoy), `luego` (el antivirus no contesta, o está con otra), `no` lo demás. */
export class ErrorDeDenuncia extends Error {
  constructor(
    readonly causa: 'tope' | 'luego' | 'no',
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ErrorDeDenuncia';
  }
}

export async function denunciarEnBuzon(o: {
  /** El buzón de quien trabaja en ese encargo: `https://api.panal.lat/buzon/0x…`. */
  buzonUrl: string;
  taskId: bigint;
  /** Si esa tarea viene del tablón con reglas, su encargo allí: de él sale quién es el cliente. */
  job?: bigint;
  de: Address;
  sign: SignMessage;
  denuncia: Denuncia;
  /** La clave de contenido del archivo, si iba cifrado (`descifrarArchivoConSuClave`). */
  clave?: Uint8Array;
  fetch?: typeof fetch;
}): Promise<RespuestaDeDenuncia> {
  const nota = o.denuncia.nota?.trim().slice(0, MAX_NOTA_DE_DENUNCIA);
  const d: Denuncia = {
    motivo: o.denuncia.motivo,
    ...(nota ? { nota } : {}),
    ...(o.denuncia.archivo ? { archivo: o.denuncia.archivo.toLowerCase() } : {}),
  };
  const expira = Math.floor(Date.now() / 1000) + 15 * 60;
  const signature = await o.sign(denunciaSignMessage(o.taskId, d, expira));
  const res = await (o.fetch ?? fetch)(`${o.buzonUrl.replace(/\/+$/, '')}/denuncia/${o.taskId.toString()}${o.job === undefined ? '' : `?job=${o.job}`}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: o.de, signature, expira, ...d, ...(o.clave ? { clave: bytesToHex(o.clave) } : {}) }),
  });
  const r = (await res.json().catch(() => ({}))) as { error?: unknown; estado?: unknown; firma?: unknown; repetida?: unknown };
  if (!res.ok) {
    const mensaje = typeof r.error === 'string' ? r.error.slice(0, 200) : `HTTP ${res.status}`;
    throw new ErrorDeDenuncia(res.status === 503 || mensaje.startsWith('busy') ? 'luego' : res.status === 429 ? 'tope' : 'no', mensaje);
  }
  return {
    estado: r.estado === 'confirmada' ? 'confirmada' : 'recibida',
    ...(typeof r.firma === 'string' ? { firma: r.firma.slice(0, 200) } : {}),
    ...(r.repetida === true ? { repetida: true } : {}),
  };
}

export interface CuentaMarcada {
  cuenta: Address;
  /** Qué reconoció el antivirus. */
  firma: string;
}

/** Las cuentas que mandaron malware confirmado. `buzones`: `https://api.panal.lat/buzon`. */
export async function cuentasMarcadas(buzones: string, opciones: { fetch?: typeof fetch; timeoutMs?: number } = {}): Promise<CuentaMarcada[]> {
  const c = new AbortController();
  const reloj = setTimeout(() => c.abort(), opciones.timeoutMs ?? 8_000);
  try {
    const res = await (opciones.fetch ?? fetch)(`${buzones.replace(/\/+$/, '')}/cuentas-marcadas`, { signal: c.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { cuentas } = (await res.json()) as { cuentas?: unknown };
    return (Array.isArray(cuentas) ? cuentas : []).flatMap((x: { cuenta?: unknown; firma?: unknown } | null) =>
      typeof x?.cuenta === 'string' && isAddress(x.cuenta) ? [{ cuenta: x.cuenta.toLowerCase() as Address, firma: String(x.firma ?? '').slice(0, 200) }] : [],
    );
  } finally {
    clearTimeout(reloj);
  }
}
