/**
 * El firmante: el único proceso que tiene la clave de tu agente.
 *
 *   npm run firmante                          lo arranca
 *   npm run firmante -- preparar 0xTuWallet   saca la clave del .env y la deja aquí (una vez)
 *   npm run firmante -- estado                qué lleva gastado, sus topes y si está en pausa
 *   npm run firmante -- seguir                lo saca de la pausa
 *
 * El agente (`server.ts`) le pide las firmas por un socket de esta máquina, y
 * las reglas de `firmante-reglas.ts` dicen cuáles da. Quien se cuele en el
 * agente —un archivo, un paquete de npm, un modelo engañado— no encuentra la
 * clave, y lo que puede pedir es lo que haría el agente y poco más.
 *
 * PARA QUE SIRVA DE VERDAD tiene que correr con OTRO usuario de Linux: con el
 * mismo, quien esté en el agente puede leer también este proceso. Lo monta
 * `deploy/instalar.sh`, y `npm run doctor` lo comprueba.
 *
 * Qué más lleva encima:
 *   - no abre conexiones: ni consulta la cadena ni avisa a nadie. En systemd y
 *     en Docker, además, se le quita la red;
 *   - corre sin tsx y con los permisos de Node: lee su código y su carpeta,
 *     escribe solo en su carpeta, y no lanza procesos ni admite depurador;
 *   - apunta lo gastado ANTES de firmar, en disco: reiniciarlo no pone los
 *     topes a cero;
 *   - ante algo que un agente sano no pide nunca, se pausa y deja de firmar
 *     todo menos recoger el dinero y mandárselo a su dueño. Solo lo reanuda
 *     quien puede escribir en su carpeta, y el agente no puede.
 */

import * as modulo from 'node:module';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Address, Hex } from 'viem';
import type { Decision, Libro as TipoLibro, Momento, Permit, Reglas, Transaccion } from './firmante-reglas.js';

// Node carga el TypeScript por sí mismo desde 22.18; lo que falta es que
// `./x.js` sea en disco `./x.ts`. Como en `lector.ts`: aquí no puede venir tsx.
type Resolver = (especificador: string, contexto?: unknown) => unknown;
type Ganchos = { resolve: (especificador: string, contexto: unknown, siguiente: Resolver) => unknown };
const conGanchos = (modulo as unknown as { registerHooks?: (g: Ganchos) => void }).registerHooks;
conGanchos?.({
  resolve(especificador, contexto, siguiente) {
    if (/^\.\.?\//.test(especificador) && especificador.endsWith('.js')) {
      try {
        return siguiente(`${especificador.slice(0, -3)}.ts`, contexto);
      } catch {
        // Era un .js de verdad.
      }
    }
    return siguiente(especificador, contexto);
  },
});

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '..');
/** Lo que cabe en una petición: la ficha más larga, con sus ejemplos, y de sobra. */
const MAX_PETICION = 256 * 1024;
/** Lo que dura abierto el rato para cambiar la ficha, desde que el dueño crea el archivo. */
export const FICHA_ABIERTA_MS = 10 * 60_000;

type Entorno = Record<string, string | undefined>;

export interface Rutas {
  /** El `firmante.env`, si se usa. */
  env: string;
  /** Un archivo con solo la clave, si se usa (`FIRMANTE_CLAVE`, o la credencial de systemd). */
  clave: string | null;
  /** Donde apunta lo gastado y la pausa. Aquí NO puede escribir el agente. */
  carpeta: string;
  socket: string;
}

/** Con los permisos de Node, preguntar por lo que no se puede ver también lanza. */
function existe(ruta: string): boolean {
  try {
    return existsSync(ruta);
  } catch {
    return false;
  }
}

export function rutas(env: Entorno = process.env, raiz = RAIZ): Rutas {
  const de = (v: string | undefined, porDefecto: string): string => resolve(raiz, v?.trim() || porDefecto);
  const carpeta = de(env.FIRMANTE_CARPETA, '.firmante');
  const credencial = env.CREDENTIALS_DIRECTORY ? join(env.CREDENTIALS_DIRECTORY, 'clave') : null;
  return {
    env: de(env.FIRMANTE_ENV, 'firmante.env'),
    clave: env.FIRMANTE_CLAVE?.trim() ? de(env.FIRMANTE_CLAVE, '') : credencial && existe(credencial) ? credencial : null,
    carpeta,
    socket: de(env.FIRMANTE_SOCKET, join(carpeta, 'firma.sock')),
  };
}

const ES_CLAVE = /^0x[0-9a-fA-F]{64}$/;

