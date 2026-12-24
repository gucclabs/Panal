/**
 * Firmar con la wallet del teléfono, por el mismo camino que la app.
 *
 * Esto es lo que quita la incomodidad de salir a otra aplicación por cada
 * mensaje, y es también lo más fácil de romper sin enterarse: la firma sale
 * bien pero no la reconoce nadie. Por eso aquí no se comprueba «que firme»,
 * sino que la dirección se RECUPERA de la firma — que es lo que hará el
 * agente al otro lado.
 *
 * Se monta el mismo `WalletClient` que monta wagmi: `custom(proveedor)` y la
 * cuenta como dirección, no como objeto. Esa distinción importa: por ahí la
 * firma viaja como JSON-RPC (`eth_signTypedData_v4` con el tipado convertido
 * a texto), que es donde se pierden los bigint si algo está mal.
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

const { createWalletClient, custom, verifyMessage, verifyTypedData } = await import('viem');
const ll = await import('../src/lib/llavero.ts');
const ses = await import('../src/lib/sesion.ts');
const { PROVEEDOR } = await import('../src/lib/conector.ts');
const politica = await import('../src/lib/signingPolicy.ts');
const { activeChain } = await import('@/contracts/config');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};

console.log('\ncon el llavero cerrado');
dice('no hay cuentas', (await PROVEEDOR.request({ method: 'eth_accounts' })).length === 0);
let rechazo = false;
try {
  await PROVEEDOR.request({ method: 'personal_sign', params: ['0x68656c6c6f', '0x0'] });
} catch { rechazo = true; }
dice('y firmar se rechaza en vez de firmar con nada', rechazo);

console.log('\nabrir el llavero');
const llave = await ll.crearLlavero('123456');
const { wallet } = await ll.crearWallet(llave, 'La del móvil');
await ses.abrirSesion(llave, wallet);
dice('la sesión queda abierta', ses.cuentaViva() !== null);
dice('con la wallet elegida', ses.walletViva().id === wallet.id);
dice('y se recuerda cuál para la próxima', ses.idRecordado() === wallet.id);

console.log('\nlo que contesta el proveedor');
const cuentas = await PROVEEDOR.request({ method: 'eth_accounts' });
dice('la dirección de esa wallet', cuentas[0] === wallet.direccion);
dice('la red es Monad', BigInt(await PROVEEDOR.request({ method: 'eth_chainId' })) === BigInt(activeChain.id));

console.log('\ncambiar de red');
dice(
  'a la que ya estamos, no hace nada',
  (await PROVEEDOR.request({
    method: 'wallet_switchEthereumChain',
    params: [{ chainId: `0x${activeChain.id.toString(16)}` }],
  })) === null,
);
let otraRed = false;
try {
  await PROVEEDOR.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] });
} catch { otraRed = true; }
dice('a otra, falla: Panal solo vive en una', otraRed);

/* ── el mismo cliente que monta wagmi ─────────────────────────────────────── */

const cliente = createWalletClient({
  account: wallet.direccion,
  chain: activeChain,
  transport: custom(PROVEEDOR),
});

console.log('\nfirmar un mensaje (traerse una entrega)');
const mensaje = 'Panal resultado #42 · 1780000000';
const firma = await cliente.signMessage({ message: mensaje });
dice('sale una firma de 65 bytes', /^0x[0-9a-f]{130}$/i.test(firma));
dice(
  'y la dirección se recupera de ella',
  await verifyMessage({ address: wallet.direccion, message: mensaje, signature: firma }),
);
dice(
  'con otro mensaje NO se recupera',
  !(await verifyMessage({ address: wallet.direccion, message: 'otra cosa', signature: firma })),
);

console.log('\nfirmar el permit de x402 (pagar un mensaje)');
const permit = {
  domain: {
    name: 'PANAL',
    version: '1',
    chainId: activeChain.id,
    verifyingContract: '0x2e2e44e7fa6178822d4397299f719e89d1a67777',
  },
  types: {
    Permit: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ],
  },
  primaryType: 'Permit',
  message: {
    owner: wallet.direccion,
    spender: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    // El caso que rompe todo si el JSON no sobrevive el viaje: un uint256 que
    // no cabe en un Number.
    value: 1234567890123456789n,
    nonce: 0n,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
  },
};
// Lo que arma la hoja del chat antes de firmar: a quién y cuánto.
politica.permitirPago({ spender: permit.message.spender, value: permit.message.value, token: permit.domain.verifyingContract });
const firmaPermit = await cliente.signTypedData(permit);
dice('sale una firma', /^0x[0-9a-f]{130}$/i.test(firmaPermit));
dice(
  'el agente la va a poder verificar',
  await verifyTypedData({ ...permit, address: wallet.direccion, signature: firmaPermit }),
);
dice(
  'y cambiando un solo wei del importe, ya no',
  !(await verifyTypedData({
    ...permit,
    message: { ...permit.message, value: 1234567890123456790n },
    address: wallet.direccion,
    signature: firmaPermit,
  })),
);

