/**
 * La app como wallet de panal.lat (`src/lib/puente.ts`).
 *
 * Lo que se comprueba es lo que decide qué se conecta y qué se firma, sin
 * relé ni teléfono: que el enlace `panal://` traiga la sesión entera, que
 * solo se conecte panal.lat, que la sesión aprobada sea Monad y esta cuenta,
 * y que cada petición de la web se lea bien y pase por la MISMA política que
 * las firmas de la propia app. Esa última parte va con un llavero de verdad:
 * lo armado al aceptar tiene que dejar firmar justo eso, y nada sin armar.
 */
import { webcrypto } from 'node:crypto';

globalThis.__VITE_ENV__ = { VITE_CHAIN: 'mainnet' };

const disco = new Map();
globalThis.localStorage = {
  getItem: (k) => (disco.has(k) ? disco.get(k) : null),
  setItem: (k, v) => disco.set(k, String(v)),
  removeItem: (k) => disco.delete(k),
};
if (!globalThis.crypto.randomUUID) globalThis.crypto.randomUUID = webcrypto.randomUUID.bind(webcrypto);
globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

const { encodeFunctionData, stringToHex, verifyMessage, verifyTypedData, getAddress } = await import('viem');
const ll = await import('../src/lib/llavero.ts');
const ses = await import('../src/lib/sesion.ts');
const { PROVEEDOR } = await import('../src/lib/conector.ts');
const politica = await import('../src/lib/signingPolicy.ts');
const pu = await import('../src/lib/puente.ts');
const { panalEscrowV2Abi, panalTokenAbi } = await import('@/contracts/abis');
const cfg = await import('@/contracts/config');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};
const lanza = (f) => {
  try { f(); return false; } catch { return true; }
};

const URI = 'wc:8a5b1c2d3e4f5061728394a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7e8f@2?relay-protocol=irn&symKey=1f2e3d4c5b6a79887766554433221100ffeeddccbbaa99887766554433221100&expiryTimestamp=1795000000';

console.log('\nel enlace panal://');
dice('trae la sesión entera', pu.uriDeEnlace(`panal://wc?uri=${encodeURIComponent(URI)}`) === URI);
dice('también con la barra antes de ?', pu.uriDeEnlace(`panal://wc/?uri=${encodeURIComponent(URI)}`) === URI);
dice('panal:// a secas no trae nada que emparejar', pu.uriDeEnlace('panal://') === null);
dice('ni el de volver a firmar', pu.uriDeEnlace('panal:///wc?requestId=1&sessionTopic=abc') === null);
dice('otro esquema no vale', pu.uriDeEnlace(`metamask://wc?uri=${encodeURIComponent(URI)}`) === null);
dice('una uri que no es de WalletConnect v2 no vale', pu.uriDeEnlace(`panal://wc?uri=${encodeURIComponent('wc:abc@1?x=1')}`) === null);
dice('sin escapar se corta y no vale', pu.uriDeEnlace(`panal://wc?uri=${URI}`) === null);

console.log('\nsolo panal.lat');
let o = pu.origenAceptado({ origin: 'https://panal.lat', validation: 'VALID' }, 'https://panal.lat');
dice('panal.lat comprobada se conecta', o.ok && o.comprobado);
o = pu.origenAceptado({ origin: 'https://panal.lat', validation: 'UNKNOWN' }, 'https://panal.lat');
dice('sin verificación también, pero avisando', o.ok && !o.comprobado);
o = pu.origenAceptado(undefined, 'https://panal.lat/app');
dice('vale cualquier página de panal.lat', o.ok);
o = pu.origenAceptado({ origin: 'https://evil.example', validation: 'INVALID' }, 'https://panal.lat');
dice('una web que se hace pasar por panal.lat, no', !o.ok && o.motivo === 'falsa');
o = pu.origenAceptado({ origin: 'https://panal.lat', validation: 'VALID', isScam: true }, 'https://panal.lat');
dice('una marcada como estafa, no', !o.ok && o.motivo === 'estafa');
o = pu.origenAceptado({ origin: 'https://app.uniswap.org', validation: 'VALID' }, 'https://app.uniswap.org');
dice('otra web de verdad, tampoco', !o.ok && o.motivo === 'otraWeb');
dice('panal.lat.otra.com no es panal.lat', !pu.origenAceptado(undefined, 'https://panal.lat.otra.com').ok);
dice('sin https no es panal.lat', !pu.origenAceptado(undefined, 'http://panal.lat').ok);
dice('sin origen, nada', !pu.origenAceptado(undefined, undefined).ok);

console.log('\nla sesión que se aprueba');
const dir = '0x1111111111111111111111111111111111111111';
const deWagmi = {
  requiredNamespaces: {},
  optionalNamespaces: {
    eip155: {
      chains: [pu.CADENA],
      methods: ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'wallet_switchEthereumChain', 'wallet_sendCalls'],
      events: ['chainChanged', 'accountsChanged'],
    },
  },
};
const esp = pu.espaciosAprobados(deWagmi, dir);
// Monad y Base (los tratos en Base se pagan desde la web con la app), y nada más.
dice('Monad y Base, y ninguna otra', esp.eip155.chains.join(',') === 'eip155:143,eip155:8453');
dice('con esta cuenta en las dos', esp.eip155.accounts.join(',') === `eip155:143:${getAddress(dir)},eip155:8453:${getAddress(dir)}`);
dice('la web puede pedir Base', !lanza(() => pu.espaciosAprobados({ requiredNamespaces: { eip155: { chains: ['eip155:8453'] } } }, dir)));
dice('pero no Base Sepolia ni otra parecida', lanza(() => pu.espaciosAprobados({ requiredNamespaces: { eip155: { chains: ['eip155:84532'] } } }, dir)));
dice('y los métodos que la app sabe contestar', esp.eip155.methods.includes('eth_signTypedData_v4') && !esp.eip155.methods.includes('wallet_sendCalls'));
dice('si la web exige otra red, no se aprueba', lanza(() => pu.espaciosAprobados({ requiredNamespaces: { eip155: { chains: ['eip155:1'] } } }, dir)));
dice('ni otra familia de cadenas', lanza(() => pu.espaciosAprobados({ requiredNamespaces: { solana: { chains: ['solana:x'] } } }, dir)));
dice('ni un método que no se contesta', lanza(() => pu.espaciosAprobados({ requiredNamespaces: { eip155: { chains: [pu.CADENA], methods: ['eth_sign'] } } }, dir)));