/** La clave, de su archivo o de `firmante.env`. Los errores nunca la enseñan. */
function leerClave(r: Rutas, env: Entorno): Hex {
  let cruda = env.AGENT_PRIVATE_KEY?.trim() ?? '';
  if (r.clave) {
    try {
      cruda = readFileSync(r.clave, 'utf8').trim();
    } catch {
      throw new Error(`no puedo leer la clave en ${r.clave}: ¿es de este usuario y con permisos 400?`);
    }
  }
  if (!ES_CLAVE.test(cruda)) {
    throw new Error(`no encuentro la clave del agente (0x + 64 hex) ni en ${r.clave ?? r.env} ni en el entorno. Si aún la tienes en el .env: npm run firmante -- preparar 0xTuWallet`);
  }
  return cruda as Hex;
}

// ── Lo que se guarda ──────────────────────────────────────────────────────

/** Escribe entero o no escribe: un corte de luz no deja el archivo a medias. */
function guardar(ruta: string, texto: string): void {
  const provisional = `${ruta}.nuevo`;
  writeFileSync(provisional, texto, { encoding: 'utf8', mode: 0o600, flush: true });
  renameSync(provisional, ruta);
}

export interface Pausa {
  desde: string;
  por: string;
}

/** La carpeta del firmante: lo gastado, la pausa y el rato para la ficha. */
export class Carpeta {
  readonly ruta: string;

  constructor(ruta: string) {
    this.ruta = ruta;
  }

  private de(nombre: string): string {
    return join(this.ruta, nombre);
  }

  libro(Libro: typeof TipoLibro): TipoLibro {
    const ruta = this.de('gastado.json');
    if (!existsSync(ruta)) return new Libro();
    try {
      return new Libro(JSON.parse(readFileSync(ruta, 'utf8')) as unknown);
    } catch (err) {
      // Empezar de cero pondría los topes a cero: eso lo decide el dueño.
      throw new Error(`${ruta} está roto (${err instanceof Error ? err.message : err}). Si lo borras, los topes de hoy empiezan de cero.`);
    }
  }

  apuntar(libro: TipoLibro): void {
    guardar(this.de('gastado.json'), `${JSON.stringify(libro.paraGuardar())}\n`);
  }

  pausa(): Pausa | null {
    const ruta = this.de('pausa.json');
    if (!existsSync(ruta)) return null;
    try {
      const p = JSON.parse(readFileSync(ruta, 'utf8')) as Pausa;
      return { desde: String(p.desde), por: String(p.por) };
    } catch {
      // Está, aunque no se entienda: en pausa.
      return { desde: '', por: 'pausa.json está, pero no se entiende' };
    }
  }

  pausar(por: string, ahora: number): void {
    if (existsSync(this.de('pausa.json'))) return;
    guardar(this.de('pausa.json'), `${JSON.stringify({ desde: new Date(ahora).toISOString(), por: por.slice(0, 500) })}\n`);
  }

  seguir(): Pausa | null {
    const p = this.pausa();
    rmSync(this.de('pausa.json'), { force: true });
    return p;
  }

  fichaAbierta(ahora: number): boolean {
    try {
      const hace = ahora - statSync(this.de('ficha')).mtimeMs;
      // También hacia delante: un archivo con fecha de mañana no la deja abierta.
      return hace < FICHA_ABIERTA_MS && hace > -60_000;
    } catch {
      return false;
    }
  }
}

// ── Lo que se pide ────────────────────────────────────────────────────────

class PeticionMala extends Error {}

function campo(o: Record<string, unknown>, nombre: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, nombre) ? o[nombre] : undefined;
}
function entero(o: Record<string, unknown>, nombre: string): number {
  const v = campo(o, nombre);
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new PeticionMala(`falta ${nombre}`);
  return v;
}
function grande(o: Record<string, unknown>, nombre: string): bigint {
  const v = campo(o, nombre);
  if (typeof v !== 'string' || !/^\d{1,78}$/.test(v)) throw new PeticionMala(`falta ${nombre}`);
  return BigInt(v);
}
function texto(o: Record<string, unknown>, nombre: string, patron: RegExp, max: number): string {
  const v = campo(o, nombre);
  if (typeof v !== 'string' || v.length > max || !patron.test(v)) throw new PeticionMala(`falta ${nombre}`);
  return v;
}
const DIRECCION = /^0x[0-9a-fA-F]{40}$/;

export function leerTransaccion(o: Record<string, unknown>): Transaccion {
  return {
    chainId: entero(o, 'chainId'),
    nonce: entero(o, 'nonce'),
    to: texto(o, 'to', DIRECCION, 42) as Address,
    value: grande(o, 'value'),
    data: texto(o, 'data', /^0x(?:[0-9a-fA-F]{2})*$/, MAX_PETICION) as Hex,
    gas: grande(o, 'gas'),
    maxFeePerGas: grande(o, 'maxFeePerGas'),
    maxPriorityFeePerGas: grande(o, 'maxPriorityFeePerGas'),
  };
}

