/**
 * Que la clave de un RPC de pago no acabe en los registros.
 *
 * Los RPC de pago (Chainstack, Alchemy, QuickNode…) llevan la clave DENTRO de
 * la dirección, en la ruta: `https://monad-mainnet.core.chainstack.com/<clave>`.
 * Quien la tenga gasta las peticiones del plan a nuestra costa. El bot la
 * escribía entera al arrancar («RPC: …»), y viem la mete también en sus
 * errores («URL: …»): viem solo tapa usuario:contraseña, no la ruta. Cualquier
 * fallo de red registrado entero la dejaba en los logs de pm2.
 *
 * Aquí hay dos defensas:
 *   - `rpcVisible`: lo que se imprime a propósito sale sin la ruta.
 *   - `protegerRegistros`: envuelve `console.*` y tapa la clave en TODO lo que
 *     se escriba, también en los errores de viem o de cualquier otra librería.
 *
 * Con un RPC público (sin ruta, como rpc.monad.xyz) no cambia nada.
 */

import { format } from 'node:util';

/** Una ruta más corta que esto no es una clave («/», «/rpc», «/v1»). */
const RUTA_MINIMA = 8;

function analizar(url: string): URL | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

/** ¿La dirección lleva algo que pueda ser una clave (ruta larga, consulta o usuario)? */
function llevaClave(u: URL): boolean {
  const ruta = u.pathname.replace(/^\/+|\/+$/g, '');
  return ruta.length > 0 || u.search.length > 1 || u.username !== '' || u.password !== '';
}

/**
 * La dirección de un RPC tal como se puede imprimir: el origen, y «/…» si
 * llevaba ruta, consulta o usuario. `https://rpc.monad.xyz` sale igual;
 * `https://monad-mainnet.core.chainstack.com/abc123` sale
 * `https://monad-mainnet.core.chainstack.com/…`.
 */
export function rpcVisible(url: string | null | undefined): string {
  if (!url?.trim()) return '(por defecto)';
  const u = analizar(url);
  if (!u) return '(dirección no válida)';
  return llevaClave(u) ? `${u.origin}/…` : u.origin;
}

/** Los trozos que hay que tapar de una dirección, del más largo al más corto. */
function trozosSecretos(url: string): { trozo: string; tapado: string }[] {
  const u = analizar(url);
  if (!u || !llevaClave(u)) return [];
  const visible = `${u.origin}/…`;
  const crudo = url.trim();
  const trozos = [
    { trozo: crudo, tapado: visible },
    { trozo: crudo.replace(/\/+$/, ''), tapado: visible },
    { trozo: u.href, tapado: visible },
    { trozo: u.href.replace(/\/+$/, ''), tapado: visible },
  ];
  // La ruta sola, por si la librería la escribe sin el origen.
  const ruta = `${u.pathname}${u.search}`.replace(/\/+$/, '');
  if (ruta.replace(/^\/+/, '').length >= RUTA_MINIMA) trozos.push({ trozo: ruta, tapado: '/…' });
  if (u.password.length >= RUTA_MINIMA) trozos.push({ trozo: u.password, tapado: '…' });
  const unicos = new Map<string, string>();
  for (const { trozo, tapado } of trozos) if (trozo && !unicos.has(trozo)) unicos.set(trozo, tapado);
  return [...unicos].map(([trozo, tapado]) => ({ trozo, tapado })).sort((a, b) => b.trozo.length - a.trozo.length);
}

/** Tapa en `texto` la clave de cada una de estas direcciones. */
export function ocultarRpc(texto: string, urls: readonly (string | null | undefined)[]): string {
  let fuera = texto;
  for (const url of urls) {
    if (!url) continue;
    for (const { trozo, tapado } of trozosSecretos(url)) fuera = fuera.split(trozo).join(tapado);
  }
  return fuera;
}

const METODOS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
const protegidas: string[] = [];
let envuelto = false;

/**
 * Envuelve `console.*` para que nada de lo que se escriba lleve la clave de
 * estos RPC. Se puede llamar más de una vez: las direcciones se suman y la
 * consola se envuelve una sola vez. Sin ninguna dirección con clave, no toca
 * la consola.
 */
export function protegerRegistros(urls: readonly (string | null | undefined)[]): void {
  for (const url of urls) {
    if (url && trozosSecretos(url).length > 0 && !protegidas.includes(url)) protegidas.push(url);
  }
  if (envuelto || protegidas.length === 0) return;
  envuelto = true;
  for (const metodo of METODOS) {
    const original = console[metodo].bind(console);
    console[metodo] = (...args: unknown[]) => {
      if (args.length === 0) return original();
      // `format` es lo que usa la consola por dentro: mismo texto, ya tapado.
      original(ocultarRpc(format(...args), protegidas));
    };
  }
}
