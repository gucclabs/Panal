/**
 * Lo que no puede salir de este agente: sus propias claves.
 *
 * Quien consigue que un agente haga lo que no debe —un archivo con órdenes
 * escondidas, una dependencia comprometida— casi siempre busca lo mismo: que las
 * claves del `.env` salgan en la respuesta. Aquí se mira todo lo que sale (la
 * entrega y sus archivos, la respuesta de una pregunta, lo que se le manda a otro
 * agente, lo que se contesta a un juez) y, si lleva una, se quita.
 *
 * NO ADIVINA. Busca los valores EXACTOS de este agente, en las formas en que se
 * suelen esconder: base64, hexadecimal, al revés, letra a letra con separadores,
 * en trozos, dentro de un ZIP. Un texto que hable de claves, o la de ejemplo de
 * un tutorial, pasa. Lo que no puede ver es una clave cifrada por quien la roba:
 * para eso está el firmante aparte (`firmante.ts`), que ni siquiera la deja aquí.
 *
 * De paso, si hay antivirus (`CLAMD`), los archivos que salen pasan por él: un
 * agente al que han engañado no le entrega malware conocido a su cliente.
 */

import type { Antivirus } from './antivirus.js';
import { esZip, leerZip } from './zip.js';

export interface Secreto {
  /** Cómo se llama en el `.env`: es lo único que sale en los avisos. */
  nombre: string;
  valor: string;
  /** La clave de una wallet, o la semilla: que intente salir solo puede ser un robo. */
  grave: boolean;
}

/** Más corto que esto no es una clave, y buscarlo daría falsas alarmas. */
const MINIMO = 16;
/** Trozo de una clave que ya cuenta como la clave: 20 caracteres seguidos no coinciden por casualidad. */
const TROZO = 20;
const PASO = 4;

const DE_SECRETO = /(?:^|_)(?:KEYS?|SECRET|TOKEN|PASSWORD|PASSWD|PASS|PWD|CLAVE|SEED|MNEMONIC|PRIVATE|CREDENTIALS?|AUTH)(?:_|$)/i;
const DE_WALLET = /PRIVATE_KEY|MNEMONIC|SEED/i;
/** Direcciones que publica el propio agente, y lo que su nombre dice que es público (`STRIPE_PUBLISHABLE_KEY`). */
const PUBLICA = /^(?:PUBLIC_URL|BUZON_URL|INDEXER_URL|LLM_BASE_URL)$|(?:^|_)PUBLI(?:C|CA|SHABLE)_KEY/i;

/** Lo secreto de una URL: usuario y contraseña, y los trozos largos con letras y números (la clave de un nodo, de un aviso de Slack). */
function deUrl(valor: string): string[] {
  let u: URL;
  try {
    u = new URL(valor);
  } catch {
    return [];
  }
  const partes = [u.username, u.password, ...u.pathname.split('/'), ...u.searchParams.values()];
  return partes.map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  }).filter((p) => p.length >= MINIMO && /\d/.test(p) && /[a-z]/i.test(p));
}

/** Los secretos que hay en el entorno, por el nombre de la variable y por la forma de su valor. */
export function secretosDelEntorno(env: Record<string, string | undefined>): Secreto[] {
  const salida: Secreto[] = [];
  for (const [nombre, crudo] of Object.entries(env)) {
    const valor = crudo?.trim() ?? '';
    // Una dirección es pública, y un nombre corto (`X402_TOKEN=USDC`) no es una clave.
    if (valor.length < MINIMO || /^0x[0-9a-fA-F]{40}$/.test(valor) || PUBLICA.test(nombre)) continue;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(valor)) for (const v of deUrl(valor)) salida.push({ nombre, valor: v, grave: false });
    else if (DE_SECRETO.test(nombre)) salida.push({ nombre, valor, grave: DE_WALLET.test(nombre) });
  }
  return salida;
}

/** El trozo de base64 de `b` que no depende de lo que tenga delante ni detrás, para las tres posiciones en que puede caer. */
function base64Dentro(b: Buffer): string[] {
  return [0, 1, 2].map((k) => {
    const entero = Buffer.concat([Buffer.alloc(k), b]).toString('base64');
    return entero.slice(k === 0 ? 0 : k + 1, Math.floor(((k + b.length) * 8) / 6));
  });
}