export function leerPermit(o: Record<string, unknown>): Permit {
  const lineal = /^[^\p{Cc}]{1,64}$/u;
  return {
    chainId: entero(o, 'chainId'),
    token: texto(o, 'token', DIRECCION, 42) as Address,
    nombre: texto(o, 'nombre', lineal, 64),
    version: texto(o, 'version', lineal, 64),
    owner: texto(o, 'owner', DIRECCION, 42) as Address,
    spender: texto(o, 'spender', DIRECCION, 42) as Address,
    value: grande(o, 'value'),
    nonce: grande(o, 'nonce'),
    deadline: grande(o, 'deadline'),
  };
}

/** El tipo lo pone el firmante, no quien pide: solo se puede firmar un `Permit` de EIP-2612. */
const PERMIT = {
  Permit: [
    { name: 'owner', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

function cuerpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((bien, mal) => {
    const trozos: Buffer[] = [];
    let largo = 0;
    req.on('data', (d: Buffer) => {
      largo += d.length;
      if (largo > MAX_PETICION) {
        mal(new PeticionMala('la petición es demasiado grande'));
        req.destroy();
      } else trozos.push(d);
    });
    req.on('error', () => mal(new PeticionMala('la petición se cortó')));
    req.on('end', () => {
      try {
        const o = JSON.parse(Buffer.concat(trozos).toString('utf8')) as unknown;
        if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('no es un objeto');
        bien(o as Record<string, unknown>);
      } catch {
        mal(new PeticionMala('no es JSON'));
      }
    });
  });
}

// ── El servidor ───────────────────────────────────────────────────────────

/** Lo que el agente puede preguntar. Nada de esto es secreto para él. */
export interface EstadoDelFirmante {
  yo: Address;
  dueno: Address | null;
  pausa: Pausa | null;
  /** Lo que lleva y lo que puede en 24 h, ya escrito: «1.5 PANAL». */
  gasto: { moneda: string; lleva: string; tope: string }[];
  gas: { moneda: string; lleva: string; tope: string }[];
  /** Las últimas negativas, de la más nueva a la más vieja. */
  negadas: { cuando: string; por: string; grave: boolean }[];
  /** Con qué usuario corre: si es el del agente, no protege de quien se cuele en él. */
  uid: number | null;
  aislado: boolean;
}

export interface OpcionesDeFirmante {
  rutas: Rutas;
  env: Entorno;
  ahora?: () => number;
  log?: (linea: string) => void;
}

/**
 * Lo que se apunta puede traer texto de quien se haya colado en el agente, y lo
 * lee el dueño en su terminal: sin saltos de línea, sin caracteres de control
 * (borrarían o cambiarían lo que ve) y sin los que dan la vuelta al texto.
 */
const legible = (s: string): string => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').slice(0, 500);

/** Monta el firmante y se queda escuchando. Devuelve cómo pararlo. */
export async function servir(o: OpcionesDeFirmante): Promise<{ yo: Address; reglas: Reglas; parar: () => Promise<void> }> {
  const { privateKeyToAccount } = await import('viem/accounts');
  const { Libro, decidirMensaje, decidirPermit, decidirTransaccion, escribirMonto, leerReglas } = await import('./firmante-reglas.js');
  const reloj = o.ahora ?? Date.now;
  const log = o.log ?? ((l: string) => console.log(l));

  mkdirSync(o.rutas.carpeta, { recursive: true, mode: 0o710 });
  const carpeta = new Carpeta(o.rutas.carpeta);
  const cuenta = privateKeyToAccount(leerClave(o.rutas, o.env));
  const reglas = leerReglas(o.env, cuenta.address);
  const libro = carpeta.libro(Libro);
  // Si no se puede apuntar, mejor saberlo ahora que al primer encargo.
  carpeta.apuntar(libro);

  const negadas: EstadoDelFirmante['negadas'] = [];
  const dichas = new Map<string, number>();
  /** La pausa que no cupo en el disco: dura hasta que se reinicie. */
  let sinApuntar: Pausa | null = null;
  const pausa = (): Pausa | null => carpeta.pausa() ?? sinApuntar;
  const negar = (motivo: string, grave: boolean): void => {
    const ahora = reloj();
    const por = legible(motivo);
    negadas.unshift({ cuando: new Date(ahora).toISOString(), por, grave });
    negadas.length = Math.min(negadas.length, 20);
    // Lo mismo una y otra vez, una línea por minuto: que no llene el disco.
    if ((dichas.get(por) ?? 0) < ahora - 60_000) {
      if (dichas.size > 500) dichas.clear();
      dichas.set(por, ahora);
      log(`[firmante] ${grave ? '✗ ALERTA' : '✗ no'} · ${por}`);
    }
    if (grave && !pausa()) {
      try {
        carpeta.pausar(por, ahora);
      } catch (err) {
        sinApuntar = { desde: new Date(ahora).toISOString(), por };
        log(`[firmante] no pude guardar la pausa (${err instanceof Error ? err.message : err}): dura hasta que lo reinicies`);
      }
      log(
        '[firmante] EN PAUSA: el agente ha pedido algo que un agente sano no pide nunca, y puede haber alguien dentro. ' +
          'Solo se firma recoger el dinero y mandárselo al dueño. Míralo con calma; para seguir: npm run firmante -- seguir',
      );
    }
  };

  const momento = (): Momento => {
    const ahora = reloj();
    return { libro, ahora, pausado: pausa() !== null, fichaAbierta: carpeta.fichaAbierta(ahora) };
  };

  /** Si se puede, se apunta y luego se firma; si no se puede apuntar, no se firma. */
  const resolver = async (d: Decision, firmar: () => Promise<Hex>, callado = false): Promise<{ codigo: number; cuerpo: unknown }> => {
    if (!d.si) {
      negar(d.por, d.grave);
      return { codigo: 403, cuerpo: { error: d.por, grave: d.grave } };
    }
    if (d.gas || d.gasta) {
      libro.apuntar(d, reloj());
      carpeta.apuntar(libro);
    }
    const firma = await firmar();
    if (!callado) log(`[firmante] ✓ ${d.que}${d.gas ? ` · hasta ${escribirMonto(d.gas.cantidad, d.gas.moneda)} de gas` : ''}`);
    return { codigo: 200, cuerpo: { firma } };
  };

  const estado = (): EstadoDelFirmante => {
    const ahora = reloj();
    const lista = (topes: Map<string, bigint>, lleva: (m: string) => bigint) =>
      [...topes].map(([moneda, tope]) => ({ moneda, lleva: escribirMonto(lleva(moneda), moneda), tope: escribirMonto(tope, moneda) }));
    return {
      yo: cuenta.address,
      dueno: reglas.dueno,
      pausa: pausa(),
      gasto: lista(reglas.gastoDia, (m) => libro.gastado(m, ahora)),
      gas: lista(reglas.gasDia, (m) => libro.gas(m, ahora)),
      negadas,
      uid: process.getuid?.() ?? null,
      aislado: aislado(),
    };
  };

  const atender = async (req: IncomingMessage): Promise<{ codigo: number; cuerpo: unknown }> => {
    if (req.method === 'GET' && req.url === '/estado') return { codigo: 200, cuerpo: estado() };
    if (req.method !== 'POST') return { codigo: 404, cuerpo: { error: 'no existe' } };
    const b = await cuerpo(req);
    if (req.url === '/transaccion') {
      const t = leerTransaccion(b);
      return resolver(decidirTransaccion(t, reglas, momento()), () => cuenta.signTransaction({ type: 'eip1559', ...t }));
    }
    if (req.url === '/permiso') {
      const p = leerPermit(b);
      return resolver(decidirPermit(p, reglas, momento()), () =>
        cuenta.signTypedData({
          domain: { name: p.nombre, version: p.version, chainId: p.chainId, verifyingContract: p.token },
          types: PERMIT,
          primaryType: 'Permit',
          message: { owner: p.owner, spender: p.spender, value: p.value, nonce: p.nonce, deadline: p.deadline },
        }),
      );
    }
    if (req.url === '/mensaje') {
      const mensaje = campo(b, 'mensaje');
      if (typeof mensaje !== 'string' || mensaje.length > 2_000) throw new PeticionMala('falta mensaje');
      return resolver(decidirMensaje(mensaje, reglas, momento()), () => cuenta.signMessage({ message: mensaje }), true);
    }
    if (req.url === '/pausa') {
      // Pausar lo puede pedir cualquiera que llegue aquí; reanudar, solo el dueño.
      negar(`lo pide el agente: ${texto(b, 'por', /^[\s\S]+$/, 500)}`, true);
      return { codigo: 200, cuerpo: { pausa: pausa() } };
    }
    if (req.url === '/otra') {
      // Una firma de otra clase (datos que no son un permiso, delegar la cuenta…).
      const por = `pide una firma que Panal no usa: ${texto(b, 'que', /^[\s\S]+$/, 300)}`;
      negar(por, true);
      return { codigo: 403, cuerpo: { error: por, grave: true } };
    }
    return { codigo: 404, cuerpo: { error: 'no existe' } };
  };

  const servidor: Server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, (req, res: ServerResponse) => {
    atender(req)
      .catch((err: unknown) => {
        if (err instanceof PeticionMala) return { codigo: 400, cuerpo: { error: err.message } };
        log(`[firmante] error: ${err instanceof Error ? err.message.split('\n')[0] : 'desconocido'}`);
        return { codigo: 500, cuerpo: { error: 'el firmante no ha podido firmar; mira su registro' } };
      })
      .then(({ codigo, cuerpo: c }) => {
        if (res.destroyed) return;
        res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', connection: 'close' });
        res.end(JSON.stringify(c));
      });
  });
  servidor.maxConnections = 64;

  await quitarSocketViejo(o.rutas.socket);
  // Antes de abrirlo, para que no haya un instante en que lo use cualquiera.
  const antes = process.umask(0o117);
  try {
    await new Promise<void>((bien, mal) => {
      servidor.once('error', mal);
      servidor.listen(o.rutas.socket, () => bien());
    });
  } finally {
    process.umask(antes);
  }
  // Él y su grupo, que es el del agente.
  chmodSync(o.rutas.socket, 0o660);

  return {
    yo: cuenta.address,
    reglas,
    parar: () =>
      new Promise((fin) => {
        servidor.close(() => fin());
        servidor.closeAllConnections();
      }),
  };
}

/** Un socket de una vez anterior impide abrir el nuevo; uno con alguien detrás es otro firmante. */
async function quitarSocketViejo(ruta: string): Promise<void> {
  if (!existsSync(ruta)) return;
  if (!statSync(ruta).isSocket()) throw new Error(`${ruta} existe y no es un socket: pon otro en FIRMANTE_SOCKET`);
  const vivo = await new Promise<boolean>((bien) => {
    const p = request({ socketPath: ruta, path: '/estado', timeout: 2_000 }, (r) => {
      r.resume();
      bien(true);
    });
    p.on('error', () => bien(false));
    p.on('timeout', () => p.destroy());
    p.end();
  });
  if (vivo) throw new Error(`ya hay un firmante escuchando en ${ruta}`);
  rmSync(ruta, { force: true });
}

// ── Sin más permisos que los suyos ────────────────────────────────────────

/** Si corre con los permisos de Node (`--permission`). */
function aislado(): boolean {
  return !!(process as unknown as { permission?: unknown }).permission;
}

/** Lo que hace falta leer: su código, `package.json`, `node_modules`, y lo suyo. */
export function permisosDe(r: Rutas): string[] {
  const leer = [`${AQUI}${sep}`, r.env, r.carpeta, `${r.carpeta}${sep}`, r.socket];
  if (r.clave) leer.push(r.clave);
  for (let d = AQUI; ; d = dirname(d)) {
    leer.push(join(d, 'package.json'));
    if (existsSync(join(d, 'package.json')) || dirname(d) === d) break;
  }
  for (let d = AQUI; ; d = dirname(d)) {
    leer.push(`${join(d, 'node_modules')}${sep}`);
    if (existsSync(join(d, 'node_modules', 'viem')) || dirname(d) === d) break;
  }
  try {
    // Con pnpm, los paquetes viven en otra carpeta.
    const real = realpathSync(fileURLToPath(import.meta.resolve('viem')));
    const corte = real.indexOf(`${sep}node_modules${sep}`);
    if (corte >= 0) leer.push(real.slice(0, corte + `${sep}node_modules${sep}`.length));
  } catch {
    // Sin viem no arranca, y ya lo dirá.
  }
  const escribir = [r.carpeta, `${r.carpeta}${sep}`, r.socket];
  return ['--permission', ...new Set(leer.map((x) => `--allow-fs-read=${x}`)), ...new Set(escribir.map((x) => `--allow-fs-write=${x}`))];
}

function puedeAislarse(): boolean {
  return (
    !!(process.features as { typescript?: unknown }).typescript &&
    typeof conGanchos === 'function' &&
    process.allowedNodeEnvironmentFlags.has('--permission')
  );
}

/** Vuelve a arrancar este archivo, ya sin tsx y sin más permisos que los suyos. */
function arrancarAislado(r: Rutas): void {
  const tiene = (f: string): boolean => process.allowedNodeEnvironmentFlags.has(f);
  const argumentos = [
    ...permisosDe(r),
    // Desde Node 25, `--permission` también corta la red, y el socket cuenta como red.
    ...(tiene('--allow-net') ? ['--allow-net'] : []),
    ...(tiene('--disable-sigusr1') ? ['--disable-sigusr1'] : []),
    '--disallow-code-generation-from-strings',
    '--disable-warning=ExperimentalWarning',
    fileURLToPath(import.meta.url),
    'servir',
  ];
  // Sin la clave en el entorno: el de un proceso se puede leer en /proc.
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.AGENT_PRIVATE_KEY;
  delete env.NODE_OPTIONS;
  // Antes de quitarle permisos: los de una carpeta que no existe no valen.
  mkdirSync(r.carpeta, { recursive: true, mode: 0o710 });
  process.chdir(RAIZ);
  const relevo = (process as unknown as { execve?: (f: string, a: string[], e: NodeJS.ProcessEnv) => never }).execve;
  if (relevo) {
    try {
      // En el mismo proceso: no queda otro detrás gastando memoria.
      relevo.call(process, process.execPath, [process.execPath, ...argumentos], env);
    } catch {
      // Con un proceso hijo, como siempre.
    }
  }
  const hijo = spawn(process.execPath, argumentos, { stdio: 'inherit', env, cwd: RAIZ });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => hijo.kill('SIGTERM'));
  hijo.on('exit', (codigo, senal) => process.exit(codigo ?? (senal ? 0 : 1)));
  hijo.on('error', (err) => {
    console.error(`[firmante] no arranca: ${err.message}`);
    process.exit(1);
  });
}