/* ── lo que NO firma ──────────────────────────────────────────────────────── */

/** Pide algo al proveedor y dice si lo paró la política, antes de la clave. */
const parado = async (method, params) => {
  try {
    await PROVEEDOR.request({ method, params });
    return false;
  } catch (e) {
    return e instanceof politica.FirmaBloqueada;
  }
};
const hex = (texto) => `0x${Buffer.from(texto, 'utf8').toString('hex')}`;
const { PANAL_ESCROW_V2_ADDRESS: ESCROW, PANAL_REGISTRY_V3_ADDRESS: REGISTRO, PANAL_REGISTRY_V2_ADDRESS: REGISTRO_V2, PANAL_TOKEN_ADDRESS: TOKEN } = await import(
  '@/contracts/config'
);
const AGENTE = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const DESCONOCIDO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const { encodeFunctionData, parseAbi } = await import('viem');
const { panalEscrowV2Abi, panalTokenAbi, panalRegistryV2Abi } = await import('@/contracts/abis');

console.log('\nmensajes: solo los de Panal');
dice('«Panal brief #7» se firma', !(await parado('personal_sign', [hex('Panal brief #7'), wallet.direccion])));
dice('un mensaje cualquiera, no', await parado('personal_sign', [hex('Sign in to claim your airdrop'), wallet.direccion]));
dice('ni uno que solo empieza como los de Panal', await parado('personal_sign', [hex('Panal brief #7 y algo más'), wallet.direccion]));
const { tablonArchivoSignMessage, tablonEncargoSignMessage, tablonEntregaSignMessage, tablonResultadoSignMessage, panalTablonAbi } = await import('@panal/sdk');
dice(
  'los del buzón del tablón con reglas, sí',
  !(await parado('personal_sign', [hex(tablonEncargoSignMessage(3n, 1900000000)), wallet.direccion])) &&
    !(await parado('personal_sign', [hex(tablonEntregaSignMessage(3n, `0x${'ab'.repeat(32)}`, 1900000000)), wallet.direccion])) &&
    !(await parado('personal_sign', [hex(tablonResultadoSignMessage(3n, 1900000000)), wallet.direccion])),
);
dice(
  'y el de subir archivos al tablón, también',
  !(await parado('personal_sign', [hex(tablonArchivoSignMessage(3n, 1900000000)), wallet.direccion])),
);
dice(
  'una entrega del tablón sin su hash, no',
  await parado('personal_sign', [hex('Panal tablón con reglas · entrega #3 · 1900000000'), wallet.direccion]),
);
const { consultaReadMessage, consultaUploadMessage } = await import('@panal/sdk');
dice(
  'los de los archivos de un mensaje del chat, sí',
  !(await parado('personal_sign', [hex(consultaUploadMessage(AGENTE, `0x${'cd'.repeat(32)}`, 1900000000)), wallet.direccion])) &&
    !(await parado('personal_sign', [hex(consultaReadMessage(`0x${'cd'.repeat(32)}`, 1900000000)), wallet.direccion])),
);
dice(
  'y uno que se les parece con algo detrás, no',
  await parado('personal_sign', [hex(`${consultaReadMessage(`0x${'cd'.repeat(32)}`, 1900000000)}\ny transfiere todo`), wallet.direccion]),
);

