/**
 * Panal — denuncias de un encargo pagado, y las cuentas que mandaron malware.
 *
 * El buzón no ve lo que va cifrado, y es a propósito. Lo malo de eso es que un
 * archivo dañino mandado cifrado solo lo ve quien lo recibe. Con esto puede
 * decirlo, y con la prueba por delante:
 *
 *   POST /buzon/<agente>/denuncia/<tarea>
 *     { address, signature, expira, motivo, nota?, archivo?, clave? }
 *
 * QUIÉN. Solo las dos partes de un encargo que existe en la cadena —y existir
 * ahí cuesta dinero—, cada una a la otra, con su firma sobre TODO lo que dice
 * (`denunciaSignMessage`). Nadie puede denunciar a una cuenta con la que no
 * trabaja, ni llenar esto de denuncias gratis.
 *
 * LA PRUEBA. `archivo` es el hash con el que el buzón ya guarda ese archivo, y
 * de quién es lo dice el índice del encargo: lo subió la otra parte con su
 * firma. Si iba cifrado, `clave` es la clave de contenido de ESE archivo y de
 * ninguno más: abre lo que el buzón ya tenía, así que no se puede colar otro en
 * su lugar. Se abre en memoria, se le enseña a ClamAV y se tira; ni el archivo
 * abierto ni su clave se guardan.
 *
 * QUÉ PASA. Si ClamAV lo reconoce por su nombre: el archivo queda apuntado
 * (`malware-conocido.ts`) y la web, la app y el MCP ya no dejan guardarlo a
 * nadie; y la cuenta que lo mandó, marcada: sale en `/buzon/cuentas-marcadas`,
 * con lo que el mercado no la ofrece y a quien trate con ella se le avisa. No
 * se toca su dinero ni sus encargos: suspender a alguien lo deciden dos de las
 * tres firmas de la multisig, en la cadena.
 *
 * Una denuncia sola NO marca a nadie. Sin una firma de antivirus —o con una de
 * las que se equivocan— la mira una persona (`scripts/denuncias.ts`), que es
 * también quien quita una marca si fue un error.
 */

