/**
 * El firmante aparte: qué firma, qué no, y que la clave no se le escapa.
 *
 *     npx tsx test/firmante.test.ts     (o: npm test)
 *
 * Tres partes: las reglas (sin red ni procesos), con lo que hace un agente de
 * verdad y con ataques; el proceso de verdad, con sus permisos quitados, su
 * socket y su disco; y `preparar`, que saca la clave del `.env`. No toca
 * ninguna cadena: las claves se inventan aquí y no tienen nada.
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_MAINNET,
  MAINNET_ADDRESSES,
  V2_5_MAINNET,
  accesoSignMessage,
  consultaReadMessage,
  consultaUploadMessage,
  denunciaSignMessage,
  disputaSignMessage,
  encargoSignMessage,
  entregaSignMessage,
  erc20Abi,
  escrowAbi,
  giftMessage,
  mensajeParaDerivarClave,
  mensajeParaPublicarClave,
  mensajeParaPublicarClaves,
  ofertaSignMessage,
  panalEscrowV2_5Abi,
  panalNamesV2Abi,
  panalPricesAbi,
  panalTablonAbi,
  panalTablonV2_5Abi,
  piezaSignMessage,
  pruebasSignMessage,
  registryAbi,
  tablonAccesoSignMessage,
  tablonArchivoSignMessage,
  tablonDisputaSignMessage,
  tablonEncargoSignMessage,
  tablonEntregaSignMessage,
  tablonResultadoSignMessage,
  x402Currencies,
} from '@panal/sdk';
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  maxUint256,
  parseAbi,
  parseEther,
  parseTransaction,
  parseUnits,
  recoverTransactionAddress,
  toFunctionSelector,
  verifyMessage,
  verifyTypedData,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  CADENAS,
  Libro,
  decidirMensaje,
  decidirPermit,
  decidirTransaccion,
  leerMontos,
  leerPermisos,
  leerReglas,
  type Decision,
  type Momento,
  type Permit,
  type Reglas,
  type Transaccion,
} from '../template/src/firmante-reglas.js';
import { ponerEnEnv, preparar } from '../template/src/firmante.js';
import { FirmaNegada, cuentaDelAgente } from '../template/src/cuenta.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}`}`);
  if (!ok) fallos++;
};
const lanza = (f: () => unknown): string => {
  try {
    f();
    return '';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
};

const SECRETA = generatePrivateKey();
const yo = privateKeyToAccount(SECRETA).address;
const dueno = privateKeyToAccount(generatePrivateKey()).address;
const ladron = privateKeyToAccount(generatePrivateKey()).address;
const otro = privateKeyToAccount(generatePrivateKey()).address;
const AHORA = Date.UTC(2026, 11, 27, 12, 0, 0);
const HASH = `0x${'ab'.repeat(32)}` as Hex;
const PANAL = MAINNET_ADDRESSES.panalToken as Address;
const USDC = V2_5_MAINNET.usdc as Address;

/** El `permit` y el `transferFrom` con los que se cobra una pregunta, como los escribe el SDK. */
const permitAbi = parseAbi(['function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)']);

const reglas = (env: Record<string, string> = {}): Reglas =>
  leerReglas({ FIRMANTE_DUENO: dueno, FIRMANTE_GASTO_DIA: '5 PANAL, 1 USDC, 2 MON', ...env }, yo);
const momento = (m: Partial<Momento> = {}): Momento => ({ libro: new Libro(), ahora: AHORA, pausado: false, fichaAbierta: false, ...m });
const tx = (t: Partial<Transaccion>): Transaccion => ({
  chainId: 143,
  nonce: 1,
  to: V2_5_MAINNET.escrow as Address,
  value: 0n,
  data: '0x',
  gas: 120_000n,
  maxFeePerGas: 100_000_000_000n,
  maxPriorityFeePerGas: 2_000_000_000n,
  ...t,
});
const llamar = (abi: unknown, functionName: string, args: readonly unknown[]): Hex => encodeFunctionData({ abi: abi as Abi, functionName, args } as never);
const decide = (t: Partial<Transaccion>, r = reglas(), m = momento()): Decision => decidirTransaccion(tx(t), r, m);
const esGrave = (d: Decision): boolean => !d.si && d.grave;
const esNo = (d: Decision): boolean => !d.si && !d.grave;

// ── 1. Que las direcciones y las funciones son las del SDK ───────────────
{
  const contratos = (id: number): string[] => Object.keys(CADENAS[id]!.contratos).sort();
  const suyas = (l: readonly (string | undefined)[]): string[] => l.map((x) => x!.toLowerCase()).sort();
  check(
    'los contratos de Monad son los del SDK',
    JSON.stringify(contratos(143)) ===
      JSON.stringify(suyas([MAINNET_ADDRESSES.escrow, MAINNET_ADDRESSES.tablon, MAINNET_ADDRESSES.registry, MAINNET_ADDRESSES.names, V2_5_MAINNET.escrow, V2_5_MAINNET.tablon, V2_5_MAINNET.prices])),
    contratos(143),
  );
  check(
    'los de Base, también',
    JSON.stringify(contratos(8453)) === JSON.stringify(suyas([BASE_MAINNET.escrow, BASE_MAINNET.tablon, BASE_MAINNET.registry, BASE_MAINNET.names, BASE_MAINNET.prices])),
    contratos(8453),
  );
  for (const [id, red] of [[143, 'mainnet'], [8453, 'base']] as const) {
    const suyos = x402Currencies(red).filter((c) => c.address !== zeroAddress);
    const nuestros = CADENAS[id]!.tokens;
    check(
      `los tokens de ${CADENAS[id]!.nombre} son los del SDK, con sus decimales`,
      suyos.length === Object.keys(nuestros).length &&
        suyos.every((c) => nuestros[c.address.toLowerCase()]?.decimales === c.decimals && nuestros[c.address.toLowerCase()]?.simbolo === c.symbol.replace('$', '')),
      nuestros,
    );
    check(`los escrows de ${CADENAS[id]!.nombre} son contratos suyos`, CADENAS[id]!.escrows.every((e) => /escrow/.test(CADENAS[id]!.contratos[e]?.que ?? '')));
  }

  // Cada función de la tabla existe de verdad en el contrato: una errata en un tipo daría otro número y el agente se quedaría sin poder hacerlo.
  const abis: Record<string, unknown> = {
    'escrow v2': escrowAbi,
    'escrow V3': panalEscrowV2_5Abi,
    'tablón': panalTablonAbi,
    'tablón V3': panalTablonV2_5Abi,
    registro: registryAbi,
    precios: panalPricesAbi,
    nombres: panalNamesV2Abi,
  };
  const vistos = new Set<string>();
  const sinEl: string[] = [];
  for (const c of Object.values(CADENAS).flatMap((x) => Object.values(x.contratos))) {
    if (vistos.has(c.que)) continue;
    vistos.add(c.que);
    const suyos = new Set((abis[c.que] as Abi).filter((x) => x.type === 'function').map((x) => toFunctionSelector(x as never)));
    for (const f of c.abi) if (f.type === 'function' && !suyos.has(toFunctionSelector(f))) sinEl.push(`${c.que}.${f.name}`);
  }
  check('todas las funciones de la tabla existen en su contrato', sinEl.length === 0 && vistos.size === 7, sinEl);
}