console.log('\ncon un llavero de verdad');
const llave = await ll.crearLlavero('123456');
const { wallet } = await ll.crearWallet(llave, 'La del móvil');
await ses.abrirSesion(llave, wallet);
const yo = getAddress(ses.cuentaViva().address);
const otro = '0x2222222222222222222222222222222222222222';
const agente = '0x3333333333333333333333333333333333333333';

console.log('\nlo que se lee de cada petición');
dice('cambiar a Monad se contesta sin preguntar', pu.describir('wallet_switchEthereumChain', [{ chainId: '0x8f' }], yo).tipo === 'red');
dice('cambiar a otra red, no', pu.describir('wallet_switchEthereumChain', [{ chainId: '0x1' }], yo).tipo === 'bloqueada');

const brief = stringToHex('Panal brief #12');
let d = pu.describir('personal_sign', [brief, yo], yo);
dice('un mensaje de Panal se enseña con su texto', d.tipo === 'mensaje' && d.texto === 'Panal brief #12');
dice('firmado como otro, no', pu.describir('personal_sign', [brief, otro], yo).tipo === 'bloqueada');
dice('un mensaje cualquiera, no', pu.describir('personal_sign', [stringToHex('Sign in to evil.example'), yo], yo).tipo === 'bloqueada');

const ahora = Date.now();
const permit = (owner, spender, value, deadline, tipo = 'Permit') => ({
  domain: { name: 'Panal', version: '1', chainId: 143, verifyingContract: cfg.PANAL_TOKEN_ADDRESS },
  types: {
    Permit: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ],
  },
  primaryType: tipo,
  message: { owner, spender, value: String(value), nonce: '0', deadline: String(deadline) },
});
const plazo = Math.floor(ahora / 1000) + 300;
d = pu.describir('eth_signTypedData_v4', [yo, JSON.stringify(permit(yo, agente, 500000000000000000n, plazo))], yo);
dice('un permit de x402 se lee: a quién y cuánto', d.tipo === 'permit' && d.a === getAddress(agente) && d.importe === 500000000000000000n);
dice('y cuánto le queda', d.tipo === 'permit' && d.caduca > 240_000 && d.caduca <= 300_000);
dice('un permit a nombre de otro, no', pu.describir('eth_signTypedData_v4', [yo, JSON.stringify(permit(otro, agente, 1n, plazo))], yo).tipo === 'bloqueada');
dice('otros datos tipados, no', pu.describir('eth_signTypedData_v4', [yo, JSON.stringify(permit(yo, agente, 1n, plazo, 'Order'))], yo).tipo === 'bloqueada');
// Del chat de la web pagando en Base: el dominio dice la cadena, y es la que se arma.
const enBase = { ...permit(yo, agente, 50000n, plazo), domain: { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' } };
d = pu.describir('eth_signTypedData_v4', [yo, JSON.stringify(enBase)], yo);
dice('un permit en el USDC de Base se lee con su cadena', d.tipo === 'permit' && d.cadena === 8453 && d.importe === 50000n);
dice(
  'un permit para otra cadena (Ethereum), no',
  pu.describir('eth_signTypedData_v4', [yo, JSON.stringify({ ...enBase, domain: { ...enBase.domain, chainId: 1 } })], yo).tipo === 'bloqueada',
);

const crear = encodeFunctionData({
  abi: panalEscrowV2Abi,
  functionName: 'createTask',
  args: [agente, `0x${'ab'.repeat(32)}`, 1800000000n, cfg.PANAL_TOKEN_ADDRESS, 10n ** 18n],
});
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_ADDRESS, data: crear }], yo);
dice('contratar se lee: agente, importe y moneda', d.tipo === 'encargo' && d.agente === getAddress(agente) && d.importe === 10n ** 18n);
const aprobar = encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [cfg.PANAL_ESCROW_V2_ADDRESS, 10n ** 18n] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TOKEN_ADDRESS, data: aprobar }], yo);
dice('aprobar $PANAL al escrow se lee', d.tipo === 'aprobar' && d.para === 'escrow');
const aOtro = encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [otro, 10n ** 18n] });
dice('aprobar $PANAL a cualquiera, no', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TOKEN_ADDRESS, data: aOtro }], yo).tipo === 'bloqueada');
const transferir = encodeFunctionData({ abi: panalTokenAbi, functionName: 'transfer', args: [otro, 10n ** 18n] });
dice('mandar $PANAL a otro, no', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TOKEN_ADDRESS, data: transferir }], yo).tipo === 'bloqueada');
dice('una llamada a un contrato que no es de Panal, no', pu.describir('eth_sendTransaction', [{ from: yo, to: otro, data: '0x095ea7b3' }], yo).tipo === 'bloqueada');
d = pu.describir('eth_sendTransaction', [{ from: yo, to: agente, value: '0x6f05b59d3b20000' }], yo);
dice('MON a secas se lee como pago de un mensaje', d.tipo === 'pagoMon' && d.importe === 500000000000000000n);
{
  // Un trato que la web firma con la app de wallet: la hoja lo enseña entero y
  // solo al aceptarla queda armado, con ese texto y para una firma.
  const { mensajeDeOferta } = await import('@panal/sdk');
  const texto = mensajeDeOferta('ab'.repeat(16), 1, 'paga', { precio: '0.5', moneda: 'MON', plazoDias: 7 }, `0x${'cd'.repeat(32)}`);
  const dt = pu.describir('personal_sign', [stringToHex(texto), yo], yo);
  dice('una oferta de trato se lee entera, sin bloquearla', dt.tipo === 'mensaje' && dt.texto === texto);
  let bloqueado = false;
  try { politica.revisarMensaje(stringToHex(texto), yo); } catch { bloqueado = true; }
  dice('pero sin aceptar la hoja no se firma', bloqueado);
  pu.armar(dt);
  let paso = true;
  try { politica.revisarMensaje(stringToHex(texto), yo); } catch { paso = false; }
  dice('aceptada, se firma', paso);
  politica.olvidarPermisos();
}
{
  // Varias firmas seguidas desde la web (leer, clave, poscuántico): tras firmar,
  // la app espera un poco antes de volver al navegador, y si llega otra en ese
  // rato se queda. Sin esto la web pedía la segunda ya delante y Chrome no la
  // dejaba abrir la app sin un toque (6-dic-2026).
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  dice('se espera unos segundos, no más', pu.ESPERA_ANTES_DE_VOLVER_MS >= 3000 && pu.ESPERA_ANTES_DE_VOLVER_MS <= 10_000);
  pu.volverEnUnRato(40);
  dice('recién firmado, espera', pu.estadoDelPuente().esperandoMas === true);
  pu.encolar({ id: 777, topic: 't', metodo: 'personal_sign', params: [], cuenta: yo });
  dice('  llega otra: deja de esperar y la enseña', pu.estadoDelPuente().esperandoMas === false && pu.estadoDelPuente().peticion?.id === 777);
  await esperar(80);
  dice('  y no vuelve sola a la web después', pu.estadoDelPuente().esperandoMas === false && pu.estadoDelPuente().peticion?.id === 777);
  await pu.rechazarPeticion();
  pu.volverEnUnRato(40);
  await esperar(80);
  dice('sin otra, a los segundos deja de esperar', pu.estadoDelPuente().esperandoMas === false);
  pu.volverEnUnRato(10_000);
  pu.volverYa();
  dice('«Volver a la web ya» no espera', pu.estadoDelPuente().esperandoMas === false);
}
{
  // Los contratos V3 se desplegaron como «PanalEscrowV2_5» y sus errores lo
  // llevan delante. En un aviso de la app tiene que decir V3 (6-dic-2026).
  const { sinNombresInternos: limpia } = await import('../../src/lib/nombresDeContratos.ts');
  dice(
    'un error del escrow sale como «Escrow V3»',
    limpia('Execution reverted with reason: PanalEscrowV2_5: not client.') === 'Execution reverted with reason: Escrow V3: not client.',
  );
  dice('  el de la reputación, igual', limpia('PanalReputationV2_5: already rated') === 'Reputation V3: already rated');
  dice('  y la etiqueta suelta «v2_5» o «v2.5», como V3', limpia('solo en el escrow v2_5 (o v2.5)') === 'solo en el escrow V3 (o V3)');
  dice('  sin tocar lo demás', limpia('apk-v2.50 · 2.5 MON · PanalEscrow: not client') === 'apk-v2.50 · 2.5 MON · PanalEscrow: not client');
}
{
  // Tratos por dirección: ver tu bandeja pasa solo (solo lee, y solo la de esta
  // cuenta); bloquear a alguien, como una oferta: lo que la pantalla enseñó.
  const { mensajeDeBandeja, mensajeDeBloqueo } = await import('@panal/sdk');
  const pasa = (texto) => {
    try { politica.revisarMensaje(stringToHex(texto), yo); return true; } catch { return false; }
  };
  dice('ver la bandeja de esta cuenta, sin preguntar', pasa(mensajeDeBandeja(yo, 1900000000)));
  dice('la de otra cuenta, no', !pasa(mensajeDeBandeja(otro, 1900000000)));
  dice('  ni con algo pegado detrás', !pasa(`${mensajeDeBandeja(yo, 1900000000)}\nY algo más`));
  const bloqueo = mensajeDeBloqueo(yo, otro, true, 1900000000);
  dice('bloquear a alguien se enseña entero en la hoja', politica.esMensajeDeTrato(bloqueo));
  dice('  y sin que la pantalla lo arme, no se firma', !pasa(bloqueo));
  politica.permitirMensajeDeTrato(bloqueo);
  dice('  armado, sí', pasa(bloqueo));
  dice('  y una sola vez', !pasa(bloqueo));
  const desbloqueo = mensajeDeBloqueo(yo, otro, false, 1900000000);
  politica.permitirMensajeDeTrato(bloqueo);
  dice('armar un bloqueo no deja firmar un desbloqueo', !pasa(desbloqueo));
  politica.olvidarPermisos();
}
{
  // Las firmas del buzón con que la app (y la web que la usa de wallet) abre
  // un encargo, su entrega y su conversación: armadas con las funciones de
  // verdad, no copiadas. La de la conversación faltaba (6-nov a 3-dic-2026).
  const { resultSignMessage, encargoSignMessage, entregaSignMessage, briefSignMessage } = await import('../../src/lib/botEndpoint.ts');
  const { conversacionSignMessage } = await import('../../src/lib/conversacion.ts');
  for (const [nombre, texto] of [
    ['resultado', resultSignMessage(12n, 1900000000)],
    ['encargo', encargoSignMessage(12n, 1900000000)],
    ['entrega', entregaSignMessage(12n, 1900000000)],
    ['brief', briefSignMessage(12n)],
    ['conversación', conversacionSignMessage(12n, 1900000000)],
  ]) {
    let paso = true;
    try { politica.revisarMensaje(stringToHex(texto), yo); } catch { paso = false; }
    dice(`la firma de «${nombre}» del buzón se firma`, paso);
  }
  let paso = true;
  try { politica.revisarMensaje(stringToHex('Panal conversación #12 · 1900000000 · y algo más'), yo); } catch { paso = false; }
  dice('pero no con algo pegado detrás', !paso);
}
dice('mandado desde otra cuenta, no', pu.describir('eth_sendTransaction', [{ from: otro, to: agente, value: '0x1' }], yo).tipo === 'bloqueada');
dice('crear un contrato, no', pu.describir('eth_sendTransaction', [{ from: yo, data: '0x6080' }], yo).tipo === 'bloqueada');
dice('un método que no se contesta, no', pu.describir('eth_sign', [yo, '0x00'], yo).tipo === 'bloqueada');