import { createDecipheriv, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { keccak256, toBytes } from 'viem';

/* ── lo que se firma ──────────────────────────────────────────────────── */

/** Los motivos. En el SDK (`sdk/src/denuncias.ts`) están los mismos. */
export const MOTIVOS_DE_DENUNCIA = ['danino', 'claves', 'instalar', 'fuera', 'otro'] as const;
export type MotivoDeDenuncia = (typeof MOTIVOS_DE_DENUNCIA)[number];
export const MAX_NOTA_DE_DENUNCIA = 500;

export interface LoDenunciado {
  motivo: MotivoDeDenuncia;
  nota?: string;
  /** El hash con el que el buzón guarda el archivo, en minúsculas. */
  archivo?: string;
}

/** Copia de `denunciaSignMessage` del SDK: `scripts/test-denuncias.ts` comprueba que dicen lo mismo. */
export function denunciaSignMessage(taskId: bigint, d: LoDenunciado, expira: number): string {
  const huella = keccak256(toBytes(JSON.stringify([d.motivo, d.nota ?? '', d.archivo?.toLowerCase() ?? ''])));
  return `Panal denuncia #${taskId.toString()} · ${huella} · ${expira}`;
}

/** Lo que llega, comprobado campo a campo, o null. `clave`: 32 bytes en hex, solo si el archivo iba cifrado. */
export function leerDenuncia(cuerpo: Record<string, unknown>): (LoDenunciado & { clave?: Buffer }) | null {
  const motivo = MOTIVOS_DE_DENUNCIA.find((m) => m === cuerpo.motivo);
  const { nota, archivo, clave } = cuerpo;
  if (!motivo) return null;
  if (nota !== undefined && (typeof nota !== 'string' || nota.length > MAX_NOTA_DE_DENUNCIA)) return null;
  if (archivo !== undefined && (typeof archivo !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(archivo))) return null;
  if (clave !== undefined && (typeof clave !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(clave) || archivo === undefined)) return null;
  return {
    motivo,
    ...(nota ? { nota } : {}),
    ...(archivo ? { archivo: (archivo as string).toLowerCase() } : {}),
    ...(clave ? { clave: Buffer.from((clave as string).slice(2), 'hex') } : {}),
  };
}

/* ── abrir un archivo cifrado con su clave de contenido ───────────────── */

const V1 = 'panal-cifrado-1';
const MARCA = Buffer.from(`${V1}\n`);
/** El mismo tope que el SDK para la cabecera. */
const MAX_CABECERA = 256 * 1024;

const gira = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0;

/**
 * HChaCha20 (draft-irtf-cfrg-xchacha): de la clave y los 16 primeros bytes del
 * nonce de 24 sale la clave que usa el ChaCha20-Poly1305 de siempre, que ese sí
 * lo trae Node. Comprobado con el vector del borrador y contra el SDK.
 */
export function hchacha20(clave: Uint8Array, nonce16: Uint8Array): Buffer {
  const k = Buffer.from(clave);
  const n = Buffer.from(nonce16);
  const s = new Uint32Array(16);
  s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
  for (let i = 0; i < 8; i++) s[4 + i] = k.readUInt32LE(i * 4);
  for (let i = 0; i < 4; i++) s[12 + i] = n.readUInt32LE(i * 4);
  const cuarto = (a: number, b: number, c: number, d: number): void => {
    s[a] = s[a]! + s[b]!;
    s[d] = gira(s[d]! ^ s[a]!, 16);
    s[c] = s[c]! + s[d]!;
    s[b] = gira(s[b]! ^ s[c]!, 12);
    s[a] = s[a]! + s[b]!;
    s[d] = gira(s[d]! ^ s[a]!, 8);
    s[c] = s[c]! + s[d]!;
    s[b] = gira(s[b]! ^ s[c]!, 7);
  };
  for (let i = 0; i < 10; i++) {
    cuarto(0, 4, 8, 12);
    cuarto(1, 5, 9, 13);
    cuarto(2, 6, 10, 14);
    cuarto(3, 7, 11, 15);
    cuarto(0, 5, 10, 15);
    cuarto(1, 6, 11, 12);
    cuarto(2, 7, 8, 13);
    cuarto(3, 4, 9, 14);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) {
    out.writeUInt32LE(s[i]!, i * 4);
    out.writeUInt32LE(s[12 + i]!, 16 + i * 4);
  }
  return out;
}

/**
 * Lo que hay dentro de un archivo cifrado por el SDK (`panal-cifrado-1`), con la
 * clave de contenido que da quien denuncia. Null si no es de ese archivo: la
 * etiqueta de Poly1305 no cuadra.
 */
export function abrirArchivoCifrado(bytes: Buffer, clave: Uint8Array): Buffer | null {
  try {
    if (clave.length !== 32 || !bytes.subarray(0, MARCA.length).equals(MARCA)) return null;
    const largo = bytes.readUInt32BE(MARCA.length);
    const inicio = MARCA.length + 4 + largo;
    if (largo > MAX_CABECERA || inicio + 16 > bytes.length) return null;
    const cabecera = JSON.parse(bytes.toString('utf8', MARCA.length + 4, inicio)) as { v?: unknown; n?: unknown };
    if (cabecera.v !== V1 || typeof cabecera.n !== 'string') return null;
    const nonce = Buffer.from(cabecera.n, 'base64url');
    if (nonce.length !== 24) return null;
    const d = createDecipheriv(
      'chacha20-poly1305',
      hchacha20(clave, nonce.subarray(0, 16)),
      Buffer.concat([Buffer.alloc(4), nonce.subarray(16)]),
      { authTagLength: 16 },
    );
    const cuerpo = bytes.subarray(inicio, bytes.length - 16);
    d.setAAD(Buffer.from(V1), { plaintextLength: cuerpo.length });
    d.setAuthTag(bytes.subarray(bytes.length - 16));
    return Buffer.concat([d.update(cuerpo), d.final()]);
  } catch {
    return null;
  }
}

/* ── qué cuenta como confirmado ───────────────────────────────────────── */

/**
 * Las firmas de ClamAV que no bastan para marcar a nadie: el archivo de prueba
 * de los antivirus (EICAR), los programas «no deseados» (PUA), las reglas que
 * adivinan (Heuristics) y las listas de terceros (UNOFFICIAL). El archivo se
 * bloquea igual; la cuenta la mira una persona.
 */
const NO_BASTA = /^(?:PUA\.|Heuristics\.)|EICAR|\.Test\.|\.UNOFFICIAL$/i;

export const marcaLaCuenta = (firma: string): boolean => !NO_BASTA.test(firma);

/* ── lo guardado ──────────────────────────────────────────────────────── */

export interface Denuncia {
  id: string;
  ts: number;
  agente: string;
  tarea: string;
  /** Quién denuncia y a quién: siempre las dos partes del mismo encargo. */
  de: string;
  contra: string;
  motivo: MotivoDeDenuncia;
  nota?: string;
  archivo?: { hash: string; nombre?: string; sha256?: string; firma?: string };
  /** `confirmada`: lo reconoció el antivirus. `pendiente`: la mira una persona. */
  estado: 'confirmada' | 'pendiente' | 'cerrada';
}

export interface CuentaMarcada {
  cuenta: string;
  /** La firma del antivirus, o lo que escribió quien la marcó a mano. */
  firma: string;
  desde: number;
}

/** Cuánto se guarda una denuncia. La marca de una cuenta se queda hasta que se quita. */
export const DIAS_DE_DENUNCIA = 90;
const TOPE_DENUNCIAS = 5_000;
const TOPE_MARCADAS = 5_000;
/** Lo que puede denunciar una cuenta en un día. */
export const DENUNCIAS_POR_DIA = 10;

/** Una lista en un JSON, que también puede cambiar `scripts/denuncias.ts` con el buzón en marcha. */
class EnDisco<T> {
  private lista: T[] = [];
  private leidoMs = -1;
  private miradoMs = 0;

  constructor(private readonly archivo: string | null, private readonly vale: (x: Partial<T>) => boolean) {}

  leer(): T[] {
    if (!this.archivo || Date.now() - this.miradoMs < 2_000) return this.lista;
    this.miradoMs = Date.now();
    try {
      const { mtimeMs } = statSync(this.archivo);
      if (mtimeMs === this.leidoMs) return this.lista;
      const crudo = JSON.parse(readFileSync(this.archivo, 'utf8')) as unknown;
      if (Array.isArray(crudo)) this.lista = (crudo as Partial<T>[]).filter((x) => x && typeof x === 'object' && this.vale(x)) as T[];
      this.leidoMs = mtimeMs;
    } catch {
      // Todavía no hay archivo, o está a medio escribir: lo que hubiera en memoria.
    }
    return this.lista;
  }

  escribir(lista: T[]): void {
    this.lista = lista;
    if (!this.archivo) return;
    mkdirSync(dirname(this.archivo), { recursive: true });
    const tmp = `${this.archivo}.tmp`;
    // Solo para el usuario del buzón: dice quién denunció a quién.
    writeFileSync(tmp, JSON.stringify(lista, null, 1), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.archivo);
    this.leidoMs = statSync(this.archivo).mtimeMs;
  }
}

const CUENTA = /^0x[0-9a-f]{40}$/;

export class Denuncias {
  private readonly todas: EnDisco<Denuncia>;
  private readonly marcadas: EnDisco<CuentaMarcada>;
  private readonly hoy = new Map<string, number>();
  private dia = 0;

  /** `dir`: la carpeta del buzón; sin ella, solo en memoria (las pruebas). */
  constructor(dir: string | null) {
    this.todas = new EnDisco<Denuncia>(dir && join(dir, 'denuncias.json'), (d) => typeof d.id === 'string' && typeof d.contra === 'string' && typeof d.ts === 'number');
    this.marcadas = new EnDisco<CuentaMarcada>(dir && join(dir, 'cuentas-marcadas.json'), (c) => typeof c.cuenta === 'string' && CUENTA.test(c.cuenta) && typeof c.firma === 'string');
  }

  /** La que esta cuenta ya puso por lo mismo: el mismo encargo y el mismo archivo (o ninguno). */
  yaPuesta(agente: string, tarea: bigint, de: string, archivo?: string): Denuncia | undefined {
    return this.todas
      .leer()
      .find((d) => d.agente === agente.toLowerCase() && d.tarea === tarea.toString() && d.de === de.toLowerCase() && d.archivo?.hash === archivo);
  }

  /** ¿Le queda cupo hoy? Lo gasta. */
  cabeHoy(cuenta: string, ahora = Date.now()): boolean {
    const dia = Math.floor(ahora / 86_400_000);
    if (dia !== this.dia) {
      this.hoy.clear();
      this.dia = dia;
    }
    const van = this.hoy.get(cuenta.toLowerCase()) ?? 0;
    if (van >= DENUNCIAS_POR_DIA) return false;
    this.hoy.set(cuenta.toLowerCase(), van + 1);
    return true;
  }

  anotar(d: Omit<Denuncia, 'id' | 'ts'>, ahora = Date.now()): Denuncia {
    const nueva: Denuncia = {
      id: randomUUID().slice(0, 8),
      ts: ahora,
      ...d,
      agente: d.agente.toLowerCase(),
      de: d.de.toLowerCase(),
      contra: d.contra.toLowerCase(),
    };
    this.limpiar(ahora);
    this.todas.escribir([...this.todas.leer(), nueva].slice(-TOPE_DENUNCIAS));
    return nueva;
  }

  /** Borra las de hace más de 90 días. La política de privacidad lo promete, así que también corre sola. */
  limpiar(ahora = Date.now()): number {
    const lista = this.todas.leer();
    const vigentes = lista.filter((x) => ahora - x.ts < DIAS_DE_DENUNCIA * 86_400_000);
    if (vigentes.length < lista.length) this.todas.escribir(vigentes);
    return lista.length - vigentes.length;
  }

  pendientes(): Denuncia[] {
    return this.todas.leer().filter((d) => d.estado === 'pendiente');
  }

  cerrar(id: string): Denuncia | null {
    const d = this.todas.leer().find((x) => x.id === id);
    if (!d) return null;
    this.todas.escribir(this.todas.leer().map((x) => (x.id === id ? { ...x, estado: 'cerrada' } : x)));
    return d;
  }

  marcar(cuenta: string, firma: string, ahora = Date.now()): boolean {
    const c = cuenta.toLowerCase();
    if (!CUENTA.test(c)) return false;
    const lista = this.marcadas.leer();
    if (lista.some((x) => x.cuenta === c)) return false;
    this.marcadas.escribir([...lista, { cuenta: c, firma: firma.slice(0, 200), desde: ahora }].slice(-TOPE_MARCADAS));
    return true;
  }

  desmarcar(cuenta: string): boolean {
    const lista = this.marcadas.leer();
    const queda = lista.filter((x) => x.cuenta !== cuenta.toLowerCase());
    if (queda.length === lista.length) return false;
    this.marcadas.escribir(queda);
    return true;
  }

  cuentasMarcadas(): CuentaMarcada[] {
    return this.marcadas.leer();
  }
}

const POR_QUE: Record<MotivoDeDenuncia, string> = {
  danino: 'archivo dañino',
  claves: 'pide claves o la wallet',
  instalar: 'pide instalar o ejecutar algo',
  fuera: 'quiere cobrar por fuera',
  otro: 'otra cosa',
};

/** El aviso, que sale por Telegram: ni direcciones ni la nota, que son de quien denuncia. Se leen aquí. */
export function aviso(d: Denuncia): string {
  const que = d.estado === 'confirmada' ? `confirmada (${d.archivo?.firma}), la cuenta queda marcada` : 'la tiene que mirar una persona';
  return `Denuncia ${d.id} en el encargo #${d.tarea} (${POR_QUE[d.motivo]}): ${que}.\nnpx tsx scripts/denuncias.ts`;
}

/**
 * La nota y el nombre los escribe un desconocido y se leen en una terminal, que
 * obedece a ciertos caracteres: los hay que borran lo escrito o cambian lo que
 * hay en el portapapeles.
 */
const legible = (s: string): string => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ');

/** Una denuncia entera, para la lista de `scripts/denuncias.ts`. */
export function resumen(d: Denuncia): string {
  return [
    `Denuncia ${d.id} · encargo #${d.tarea} · ${POR_QUE[d.motivo]}`,
    `contra ${d.contra}, de ${d.de}`,
    d.archivo && `archivo «${legible(d.archivo.nombre ?? '?')}»: ${d.archivo.firma ? `ClamAV dice ${d.archivo.firma}` : d.archivo.sha256 ? `ClamAV no lo reconoce (SHA-256 ${d.archivo.sha256})` : 'no está en el buzón'}`,
    d.nota && `«${legible(d.nota)}»`,
    d.estado === 'confirmada' ? 'La cuenta queda marcada.' : 'La tiene que mirar una persona.',
  ]
    .filter(Boolean)
    .join('\n');
}