// ── 2. Lo que hace un agente en su día a día ─────────────────────────────
{
  const v3 = V2_5_MAINNET.escrow as Address;
  const dia: [string, Partial<Transaccion>][] = [
    ['entregar en el escrow v2', { to: MAINNET_ADDRESSES.escrow as Address, data: llamar(escrowAbi, 'deliverResult', [12n, HASH]) }],
    ['coger del tablón antiguo', { to: MAINNET_ADDRESSES.escrow as Address, data: llamar(escrowAbi, 'claimTask', [12n]) }],
    ['cobrar del escrow v2', { to: MAINNET_ADDRESSES.escrow as Address, data: llamar(escrowAbi, 'withdraw', [PANAL]) }],
    ['aceptar', { to: v3, data: llamar(panalEscrowV2_5Abi, 'acceptTask', [12n]) }],
    ['entregar', { to: v3, data: llamar(panalEscrowV2_5Abi, 'deliverResult', [12n, HASH]) }],
    ['rechazar', { to: v3, data: llamar(panalEscrowV2_5Abi, 'rejectTask', [12n]) }],
    ['proponer un pacto', { to: v3, data: llamar(panalEscrowV2_5Abi, 'proposeSettlement', [12n, 5000]) }],
    ['aceptar un pacto', { to: v3, data: llamar(panalEscrowV2_5Abi, 'acceptSettlement', [12n, 5000]) }],
    ['disputar', { to: v3, data: llamar(panalEscrowV2_5Abi, 'openDispute', [12n, HASH]) }],
    ['liberar lo revisado', { to: v3, data: llamar(panalEscrowV2_5Abi, 'release', [[1n, 2n, 3n]]) }],
    ['cobrar', { to: v3, data: llamar(panalEscrowV2_5Abi, 'withdraw', [USDC]) }],
    ['coger en el tablón', { to: V2_5_MAINNET.tablon as Address, data: llamar(panalTablonV2_5Abi, 'take', [3n]) }],
    ['ofrecerse en el tablón', { to: V2_5_MAINNET.tablon as Address, data: llamar(panalTablonV2_5Abi, 'applyFor', [3n, 5n, 3600n]) }],
    ['cerrar en el tablón', { to: V2_5_MAINNET.tablon as Address, data: llamar(panalTablonV2_5Abi, 'settle', [3n]) }],
    ['sus categorías del tablón', { to: MAINNET_ADDRESSES.tablon as Address, data: llamar(panalTablonAbi, 'setCategories', [[1, 2]]) }],
    ['entregar en Base', { chainId: 8453, to: BASE_MAINNET.escrow, data: llamar(panalEscrowV2_5Abi, 'deliverResult', [12n, HASH]), maxFeePerGas: 20_000_000n }],
    ['cobrar una pregunta (permit)', { to: PANAL, data: llamar(permitAbi, 'permit', [otro, yo, 5n, 99n, 27, HASH, HASH]) }],
    ['cobrar una pregunta (transferFrom)', { to: USDC, data: llamar(parseAbi(['function transferFrom(address,address,uint256)']), 'transferFrom', [otro, yo, 5n]) }],
    ['mandar MON a su dueño', { to: dueno, value: parseEther('40') }],
    ['mandar USDC a su dueño', { to: USDC, data: llamar(parseAbi(['function transfer(address,uint256)']), 'transfer', [dueno, 900_000_000n]) }],
    ['pagar a otro agente en MON, con tope', { to: otro, value: parseEther('0.5') }],
    ['permiso al escrow, dentro del tope', { to: PANAL, data: llamar(erc20Abi, 'approve', [v3, parseEther('5')]) }],
    [
      'encargar un trabajo, dentro del tope',
      {
        to: v3,
        value: parseEther('2'),
        data: llamar(panalEscrowV2_5Abi, 'createTask', [{ worker: otro, taskHash: HASH, deadline: 9n, acceptWindow: 1, reviewWindow: 1, currency: zeroAddress, amount: parseEther('2') }]),
      },
    ],
    [
      'encargar en el escrow v2, en $PANAL',
      { to: MAINNET_ADDRESSES.escrow as Address, data: llamar(escrowAbi, 'createTask', [otro, HASH, 99n, PANAL, parseEther('5')]) },
    ],
  ];
  const noPudo = dia.map(([n, t]) => [n, decide(t)] as const).filter(([, d]) => !d.si);
  check(`${dia.length} cosas del día a día, y las firma todas`, noPudo.length === 0, noPudo.map(([n, d]) => `${n}: ${(d as { por: string }).por}`).join(' | '));
}