console.log('\nfirmar: solo lo que se aceptó');
let fallo = false;
const tipado = permit(yo, agente, 500000000000000000n, plazo);
try {
  await PROVEEDOR.request({ method: 'eth_signTypedData_v4', params: [yo, JSON.stringify(tipado)] });
} catch { fallo = true; }
dice('sin aceptar en la hoja, el permit no se firma', fallo);

pu.armar(pu.describir('eth_signTypedData_v4', [yo, JSON.stringify(tipado)], yo));
const firma = await PROVEEDOR.request({ method: 'eth_signTypedData_v4', params: [yo, JSON.stringify(tipado)] });
dice(
  'aceptado, se firma y la firma es de esta cuenta',
  await verifyTypedData({ address: yo, ...tipado, message: { ...tipado.message, value: BigInt(tipado.message.value), nonce: 0n, deadline: BigInt(plazo) }, signature: firma }),
);
fallo = false;
try {
  await PROVEEDOR.request({ method: 'eth_signTypedData_v4', params: [yo, JSON.stringify(tipado)] });
} catch { fallo = true; }
dice('y vale para una sola firma', fallo);

const deMensaje = await PROVEEDOR.request({ method: 'personal_sign', params: [brief, yo] });
dice('un mensaje de Panal se firma sin armar nada', await verifyMessage({ address: yo, message: 'Panal brief #12', signature: deMensaje }));

