/**
 * Cambiar una moneda por otra: lo que se firma y lo que no se puede firmar.
 *
 * Sin red: las respuestas del mercado son de mentira. Lo que se comprueba es lo
 * que protege el dinero —el mínimo, a quién llega, que el permiso sea por la
 * cantidad exacta— y que $PANAL nunca se ofrezca fuera de Monad.
 */
globalThis.__VITE_ENV__ = { VITE_CHAIN: 'mainnet', VITE_RPC_URL: 'http://rpc.prueba/' };
// El idioma, antes de importar: los separadores dependen de él.
const guardado = new Map([['panal:idioma:v1', 'es']]);
globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) };

let bien = 0;
let mal = 0;
const dice = (que, cond, detalle = '') => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que, detalle); }
};
const lanza = (f) => { try { f(); return null; } catch (e) { return e.message; } };

const { decodeFunctionData, getAddress, parseAbi, parseEther, parseUnits, recoverTypedDataAddress } = await import('viem');
const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
const I = await import('@/lib/intercambio');
const { cifras } = await import('../src/lib/formato.ts');
const M = await import('../src/lib/cambioAMedias.ts');

const PANAL = '0x2e2E44e7Fa6178822d4397299f719E89D1A67777';
const USDC = '0x754704Bc059F8C67012fEd69BC8A327a5aafb603';
const cuenta = privateKeyToAccount(generatePrivateKey());
const yo = cuenta.address;
const hasta = 1_800_000_000n;
const router = parseAbi([
  'function multicall(uint256 deadline, bytes[] data) payable',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function selfPermitIfNecessary(address token, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s) payable',
]);
const nad = parseAbi([
  'function buyWithNative((uint256 amountOutMin, address token, address to, uint256 deadline)) payable',
  'function sellToNativeWithPermit((uint256 amountIn, uint256 amountOutMin, uint256 amountAllowance, address token, address to, uint256 deadline, uint8 v, bytes32 r, bytes32 s))',
]);

/** Un mercado de mentira: 1 MON = 9.500 $PANAL y 0,0095 USDC; más cantidad, peor precio. */
const mercado = ({ peor = 0n, sinNivel = [], corte = false } = {}) => {
  const llamadas = [];
  const cuanto = (entra, por, entre) => { const s = (entra * por) / entre; return s - (s * entra * peor) / parseEther('1000000'); };
  return {
    llamadas,
    estimateFeesPerGas: async () => ({ maxFeePerGas: 100_000_000_000n }),
    readContract: async ({ address, args: [token, entra, compra] }) => {
      llamadas.push(['nadfun', address, token, entra, compra]);
      return compra ? cuanto(entra, 9_500n, 1n) : entra / 10_000n;
    },
    simulateContract: async ({ address, args: [{ tokenIn, tokenOut, amountIn, fee }] }) => {
      llamadas.push(['uniswap', address, tokenIn, amountIn, fee]);
      if (corte) throw new Error('fetch failed');
      if (sinNivel.includes(fee)) throw new Error('execution reverted');
      const haciaUsdc = getAddress(tokenOut) === getAddress(USDC);
      const s = haciaUsdc ? (amountIn * 9_500n) / parseEther('1') : (amountIn * parseEther('1')) / 9_800n;
      return { result: [fee === 3000 ? s : (s * 9n) / 10n] };
    },
  };
};

console.log('\n— qué se puede cambiar —');
dice('en Monad: MON, $PANAL y USDC', I.monedasDeCambio(143).join() === 'MON,$PANAL,USDC');
dice('en Base: ETH y USDC, sin $PANAL', I.monedasDeCambio(8453).join() === 'ETH,USDC');
dice('$PANAL en Base no se puede ni pidiéndolo', I.tramosDe(8453, 'ETH', '$PANAL').length === 0 && I.tramosDe(8453, '$PANAL', 'USDC').length === 0);
dice('MON↔$PANAL en nad.fun, MON↔USDC en Uniswap', I.tramosDe(143, 'MON', '$PANAL')[0].casa === 'nadfun' && I.tramosDe(143, 'USDC', 'MON')[0].casa === 'uniswap');
dice('USDC↔$PANAL son dos pasos por MON', I.tramosDe(143, 'USDC', '$PANAL').map((t) => `${t.de}>${t.a}:${t.casa}`).join() === 'USDC>MON:uniswap,MON>$PANAL:nadfun' && I.tramosDe(143, '$PANAL', 'USDC').map((t) => `${t.de}>${t.a}:${t.casa}`).join() === '$PANAL>MON:nadfun,MON>USDC:uniswap');
dice('una moneda por sí misma, no', I.tramosDe(143, 'MON', 'MON').length === 0);

