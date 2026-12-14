/**
 * Pruebas de `src/ocultar-rpc.ts`: la clave de un RPC de pago no sale en los registros.
 *
 *   npx tsx scripts/test-ocultar-rpc.ts     (o: pnpm test:ocultar-rpc)
 *
 * HERMÉTICO: sin red, sin cadena.
 *
 * El caso real: los agentes y el bot pasan a un RPC de pago (Chainstack), que
 * lleva la clave en la ruta. El bot la imprimía al arrancar y viem la repite en
 * cada error de red («URL: …»), así que acababa en los logs de pm2.
 */

import { HttpRequestError } from 'viem';
import { ocultarRpc, protegerRegistros, rpcVisible } from '../src/ocultar-rpc.js';

let failures = 0;

function check(label: string, condition: boolean, detail = ''): void {
  if (condition) console.log(`✅ ${label}${detail ? `: ${detail}` : ''}`);
  else {
    failures += 1;
    console.error(`❌ ${label}${detail ? ` → ${detail}` : ''}`);
  }
}

// Claves inventadas, con la forma de las de verdad.
const CLAVE_MONAD = '3f9c2a7e5b1d4c8fa06e92b7d3c41f58';
const CLAVE_BASE = 'b81e6d0c9a4f2e7135c8d9a0f6b2e4c7';
const MONAD = `https://monad-mainnet.core.chainstack.com/${CLAVE_MONAD}`;
const BASE = `https://base-mainnet.core.chainstack.com/${CLAVE_BASE}/`;

// ---- rpcVisible: lo que se imprime a propósito ------------------------------
check('un RPC público sale igual', rpcVisible('https://rpc.monad.xyz') === 'https://rpc.monad.xyz', rpcVisible('https://rpc.monad.xyz'));
check('con barra final, igual', rpcVisible('https://rpc.monad.xyz/') === 'https://rpc.monad.xyz');
check('la clave en la ruta no sale', rpcVisible(MONAD) === 'https://monad-mainnet.core.chainstack.com/…', rpcVisible(MONAD));
check('con barra final tampoco', !rpcVisible(BASE).includes(CLAVE_BASE), rpcVisible(BASE));
check('la clave en la consulta no sale', !rpcVisible('https://nodo.example/rpc?apikey=secreta123').includes('secreta123'));
check('usuario y contraseña no salen', !rpcVisible('https://yo:contrasena-larga@nodo.example').includes('contrasena'));
check('sin dirección: «por defecto»', rpcVisible(undefined) === '(por defecto)' && rpcVisible('  ') === '(por defecto)');
check('una dirección rota no se imprime', rpcVisible(`no-es-url/${CLAVE_MONAD}`) === '(dirección no válida)');

// ---- ocultarRpc: tapar en un texto cualquiera -------------------------------
const urls = [MONAD, BASE];
const linea = `RPC: ${MONAD} · Base ${BASE.replace(/\/$/, '')} · ruta suelta /${CLAVE_MONAD}`;
const tapada = ocultarRpc(linea, urls);
check('tapa la dirección entera y la ruta suelta', !tapada.includes(CLAVE_MONAD) && !tapada.includes(CLAVE_BASE), tapada);
check('deja el servidor a la vista', tapada.includes('monad-mainnet.core.chainstack.com/…') && tapada.includes('base-mainnet.core.chainstack.com/…'));
check('un RPC público no cambia nada', ocultarRpc('RPC: https://rpc.monad.xyz', ['https://rpc.monad.xyz']) === 'RPC: https://rpc.monad.xyz');
check('sin direcciones, el texto sale igual', ocultarRpc('hola', [undefined, null, '']) === 'hola');

// ---- protegerRegistros: lo que sale por la consola ---------------------------
// Se captura lo que llega a la consola de verdad, por debajo del filtro.
const capturado: string[] = [];
const reales = { log: console.log, error: console.error, warn: console.warn };
console.log = (...a: unknown[]) => void capturado.push(a.map(String).join(' '));
console.error = (...a: unknown[]) => void capturado.push(a.map(String).join(' '));
console.warn = (...a: unknown[]) => void capturado.push(a.map(String).join(' '));

protegerRegistros(['https://rpc.monad.xyz']);
console.log(`público ${'https://rpc.monad.xyz'}`);
const sinFiltro = capturado.pop() ?? '';

protegerRegistros([MONAD, BASE]);
protegerRegistros([MONAD]); // otra vez: no se envuelve dos veces
console.log(`   RPC: ${MONAD}`);
console.warn('[base] fallo leyendo', BASE);
// El error tal cual lo lanza viem ante un 429: con «URL: …» y la clave dentro.
const errViem = new HttpRequestError({ url: MONAD, status: 429, body: { method: 'eth_getLogs' }, details: 'Too Many Requests' });
console.error(errViem);
console.error(`[index] ${errViem.message}`);
console.error({ cause: { url: BASE } });
const salida = capturado.splice(0);

for (const m of Object.keys(reales) as (keyof typeof reales)[]) console[m] = reales[m];

check('con un RPC público la consola no se toca', sinFiltro === 'público https://rpc.monad.xyz', sinFiltro);
check('llegaron todas las líneas', salida.length === 5, `${salida.length}`);
check('viem sí repite la dirección en su error (lo que se tapa)', errViem.message.includes(CLAVE_MONAD));
check(
  'ninguna línea lleva la clave',
  salida.every((l) => !l.includes(CLAVE_MONAD) && !l.includes(CLAVE_BASE)),
  salida.find((l) => l.includes(CLAVE_MONAD) || l.includes(CLAVE_BASE)) ?? '',
);
check('el error de viem sigue diciendo qué pasó', salida[2]?.includes('429') === true && salida[2]?.includes('monad-mainnet.core.chainstack.com/…') === true);
check('un objeto con la dirección dentro, tapado', salida[4]?.includes('base-mainnet.core.chainstack.com/…') === true, salida[4]);

if (failures > 0) {
  console.error(`\n${failures} prueba(s) fallaron`);
  process.exit(1);
}
console.log('\nTodo bien: la clave del RPC no sale en los registros.');