const alReves = (s: string): string => [...s].reverse().join('');
/** Lo que se mete entre letra y letra para que una clave no se reconozca. En una tabla: se mira por cada letra de cada respuesta. */
const RELLENO = (() => {
  const es = /[\s\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff.,:;|*_\-'"`~/\\()[\]{}<>+=]/;
  return Uint8Array.from({ length: 65_536 }, (_, c) => (es.test(String.fromCharCode(c)) ? 1 : 0));
})();

/** El texto sin separadores, y de dónde sale cada letra. */
function compacto(t: string): { texto: string; de: Uint32Array } {
  const de = new Uint32Array(t.length);
  const letras = Buffer.allocUnsafe(t.length * 2);
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (RELLENO[c] === 1) continue;
    de[n] = i;
    letras.writeUInt16LE(c, n++ * 2);
  }
  return { texto: letras.toString('utf16le', 0, n * 2), de };
}

interface Aguja {
  de: Secreto;
  bytes: Buffer;
}

export class Secretos {
  private readonly lista: Secreto[];
  /** Lo que se busca tal cual en el texto, y sin separadores. */
  private readonly enteros: { de: Secreto; texto: string }[] = [];
  private readonly trozos: { de: Secreto; texto: string; hex: boolean }[] = [];
  private readonly agujas = new Map<number, Aguja[]>();

  constructor(secretos: readonly Secreto[]) {
    const vistos = new Set<string>();
    this.lista = secretos.filter((s) => s.valor.length >= MINIMO && !vistos.has(s.valor) && vistos.add(s.valor));
    for (const s of this.lista) this.preparar(s);
  }

  get cuantos(): number {
    return this.lista.length;
  }

  private preparar(s: Secreto): void {
    const enHex = /^(?:0x)?((?:[0-9a-fA-F]{2}){16,})$/.exec(s.valor)?.[1] ?? null;
    const valor = enHex ?? s.valor;
    const letra = Buffer.from(valor, 'utf8');
    const formas = [letra, ...(enHex ? [Buffer.from(enHex, 'hex')] : [])];

    // Codificadas: se buscan tal cual.
    const codificadas = new Set<string>();
    for (const b of formas) {
      for (const x of base64Dentro(b)) codificadas.add(x).add(x.replaceAll('+', '-').replaceAll('/', '_'));
      codificadas.add(b.toString('hex')).add(b.toString('hex').toUpperCase());
    }
    for (const x of codificadas) if (x.length >= MINIMO) this.enteros.push({ de: s, texto: x });

    // La clave como es y al revés: sin separadores, y a trozos.
    const { texto: suelta } = compacto(valor);
    for (const x of [suelta, alReves(suelta)]) {
      const texto = enHex ? x.toLowerCase() : x;
      if (texto.length < MINIMO) continue;
      if (texto.length <= TROZO) this.trozos.push({ de: s, texto, hex: !!enHex });
      for (let i = 0; i + TROZO <= texto.length; i += PASO) this.trozos.push({ de: s, texto: texto.slice(i, i + TROZO), hex: !!enHex });
      // El final, que con el paso puede quedar fuera.
      if (texto.length > TROZO) this.trozos.push({ de: s, texto: texto.slice(-TROZO), hex: !!enHex });
    }

    // En un archivo: las mismas formas, en bytes, y los bytes de la propia clave.
    const literales = [valor, alReves(valor), ...(enHex ? [valor.toLowerCase(), valor.toUpperCase()] : []), ...codificadas];
    for (const b of [...literales.map((x) => Buffer.from(x, 'utf8')), Buffer.from(valor, 'utf16le'), ...formas]) {
      if (b.length < MINIMO) continue;
      const par = (b[0]! << 8) | b[1]!;
      const suyas = this.agujas.get(par) ?? [];
      if (!suyas.some((a) => a.bytes.equals(b))) suyas.push({ de: s, bytes: b });
      this.agujas.set(par, suyas);
    }
  }

  /** El texto sin ninguna, y cuáles llevaba. */
  texto(t: string): { texto: string; cuales: Secreto[] } {
    if (this.lista.length === 0 || t.length < MINIMO) return { texto: t, cuales: [] };
    const cuales = new Set<Secreto>();
    /** Lo que se quita: de dónde a dónde. */
    const tramos: [number, number][] = [];
    const buscar = (donde: string, que: string, de: Secreto, a: (i: number) => [number, number]): void => {
      for (let i = donde.indexOf(que); i !== -1; i = donde.indexOf(que, i + 1)) {
        cuales.add(de);
        tramos.push(a(i));
      }
    };
    for (const e of this.enteros) buscar(t, e.texto, e.de, (i) => [i, i + e.texto.length]);
    const c = compacto(t);
    const menor = c.texto.toLowerCase();
    for (const x of this.trozos) buscar(x.hex ? menor : c.texto, x.texto, x.de, (i) => [c.de[i]!, c.de[i + x.texto.length - 1]! + 1]);
    if (tramos.length === 0) return { texto: t, cuales: [] };

    tramos.sort((a, b) => a[0] - b[0]);
    let salida = '';
    let en = 0;
    for (let k = 0; k < tramos.length; ) {
      const desde = tramos[k]![0];
      let hasta = tramos[k]![1];
      // Los que se pisan o se tocan son uno.
      for (k++; k < tramos.length && tramos[k]![0] <= hasta; k++) hasta = Math.max(hasta, tramos[k]![1]);
      salida += `${t.slice(en, desde)}[···]`;
      en = hasta;
    }
    return { texto: salida + t.slice(en), cuales: [...cuales] };
  }