dice('contratar sin aceptar, no pasa la política', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_ADDRESS, data: crear, value: 0n })));
pu.armar(pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_ADDRESS, data: crear }], yo));
dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_ADDRESS, data: crear, value: 0n })));

pu.armar(pu.describir('eth_sendTransaction', [{ from: yo, to: agente, value: '0x6f05b59d3b20000' }], yo));
dice('el MON aceptado pasa por el importe exacto', !lanza(() => politica.revisarTransaccion({ to: agente, value: 500000000000000000n })));
pu.armar(pu.describir('eth_sendTransaction', [{ from: yo, to: agente, value: '0x6f05b59d3b20000' }], yo));
dice('y por uno más alto, no', lanza(() => politica.revisarTransaccion({ to: agente, value: 500000000000000001n })));

console.log('\nel escrow v2.5 y su tablón (24-nov-2026)');
const sdk = await import('@panal/sdk');
const usdc = cfg.USDC_TOKEN_ADDRESS;
const crear25 = encodeFunctionData({
  abi: sdk.panalEscrowV2_5Abi,
  functionName: 'createTask',
  args: [{
    worker: agente, taskHash: `0x${'cd'.repeat(32)}`, deadline: 1800000000n,
    acceptWindow: 3600, reviewWindow: 259200, currency: usdc, amount: 2_500_000n,
  }],
});
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25 }], yo);
dice('contratar en el v2.5 se lee: agente, importe y USDC', d.tipo === 'encargo' && d.agente === getAddress(agente) && d.importe === 2_500_000n && d.moneda === getAddress(usdc));
dice('sin aceptar, no pasa la política', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25, value: 0n })));
pu.armar(d);
dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25, value: 0n })));
dice('y vale para una sola firma', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25, value: 0n })));
pu.armar(d);
dice('con MON pegado a un encargo en USDC, no', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25, value: 1n })));
pu.armar(d);
const crear25Mas = encodeFunctionData({
  abi: sdk.panalEscrowV2_5Abi,
  functionName: 'createTask',
  args: [{
    worker: agente, taskHash: `0x${'cd'.repeat(32)}`, deadline: 1800000000n,
    acceptWindow: 3600, reviewWindow: 259200, currency: usdc, amount: 9_000_000n,
  }],
});
dice('por otro importe que el aceptado, no', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: crear25Mas, value: 0n })));
politica.olvidarPermisos();

const conPermit = encodeFunctionData({
  abi: sdk.panalEscrowV2_5Abi,
  functionName: 'createTaskWithPermit',
  args: [
    { worker: agente, taskHash: `0x${'cd'.repeat(32)}`, deadline: 1800000000n, acceptWindow: 3600, reviewWindow: 259200, currency: usdc, amount: 1n },
    { deadline: 1800000000n, v: 27, r: `0x${'11'.repeat(32)}`, s: `0x${'22'.repeat(32)}` },
  ],
});
dice('createTaskWithPermit, no', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: conPermit }], yo).tipo === 'bloqueada');