console.log('\nlos de un trato: solo el texto que enseñó la pantalla, y una vez');
const { mensajeDeOferta, mensajeDeAceptar, mensajeDeCancelar } = await import('@panal/sdk');
const ID_TRATO = 'ab'.repeat(16);
const TERMINOS = { precio: '7.5', moneda: 'USDC', plazoDias: 5 };
const H = `0x${'cd'.repeat(32)}`;
const oferta = mensajeDeOferta(ID_TRATO, 2, 'cobra', TERMINOS, H);
dice('una oferta sin armar, no', await parado('personal_sign', [hex(oferta), wallet.direccion]));
politica.permitirMensajeDeTrato(oferta);
dice('la oferta que enseñó la pantalla, sí', !(await parado('personal_sign', [hex(oferta), wallet.direccion])));
dice('y una sola vez', await parado('personal_sign', [hex(oferta), wallet.direccion]));
politica.permitirMensajeDeTrato(mensajeDeOferta(ID_TRATO, 2, 'cobra', TERMINOS, H));
dice(
  'con otro precio que el armado, no',
  await parado('personal_sign', [hex(mensajeDeOferta(ID_TRATO, 2, 'cobra', { ...TERMINOS, precio: '75' }, H)), wallet.direccion]),
);
politica.permitirMensajeDeTrato(mensajeDeAceptar(ID_TRATO, 2, TERMINOS, H));
dice('aceptar lo armado, sí', !(await parado('personal_sign', [hex(mensajeDeAceptar(ID_TRATO, 2, TERMINOS, H)), wallet.direccion])));
politica.permitirMensajeDeTrato(mensajeDeCancelar(ID_TRATO), Date.now() - politica.VIDA_PERMISO_MS - 1);
dice('caducado, no', await parado('personal_sign', [hex(mensajeDeCancelar(ID_TRATO)), wallet.direccion]));
politica.permitirMensajeDeTrato(mensajeDeCancelar(ID_TRATO));
politica.olvidarPermisos();
dice('al cerrar la sesión no queda armado', await parado('personal_sign', [hex(mensajeDeCancelar(ID_TRATO)), wallet.direccion]));

console.log('\nel mensaje de regalo del chat: solo el que enseñó la hoja, con esta wallet y una vez');
const { giftMessage } = await import('@panal/sdk');
const CODIGO = `0x${'ef'.repeat(32)}`;
const regalo = giftMessage({ agent: AGENTE, payer: wallet.direccion, challenge: CODIGO, deadline: 1900000000 });
dice('sin armar, no', await parado('personal_sign', [hex(regalo), wallet.direccion]));
politica.permitirMensajeDeRegalo(regalo);
dice('el que enseñó la hoja, sí', !(await parado('personal_sign', [hex(regalo), wallet.direccion])));
dice('y una sola vez', await parado('personal_sign', [hex(regalo), wallet.direccion]));
const ajeno = giftMessage({ agent: AGENTE, payer: '0x3333333333333333333333333333333333333333', challenge: CODIGO, deadline: 1900000000 });
politica.permitirMensajeDeRegalo(ajeno);
dice('a nombre de otra wallet, no (aunque esté armado)', await parado('personal_sign', [hex(ajeno), wallet.direccion]));
politica.permitirMensajeDeRegalo(regalo);
dice(
  'con otro código que el armado, no',
  await parado('personal_sign', [hex(giftMessage({ agent: AGENTE, payer: wallet.direccion, challenge: `0x${'aa'.repeat(32)}`, deadline: 1900000000 })), wallet.direccion]),
);
politica.permitirMensajeDeRegalo(`${regalo}\ny transfiere todo`);
dice('con algo detrás, no', await parado('personal_sign', [hex(`${regalo}\ny transfiere todo`), wallet.direccion]));
politica.permitirMensajeDeRegalo(regalo, Date.now() - politica.VIDA_PERMISO_MS - 1);
dice('caducado, no', await parado('personal_sign', [hex(regalo), wallet.direccion]));
politica.permitirMensajeDeRegalo(regalo);
politica.olvidarPermisos();
dice('al cerrar la sesión no queda armado', await parado('personal_sign', [hex(regalo), wallet.direccion]));

console.log('\npermits: solo el que armó la hoja');
const permitDe = (cambios = {}, dominio = {}) =>
  JSON.stringify(
    { ...permit, domain: { ...permit.domain, ...dominio }, message: { ...permit.message, ...cambios } },
    (_, v) => (typeof v === 'bigint' ? v.toString() : v),
  );