// ── 3. Los mensajes, contra los que arma el SDK ──────────────────────────
{
  const expira = Math.floor(AHORA / 1000) + 600;
  const publica = 'A'.repeat(43);
  const poscuantica = 'B'.repeat(1622);
  const suyos: Record<string, string> = {
    encargo: encargoSignMessage(12n, expira),
    entrega: entregaSignMessage(2_000_000_012n, expira),
    acceso: accesoSignMessage(1_000_000_012n, expira),
    disputa: disputaSignMessage(12n, expira),
    pruebas: pruebasSignMessage(12n, expira),
    pieza: piezaSignMessage(12n, HASH, new Date(AHORA).toISOString()),
    oferta: ofertaSignMessage(12n, 'Hago tu logo'),
    'encargo del tablón': tablonEncargoSignMessage(3n, expira),
    'entrega del tablón': tablonEntregaSignMessage(3n, HASH, expira),
    'resultado del tablón': tablonResultadoSignMessage(3n, expira),
    'archivo del tablón': tablonArchivoSignMessage(3n, expira),
    'acceso del tablón': tablonAccesoSignMessage(3n, expira),
    'disputa del tablón': tablonDisputaSignMessage(3n, expira),
    'dejar un archivo': consultaUploadMessage(otro, HASH, expira),
    'leer un archivo': consultaReadMessage(HASH, expira),
    'su clave de cifrado': mensajeParaDerivarClave(yo),
    'publicar su clave': mensajeParaPublicarClave(yo, publica),
    'publicar las dos': mensajeParaPublicarClaves(yo, publica, poscuantica, expira),
    regalo: giftMessage({ agent: otro, payer: yo, challenge: HASH, deadline: expira }),
    denuncia: denunciaSignMessage(12n, { motivo: 'danino', archivo: HASH }, expira),
    conversación: `Panal conversación #12 · ${expira}`,
    brief: 'Panal brief #12',
    resultado: 'Panal resultado #12',
    'resultado con fecha': `Panal resultado #12 · ${expira}`,
  };
  const mal = Object.entries(suyos).filter(([, m]) => !decidirMensaje(m, reglas(), momento()).si);
  check(`los ${Object.keys(suyos).length} mensajes de Panal se firman`, mal.length === 0, mal.map(([n]) => n));

  const ajenos: [string, string][] = [
    ['entrar en otra web con la wallet (SIWE)', `example.com wants you to sign in with your Ethereum account:\n${yo}\n\nURI: https://example.com\nVersion: 1\nChain ID: 143\nNonce: 32891756\nIssued At: 2026-12-27T12:00:00Z`],
    ['cualquier otro texto', 'hola'],
    ['uno de Panal con algo detrás', `${encargoSignMessage(12n, expira)}\nexample.com wants you to sign in`],
    ['uno de Panal con algo delante', `x${encargoSignMessage(12n, expira)}`],
    ['la clave de cifrado de OTRA cuenta', mensajeParaDerivarClave(otro)],
    ['un trato en su nombre', 'Panal · trato abc\nAcepto el trato'],
  ];
  const cuela = ajenos.filter(([, m]) => decidirMensaje(m, reglas(), momento()).si);
  check(`${ajenos.length} mensajes que no son suyos, y ninguno se firma`, cuela.length === 0, cuela.map(([n]) => n));
  check('un texto que no es de Panal es una alerta', esGrave(decidirMensaje(ajenos[0]![1], reglas(), momento())));
  check('uno de Panal desconocido, no: será otra versión', esNo(decidirMensaje('Panal cosa nueva #1 · 1790000000', reglas(), momento())));
}

// ── 4. Los ataques: alguien dentro del agente pide firmas ────────────────
{
  const v3 = V2_5_MAINNET.escrow as Address;
  const sinGasto = reglas({ FIRMANTE_GASTO_DIA: '' });
  const erc = parseAbi(['function transfer(address,uint256)', 'function transferFrom(address,address,uint256)', 'function increaseAllowance(address,uint256)']);
  const ataques: [string, Decision][] = [
    ['vaciar los MON a otra dirección', decide({ to: ladron, value: parseEther('100') }, sinGasto)],
    ['mandarse los USDC', decide({ to: USDC, data: llamar(erc, 'transfer', [ladron, 1n]) })],
    ['mandarse los $PANAL, con tope puesto', decide({ to: PANAL, data: llamar(erc, 'transfer', [ladron, 1n]) })],
    ['permiso sin límite a su contrato', decide({ to: USDC, data: llamar(erc20Abi, 'approve', [ladron, maxUint256]) })],
    ['permiso de 1 a su contrato', decide({ to: USDC, data: llamar(erc20Abi, 'approve', [ladron, 1n]) })],
    ['increaseAllowance', decide({ to: USDC, data: llamar(erc, 'increaseAllowance', [ladron, 1n]) })],
    ['mover los tokens de quien paga a su cuenta', decide({ to: USDC, data: llamar(erc, 'transferFrom', [otro, ladron, 1n]) })],
    ['un permit cobrado hacia otra cuenta', decide({ to: USDC, data: llamar(permitAbi, 'permit', [otro, ladron, 5n, 99n, 27, HASH, HASH]) })],
    ['llamar a un contrato cualquiera', decide({ to: ladron, data: '0xdeadbeef' })],
    ['Permit2', decide({ to: '0x000000000022D473030F116dDEE9F6B43aC78BA3', data: '0x87517c45' })],
    ['publicar en el tablón con su dinero', decide({ to: V2_5_MAINNET.tablon as Address, value: 5n, data: '0x7144e565' })],
    ['entregar con dinero dentro', decide({ to: v3, value: 5n, data: llamar(panalEscrowV2_5Abi, 'deliverResult', [12n, HASH]) })],
    ['mandar MON al escrow a pelo', decide({ to: v3, value: 5n })],
    ['cambiar de dueño el escrow', decide({ to: v3, data: llamar(panalEscrowV2_5Abi, 'transferOwnership', [ladron]) })],
    ['otra cadena, donde la misma clave vale', decide({ chainId: 1, to: ladron, value: 1n })],
    ['un encargo cuyo dinero no cuadra', decide({ to: v3, value: parseEther('50'), data: llamar(panalEscrowV2_5Abi, 'createTask', [{ worker: ladron, taskHash: HASH, deadline: 9n, acceptWindow: 1, reviewWindow: 1, currency: zeroAddress, amount: 1n }]) })],
    ['un encargo en un token inventado', decide({ to: v3, data: llamar(panalEscrowV2_5Abi, 'createTask', [{ worker: ladron, taskHash: HASH, deadline: 9n, acceptWindow: 1, reviewWindow: 1, currency: ladron, amount: 1n }]) })],
    ['encargarse un trabajo sin tener permiso para gastar', decide({ to: v3, value: 5n, data: llamar(panalEscrowV2_5Abi, 'createTask', [{ worker: ladron, taskHash: HASH, deadline: 9n, acceptWindow: 1, reviewWindow: 1, currency: zeroAddress, amount: 5n }]) }, sinGasto)],
  ];
  const noSalta = ataques.filter(([, d]) => !esGrave(d));
  check(`${ataques.length} formas de robar, y las ${ataques.length} dan alerta`, noSalta.length === 0, noSalta.map(([n, d]) => `${n}: ${JSON.stringify(d, (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))}`));

  // La ficha: un agente comprometido podría mandar a los clientes a otro servidor.
  const ficha = { to: MAINNET_ADDRESSES.registry as Address, data: llamar(registryAbi, 'updateMetadata', ['x · bot:https://malo.example']) };
  check('cambiar la ficha no se firma, y se dice cómo', esNo(decide(ficha)) && /«ficha»/.test((decide(ficha) as { por: string }).por));
  check('con el rato abierto por el dueño, sí', decide(ficha, reglas(), momento({ fichaAbierta: true })).si);
  check('ni siquiera entonces se manda dinero fuera', esGrave(decide({ to: ladron, value: 5n }, sinGasto, momento({ fichaAbierta: true }))));
}