console.log('\n— el precio —');
const q1 = await I.cotizar(mercado(), { cadena: 143, de: 'MON', a: '$PANAL', entra: parseEther('10') });
dice('MON→$PANAL: lo que dice nad.fun, y un 1 % menos de mínimo', q1.sale === parseEther('95000') && q1.minimo === parseEther('94050'), `${q1.sale} ${q1.minimo}`);
dice('un precio plano no mueve nada', q1.impacto === 0, q1.impacto);
const q2 = await I.cotizar(mercado(), { cadena: 143, de: 'MON', a: 'USDC', entra: parseEther('1000') });
dice('MON→USDC: se queda con el mercado que más da', q2.pasos[0].nivel === 3000 && q2.sale === 9_500_000n, `${q2.pasos[0].nivel} ${q2.sale}`);
const q3 = await I.cotizar(mercado(), { cadena: 143, de: 'USDC', a: '$PANAL', entra: parseUnits('9.8', 6) });
dice('dos pasos: el segundo cambia lo que sale del primero', q3.pasos.length === 2 && q3.pasos[1].entra === q3.pasos[0].sale && q3.sale === q3.pasos[1].sale);
dice('y su mínimo cuenta el 1 % de los dos', q3.minimo === (((q3.sale * 99n) / 100n) * 99n) / 100n, `${q3.minimo} ${q3.sale}`);
dice('la comisión de dos pasos es la suma', q3.comision > q1.comision && q3.comision > q2.comision);
const q4 = await I.cotizar(mercado({ peor: 20n }), { cadena: 143, de: 'MON', a: '$PANAL', entra: parseEther('10000') });
dice('una compra enorme dice cuánto empeora el precio', q4.impacto > 0.15 && q4.impacto < 0.25, q4.impacto);
dice('sin mercado en un nivel, vale con los otros', (await I.cotizar(mercado({ sinNivel: [500, 10000] }), { cadena: 143, de: 'MON', a: 'USDC', entra: parseEther('1000') })).pasos[0].nivel === 3000);
const nada = await I.cotizar(mercado({ sinNivel: [500, 3000, 10000] }), { cadena: 143, de: 'MON', a: 'USDC', entra: parseEther('1') }).catch((e) => e);
dice('sin ningún mercado lo dice', nada instanceof I.SinMercado);
const cortada = await I.cotizar(mercado({ corte: true }), { cadena: 143, de: 'MON', a: 'USDC', entra: parseEther('1') }).catch((e) => e);
dice('la red cortada NO es «no hay mercado»', cortada instanceof Error && !(cortada instanceof I.SinMercado));

console.log('\n— lo que se firma —');
const permiso = { v: 27, r: `0x${'11'.repeat(32)}`, s: `0x${'22'.repeat(32)}` };
const compra = I.llamadaDe(q1.pasos[0], { yo, entra: q1.entra, hasta });
const dc = decodeFunctionData({ abi: nad, data: compra.data }).args[0];
dice('comprar $PANAL: va el MON justo, a esta wallet y con mínimo', compra.to === I.NADFUN_ROUTER && compra.value === q1.entra && getAddress(dc.to) === yo && getAddress(dc.token) === getAddress(PANAL) && dc.amountOutMin === q1.minimo && dc.deadline === hasta);
const dePanal = await I.cotizar(mercado(), { cadena: 143, de: '$PANAL', a: 'MON', entra: parseEther('50000') });
const venta = I.llamadaDe(dePanal.pasos[0], { yo, entra: dePanal.entra, hasta, permiso });
const dv = decodeFunctionData({ abi: nad, data: venta.data }).args[0];
dice('vender $PANAL: permiso por la cantidad exacta, sin mandar MON', venta.value === 0n && dv.amountAllowance === dePanal.entra && dv.amountIn === dePanal.entra && getAddress(dv.to) === yo && dv.amountOutMin === dePanal.minimo);
const aUsdc = I.llamadaDe(q2.pasos[0], { yo, entra: q2.entra, hasta });
const m1 = decodeFunctionData({ abi: router, data: aUsdc.data });
const s1 = decodeFunctionData({ abi: router, data: m1.args[1][0] }).args[0];
dice('MON→USDC: el USDC llega a esta wallet, con mínimo y con plazo', aUsdc.to === I.UNISWAP[143].router && aUsdc.value === q2.entra && m1.args[0] === hasta && m1.args[1].length === 1 && getAddress(s1.recipient) === yo && s1.amountOutMinimum === q2.minimo && s1.fee === 3000);
const aMon = I.llamadaDe(q3.pasos[0], { yo, entra: q3.entra, hasta, permiso });
const partes = decodeFunctionData({ abi: router, data: aMon.data }).args[1].map((d) => decodeFunctionData({ abi: router, data: d }));
dice('USDC→MON: permiso exacto, cambio y desenvolver a esta wallet', partes.map((p) => p.functionName).join() === 'selfPermitIfNecessary,exactInputSingle,unwrapWETH9' && partes[0].args[1] === q3.entra && partes[2].args[0] === q3.pasos[0].minimo && getAddress(partes[2].args[1]) === yo && aMon.value === 0n);
dice('en ningún caso hay un `approve`', [compra, venta, aUsdc, aMon].every((l) => !l.data.includes('095ea7b3')));
dice('sin mínimo no se firma', /mínimo/.test(lanza(() => I.llamadaDe({ ...q1.pasos[0], minimo: 0n }, { yo, entra: 1n, hasta })) ?? ''));
dice('sin permiso no se vende', /permiso/.test(lanza(() => I.llamadaDe(dePanal.pasos[0], { yo, entra: 1n, hasta })) ?? ''));