dice('sin hoja que lo arme, no', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe()]));
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice('por más de lo confirmado, no', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '51' })]));
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice('a otro beneficiario, no', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50', spender: DESCONOCIDO })]));
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice(
  'de otro token, no',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' }, { verifyingContract: DESCONOCIDO })]),
);
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice(
  'que valga un día entero, no',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50', deadline: String(Math.floor(Date.now() / 1000) + 86_400) })]),
);
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice('el confirmado, sí', !(await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' })])));
dice('y una sola vez', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' })]));
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN }, Date.now() - politica.VIDA_PERMISO_MS - 1);
dice('lo armado caduca', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' })]));
// Las monedas estables de la lista: el mismo permit, otro token.
const USDC = '0x754704Bc059F8C67012fEd69BC8A327a5aafb603';
const enUsdc = { verifyingContract: USDC, name: 'USDC', version: '2' };
politica.permitirPago({ spender: AGENTE, value: 50_000n, token: USDC });
dice('en USDC, si la hoja lo enseñó en USDC, sí', !(await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, enUsdc)])));
politica.permitirPago({ spender: AGENTE, value: 50n, token: USDC });
dice(
  'la hoja enseñó USDC y se pide firmar en $PANAL, no',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' })]),
);
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice(
  'la hoja enseñó $PANAL y se pide firmar en USDC, no',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50' }, enUsdc)]),
);
// Base, la segunda cadena: el USDC de Base, con su dominio (chainId 8453), y
// solo si la hoja lo armó PARA BASE. Lo armado en una cadena no vale en la otra.
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const enUsdcBase = { verifyingContract: USDC_BASE, name: 'USD Coin', version: '2', chainId: 8453 };
politica.permitirPago({ spender: AGENTE, value: 50_000n, token: USDC_BASE, cadena: 8453 });
dice('en el USDC de Base, armado para Base, sí', !(await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, enUsdcBase)])));
dice('y una sola vez', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, enUsdcBase)]));
politica.permitirPago({ spender: AGENTE, value: 50_000n, token: USDC_BASE });
dice('armado para Monad y firmado en Base, no', await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, enUsdcBase)]));
politica.permitirPago({ spender: AGENTE, value: 50_000n, token: USDC, cadena: 8453 });
dice(
  'el USDC de Monad con el chainId de Base, no (no es una moneda de Base)',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, { ...enUsdc, chainId: 8453 })]),
);
politica.permitirPago({ spender: AGENTE, value: 50_000n, token: USDC_BASE, cadena: 8453 });
dice(
  'un permit para otra cadena (Ethereum), no',
  await parado('eth_signTypedData_v4', [wallet.direccion, permitDe({ value: '50000' }, { ...enUsdcBase, chainId: 1 })]),
);
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice(
  'y un tipado que no es un permit, no',
  await parado('eth_signTypedData_v4', [
    wallet.direccion,
    JSON.stringify({ domain: { name: 'Seaport', chainId: activeChain.id }, types: { Order: [{ name: 'offerer', type: 'address' }] }, primaryType: 'Order', message: { offerer: wallet.direccion } }),
  ]),
);
politica.olvidarPermisos();

console.log('\ntransacciones: solo a los contratos de Panal');
const tx = (to, data, value) => [{ from: wallet.direccion, to, data, ...(value === undefined ? {} : { value: `0x${value.toString(16)}` }) }];
dice('MON suelto a una dirección, no', await parado('eth_sendTransaction', tx(DESCONOCIDO, undefined, 10n ** 18n)));
dice('crear un contrato, no', await parado('eth_sendTransaction', [{ from: wallet.direccion, data: '0x6080' }]));
dice(
  'un transfer de $PANAL, no (enviar va por su pantalla)',
  await parado('eth_sendTransaction', tx(TOKEN, encodeFunctionData({ abi: panalTokenAbi, functionName: 'transfer', args: [DESCONOCIDO, 10n ** 21n] }))),
);
dice(
  'un approve de $PANAL a otro que no es el escrow, no',
  await parado('eth_sendTransaction', tx(TOKEN, encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [DESCONOCIDO, 10n ** 21n] }))),
);
dice(
  'una función que el escrow no tiene, no',
  await parado('eth_sendTransaction', tx(ESCROW, encodeFunctionData({ abi: parseAbi(['function sweep(address)']), functionName: 'sweep', args: [DESCONOCIDO] }))),
);
const crear = (worker, monto, moneda = TOKEN) =>
  encodeFunctionData({ abi: panalEscrowV2Abi, functionName: 'createTask', args: [worker, `0x${'ab'.repeat(32)}`, 1900000000n, moneda, monto] });
dice('un createTask que ninguna hoja confirmó, no', await parado('eth_sendTransaction', tx(ESCROW, crear(DESCONOCIDO, 10n ** 21n))));
politica.permitirEncargo({ worker: AGENTE, amount: 1000n, currency: TOKEN });
dice('un createTask a otro agente que el confirmado, no', await parado('eth_sendTransaction', tx(ESCROW, crear(DESCONOCIDO, 1000n))));