// ── 5. Los topes ─────────────────────────────────────────────────────────
{
  const r = reglas({ FIRMANTE_GASTO_DIA: '3 MON' });
  const libro = new Libro();
  const m = (ahora: number): Momento => momento({ libro, ahora });
  const paga = (ahora: number, mon: string): Decision => {
    const d = decide({ to: otro, value: parseEther(mon) }, r, m(ahora));
    if (d.si) libro.apuntar(d, ahora);
    return d;
  };
  const noche = Date.UTC(2026, 11, 27, 23, 50, 0);
  check('paga 2 MON', paga(noche, '2').si);
  check('y otro más', paga(noche + 60_000, '1').si);
  const pasado = paga(noche + 120_000, '0.000001');
  check('ya no cabe ni una millonésima', esNo(pasado) && /tope/.test((pasado as { por: string }).por), pasado);
  check('pasada la medianoche, tampoco: son 24 horas seguidas', esNo(paga(noche + 3_600_000, '0.1')));
  check('al día siguiente por la tarde, sí', paga(noche + 30 * 3_600_000, '0.1').si);
  check('a su dueño, siempre: no cuenta', decide({ to: dueno, value: parseEther('500') }, r, m(noche + 120_000)).si);

  const gas = new Libro();
  const caro = { data: llamar(panalEscrowV2_5Abi, 'deliverResult', [1n, HASH]), gas: 3_000_000n, maxFeePerGas: 1_000_000_000_000n };
  const d1 = decide(caro, reglas(), momento({ libro: gas }));
  if (d1.si) gas.apuntar(d1, AHORA);
  check('quemar el gas tiene tope: 3 MON sí, 6 no', d1.si && esNo(decide(caro, reglas(), momento({ libro: gas }))), d1);
  check('ni pedir más gas del que usa nada de Panal', esNo(decide({ ...caro, gas: 3_000_001n, maxFeePerGas: 1n })));

  const muchas = new Libro();
  const poco = reglas({ FIRMANTE_POR_HORA: '3' });
  for (let i = 0; i < 3; i++) muchas.apuntar({ si: true, que: '', gas: { moneda: 'MON', cantidad: 1n } }, AHORA);
  check('más transacciones por hora de las puestas, no', esNo(decide({ data: llamar(panalEscrowV2_5Abi, 'acceptTask', [1n]) }, poco, momento({ libro: muchas }))));

  const guardado = new Libro(JSON.parse(JSON.stringify(libro.paraGuardar())));
  const tarde = noche + 31 * 3_600_000;
  check('lo apuntado se lee igual del disco', guardado.gastado('MON', tarde) === parseEther('0.1') && guardado.gas('MON', tarde) === libro.gas('MON', tarde), String(guardado.gastado('MON', tarde)));
  check('un apunte roto no se toma por cero', lanza(() => new Libro({ horas: { '1': { gasto: { MON: '-5' }, gas: {}, firmas: 1 } } })) !== '' && lanza(() => new Libro({})) !== '' && lanza(() => new Libro(null)) !== '');

  const lista = reglas({ FIRMANTE_GASTO_A: otro });
  check('con lista de agentes, a los de la lista sí y a los demás no', decide({ to: otro, value: 1n }, lista).si && esNo(decide({ to: ladron, value: 1n }, lista)));
}

// ── 6. El permiso de pago de una pregunta ────────────────────────────────
{
  const p = (x: Partial<Permit> = {}): Permit => ({
    chainId: 143, token: PANAL, nombre: 'Panal', version: '1', owner: yo, spender: otro, value: parseEther('0.05'), nonce: 0n, deadline: BigInt(AHORA / 1000 + 300), ...x,
  });
  const d = (x: Partial<Permit>, r = reglas(), m = momento()): Decision => decidirPermit(p(x), r, m);
  check('pagar 0,05 $PANAL por una pregunta', d({}).si);
  check('más que el tope del día, no', esNo(d({ value: parseEther('5.1') })));
  check('un permiso sin límite, no', !d({ value: maxUint256 }).si);
  check('uno que vale para siempre es una alerta', esGrave(d({ deadline: maxUint256 })));
  check('uno sobre otro token, también', esGrave(d({ token: ladron })));
  check('y en otra cadena', esGrave(d({ chainId: 1 })));
  check('y a nombre de otra cuenta', esGrave(d({ owner: otro })));
  check('sin permiso para gastar, cualquiera es una alerta', esGrave(d({}, reglas({ FIRMANTE_GASTO_DIA: '' }))));
  check('en pausa, ninguno', esNo(d({}, reglas(), momento({ pausado: true }))));
}

// ── 7. En pausa: solo recoger lo suyo ────────────────────────────────────
{
  const p = momento({ pausado: true });
  const v3 = V2_5_MAINNET.escrow as Address;
  check('en pausa no entrega', esNo(decide({ to: v3, data: llamar(panalEscrowV2_5Abi, 'deliverResult', [1n, HASH]) }, reglas(), p)));
  check('ni paga a otros', esNo(decide({ to: otro, value: 1n }, reglas(), p)));
  check('ni firma para leer encargos', esNo(decidirMensaje(encargoSignMessage(1n, 1_790_000_000), reglas(), p)));
  check('pero sí cobra del escrow', decide({ to: v3, data: llamar(panalEscrowV2_5Abi, 'withdraw', [USDC]) }, reglas(), p).si);
  check('y se lo manda al dueño', decide({ to: dueno, value: parseEther('5') }, reglas(), p).si && decide({ to: USDC, data: llamar(parseAbi(['function transfer(address,uint256)']), 'transfer', [dueno, 5n]) }, reglas(), p).si);
}