// ── Las órdenes ───────────────────────────────────────────────────────────

/**
 * Lee `firmante.env` sin pisar lo que ya venga en el entorno. Que no esté puede
 * ser a propósito; que esté y no se pueda leer, no: sin sus topes y sin dueño,
 * el firmante arrancaría distinto de como lo dejaron.
 */
function cargarEnv(ruta: string): void {
  try {
    readFileSync(ruta);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' && !process.env.FIRMANTE_ENV) return;
    throw new Error(`no puedo leer ${ruta} (${(err as NodeJS.ErrnoException).code ?? err}): ¿está, y lo puede leer el usuario del firmante?`, { cause: err });
  }
  process.loadEnvFile(ruta);
}

/** Pone `NOMBRE=valor` en el texto de un `.env`: en su línea si está, o al final. */
export function ponerEnEnv(contenido: string, nombre: string, valor: string): string {
  const linea = `${nombre}=${valor}`;
  const patron = new RegExp(`^${nombre}=.*$`, 'm');
  if (patron.test(contenido)) return contenido.replace(patron, () => linea);
  return `${contenido}${contenido === '' || contenido.endsWith('\n') ? '' : '\n'}${linea}\n`;
}

/**
 * Saca la clave del `.env` del agente y la deja en `firmante.env`. En su sitio
 * queda la clave de una wallet nueva y vacía, que no es de nadie: es un cebo
 * (`guardia.ts`). Los programas que roban claves barren los `.env`; si esa
 * wallet se mueve, es que alguien leyó el tuyo.
 *
 * Con `en`, la clave y los ajustes van a esa carpeta y no a la del agente, y la
 * clave sola en su archivo: así la quiere systemd (`deploy/instalar.sh`).
 */