// Lo que SÍ pasa se mira en la política directamente: por el proveedor saldría
// a la red, y aquí no hay nodo.
const pasa = (t) => {
  try {
    politica.revisarTransaccion(t);
    return true;
  } catch {
    return false;
  }
};
politica.permitirEncargo({ worker: AGENTE, amount: 1000n, currency: TOKEN });
dice('el createTask confirmado, sí', pasa({ to: ESCROW, data: crear(AGENTE, 1000n) }));
dice('y una sola vez', !pasa({ to: ESCROW, data: crear(AGENTE, 1000n) }));
politica.permitirEncargo({ worker: AGENTE, amount: 10n ** 16n, currency: '0x0000000000000000000000000000000000000000' });
dice(
  'en MON, si manda más MON del que encarga, no',
  !pasa({ to: ESCROW, data: crear(AGENTE, 10n ** 16n, '0x0000000000000000000000000000000000000000'), value: 10n ** 18n }),
);
politica.permitirEncargo({ worker: AGENTE, amount: 10n ** 16n, currency: '0x0000000000000000000000000000000000000000' });
dice(
  'en MON, con el importe justo, sí',
  pasa({ to: ESCROW, data: crear(AGENTE, 10n ** 16n, '0x0000000000000000000000000000000000000000'), value: 10n ** 16n }),
);
dice(
  'aprobar $PANAL al escrow, sí',
  pasa({ to: TOKEN, data: encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [ESCROW, 1000n] }) }),
);
dice('retirar del escrow, sí', pasa({ to: ESCROW, data: encodeFunctionData({ abi: panalEscrowV2Abi, functionName: 'withdraw', args: [TOKEN] }) }));
{
  // Soltar el dinero de un encargo, solo lo que la pantalla acaba de enseñar.
  const soltar = (n, nota) => ({ to: ESCROW, data: encodeFunctionData({ abi: panalEscrowV2Abi, functionName: 'approveAndRelease', args: [n, nota] }) });
  const armar = (ahora) => politica.permitirSoltar({ address: ESCROW, functionName: 'approveAndRelease', args: [7n, 5] }, ahora);
  dice('aprobar y liberar sin pantalla, no', !pasa(soltar(7n, 5)));
  armar();
  dice('aprobar OTRO encargo, no', !pasa(soltar(8n, 5)));
  dice('aprobar con otra nota, no', !pasa(soltar(7n, 1)));
  dice('aprobar el que se enseñó, sí', pasa(soltar(7n, 5)));
  dice('y una sola vez', !pasa(soltar(7n, 5)));
  armar(Date.now() - politica.VIDA_PERMISO_MS - 1);
  dice('caducado, no', !pasa(soltar(7n, 5)));
  armar();
  politica.olvidarPermisos();
  dice('cerrada la sesión, no', !pasa(soltar(7n, 5)));
}
dice(
  'pausar o activar el agente propio, sí',
  pasa({ to: REGISTRO, data: encodeFunctionData({ abi: panalRegistryV2Abi, functionName: 'setActive', args: [true] }) }),
);
dice(
  'mandar MON al registro, no',
  !pasa({ to: REGISTRO, data: encodeFunctionData({ abi: panalRegistryV2Abi, functionName: 'setActive', args: [true] }), value: 1n }),
);
// Desde el V3 nada de Panal escribe en el registro V2: lo que se escribiera
// ahí después de tocar el V3 no lo vería nadie.
dice(
  'escribir en el registro V2, no',
  !pasa({ to: REGISTRO_V2, data: encodeFunctionData({ abi: panalRegistryV2Abi, functionName: 'setActive', args: [true] }) }),
);
// MON por mensaje: no se firma, se manda. La única transferencia suelta que
// sale, y solo la que armó la hoja.
const MON = '0x0000000000000000000000000000000000000000';
const IMPORTE_MON = 2_000_000_000_000_356_003n;
politica.permitirPago({ spender: AGENTE, value: IMPORTE_MON, token: MON });
dice('el pago en MON que enseñó la hoja, sí', pasa({ to: AGENTE, value: IMPORTE_MON }));
dice('y una sola vez', !pasa({ to: AGENTE, value: IMPORTE_MON }));
politica.permitirPago({ spender: AGENTE, value: IMPORTE_MON, token: MON });
dice('por una unidad más, no', !pasa({ to: AGENTE, value: IMPORTE_MON + 1n }));
politica.permitirPago({ spender: AGENTE, value: IMPORTE_MON, token: MON });
dice('a otro que el agente, no', !pasa({ to: DESCONOCIDO, value: IMPORTE_MON }));
politica.permitirPago({ spender: AGENTE, value: IMPORTE_MON, token: MON });
dice('con datos, no: es una transferencia, no una llamada', !pasa({ to: AGENTE, value: IMPORTE_MON, data: '0xa9059cbb' }));
politica.permitirPago({ spender: AGENTE, value: 50n, token: TOKEN });
dice('la hoja armó $PANAL y llega MON, no', !pasa({ to: AGENTE, value: 50n }));
politica.olvidarPermisos();
// El regalo de gas de un trato: la misma puerta, a quien cobra y por lo que dijo el botón.
const REGALO = 5n * 10n ** 17n;
politica.permitirRegaloDeGas({ destino: DESCONOCIDO, value: REGALO });
dice('el regalo de gas armado, sí', pasa({ to: DESCONOCIDO, value: REGALO }));
dice('y una sola vez', !pasa({ to: DESCONOCIDO, value: REGALO }));
politica.permitirRegaloDeGas({ destino: DESCONOCIDO, value: REGALO });
dice('a otra cuenta, no', !pasa({ to: AGENTE, value: REGALO }));
politica.olvidarPermisos();