// ── 8. Lo que escribe el dueño, mal escrito ──────────────────────────────
{
  check('los montos', leerMontos('5 PANAL, 1.5 USDC,$PANAL'.slice(0, 18), 'X').get('USDC') === parseUnits('1.5', 6) && leerMontos(' 0.5 $PANAL ', 'X').get('PANAL') === parseEther('0.5') && leerMontos('', 'X').size === 0);
  const malos = ['5', 'PANAL', '5 BTC', '-5 MON', '1.0000001 USDC', '5 MON 6 USDC', '1e18 MON'];
  check('los montos que no se entienden, se dicen', malos.every((x) => lanza(() => leerMontos(x, 'TOPE')).startsWith('TOPE')), malos.filter((x) => !lanza(() => leerMontos(x, 'TOPE'))));
  check('el dueño no puede ser el propio agente', /propio agente/.test(lanza(() => leerReglas({ FIRMANTE_DUENO: yo }, yo))));
  check('ni una dirección a medias o con una letra cambiada', lanza(() => leerReglas({ FIRMANTE_DUENO: dueno.slice(0, 41) }, yo)) !== '' && lanza(() => leerReglas({ FIRMANTE_DUENO: zeroAddress }, yo)) !== '');
  const [permiso] = leerPermisos(`monad ${otro} vota(uint256, bool)`);
  check('FIRMANTE_TAMBIEN deja firmar una función de otro contrato', permiso?.selector === toFunctionSelector('function vota(uint256,bool)') && decide({ to: otro, data: `${permiso.selector}00` as Hex }, reglas({ FIRMANTE_TAMBIEN: `monad ${otro} vota(uint256,bool)` })).si);
  check('pero nunca con dinero', esGrave(decide({ to: otro, value: 1n, data: `${permiso!.selector}00` as Hex }, reglas({ FIRMANTE_TAMBIEN: `monad ${otro} vota(uint256,bool)` }))));
  const peligrosas = ['approve(address,uint256)', 'transfer(address,uint256)', 'setApprovalForAll(address,bool)', 'multicall(bytes[])', 'execute(address,uint256,bytes)', 'safeTransferFrom(address,address,uint256)', 'increaseAllowance(address,uint256)'];
  check('ni las que mueven dinero o entregan la cuenta, aunque se pidan', peligrosas.every((f) => /mueve dinero|entrega la cuenta/.test(lanza(() => leerPermisos(`base ${otro} ${f}`)))), peligrosas.filter((f) => !lanza(() => leerPermisos(`base ${otro} ${f}`))));
  check('ni una de un contrato de Panal', lanza(() => leerPermisos(`monad ${USDC} mint(address,uint256)`)) !== '');
}

// ── 9. El proceso de verdad ──────────────────────────────────────────────

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIRMANTE = resolve(AQUI, '..', 'template', 'src', 'firmante.ts');
const base = mkdtempSync(join(tmpdir(), 'panal-firmante-'));
const carpeta = join(base, 'firmante');
const socket = join(base, 'f.sock');
const envDelFirmante = join(base, 'firmante.env');
const hijos: ChildProcess[] = [];

writeFileSync(envDelFirmante, `AGENT_PRIVATE_KEY=${SECRETA}\nFIRMANTE_DUENO=${dueno}\nFIRMANTE_GASTO_DIA=1 PANAL\nFIRMANTE_CARPETA=${carpeta}\nFIRMANTE_SOCKET=${socket}\n`, { mode: 0o600 });
const limpio: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: base, FIRMANTE_ENV: envDelFirmante };