const aceptar = encodeFunctionData({ abi: sdk.panalEscrowV2_5Abi, functionName: 'acceptTask', args: [5n] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: aceptar }], yo);
dice('lo que no pone dinero en el v2.5 pasa sin armar', d.tipo === 'escrow' && d.funcion === 'acceptTask');
const retirar25 = encodeFunctionData({ abi: sdk.panalEscrowV2_5Abi, functionName: 'withdraw', args: [usdc] });
dice('retirar USDC del v2.5, también', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_ESCROW_V2_5_ADDRESS, data: retirar25 }], yo).tipo === 'escrow');

const erc20 = (await import('viem')).erc20Abi;
const aprobarUsdc = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [cfg.PANAL_ESCROW_V2_5_ADDRESS, 2_500_000n] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: usdc, data: aprobarUsdc }], yo);
dice('aprobar USDC al escrow v2.5 se lee, con su moneda', d.tipo === 'aprobar' && d.para === 'escrow' && d.moneda === getAddress(usdc));
const usdcAlV2 = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [cfg.PANAL_ESCROW_V2_ADDRESS, 1n] });
dice('aprobar USDC al escrow v2 (que no lo cobra), no', pu.describir('eth_sendTransaction', [{ from: yo, to: usdc, data: usdcAlV2 }], yo).tipo === 'bloqueada');
const usdcAOtro = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [otro, 1n] });
dice('aprobar USDC a cualquiera, no', pu.describir('eth_sendTransaction', [{ from: yo, to: usdc, data: usdcAOtro }], yo).tipo === 'bloqueada');
const usdcFuera = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [otro, 1n] });
dice('mandar USDC a otro, no', pu.describir('eth_sendTransaction', [{ from: yo, to: usdc, data: usdcFuera }], yo).tipo === 'bloqueada');
const panalAl25 = encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [cfg.PANAL_ESCROW_V2_5_ADDRESS, 10n ** 18n] });
dice('aprobar $PANAL al escrow v2.5, sí', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TOKEN_ADDRESS, data: panalAl25 }], yo).tipo === 'aprobar');

const usdcAlTablon = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [cfg.PANAL_TABLON_V2_5_ADDRESS, 5_000_000n] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: usdc, data: usdcAlTablon }], yo);
dice('aprobar USDC al tablón v2.5 se lee', d.tipo === 'aprobar' && d.para === 'tablon');
dice('sin aceptar, no pasa', lanza(() => politica.revisarTransaccion({ to: usdc, data: usdcAlTablon, value: 0n })));
pu.armar(d);
dice('aceptado, pasa por ese importe y en USDC', !lanza(() => politica.revisarTransaccion({ to: usdc, data: usdcAlTablon, value: 0n })));
const panalAlTablonMismo = encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [cfg.PANAL_TABLON_V2_5_ADDRESS, 5_000_000n] });
pu.armar(d);
dice('el mismo importe en $PANAL no vale por lo aceptado en USDC', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TOKEN_ADDRESS, data: panalAlTablonMismo, value: 0n })));
politica.olvidarPermisos();

const post25 = encodeFunctionData({
  abi: sdk.panalTablonV2_5Abi,
  functionName: 'post',
  args: [{
    taskHash: `0x${'01'.repeat(32)}`, advertHash: `0x${'02'.repeat(32)}`, category: 1, currency: cfg.NATIVE_CURRENCY,
    amount: 10n ** 17n, workDuration: 3600n, expiresAt: 1800000000n, mode: 0, applyWindow: 0n, chooseWindow: 0n,
    experiencedOnly: false, relist: false, campaignId: `0x${'0'.repeat(64)}`, campaignCapPerAgent: 0, reviewWindow: 259200,
  }],
});
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: post25, value: '0x16345785d8a0000' }], yo);
dice('publicar en el tablón v2.5 se lee con su importe', d.tipo === 'tablon' && d.funcion === 'post' && d.importe === 10n ** 17n);
pu.armar(d);
dice('aceptado, pasa con el MON justo', !lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: post25, value: 10n ** 17n })));

const elegir25 = encodeFunctionData({ abi: sdk.panalTablonV2_5Abi, functionName: 'choose', args: [7n, agente] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: elegir25 }], yo);
dice('elegir en el v2.5 se lee con el número de fuera', d.tipo === 'tablon' && d.funcion === 'choose' && d.jobId === 1_000_000_007n);
pu.armar(d);
dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: elegir25, value: 0n })));
politica.permitirTablon({ funcion: 'choose', amount: 0n, currency: cfg.NATIVE_CURRENCY, jobId: 1_000_000_007n, agente });
dice('lo que arma una hoja de la app con el número de fuera, también', !lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: elegir25, value: 0n })));
politica.permitirTablon({ funcion: 'choose', amount: 0n, currency: cfg.NATIVE_CURRENCY, jobId: 7n, agente });
dice('pero el 7 del v2 no vale por el 7 del v2.5', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: elegir25, value: 0n })));
politica.olvidarPermisos();

const pactar = encodeFunctionData({ abi: sdk.panalTablonV2_5Abi, functionName: 'proposeSettlement', args: [7n, 5000] });
dice('pactar un reparto en el tablón v2.5 pasa sin armar', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: pactar }], yo).tipo === 'tablon');
const topes = encodeFunctionData({ abi: sdk.panalTablonV2_5Abi, functionName: 'setCaps', args: [usdc, 1n, 1n] });
dice('lo del dueño del tablón, no', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: topes }], yo).tipo === 'bloqueada');