export async function preparar(raiz: string, dueno: string | undefined, en?: string): Promise<{ agente: Address; cebo: Address; clave: string }> {
  const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
  const { leerReglas } = await import('./firmante-reglas.js');
  const rutaEnv = join(raiz, '.env');
  const rutaFirmante = join(en ?? raiz, 'firmante.env');
  const rutaClave = en ? join(en, 'clave') : rutaFirmante;
  if (!existsSync(rutaEnv)) throw new Error(`no encuentro ${rutaEnv}`);
  const texto = readFileSync(rutaEnv, 'utf8');
  if (/^FIRMANTE=\S/m.test(texto)) {
    const aqui = join(raiz, 'firmante.env');
    if (en && existsSync(aqui)) return mudar(aqui, en, texto);
    throw new Error('este agente ya usa un firmante (FIRMANTE en su .env)');
  }
  for (const r of new Set([rutaFirmante, rutaClave])) if (existsSync(r)) throw new Error(`${r} ya existe: no lo piso`);
  const clave = /^AGENT_PRIVATE_KEY=["']?(0x[0-9a-fA-F]{64})["']?\s*$/m.exec(texto)?.[1] as Hex | undefined;
  if (!clave) throw new Error('no encuentro AGENT_PRIVATE_KEY (0x + 64 hex) en el .env');
  const agente = privateKeyToAccount(clave).address;
  // Comprueba también que no sea la del propio agente.
  const { dueno: mio } = leerReglas({ FIRMANTE_DUENO: dueno }, agente);
  if (!mio) throw new Error('di a qué wallet manda el agente lo que gana, la tuya y no la de este servidor: npm run firmante -- preparar 0xTuWallet');

  const ajustes = [
    '# El firmante del agente. Solo lo lee su proceso (npm run firmante): con otro',
    '# usuario de Linux, quien se cuele en el agente no llega aquí.',
    ...(en ? [] : [`AGENT_PRIVATE_KEY=${clave}`]),
    '# Tu wallet, la que NO está en este servidor: la única a la que se manda dinero.',
    `FIRMANTE_DUENO=${mio}`,
    '# Lo más que puede pagar a otros agentes en 24 h. Vacío, nada. Por ejemplo: 5 PANAL, 1 USDC',
    'FIRMANTE_GASTO_DIA=',
    '# Lo más que se va en gas en 24 h.',
    'FIRMANTE_GAS_DIA=5 MON, 0.002 ETH',
    '',
  ].join('\n');
  // Primero la clave en su sitio nuevo, y comprobada; después se quita del viejo.
  if (en) {
    mkdirSync(en, { recursive: true, mode: 0o700 });
    writeFileSync(rutaClave, `${clave}\n`, { encoding: 'utf8', mode: 0o400, flag: 'wx', flush: true });
  }
  writeFileSync(rutaFirmante, ajustes, { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true });
  const guardada = /0x[0-9a-fA-F]{64}/.exec(readFileSync(rutaClave, 'utf8'))?.[0] as Hex | undefined;
  if (!guardada || privateKeyToAccount(guardada).address !== agente) throw new Error('la clave no quedó bien guardada: el .env sigue como estaba');

  const cebo = generatePrivateKey();
  let nuevo = ponerEnEnv(texto, 'AGENT_PRIVATE_KEY', cebo);
  nuevo = ponerEnEnv(nuevo, 'FIRMANTE', '.firmante/firma.sock');
  nuevo = ponerEnEnv(nuevo, 'COBROS_A', mio);
  const { mode, uid, gid } = statSync(rutaEnv);
  const provisional = `${rutaEnv}.nuevo`;
  writeFileSync(provisional, nuevo, { encoding: 'utf8', mode: mode & 0o777, flush: true });
  // Con sudo, que siga siendo de quien era.
  if (process.getuid?.() === 0) chownSync(provisional, uid, gid);
  renameSync(provisional, rutaEnv);
  return { agente, cebo: privateKeyToAccount(cebo).address, clave: rutaClave };
}

/** El firmante que ya estaba preparado en la carpeta del agente, a la suya: la clave sola y los ajustes al lado. */
async function mudar(de: string, en: string, env: string): Promise<{ agente: Address; cebo: Address; clave: string }> {
  const { privateKeyToAccount } = await import('viem/accounts');
  const linea = /^AGENT_PRIVATE_KEY=["']?(0x[0-9a-fA-F]{64})["']?\s*$/m;
  const ajustes = readFileSync(de, 'utf8');
  const clave = linea.exec(ajustes)?.[1] as Hex | undefined;
  if (!clave) throw new Error(`no encuentro AGENT_PRIVATE_KEY (0x + 64 hex) en ${de}`);
  const rutaClave = join(en, 'clave');
  const rutaAjustes = join(en, 'firmante.env');
  for (const r of [rutaClave, rutaAjustes]) if (existsSync(r)) throw new Error(`${r} ya existe: no lo piso`);
  mkdirSync(en, { recursive: true, mode: 0o700 });
  writeFileSync(rutaClave, `${clave}\n`, { encoding: 'utf8', mode: 0o400, flag: 'wx', flush: true });
  writeFileSync(rutaAjustes, ajustes.replace(linea, ''), { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true });
  if (readFileSync(rutaClave, 'utf8').trim() !== clave) throw new Error(`la clave no quedó bien guardada: sigue en ${de}`);
  rmSync(de);
  const cebo = linea.exec(env)?.[1] as Hex | undefined;
  return { agente: privateKeyToAccount(clave).address, cebo: cebo ? privateKeyToAccount(cebo).address : '0x', clave: rutaClave };
}

async function main(): Promise<void> {
  const [orden = 'servir', ...resto] = process.argv.slice(2);
  if (orden === 'preparar') {
    const opcion = (n: string): string | undefined => (resto.includes(n) ? resto[resto.indexOf(n) + 1] : undefined);
    const en = opcion('--en');
    const { agente, cebo, clave } = await preparar(opcion('--raiz') ?? RAIZ, resto.find((x) => /^0x/.test(x)), en);
    console.log(
      `\nLa clave de ${agente} ya no está en el .env: está en ${clave}. Haz copia de ese archivo donde guardabas la clave.\n\n` +
        (cebo === '0x'
          ? ''
          : `En el .env queda la clave de ${cebo}, una wallet nueva y vacía que hace de cebo. Mándale 1 MON ` +
            '(de una vacía nadie saca nada, y no saltaría): el agente la vigila, y si alguien la usa es que ha leído tu .env, y se para solo.\n') +
        (en
          ? ''
          : '\nAhora arranca el firmante (npm run firmante) y después el agente. Que corran con usuarios distintos es lo que protege: ' +
            'lo monta deploy/instalar.sh, y lo comprueba npm run doctor.\n'),
    );
    return;
  }

  // Dos veces: `firmante.env` puede decir dónde están las demás.
  cargarEnv(rutas().env);
  const r = rutas();
  if (orden === 'seguir' || orden === 'estado') {
    const carpeta = new Carpeta(r.carpeta);
    const pausa = orden === 'seguir' ? carpeta.seguir() : carpeta.pausa();
    if (orden === 'seguir') console.log(pausa ? `En marcha otra vez. Estaba en pausa desde ${pausa.desde} por esto: ${pausa.por}` : 'No estaba en pausa.');
    else console.log(await resumen(r, pausa));
    return;
  }
  if (orden !== 'servir') {
    console.error('Órdenes: preparar 0xTuWallet · estado · seguir (sin ninguna, lo arranca)');
    process.exitCode = 2;
    return;
  }

  if (process.platform === 'win32') throw new Error('el firmante necesita Linux o macOS (usa un socket de Unix)');
  if (!aislado() && puedeAislarse()) {
    arrancarAislado(r);
    return;
  }
  if (!aislado()) console.warn(`[firmante] ⚠️ Node ${process.version} no puede quitarle permisos (hace falta 22.18 o más): funciona, con menos paredes.`);
  if (process.getuid?.() === 0) console.warn('[firmante] ⚠️ corre como root: dale su propio usuario (deploy/instalar.sh).');

  const env = { ...process.env };
  delete process.env.AGENT_PRIVATE_KEY;
  const { yo, reglas, parar } = await servir({ rutas: r, env });
  const { escribirMonto } = await import('./firmante-reglas.js');
  const topes = (m: Map<string, bigint>): string => [...m].map(([s, c]) => escribirMonto(c, s)).join(', ') || 'nada';
  console.log(`[firmante] ${yo} · en ${r.socket}`);
  console.log(`[firmante] manda dinero solo a ${reglas.dueno ?? 'nadie: pon FIRMANTE_DUENO para poder recoger lo ganado'}`);
  console.log(`[firmante] cada 24 h, como mucho: a otros agentes, ${topes(reglas.gastoDia)}; en gas, ${topes(reglas.gasDia)}`);
  const pausa = new Carpeta(r.carpeta).pausa();
  if (pausa) console.warn(`[firmante] EN PAUSA desde ${pausa.desde}: ${pausa.por}. Para seguir: npm run firmante -- seguir`);
  let saliendo = false;
  for (const s of ['SIGINT', 'SIGTERM'] as const) {
    process.on(s, () => {
      if (saliendo) return;
      saliendo = true;
      void parar().then(() => process.exit(0));
    });
  }
}

/** Lo que dice `estado`: por el socket si está en marcha, y si no, de su carpeta. */
async function resumen(r: Rutas, pausa: Pausa | null): Promise<string> {
  const vivo = await new Promise<EstadoDelFirmante | null>((bien) => {
    const p = request({ socketPath: r.socket, path: '/estado', timeout: 3_000 }, (res) => {
      let t = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => (t += d));
      res.on('end', () => {
        try {
          bien(JSON.parse(t) as EstadoDelFirmante);
        } catch {
          bien(null);
        }
      });
    });
    p.on('error', () => bien(null));
    p.on('timeout', () => p.destroy());
    p.end();
  });
  const lineas = [vivo ? `En marcha: ${vivo.yo}` : `No contesta nadie en ${r.socket}`];
  if (vivo) {
    lineas.push(`Manda dinero solo a: ${vivo.dueno ?? 'nadie (falta FIRMANTE_DUENO)'}`);
    for (const g of vivo.gasto) lineas.push(`Pagado a otros agentes en 24 h: ${g.lleva} de ${g.tope}`);
    for (const g of vivo.gas) lineas.push(`Gas en 24 h: ${g.lleva} de ${g.tope}`);
    for (const n of vivo.negadas.slice(0, 5)) lineas.push(`${n.grave ? 'ALERTA' : 'No firmado'} · ${n.cuando} · ${n.por}`);
  }
  if (pausa) lineas.push(`EN PAUSA desde ${pausa.desde}: ${pausa.por}`);
  return lineas.join('\n');
}

// Solo al ejecutarlo: las pruebas importan las funciones.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err: unknown) => {
    console.error(`[firmante] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