const p = I.permisoDe(dePanal.pasos[0], { yo, entra: dePanal.entra, nonce: 4n, hasta });
dice('el permiso dice a quién, cuánto y hasta cuándo', p.message.spender === I.NADFUN_ROUTER && p.message.value === dePanal.entra && p.message.nonce === 4n && p.message.deadline === hasta && p.domain.chainId === 143 && getAddress(p.domain.verifyingContract) === getAddress(PANAL));
dice('y lo firma esta wallet', (await recoverTypedDataAddress({ ...p, signature: await cuenta.signTypedData(p) })) === yo);
const enBase = I.permisoDe(I.tramosDe(8453, 'USDC', 'ETH')[0], { yo, entra: 1n, nonce: 0n, hasta });
dice('el USDC de Base firma como el de Base', enBase.domain.name === 'USD Coin' && enBase.domain.chainId === 8453 && enBase.message.spender === I.UNISWAP[8453].router);
dice('dar MON no pide permiso', I.permisoDe(q1.pasos[0], { yo, entra: 1n, nonce: 0n, hasta }) === null);

console.log('\n— antes de firmar —');
const r = (o) => I.revisarCambio({ cadena: 143, de: 'MON', entra: parseEther('1'), saldo: parseEther('5'), saldoNativa: parseEther('5'), comision: parseEther('0.1'), ...o });
dice('bien', r({}) === null);
dice('más de lo que hay', r({ entra: parseEther('6') }) === 'no-hay-tanto');
dice('todo el MON no deja para la comisión', r({ entra: parseEther('5') }) === 'deja-gas');
dice('$PANAL sin MON no sale', r({ de: '$PANAL', saldoNativa: 0n }) === 'sin-gas' && r({ de: '$PANAL', saldoNativa: parseEther('0.05') }) === 'sin-gas');
dice('lo que no es un número', r({ entra: null }) === 'cantidad-mala' && r({ entra: 0n }) === 'sin-cantidad');
dice('«Todo» deja para deshacerlo', I.reservaDeCambio(143, parseEther('0.1')) === parseEther('0.3') && I.reservaDeCambio(8453, 1n) > 1n);

console.log('\n— cómo se escribe —');
dice('ni de más ni «0,01» por un sexto de euro', cifras(16_447_784n, 6) === '16,4477' && cifras(parseEther('0.0161234567'), 18) === '0,01612' && cifras(parseEther('188994.279'), 18) === '188.994,27', `${cifras(16_447_784n, 6)} ${cifras(parseEther('0.0161234567'), 18)} ${cifras(parseEther('188994.279'), 18)}`);
dice('lo que se paga, hacia arriba', cifras(parseEther('0.0878431'), 18, true) === '0,08785' && cifras(parseEther('0.0878431'), 18) === '0,08784', cifras(parseEther('0.0878431'), 18, true));
dice('un número redondo no arrastra ceros', cifras(parseEther('100'), 18) === '100' && cifras(1n, 18) === '0,000000000000000001');

console.log('\n— a medias —');
M.apuntarAMedias(yo, { a: '$PANAL', llego: 123n });
dice('se recuerda con la dirección escrita de otra forma', M.leerAMedias(yo.toLowerCase())?.llego === 123n);
dice('al día siguiente, no', M.leerAMedias(yo, Date.now() + 25 * 3_600_000) === null);
M.olvidarAMedias(yo);
dice('y se olvida', M.leerAMedias(yo) === null);
guardado.set(`panal:cambio-a-medias:${yo.toLowerCase()}`, '{"a":"ETH","llego":"-1","ts":1}');
dice('lo guardado roto no rompe nada', M.leerAMedias(yo) === null);

console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