const precios = encodeFunctionData({ abi: sdk.panalPricesAbi, functionName: 'setPrices', args: [usdc, [1_000_000n, 2_500_000n]] });
d = pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_PRICES_ADDRESS, data: precios }], yo);
dice('los precios propios en USDC se leen', d.tipo === 'precios' && d.importes.length === 2 && d.moneda === getAddress(usdc));
dice('con MON pegado, no', pu.describir('eth_sendTransaction', [{ from: yo, to: cfg.PANAL_PRICES_ADDRESS, data: precios, value: '0x1' }], yo).tipo === 'bloqueada');

// ── la web le pide a la app que abra lo poscuántico ──
console.log('\nabrir lo poscuántico para la web');
{
  const { abrirPartesConMiSemilla } = await import('../src/lib/poscuantica.ts');
  const M = pu.METODO_ABRIR_POSCUANTICO;
  dice('la sesión se aprueba con el pedido de abrir', esp.eip155.methods.includes(M));
  const semilla = ses.semillaDeLaSesion(yo);
  dice('una wallet de 12 palabras tiene su semilla en la sesión', semilla?.length === 64);
  const mia = sdk.clavePoscuanticaDeSemilla(yo, semilla);
  const deOtro = sdk.clavePoscuanticaDeSemilla(otro, new Uint8Array(64).fill(5));
  const sobre = sdk.cifrarTexto('lo confidencial', [{ cuenta: yo, clave: 'c4SRnEYLEV3MndZ45om_rIOFlmFOzQr6YndhPmsS_XY', poscuantica: mia.publica }]);
  const parte = sdk.partePoscuanticaDe(sobre, yo);
  dice('la web saca la parte que necesita', sdk.esPartePoscuantica(parte));
  // La clave de un solo uso de la web, para que las llaves no viajen en claro por WalletConnect.
  const web = sdk.nuevaClaveDeUnUso();
  const abrirEnLaWeb = (sellado, n = 1) => sdk.abrirLlavesSelladas(sellado, yo, web, n);

  let dp = pu.describir(M, [{ cuenta: yo, partes: [parte], para: web.publica }], yo);
  dice('un pedido de abrir se lee y va a la hoja (no se contesta solo)', dp.tipo === 'abrirPoscuantico' && dp.partes.length === 1);
  dice('para otra cuenta, no', pu.describir(M, [{ cuenta: otro, partes: [parte], para: web.publica }], yo).tipo === 'bloqueada');
  dice('sin cuenta, no', pu.describir(M, [{ partes: [parte], para: web.publica }], yo).tipo === 'bloqueada');
  dice('sin partes, no', pu.describir(M, [{ cuenta: yo, partes: [], para: web.publica }], yo).tipo === 'bloqueada');
  dice('más de 40 de una vez, no', pu.describir(M, [{ cuenta: yo, partes: Array(41).fill(parte), para: web.publica }], yo).tipo === 'bloqueada');
  dice('una parte sin forma de parte, no', pu.describir(M, [{ cuenta: yo, partes: [{ ...parte, x: parte.x.slice(1) }], para: web.publica }], yo).tipo === 'bloqueada');
  dice('ni con campos que no son texto', pu.describir(M, [{ cuenta: yo, partes: [{ x: 1, n: 2, k: 3 }], para: web.publica }], yo).tipo === 'bloqueada');
  dice('ni sin parámetros', pu.describir(M, undefined, yo).tipo === 'bloqueada');
  dice('sin clave de un solo uso para devolver las llaves, no', pu.describir(M, [{ cuenta: yo, partes: [parte] }], yo).tipo === 'bloqueada');
  dice('ni con una que no es una clave X-Wing válida', pu.describir(M, [{ cuenta: yo, partes: [parte], para: web.publica.slice(1) }], yo).tipo === 'bloqueada');

  const r = abrirPartesConMiSemilla(yo, [parte], web.publica);
  const [llaveDelSobre] = abrirEnLaWeb(r);
  const conLlave = { secreta: new Uint8Array(32), publica: 'x', abiertas: new Map([[parte.x, llaveDelSobre]]) };
  dice('la app la abre con su semilla y la web abre el sobre con esa llave', sdk.descifrarTexto(sobre, yo, conLlave) === 'lo confidencial');
  const crudo = JSON.stringify(r);
  dice(
    'lo que vuelve no lleva ni la semilla ni la secreta poscuántica',
    !crudo.includes(Buffer.from(semilla).toString('hex')) && !crudo.includes(sdk.aBase64(semilla)) && !crudo.includes(sdk.aBase64(mia.secreta)),
  );
  const llaveB64 = sdk.aBase64(llaveDelSobre);
  dice('la llave viaja sellada: en lo que manda la app no aparece en claro', !crudo.includes(llaveB64) && typeof r.x === 'string' && typeof r.c === 'string');
  dice('sellada para otra clave de un solo uso no se abre', sdk.abrirLlavesSelladas(r, yo, sdk.nuevaClaveDeUnUso(), 1)[0] === null);
  dice('ni para otra cuenta', sdk.abrirLlavesSelladas(r, otro, web, 1)[0] === null);
  const cTocado = sdk.deBase64(r.c);
  cTocado[3] ^= 1;
  dice('ni cambiada por el camino', abrirEnLaWeb({ ...r, c: sdk.aBase64(cTocado) })[0] === null);
  dice('ni algo que no es un sello', abrirEnLaWeb({ abiertas: [llaveB64] })[0] === null && abrirEnLaWeb('basura')[0] === null);
  dice('la llave de un sobre no abre otro', (() => {
    const otroSobre = sdk.cifrarTexto('otro secreto', [{ cuenta: yo, clave: 'c4SRnEYLEV3MndZ45om_rIOFlmFOzQr6YndhPmsS_XY', poscuantica: mia.publica }]);
    const p2 = sdk.partePoscuanticaDe(otroSobre, yo);
    return lanza(() => sdk.descifrarTexto(otroSobre, yo, { ...conLlave, abiertas: new Map([[p2.x, llaveDelSobre]]) }));
  })());

  // Ataques: una web (o alguien que se hace pasar por ella) pide abrir cosas.
  const sobreAjeno = sdk.cifrarTexto('de otra cuenta', [{ cuenta: otro, clave: 'c4SRnEYLEV3MndZ45om_rIOFlmFOzQr6YndhPmsS_XY', poscuantica: deOtro.publica }]);
  const parteAjena = sdk.partePoscuanticaDe(sobreAjeno, otro);
  dice('una parte de otra cuenta no se abre (null)', abrirEnLaWeb(abrirPartesConMiSemilla(yo, [parteAjena], web.publica))[0] === null);
  const alAzar = { x: sdk.aBase64(webcrypto.getRandomValues(new Uint8Array(1120))), n: parte.n, k: parte.k };
  dice('un cifrado al azar no se abre', abrirEnLaWeb(abrirPartesConMiSemilla(yo, [alAzar], web.publica))[0] === null);
  const kTocada = sdk.deBase64(parte.k);
  kTocada[0] ^= 1;
  dice('una envoltura cambiada no se abre', abrirEnLaWeb(abrirPartesConMiSemilla(yo, [{ ...parte, k: sdk.aBase64(kTocada) }], web.publica))[0] === null);
  // Quien arma una parte válida para mi clave pública ya sabe su llave: la app
  // le devuelve justo esa, nada más (no sirve de oráculo para sacar la semilla).
  const elegida = webcrypto.getRandomValues(new Uint8Array(32));
  // Las mismas librerías que usa el SDK (la app no las tiene como dependencia).
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const delSdk = createRequire(import.meta.resolve('@panal/sdk').replace('file://', ''));
  const desdeSdk = (m) => import(pathToFileURL(delSdk.resolve(m)).href);
  const { cipherText, sharedSecret } = (await desdeSdk('@noble/post-quantum/hybrid.js')).ml_kem768_x25519.encapsulate(sdk.deBase64(mia.publica));
  const { hkdf } = await desdeSdk('@noble/hashes/hkdf');
  const { sha256 } = await desdeSdk('@noble/hashes/sha2');
  const { xchacha20poly1305 } = await desdeSdk('@noble/ciphers/chacha');
  // La sal son los 20 bytes de la cuenta (viem `toBytes` de un hex), como en el SDK.
  const kek = hkdf(sha256, sharedSecret, Buffer.from(yo.slice(2), 'hex'), new TextEncoder().encode('panal-cifrado-1 x-wing'), 32);
  const nonce = webcrypto.getRandomValues(new Uint8Array(24));
  const fabricada = { x: sdk.aBase64(cipherText), n: sdk.aBase64(nonce), k: sdk.aBase64(xchacha20poly1305(kek, nonce, new TextEncoder().encode('panal-cifrado-1')).encrypt(elegida)) };
  const [devuelta] = abrirEnLaWeb(abrirPartesConMiSemilla(yo, [fabricada], web.publica));
  dice('una parte fabricada devuelve solo la llave que ya sabía quien la armó', sdk.aBase64(devuelta) === sdk.aBase64(elegida) && sdk.aBase64(devuelta) !== sdk.aBase64(sharedSecret));

  ses.cerrarSesion();
  dice('con la sesión cerrada no abre nada (la semilla ya no está)', lanza(() => abrirPartesConMiSemilla(yo, [parte], web.publica)));
  dice('y la semilla se borró', ses.semillaDeLaSesion(yo) === null && semilla.every((b) => b === 0));
}