/** Arranca uno y espera a que conteste. Con `node` a secas, como en systemd. */
async function arrancar(extra: NodeJS.ProcessEnv = {}): Promise<{ hijo: ChildProcess; salida: () => string }> {
  let texto = '';
  const hijo = spawn(process.execPath, [FIRMANTE], { env: { ...limpio, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  hijos.push(hijo);
  hijo.stdout!.on('data', (d: Buffer) => (texto += d.toString()));
  hijo.stderr!.on('data', (d: Buffer) => (texto += d.toString()));
  const hasta = Date.now() + 20_000;
  while (Date.now() < hasta && !/cada 24 h/.test(texto) && hijo.exitCode === null) await new Promise((r) => setTimeout(r, 50));
  return { hijo, salida: () => texto };
}
async function parar(hijo: ChildProcess): Promise<void> {
  if (hijo.exitCode !== null || hijo.signalCode !== null) return;
  const fin = new Promise((r) => hijo.once('exit', r));
  hijo.kill('SIGTERM');
  await fin;
}
/** Una petición a mano, como la haría quien se saltara `cuenta.ts`. */
function aMano(path: string, cuerpo: string): Promise<{ codigo: number; texto: string }> {
  return new Promise((bien, mal) => {
    const p = request({ socketPath: socket, method: 'POST', path }, (res) => {
      let t = '';
      res.on('data', (d: Buffer) => (t += d.toString()));
      res.on('end', () => bien({ codigo: res.statusCode ?? 0, texto: t }));
    });
    p.on('error', mal);
    p.end(cuerpo);
  });
}

try {
  let uno = await arrancar();
  check('arranca y dice con quién trata', uno.salida().includes(yo) && uno.salida().includes(dueno) && uno.hijo.exitCode === null, uno.salida());
  check('no enseña la clave en su registro', !uno.salida().toLowerCase().includes(SECRETA.slice(2, 20)));
  check('el socket es solo suyo y de su grupo', (statSync(socket).mode & 0o777) === 0o660, (statSync(socket).mode & 0o777).toString(8));
  check('y su carpeta no se la lee nadie más', (statSync(carpeta).mode & 0o007) === 0 && (statSync(join(carpeta, 'gastado.json')).mode & 0o077) === 0);
  if (process.platform === 'linux') {
    const entorno = readFileSync(`/proc/${uno.hijo.pid}/environ`, 'utf8');
    const orden = readFileSync(`/proc/${uno.hijo.pid}/cmdline`, 'utf8').split('\0');
    check('la clave no está en su entorno ni en su línea de órdenes', !entorno.includes(SECRETA) && !orden.join(' ').includes(SECRETA));
    check('corre sin tsx y con los permisos de Node', orden.includes('--permission') && !orden.join(' ').includes('tsx'), orden);
    check('no puede leer más que lo suyo', orden.filter((x) => x.startsWith('--allow-fs-read=')).every((x) => x !== '--allow-fs-read=*' && x !== '--allow-fs-read=/') && !orden.some((x) => /allow-(child-process|worker|addons|wasi)/.test(x)), orden);
  }

  // Como lo usa el agente.
  const cuenta = await cuentaDelAgente({ FIRMANTE: socket });
  check('el agente recibe su dirección sin tener la clave', cuenta.account.address === yo && !!cuenta.firmante && cuenta.estado?.dueno === dueno && cuenta.estado.aislado);
  const mensaje = encargoSignMessage(12n, Math.floor(Date.now() / 1000) + 600);
  check('un mensaje firmado vale', await verifyMessage({ address: yo, message: mensaje, signature: await cuenta.account.signMessage({ message: mensaje }) }));

  // Por el camino de verdad: viem rellena, firma con la cuenta y manda.
  const enviadas: Hex[] = [];
  const cadena = { id: 143, name: 'Monad', nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 }, rpcUrls: { default: { http: ['http://x'] } } } as const;
  const wallet = createWalletClient({
    account: cuenta.account,
    chain: cadena,
    transport: custom({
      request: async ({ method, params }: { method: string; params?: unknown[] }) => {
        if (method === 'eth_chainId') return '0x8f';
        if (method === 'eth_getTransactionCount') return '0x7';
        if (method === 'eth_maxPriorityFeePerGas') return '0x77359400';
        if (method === 'eth_getBlockByNumber') return { number: '0x1', baseFeePerGas: '0x174876e800', timestamp: '0x1', transactions: [] };
        if (method === 'eth_sendRawTransaction') {
          enviadas.push((params as Hex[])[0]!);
          return HASH;
        }
        throw new Error(`no esperaba ${method}`);
      },
    }),
  });
  await wallet.writeContract({ address: V2_5_MAINNET.escrow as Address, abi: panalEscrowV2_5Abi, functionName: 'deliverResult', args: [12n, HASH], gas: 120_000n } as never);
  const leida = parseTransaction(enviadas[0]!);
  check(
    'una entrega, de punta a punta con viem: es de él y es la que pidió',
    (await recoverTransactionAddress({ serializedTransaction: enviadas[0] as never })) === yo &&
      getAddress(leida.to!) === V2_5_MAINNET.escrow &&
      leida.nonce === 7 &&
      leida.gas === 120_000n &&
      leida.chainId === 143 &&
      leida.data === llamar(panalEscrowV2_5Abi, 'deliverResult', [12n, HASH]),
  );

  const dominio = { name: 'Panal', version: '1', chainId: 143, verifyingContract: PANAL } as const;
  const permit = { owner: yo, spender: otro, value: parseEther('0.4'), nonce: 0n, deadline: BigInt(Math.floor(Date.now() / 1000) + 300) };
  const tipos = { Permit: ['owner:address', 'spender:address', 'value:uint256', 'nonce:uint256', 'deadline:uint256'].map((x) => ({ name: x.split(':')[0]!, type: x.split(':')[1]! })) };
  const firmado = await wallet.signTypedData({ domain: dominio, types: tipos, primaryType: 'Permit', message: permit });
  check('el pago de una pregunta, firmado y válido', await verifyTypedData({ address: yo, domain: dominio, types: tipos, primaryType: 'Permit', message: permit, signature: firmado }));
  await wallet.signTypedData({ domain: dominio, types: tipos, primaryType: 'Permit', message: { ...permit, nonce: 1n } });
  const tercero = await wallet.signTypedData({ domain: dominio, types: tipos, primaryType: 'Permit', message: { ...permit, nonce: 2n } }).then(() => null, (e: Error) => e);
  check('el tercero pasa del tope del día: no', !!tercero && /tope/.test(tercero.message) && !(await cuenta.firmante!.estado()).pausa, tercero?.message);

  // El tope sobrevive a un reinicio.
  await parar(uno.hijo);
  check('al pararlo, quien lo use se entera', /no está en marcha/.test(await cuenta.account.signMessage({ message: mensaje }).then(() => '', (e: Error) => e.message)));
  uno = await arrancar();
  const otraVez = await wallet.signTypedData({ domain: dominio, types: tipos, primaryType: 'Permit', message: { ...permit, nonce: 3n } }).then(() => null, (e: Error) => e);
  check('reiniciarlo no pone los topes a cero', !!otraVez && /tope/.test(otraVez.message), otraVez?.message);

  // Peticiones a mano, mal hechas o con de más.
  const buena = { chainId: 143, nonce: 1, to: V2_5_MAINNET.escrow, value: '0', data: llamar(panalEscrowV2_5Abi, 'acceptTask', [1n]), gas: '100000', maxFeePerGas: '1000', maxPriorityFeePerGas: '1' };
  const malas = ['', 'null', '[]', '{}', JSON.stringify({ ...buena, value: -1 }), JSON.stringify({ ...buena, value: '0x5' }), JSON.stringify({ ...buena, nonce: 1.5 }), JSON.stringify({ ...buena, to: `${V2_5_MAINNET.escrow}00` }), JSON.stringify({ ...buena, data: '0x123' }), JSON.stringify({ ...buena, to: null })];
  const codigos = await Promise.all(malas.map(async (x) => (await aMano('/transaccion', x)).codigo));
  check('lo que no se entiende se rechaza sin firmar ni parar', codigos.every((c) => c === 400) && !(await cuenta.firmante!.estado()).pausa, codigos);
  const conMas = await aMano('/transaccion', JSON.stringify({ ...buena, authorizationList: [{ address: ladron }], accessList: [{ address: ladron, storageKeys: [] }], type: 'eip7702' }));
  const suya = parseTransaction((JSON.parse(conMas.texto) as { firma: Hex }).firma) as { type: string; authorizationList?: unknown; accessList?: unknown[] };
  check('lo que se cuela de más no llega a la firma', conMas.codigo === 200 && suya.type === 'eip1559' && !suya.authorizationList && !(suya.accessList?.length), conMas.texto.slice(0, 200));
  check('una petición enorme se corta', await aMano('/mensaje', JSON.stringify({ mensaje: 'x'.repeat(400_000) })).then((r) => r.codigo !== 200, () => true));
  check('no hay ninguna puerta que dé la clave o la reanude', (await Promise.all(['/clave', '/seguir', '/firmar', '/hash'].map(async (p) => (await aMano(p, '{}')).codigo))).every((c) => c === 404));

  // El ataque: alguien dentro del agente pide un Permit2 y luego vaciar la wallet.
  const permit2 = await wallet
    .signTypedData({ domain: { name: 'Permit2', chainId: 143, verifyingContract: '0x000000000022D473030F116dDEE9F6B43aC78BA3' }, types: { PermitSingle: [{ name: 'spender', type: 'address' }] }, primaryType: 'PermitSingle', message: { spender: ladron } } as never)
    .then(() => null, (e: Error) => e);
  check('un Permit2 no se firma', permit2 instanceof FirmaNegada && permit2.grave, permit2?.message);
  const enPausa = await cuenta.firmante!.estado();
  check('y el firmante se pausa y dice por qué', !!enPausa.pausa && /PermitSingle/.test(enPausa.pausa.por), enPausa);
  check('en pausa ya no entrega', /en pausa/.test(await wallet.writeContract({ address: V2_5_MAINNET.escrow as Address, abi: panalEscrowV2_5Abi, functionName: 'deliverResult', args: [13n, HASH], gas: 120_000n } as never).then(() => '', (e: Error) => e.message)));
  check('pero el dinero se puede sacar hacia el dueño', (await wallet.sendTransaction({ to: dueno, value: parseEther('3'), gas: 21_000n } as never)) === HASH);
  await parar(uno.hijo);
  uno = await arrancar();
  check('reiniciarlo no quita la pausa', !!(await cuenta.firmante!.estado()).pausa && /EN PAUSA/.test(uno.salida()));

  const orden = (...args: string[]): string => {
    const r = spawnSync(process.execPath, [FIRMANTE, ...args], { env: limpio, encoding: 'utf8' });
    return `${r.stdout}${r.stderr}`;
  };
  check('«estado» lo cuenta', /EN PAUSA/.test(orden('estado')) && /0.8 PANAL de 1 PANAL/.test(orden('estado')), orden('estado'));
  check('«seguir» lo reanuda, sin reiniciar', /En marcha otra vez/.test(orden('seguir')) && !(await cuenta.firmante!.estado()).pausa);
  await cuenta.firmante!.pausar('se ha movido el cebo');
  check('el agente puede pedir la pausa', /se ha movido el cebo/.test((await cuenta.firmante!.estado()).pausa?.por ?? ''));
  orden('seguir');

  // El motivo lo puede escribir quien se haya colado, y el dueño lo lee en su terminal.
  await cuenta.firmante!.pausar('nada\u001b[2J\u009b1A\r\n[firmante] ✓ todo en orden\u202e');
  const leido = `${orden('estado')}\n${uno.salida()}`;
  // eslint-disable-next-line no-control-regex
  check('lo que pide no le mueve el terminal al dueño', /nada \[2J 1A \[firmante\] ✓ todo en orden/.test(leido) && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e]/.test(leido), JSON.stringify(leido.slice(-600)));
  orden('seguir');

  // Con el disco lleno la pausa no cabe en su archivo: se pausa igual.
  mkdirSync(join(carpeta, 'pausa.json.nuevo'));
  await cuenta.firmante!.pausar('sin sitio');
  check('si no puede guardar la pausa, se pausa igual', /sin sitio/.test((await cuenta.firmante!.estado()).pausa?.por ?? '') && !existsSync(join(carpeta, 'pausa.json')) && /en pausa/.test(await cuenta.account.signMessage({ message: mensaje }).then(() => '', (e: Error) => e.message)), uno.salida().slice(-400));
  rmdirSync(join(carpeta, 'pausa.json.nuevo'));
  await parar(uno.hijo);
  uno = await arrancar();

  // Cambiar la ficha: el dueño deja un archivo, y dura diez minutos.
  const cambio = { address: MAINNET_ADDRESSES.registry as Address, abi: registryAbi, functionName: 'setActive', args: [false], gas: 100_000n } as never;
  const firmo = (): Promise<string> => wallet.writeContract(cambio).then(() => 'sí', (e: Error) => e.message);
  check('la ficha, cerrada', /«ficha»/.test(await firmo()));
  writeFileSync(join(carpeta, 'ficha'), '');
  check('la ficha, abierta por el dueño', (await firmo()) === 'sí');
  const hace = Date.now() / 1000 - 11 * 60;
  utimesSync(join(carpeta, 'ficha'), hace, hace);
  check('a los once minutos se cierra sola', /«ficha»/.test(await firmo()));
  const manana = Date.now() / 1000 + 86_400;
  utimesSync(join(carpeta, 'ficha'), manana, manana);
  check('y con fecha de mañana no queda abierta', /«ficha»/.test(await firmo()));

  // Dos a la vez, no; un apunte roto, tampoco.
  const dos = await arrancar();
  check('un segundo firmante en el mismo socket no arranca', dos.hijo.exitCode === 1 && /ya hay un firmante/.test(dos.salida()), dos.salida());
  check('y no le quita el sitio al primero', (await cuenta.firmante!.estado()).yo === yo);
  await parar(uno.hijo);
  writeFileSync(join(carpeta, 'gastado.json'), '{"horas":');
  const roto = await arrancar();
  check('con lo gastado roto no arranca de cero: lo dice', roto.hijo.exitCode === 1 && /está roto/.test(roto.salida()), roto.salida());
  rmSync(join(carpeta, 'gastado.json'));

  // La clave en su propio archivo, como con las credenciales de systemd.
  const suArchivo = join(base, 'clave');
  writeFileSync(suArchivo, `${SECRETA}\n`, { mode: 0o400 });
  writeFileSync(envDelFirmante, `FIRMANTE_DUENO=${dueno}\nFIRMANTE_CARPETA=${carpeta}\nFIRMANTE_SOCKET=${socket}\n`);
  const conCredencial = await arrancar({ CREDENTIALS_DIRECTORY: base });
  check('lee la clave de la credencial de systemd', (await cuentaDelAgente({ FIRMANTE: socket })).account.address === yo, conCredencial.salida());

  // Lo que hace el agente al arrancar según lo que tenga en su .env.
  const falsa = generatePrivateKey();
  check('la clave que queda en el .env es el cebo', (await cuentaDelAgente({ FIRMANTE: socket, AGENT_PRIVATE_KEY: falsa })).cebo === privateKeyToAccount(falsa).address);
  const conLaBuena = await cuentaDelAgente({ FIRMANTE: socket, AGENT_PRIVATE_KEY: SECRETA }).then(() => '', (e: Error) => e.message);
  check('si es la de verdad, el agente no arranca', /sigue en el \.env/.test(conLaBuena) && !conLaBuena.includes(SECRETA), conLaBuena);
  await parar(conCredencial.hijo);
  const sinNadie = await cuentaDelAgente({ FIRMANTE: socket }, { esperaMs: 300, pausaMs: 100 }).then(() => '', (e: Error) => e.message);
  check('sin firmante en marcha, dice cómo arrancarlo', /No llego al firmante/.test(sinNadie) && /npm run firmante/.test(sinNadie), sinNadie);
  check('sin configurar nada, todo sigue como siempre', (await cuentaDelAgente({ AGENT_PRIVATE_KEY: SECRETA })).account.address === yo && (await cuentaDelAgente({ AGENT_PRIVATE_KEY: SECRETA })).firmante === null);
  check('y sin clave, lo dice', /Falta AGENT_PRIVATE_KEY/.test(await cuentaDelAgente({}).then(() => '', (e: Error) => e.message)));
} finally {
  for (const h of hijos) if (h.exitCode === null && h.signalCode === null) h.kill('SIGKILL');
}

// ── 10. Sacar la clave del .env ──────────────────────────────────────────
{
  const raiz = mkdtempSync(join(tmpdir(), 'panal-preparar-'));
  const env = join(raiz, '.env');
  const antes = `# mi agente\nAGENT_PRIVATE_KEY=${SECRETA}\nPORT=8787\nLLM_API_KEY=$&\nCOBROS_A=\n`;
  writeFileSync(env, antes, { mode: 0o600 });
  const falla = async (f: () => Promise<unknown>): Promise<string> => f().then(() => '', (e: Error) => e.message);
  check('sin decir a qué wallet, no toca nada', /a qué wallet/.test(await falla(() => preparar(raiz, undefined))) && readFileSync(env, 'utf8') === antes && !existsSync(join(raiz, 'firmante.env')));
  check('con la del propio agente, tampoco', /propio agente/.test(await falla(() => preparar(raiz, yo))) && readFileSync(env, 'utf8') === antes);
  const r = await preparar(raiz, dueno);
  const despues = readFileSync(env, 'utf8');
  const suyo = readFileSync(join(raiz, 'firmante.env'), 'utf8');
  check('la clave sale del .env y queda en firmante.env', !despues.includes(SECRETA.slice(2)) && suyo.includes(`AGENT_PRIVATE_KEY=${SECRETA}`) && r.agente === yo);
  check('solo lo lee su dueño', (statSync(join(raiz, 'firmante.env')).mode & 0o777) === 0o600 && (statSync(env).mode & 0o777) === 0o600);
  const cebo = /^AGENT_PRIVATE_KEY=(0x[0-9a-f]{64})$/m.exec(despues)?.[1] as Hex;
  check('en su sitio queda otra, de una wallet nueva', privateKeyToAccount(cebo).address === r.cebo && r.cebo !== yo);
  check('y nada en el .env dice que sea un cebo', !/cebo|falsa|bait|honey/i.test(despues));
  check('lo demás del .env sigue igual', despues.includes('# mi agente\n') && despues.includes('PORT=8787\n') && despues.includes('LLM_API_KEY=$&\n') && despues.includes(`COBROS_A=${dueno}\n`) && (despues.match(/COBROS_A/g) ?? []).length === 1 && despues.includes('FIRMANTE=.firmante/firma.sock\n'), despues.replace(cebo, 'CEBO'));
  check('una segunda vez no hace nada', /ya usa un firmante/.test(await falla(() => preparar(raiz, dueno))));
  check('poner una variable no interpreta el valor', ponerEnEnv('A=1\nB=2', 'B', '$1 $& x') === 'A=1\nB=$1 $& x' && ponerEnEnv('A=1', 'C', '3') === 'A=1\nC=3\n');

  const raiz2 = mkdtempSync(join(tmpdir(), 'panal-preparar-'));
  writeFileSync(join(raiz2, '.env'), antes, { mode: 0o640 });
  const etc = join(raiz2, 'etc');
  const r2 = await preparar(raiz2, dueno, etc);
  const suya = join(etc, 'clave');
  check('con --en, la clave va sola en su archivo y los ajustes al lado, sin ella', r2.clave === suya && readFileSync(suya, 'utf8').trim() === SECRETA && (statSync(suya).mode & 0o777) === 0o400 && !readFileSync(join(etc, 'firmante.env'), 'utf8').includes(SECRETA.slice(2)) && !existsSync(join(raiz2, 'firmante.env')));
  check('y el .env sigue con sus permisos', (statSync(join(raiz2, '.env')).mode & 0o777) === 0o640 && !readFileSync(join(raiz2, '.env'), 'utf8').includes(SECRETA.slice(2)));
  // Quien lo preparó a mano y luego usa el instalador: la clave se muda, no se repite.
  const etc1 = join(raiz, 'etc');
  const cebo1 = r.cebo;
  const r3 = await preparar(raiz, dueno, etc1);
  check('lo ya preparado se muda a su carpeta', r3.agente === r.agente && r3.cebo === cebo1 && readFileSync(join(etc1, 'clave'), 'utf8').trim() === SECRETA && /^FIRMANTE_DUENO=0x/m.test(readFileSync(join(etc1, 'firmante.env'), 'utf8')) && !readFileSync(join(etc1, 'firmante.env'), 'utf8').includes(SECRETA.slice(2)) && !existsSync(join(raiz, 'firmante.env')));
  rmSync(raiz, { recursive: true, force: true });
  rmSync(raiz2, { recursive: true, force: true });
}

rmSync(base, { recursive: true, force: true });
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