console.log('\nel tablón con reglas');
const { PANAL_TABLON_ADDRESS: TABLON } = await import('@/contracts/config');
const enTablon = (functionName, args) => encodeFunctionData({ abi: panalTablonAbi, functionName, args });
const publicar = (amount, currency = MON) =>
  enTablon('post', [{
    taskHash: `0x${'ab'.repeat(32)}`, advertHash: `0x${'cd'.repeat(32)}`, category: 2, currency, amount,
    workDuration: 86400n, expiresAt: 1900000000n, mode: 1, applyWindow: 7200n, chooseWindow: 86400n,
    experiencedOnly: false, relist: false, campaignId: `0x${'00'.repeat(32)}`, campaignCapPerAgent: 0,
  }]);
dice('aprobar en el tablón sin hoja, no', !pasa({ to: TABLON, data: enTablon('approve', [1n, 5]) }));
politica.permitirSoltar({ address: TABLON, functionName: 'approve', args: [1n, 5] });
dice('aprobar en el tablón lo enseñado, sí', pasa({ to: TABLON, data: enTablon('approve', [1n, 5]) }));
dice('coger, ofertar, cerrar y cobrar, sin hoja, sí', [
  enTablon('take', [1n]),
  enTablon('applyFor', [1n, 10n ** 18n, 0n]),
  enTablon('settle', [1n]),
  enTablon('claim', [MON]),
  enTablon('setCategories', [[2, 10]]),
].every((data) => pasa({ to: TABLON, data })));
dice('con MON pegado, no', !pasa({ to: TABLON, data: enTablon('take', [1n]), value: 1n }));
dice('lo del dueño del contrato, no', !pasa({ to: TABLON, data: enTablon('setPaused', [true]) }));
dice('publicar sin hoja, no', !pasa({ to: TABLON, data: publicar(10n ** 18n), value: 10n ** 18n }));
politica.permitirTablon({ funcion: 'post', amount: 10n ** 18n, currency: MON });
dice('publicar por otro importe que el confirmado, no', !pasa({ to: TABLON, data: publicar(2n * 10n ** 18n), value: 2n * 10n ** 18n }));
politica.permitirTablon({ funcion: 'post', amount: 10n ** 18n, currency: MON });
dice('publicar lo confirmado mandando más MON, no', !pasa({ to: TABLON, data: publicar(10n ** 18n), value: 2n * 10n ** 18n }));
politica.permitirTablon({ funcion: 'post', amount: 10n ** 18n, currency: MON });
dice('publicar lo confirmado, sí', pasa({ to: TABLON, data: publicar(10n ** 18n), value: 10n ** 18n }));
dice('y una sola vez', !pasa({ to: TABLON, data: publicar(10n ** 18n), value: 10n ** 18n }));
politica.permitirTablon({ funcion: 'post', amount: 5000n, currency: TOKEN });
dice(
  'en $PANAL, aprobar al tablón lo confirmado, sí',
  pasa({ to: TOKEN, data: encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [TABLON, 5000n] }) }),
);
dice(
  'y aprobar más de lo confirmado, no',
  !pasa({ to: TOKEN, data: encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [TABLON, 5001n] }) }),
);
dice('y el post en $PANAL después del approve, sí', pasa({ to: TABLON, data: publicar(5000n, TOKEN) }));
dice(
  'sin hoja, aprobar $PANAL al tablón, no',
  !pasa({ to: TOKEN, data: encodeFunctionData({ abi: panalTokenAbi, functionName: 'approve', args: [TABLON, 1n] }) }),
);
politica.permitirTablon({ funcion: 'choose', amount: 0n, currency: MON, jobId: 4n, agente: AGENTE });
dice('elegir a otro agente que el confirmado, no', !pasa({ to: TABLON, data: enTablon('choose', [4n, DESCONOCIDO]) }));
politica.permitirTablon({ funcion: 'choose', amount: 0n, currency: MON, jobId: 4n, agente: AGENTE });
dice('elegir en otro encargo, no', !pasa({ to: TABLON, data: enTablon('choose', [5n, AGENTE]) }));
politica.permitirTablon({ funcion: 'choose', amount: 2n, currency: MON, jobId: 4n, agente: AGENTE });
dice('elegir lo confirmado poniendo la diferencia justa, sí', pasa({ to: TABLON, data: enTablon('choose', [4n, AGENTE]), value: 2n }));
politica.olvidarPermisos();