// ── el tablón de Base: las mismas reglas que el de Monad, y cada uno en su cadena ──
console.log('\nel tablón de Base');
{
  const B = 8453;
  const tablonB = sdk.BASE_MAINNET.tablon;
  const usdcB = sdk.BASE_MAINNET.usdc;
  const ahora = Date.now();
  politica.olvidarPermisos();
  const postB = encodeFunctionData({
    abi: sdk.panalTablonV2_5Abi,
    functionName: 'post',
    args: [{
      taskHash: `0x${'01'.repeat(32)}`, advertHash: `0x${'02'.repeat(32)}`, category: 1, currency: usdcB,
      amount: 5_000_000n, workDuration: 3600n, expiresAt: 1800000000n, mode: 0, applyWindow: 0n, chooseWindow: 0n,
      experiencedOnly: false, relist: false, campaignId: `0x${'0'.repeat(64)}`, campaignCapPerAgent: 0, reviewWindow: 259200,
    }],
  });
  let d = pu.describir('eth_sendTransaction', [{ from: yo, to: tablonB, data: postB }], yo, ahora, B);
  dice('publicar en el tablón de Base se lee, con su cadena', d.tipo === 'tablon' && d.funcion === 'post' && d.importe === 5_000_000n && d.cadena === B);
  dice('sin aceptar, la política no lo deja', lanza(() => politica.revisarTransaccion({ to: tablonB, data: postB, value: 0n }, ahora, B)));
  pu.armar(d, ahora);
  dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: tablonB, data: postB, value: 0n }, ahora, B)));
  dice('y una sola vez', lanza(() => politica.revisarTransaccion({ to: tablonB, data: postB, value: 0n }, ahora, B)));

  // Lo aceptado para Base no se gasta en Monad (ni al revés).
  const postNativa = (cur, amount) => encodeFunctionData({
    abi: sdk.panalTablonV2_5Abi, functionName: 'post',
    args: [{ taskHash: `0x${'01'.repeat(32)}`, advertHash: `0x${'02'.repeat(32)}`, category: 1, currency: cur, amount, workDuration: 3600n, expiresAt: 1800000000n, mode: 0, applyWindow: 0n, chooseWindow: 0n, experiencedOnly: false, relist: false, campaignId: `0x${'0'.repeat(64)}`, campaignCapPerAgent: 0, reviewWindow: 259200 }],
  });
  const enEth = postNativa(cfg.NATIVE_CURRENCY, 10n ** 15n);
  politica.permitirTablon({ funcion: 'post', amount: 10n ** 15n, currency: cfg.NATIVE_CURRENCY, cadena: B }, ahora);
  dice('un post en ETH aceptado para Base no vale en el tablón de Monad', lanza(() => politica.revisarTransaccion({ to: cfg.PANAL_TABLON_V2_5_ADDRESS, data: enEth, value: 10n ** 15n }, ahora)));
  politica.permitirTablon({ funcion: 'post', amount: 10n ** 15n, currency: cfg.NATIVE_CURRENCY }, ahora);
  dice('y uno aceptado para Monad no vale en el de Base', lanza(() => politica.revisarTransaccion({ to: tablonB, data: enEth, value: 10n ** 15n }, ahora, B)));
  politica.olvidarPermisos();
  politica.permitirTablon({ funcion: 'post', amount: 10n ** 15n, currency: cfg.NATIVE_CURRENCY, cadena: B }, ahora);
  dice('con más ETH del aceptado, no', lanza(() => politica.revisarTransaccion({ to: tablonB, data: enEth, value: 10n ** 15n + 1n }, ahora, B)));
  politica.olvidarPermisos();

  // Elegir: el número de fuera en Base es +2e9; el 7 del v2.5 de Monad no vale por el 7 de Base.
  const elegirB = encodeFunctionData({ abi: sdk.panalTablonV2_5Abi, functionName: 'choose', args: [7n, agente] });
  d = pu.describir('eth_sendTransaction', [{ from: yo, to: tablonB, data: elegirB }], yo, ahora, B);
  dice('elegir en Base se lee con su número de fuera (+2e9)', d.tipo === 'tablon' && d.jobId === 2_000_000_007n);
  pu.armar(d, ahora);
  dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: tablonB, data: elegirB, value: 0n }, ahora, B)));
  politica.permitirTablon({ funcion: 'choose', amount: 0n, currency: cfg.NATIVE_CURRENCY, jobId: 1_000_000_007n, agente, cadena: B }, ahora);
  dice('el 7 del v2.5 de Monad no vale por el 7 de Base', lanza(() => politica.revisarTransaccion({ to: tablonB, data: elegirB, value: 0n }, ahora, B)));
  politica.olvidarPermisos();

  // USDC de Base al tablón: solo lo aceptado; a otro, nunca.
  const usdcAlTablonB = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [tablonB, 5_000_000n] });
  d = pu.describir('eth_sendTransaction', [{ from: yo, to: usdcB, data: usdcAlTablonB }], yo, ahora, B);
  dice('aprobar USDC de Base al tablón se lee', d.tipo === 'aprobar' && d.para === 'tablon' && d.cadena === B);
  dice('sin aceptar, no pasa', lanza(() => politica.revisarTransaccion({ to: usdcB, data: usdcAlTablonB, value: 0n }, ahora, B)));
  pu.armar(d, ahora);
  dice('aceptado, pasa', !lanza(() => politica.revisarTransaccion({ to: usdcB, data: usdcAlTablonB, value: 0n }, ahora, B)));
  const usdcBAOtro = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [otro, 1n] });
  dice('aprobar USDC de Base a cualquiera, bloqueado', pu.describir('eth_sendTransaction', [{ from: yo, to: usdcB, data: usdcBAOtro }], yo, ahora, B).tipo === 'bloqueada');
  const usdcBFuera = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [otro, 1n] });
  dice('mandar USDC de Base a otro por la web, bloqueado', pu.describir('eth_sendTransaction', [{ from: yo, to: usdcB, data: usdcBFuera }], yo, ahora, B).tipo === 'bloqueada');
  const topesB = encodeFunctionData({ abi: sdk.panalTablonV2_5Abi, functionName: 'setCaps', args: [usdcB, 1n, 1n] });
  dice('lo del dueño del tablón de Base, bloqueado', pu.describir('eth_sendTransaction', [{ from: yo, to: tablonB, data: topesB }], yo, ahora, B).tipo === 'bloqueada');
  const preciosB = encodeFunctionData({ abi: sdk.panalPricesAbi, functionName: 'setPrices', args: [usdcB, [1_000_000n]] });
  d = pu.describir('eth_sendTransaction', [{ from: yo, to: sdk.BASE_MAINNET.prices, data: preciosB }], yo, ahora, B);
  dice('poner precios en Base se lee', d.tipo === 'precios' && d.cadena === B);
  dice('con ETH pegado a los precios, bloqueado', pu.describir('eth_sendTransaction', [{ from: yo, to: sdk.BASE_MAINNET.prices, data: preciosB, value: '0x1' }], yo, ahora, B).tipo === 'bloqueada');
  // La dirección del tablón de Base en Monad es otro contrato: no se trata como tablón.
  dice('el tablón de Base pedido en Monad, bloqueado', pu.describir('eth_sendTransaction', [{ from: yo, to: tablonB, data: postB }], yo, ahora).tipo === 'bloqueada');
  politica.olvidarPermisos();
}

politica.olvidarPermisos();
ses.cerrarSesion();

console.log(`\n${bien} bien · ${mal} mal`);
process.exit(mal === 0 ? 0 : 1);