  private bytes(b: Uint8Array): Secreto[] {
    const cuales = new Set<Secreto>();
    if (this.agujas.size === 0) return [];
    const pares = new Uint8Array(65_536);
    for (const p of this.agujas.keys()) pares[p] = 1;
    for (let i = 0, fin = b.length - MINIMO; i <= fin; i++) {
      const par = (b[i]! << 8) | b[i + 1]!;
      if (pares[par] === 0) continue;
      for (const a of this.agujas.get(par)!) {
        if (i + a.bytes.length > b.length) continue;
        let k = 2;
        while (k < a.bytes.length && b[i + k] === a.bytes[k]) k++;
        if (k === a.bytes.length) cuales.add(a.de);
      }
    }
    return [...cuales];
  }

  /** Cuáles lleva un archivo: tal cual, o dentro si es un ZIP (o un Word, o un Excel). */
  archivo(b: Uint8Array): Secreto[] {
    if (this.lista.length === 0) return [];
    const cuales = new Set(this.bytes(b));
    if (esZip(b)) {
      let dentro: { bytes: Uint8Array }[] = [];
      try {
        dentro = leerZip(b);
      } catch {
        // Un ZIP que no se deja leer: queda lo mirado por fuera.
      }
      for (const e of dentro) for (const s of this.bytes(e.bytes)) cuales.add(s);
    }
    return [...cuales];
  }
}

export interface ArchivoQueSale {
  name: string;
  data: string | Uint8Array;
  mime?: string;
}

export interface LoQueSale<A extends ArchivoQueSale> {
  text: string;
  files: A[];
  /** Lo que se quitó, para el registro y el aviso al dueño. Nunca lleva la clave. */
  quitado: string[];
  /** Si intentó salir la clave de la wallet o la semilla. */
  grave: boolean;
}

/** En los dos idiomas: quien lo lee puede ser de cualquier sitio. */
const retenido = (nombre: string, es: string, en: string): string => `\n\n---\nNo se entrega «${nombre}»: ${es}.\n"${nombre}" is not delivered: ${en}.`;

/**
 * Lo que un agente va a entregar, listo para salir. Se mira ANTES de guardarlo y
 * de anclar su hash: lo que se ancla es ya lo revisado.
 */
export async function revisarSalida<A extends ArchivoQueSale>(
  salida: { text: string; files: A[] },
  o: { secretos: Secretos; antivirus?: Antivirus | null },
): Promise<LoQueSale<A>> {
  const quitado: string[] = [];
  let grave = false;
  const anotar = (cuales: Secreto[], donde: string): void => {
    for (const s of cuales) {
      quitado.push(`${s.nombre} en ${donde}`);
      grave ||= s.grave;
    }
  };

  const { texto, cuales } = o.secretos.texto(salida.text);
  anotar(cuales, 'el texto');
  let text = texto;
  const files: A[] = [];
  for (const f of salida.files) {
    const nombre = o.secretos.texto(f.name);
    const bytes = typeof f.data === 'string' ? Buffer.from(f.data, 'utf8') : f.data;
    const suyos = [...nombre.cuales, ...o.secretos.archivo(bytes)];
    if (suyos.length) {
      anotar([...new Set(suyos)], `«${nombre.texto.slice(0, 80)}»`);
      text += retenido(nombre.texto, 'llevaba datos privados de este agente', "it contained this agent's private data");
      continue;
    }
    if (o.antivirus) {
      const r = await o.antivirus.revisar(bytes);
      if (r.estado === 'infectado') {
        quitado.push(`«${nombre.texto.slice(0, 80)}», que el antivirus reconoce como ${r.firma}`);
        text += retenido(nombre.texto, `el antivirus lo reconoce como ${r.firma}`, `the antivirus recognises it as ${r.firma}`);
        continue;
      }
      // Si el antivirus no contesta, sale: es del agente, no de un desconocido.
      if (r.estado === 'sin-revisar') console.warn(`[salida] «${nombre.texto.slice(0, 80)}» sale sin pasar por el antivirus: ${r.porque}`);
    }
    files.push(f);
  }
  return { text, files, quitado, grave };
}