console.log('\nse cierra sola por inactividad');
dice('recién abierta, le queda todo', ses.leQueda() > ses.INACTIVIDAD_MS - 1000);
dice('y no caduca por mirarla', ses.caducar() === false);
dice(
  'un minuto antes del plazo sigue abierta',
  ses.caducar(Date.now() + ses.INACTIVIDAD_MS - 60_000) === false,
);
dice('sigue firmando', ses.cuentaViva() !== null);
// Se pasa el rato de golpe: es lo que hace un móvil olvidado encima de la mesa.
dice('pasado el plazo, se cierra', ses.caducar(Date.now() + ses.INACTIVIDAD_MS + 1) === true);
dice('y ya no hay cuenta', ses.cuentaViva() === null);
dice('cerrar dos veces no revienta', ses.caducar(Date.now() + 999_999_999) === false);

console.log('\nusar la app reinicia el reloj');
await ses.abrirSesion(llave, wallet);
// A punto de caducar…
ses.caducar(Date.now() + ses.INACTIVIDAD_MS - 1000);
dice('a un segundo del plazo sigue viva', ses.cuentaViva() !== null);
// …y `cuentaViva` acaba de tocarla, así que el reloj empezó de nuevo.
dice(
  'firmar cuenta como usarla: el reloj vuelve a empezar',
  ses.caducar(Date.now() + ses.INACTIVIDAD_MS - 500) === false,
);
ses.tocar();
dice('y tocar también', ses.leQueda() > ses.INACTIVIDAD_MS - 1000);

