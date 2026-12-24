/**
 * Mandar dinero con la red cortándose en el peor momento.
 *
 * El nodo acepta la transferencia y la respuesta no llega. Antes eso era «sin
 * red» y el segundo toque mandaba otra. Aquí se comprueba con un nodo de
 * mentira que solo hay UNA transacción firmada, pase lo que pase.
 */
globalThis.__VITE_ENV__ = { VITE_CHAIN: 'mainnet', VITE_RPC_URL: 'http://rpc.prueba/' };
const dormir = globalThis.setTimeout;
globalThis.setTimeout = (f, ms = 0, ...a) => dormir(f, ms / 100, ...a);

let bien = 0;
let mal = 0;
const dice = (que, cond, detalle = '') => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que, detalle); }
};

const { createWalletClient, http, keccak256, parseTransaction, toBytes } = await import('viem');
const { privateKeyToAccount } = await import('viem/accounts');

/** Lo que hace el nodo con cada envío, en orden; el último se repite. */
let guion = [];
let enviadas = [];
let conocidas = new Set();
let consultaMuerta = false;
const TX = (hash, de) => ({ hash, from: de, to: de, nonce: '0x5', value: '0x1', gas: '0x5208', input: '0x', blockHash: null, blockNumber: null, transactionIndex: null, type: '0x2', chainId: '0x8f', v: '0x0', r: '0x1', s: '0x1', maxFeePerGas: '0x1', maxPriorityFeePerGas: '0x1' });
const cuenta = privateKeyToAccount(keccak256(toBytes('la del móvil')));
globalThis.fetch = async (_u, i) => {
  const q = JSON.parse(i.body);
  const r = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }), { headers: { 'content-type': 'application/json' } });
  const e = (message, code = -32000) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, error: { code, message } }), { headers: { 'content-type': 'application/json' } });
  switch (q.method) {
    case 'eth_chainId': return r('0x8f');
    case 'eth_getTransactionCount': return r('0x5');
    case 'eth_estimateGas': return r('0x5208');
    case 'eth_gasPrice': case 'eth_maxPriorityFeePerGas': return r('0x1');
    case 'eth_getBlockByNumber': return r({ number: '0x1', baseFeePerGas: '0x1', timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x0', transactions: [], hash: `0x${'1'.repeat(64)}`, difficulty: '0x0', size: '0x1', totalDifficulty: '0x0', nonce: null, logsBloom: null });
    case 'eth_getTransactionReceipt': if (consultaMuerta) throw new TypeError('fetch failed'); return r(null);
    case 'eth_getTransactionByHash': if (consultaMuerta) throw new TypeError('fetch failed'); return r(conocidas.has(q.params[0]) ? TX(q.params[0], cuenta.address) : null);
    case 'eth_sendRawTransaction': {
      const cruda = q.params[0];
      const hash = keccak256(cruda);
      enviadas.push({ hash, nonce: parseTransaction(cruda).nonce });
      const paso = guion.length > 1 ? guion.shift() : guion[0];
      if (paso === 'ok') { conocidas.add(hash); return r(hash); }
      if (paso === 'acepta y corta') { conocidas.add(hash); throw new TypeError('fetch failed'); }
      if (paso === 'corta') throw new TypeError('fetch failed');
      return e(paso);
    }
    default: return e('no sé', -32601);
  }
};
const { activeChain } = await import('@/contracts/config');
const { mandarFirmada, QuizaEnviada } = await import('../src/lib/mandarFirmada.ts');
const { hashQuizaEnviado } = await import('@/lib/esperarRecibo');
const cliente = createWalletClient({ account: cuenta, chain: activeChain, transport: http('http://rpc.prueba/') });
const peticion = { to: '0x1111111111111111111111111111111111111111', value: 1n, gas: 21_000n };
const probar = async (pasos, muerta = false) => {
  guion = [...pasos]; enviadas = []; conocidas = new Set(); consultaMuerta = muerta;
  return mandarFirmada(cliente, peticion, activeChain.id, { pausaMs: 50 }).then((hash) => ({ hash }), (err) => ({ err }));
};
const distintas = () => new Set(enviadas.map((x) => x.hash)).size;

console.log('\nmandar con la red cortándose');
let r = await probar(['ok']);
dice('normal: sale a la primera', r.hash === enviadas[0].hash && enviadas.length === 1, String(r.err));
r = await probar(['acepta y corta']);
dice('el nodo la acepta y se corta: se da por mandada', r.hash === enviadas[0].hash, String(r.err));
dice('  y no se ha firmado otra', distintas() === 1);
r = await probar(['corta', 'corta', 'ok']);
dice('se corta antes de llegar: se reenvía LA MISMA', r.hash !== undefined && enviadas.length === 3 && distintas() === 1, `${enviadas.length}`);
r = await probar(['corta', 'already known']);
dice('«already known» es que ya la tiene', r.hash === enviadas[0].hash);
r = await probar(['corta', 'nonce too low'], true);
dice('un «nonce too low» tras un corte puede ser ella misma ya minada: no se da por fallida', r.err instanceof QuizaEnviada && distintas() === 1, String(r.err));
r = await probar(['corta'], true);
dice('sin red del todo: se dice que quizá salió, con su hash', r.err instanceof QuizaEnviada && hashQuizaEnviado(r.err) === enviadas[0].hash && distintas() === 1);
r = await probar(['limit exceeded', 'ok']);
dice('un límite del RPC no es un no', r.hash !== undefined && distintas() === 1);

console.log('\nlo que el nodo rechaza, se rechaza');
r = await probar(['insufficient funds for gas * price + value']);
dice('sin saldo: sale el error, a la primera', r.err !== undefined && !(r.err instanceof QuizaEnviada) && enviadas.length === 1, String(r.err));
r = await probar(['nonce too low']);
dice('otra por delante: también', r.err !== undefined && !(r.err instanceof QuizaEnviada) && enviadas.length === 1);

console.log('\nla hoja de enviar');
const { enviar } = await import('../src/lib/enviar.ts');
guion = ['acepta y corta']; enviadas = []; conocidas = new Set(); consultaMuerta = false;
let s = await enviar({ cuenta, moneda: 'MON', wei: 1n, destino: peticion.to });
dice('un corte tras aceptar: enviada, con su hash', s.ok === true && s.hash === enviadas[0].hash);
guion = ['corta']; enviadas = []; conocidas = new Set(); consultaMuerta = true;
s = await enviar({ cuenta, moneda: 'MON', wei: 1n, destino: peticion.to });
dice('sin saber si salió: se trata como enviada, no como «sin red»', s.ok === true && distintas() === 1, JSON.stringify(s));
guion = ['insufficient funds']; enviadas = []; conocidas = new Set(); consultaMuerta = false;
s = await enviar({ cuenta, moneda: 'MON', wei: 1n, destino: peticion.to });
dice('sin saldo: la pega de siempre', s.ok === false && s.pega === 'noLlega', JSON.stringify(s));

console.log(`\n${mal === 0 ? '✅' : '❌'} ${bien} bien, ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