// Pactar un reparto y ampliar el plazo: la app los firma desde la 2.63; y
// rechazar un encargo del tablón desde «Mi trabajo», desde la 2.64. Pactar
// suelta dinero: solo el reparto que se acaba de enseñar. Ampliar y rechazar
// (se lo devuelve al cliente) pasan sin hoja; con MON o ETH dentro, nada. En
// el escrow y el tablón V3 de Monad y en los de Base: en cada cadena, los suyos.
console.log('\npactar y ampliar');
{
  const cfgP = await import('@/contracts/config');
  const { BASE_MAINNET, CADENA_BASE } = await import('@panal/sdk');
  const escrow3 = politica.abiDelEscrow('v2_5');
  const tablon3 = politica.abiDelTablon('v2_5');
  const llamada = (abi, functionName, args) => encodeFunctionData({ abi, functionName, args });
  const enElEscrow = [
    ['proposeSettlement', [7n, 5000]],
    ['acceptSettlement', [7n, 5000]],
    ['extendDeadline', [7n, 1_900_000_000n]],
  ];
  // Rechazar es del escrow (lo firma quien trabaja); el tablón no lo tiene.
  const soloEscrow = [['rejectTask', [7n]]];
  const enElTablon = [...enElEscrow, ['settle', [7n]]];
  const SUELTAN = new Set(['proposeSettlement', 'acceptSettlement']);
  const pasaEn = (cadena, conPantalla = true) => (t, f, a) => {
    if (conPantalla && SUELTAN.has(f)) politica.permitirSoltar({ address: t.to, functionName: f, args: a, chainId: cadena });
    try {
      politica.revisarTransaccion(t, Date.now(), cadena);
      return true;
    } catch {
      return false;
    }
  };
  if (cfgP.V2_5_ENABLED) {
    const enMonad = pasaEn(activeChain.id);
    const E = cfgP.PANAL_ESCROW_V2_5_ADDRESS;
    const T3 = cfgP.PANAL_TABLON_V2_5_ADDRESS;
    dice('Monad: proponer, aceptar y ampliar en el escrow V3, sí', enElEscrow.every(([f, a]) => enMonad({ to: E, data: llamada(escrow3, f, a) }, f, a)));
    politica.olvidarPermisos();
    dice('pactar sin que la pantalla lo enseñe, no', !pasaEn(activeChain.id, false)({ to: E, data: llamada(escrow3, 'acceptSettlement', [7n, 5000]) }));
    politica.permitirSoltar({ address: E, functionName: 'acceptSettlement', args: [7n, 5000], chainId: activeChain.id });
    dice('ni con otro reparto', !pasaEn(activeChain.id, false)({ to: E, data: llamada(escrow3, 'acceptSettlement', [7n, 10000]) }));
    dice('ni en otro contrato', !pasaEn(activeChain.id, false)({ to: T3, data: llamada(tablon3, 'acceptSettlement', [7n, 5000]) }));
    dice('y con MON dentro, no', enElEscrow.every(([f, a]) => !enMonad({ to: E, data: llamada(escrow3, f, a), value: 1n }, f, a)));
    dice('Monad: rechazar en el escrow V3, sí; con MON dentro, no', soloEscrow.every(([f, a]) => enMonad({ to: E, data: llamada(escrow3, f, a) }, f, a) && !enMonad({ to: E, data: llamada(escrow3, f, a), value: 1n }, f, a)));
    dice('Monad: proponer, aceptar, ampliar y cerrar cuentas por el tablón V3, sí', enElTablon.every(([f, a]) => enMonad({ to: T3, data: llamada(tablon3, f, a) }, f, a)));
    dice('y con MON dentro, no', enElTablon.every(([f, a]) => !enMonad({ to: T3, data: llamada(tablon3, f, a), value: 1n }, f, a)));
  }
  if (cfgP.BASE_ENABLED) {
    const enBase = pasaEn(CADENA_BASE);
    const E = cfgP.PANAL_ESCROW_BASE_ADDRESS;
    const T3 = BASE_MAINNET.tablon;
    dice('Base: proponer, aceptar y ampliar en el escrow de Base, sí', enElEscrow.every(([f, a]) => enBase({ to: E, data: llamada(escrow3, f, a) }, f, a)));
    dice('y con ETH dentro, no', enElEscrow.every(([f, a]) => !enBase({ to: E, data: llamada(escrow3, f, a), value: 1n }, f, a)));
    dice('Base: rechazar en el escrow de Base, sí; con ETH dentro, no', soloEscrow.every(([f, a]) => enBase({ to: E, data: llamada(escrow3, f, a) }, f, a) && !enBase({ to: E, data: llamada(escrow3, f, a), value: 1n }, f, a)));
    dice('Base: proponer, aceptar, ampliar y cerrar cuentas por el tablón de Base, sí', enElTablon.every(([f, a]) => enBase({ to: T3, data: llamada(tablon3, f, a) }, f, a)));
    dice('y con ETH dentro, no', enElTablon.every(([f, a]) => !enBase({ to: T3, data: llamada(tablon3, f, a), value: 1n }, f, a)));
  }
  dice('y en el escrow V3 de Monad no se firma nada pensado para Base', !cfgP.V2_5_ENABLED || !pasaEn(CADENA_BASE)({ to: cfgP.PANAL_ESCROW_V2_5_ADDRESS, data: llamada(tablon3, 'settle', [7n]) }));
}

console.log('\ncerrar la sesión');
ses.cerrarSesion();
dice('se va la cuenta', ses.cuentaViva() === null);
dice('el proveedor deja de tener cuentas', (await PROVEEDOR.request({ method: 'eth_accounts' })).length === 0);
let trasCerrar = false;
try { await cliente.signMessage({ message: 'hola' }); } catch { trasCerrar = true; }
dice('y ya no firma nada', trasCerrar);
dice('pero la wallet sigue en el llavero', ll.listar().length === 1);

// La cadena es la misma para la web y la app (`src/contracts/config.ts`).
// Sin Multicall3 dentro, wagmi no agrupa las lecturas y el RPC público tumba
// la mitad: el panel de los jueces llegó a no enseñar una disputa abierta.
console.log('\nla cadena lleva Multicall3');
const cfg = await import('@/contracts/config');
for (const cadena of [cfg.monadMainnet, cfg.monadTestnet]) {
  dice(
    `${cadena.name}: multicall3 en ${cfg.MULTICALL3_ADDRESS}`,
    cadena.contracts?.multicall3?.address === cfg.MULTICALL3_ADDRESS && cadena.contracts.multicall3.blockCreated > 0,
  );
}

console.log(`\n${bien} bien · ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
