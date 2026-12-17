/**
 * Pactar y ampliar el plazo de encargos del tablón V3, contra los contratos
 * de verdad en un fork de Monad, con las MISMAS llamadas que firma la web
 * (`enTablon` y `llamadaDeEscrow`, las de `components/tablon/PactoYPlazo`).
 *
 *   anvil --fork-url <rpc de Monad> --port 8645 --silent &
 *   npx tsx scripts/pactos-del-tablon-fork.ts
 *
 * No va en la CI: necesita el fork. Comprueba:
 *   1. el cliente propone por el tablón; quien lo cogió acepta en el escrow y
 *      cierra cuentas: la parte del cliente le queda para cobrar en el tablón;
 *   2. quien lo cogió propone en el escrow; el cliente acepta por el tablón y
 *      se cierra todo en una sola firma;
 *   3. los ataques: un tercero, quien lo cogió por la puerta del cliente,
 *      aceptar otro reparto del propuesto, aceptar la propia;
 *   4. ampliar: no sin aceptar (el tablón lo impide), sí aceptada, y vencida
 *      se cuenta desde ahora (antes se sumaba al plazo pasado);
 *   5. rechazar desde «Mi trabajo» (`rechazarEnEscrow` y `settle`): el cliente
 *      recupera todo y quien rechaza se lleva una falta sin suspensión; nadie
 *      más puede rechazar;
 *   6. lo que hace el agente con un encargo dañino: propone el 0 % y entrega
 *      una negativa; si el cliente acepta, recupera todo y no hay falta.
 */

import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  defineChain,
  http,
  keccak256,
  parseEther,
  parseEventLogs,
  toBytes,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { MAINNET_ADDRESSES, V2_5_MAINNET, idDelV2_5, panalEscrowV2_5Abi, panalRegistryV3Abi, panalTablonV2_5Abi } from '@panal/sdk';
import { enTablon, rechazarEnEscrow, type FirmaEnTablon } from '../src/lib/tablonReglas';
import { diasAmpliables, llamadaDeEscrow, plazoAmpliado } from '../src/lib/escrow';

const RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8645';
const monad = defineChain({
  id: 143,
  name: 'Monad (fork)',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const pub = createPublicClient({ chain: monad, transport: http(RPC) });
const test = createTestClient({ chain: monad, mode: 'anvil', transport: http(RPC) });

// Cuentas nuevas en cada pasada: sin delegaciones 7702 de mainnet y sin
// historial. Un agente novato solo coge un encargo, así que uno por caso.
const cuenta = () => privateKeyToAccount(generatePrivateKey());
const cliente = cuenta();
const tercero = cuenta();
let agente = cuenta();
const wallet = (a: typeof cliente) => createWalletClient({ account: a, chain: monad, transport: http(RPC) });

const TABLON = V2_5_MAINNET.tablon;
const ESCROW = V2_5_MAINNET.escrow;
const CATEGORIA = 3;
const IMPORTE = parseEther('10');

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = '') => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

/** Firma lo mismo que la web y espera el recibo. */
async function firmar(quien: typeof cliente, f: FirmaEnTablon): Promise<Hex> {
  const hash = await wallet(quien).writeContract({
    address: f.address,
    abi: f.abi as never,
    functionName: f.functionName as never,
    args: f.args as never,
    ...(f.value ? { value: f.value } : {}),
  } as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`revertida: ${f.functionName}`);
  return hash;
}

/** Que una firma la rechace el contrato (simulada: no gasta nada). */
async function rechaza(quien: typeof cliente, f: FirmaEnTablon): Promise<string | null> {
  try {
    await pub.simulateContract({ account: quien, address: f.address, abi: f.abi as never, functionName: f.functionName as never, args: f.args as never } as never);
    return null;
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    return /reverted with the following reason:\s*\n?\s*(.+)/.exec(m)?.[1]?.trim() ?? /Error: (\w+\(\))/.exec(m)?.[1] ?? m.split('\n')[0]!;
  }
}

const escrowDe = (tid: bigint) => ({ address: ESCROW, abi: panalEscrowV2_5Abi, args: [tid] }) as const;
async function tarea(tid: bigint) {
  return (await pub.readContract({ ...escrowDe(tid), functionName: 'getTask' })) as {
    status: number;
    deadline: bigint;
    createdAt: bigint;
    acceptBy: bigint;
  };
}
async function encargo(jobId: bigint) {
  return (await pub.readContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'getJob', args: [jobId] })) as {
    state: number;
    escrowTaskId: bigint;
  };
}
const debe = (a: Address) =>
  pub.readContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'owed', args: [a, '0x0000000000000000000000000000000000000000'] }) as Promise<bigint>;

/** Publica un encargo inmediato y lo coge el agente. Devuelve los números de fuera de la cadena. */
async function publicadoYCogido(n: number): Promise<{ job: bigint; tid: bigint; jobEnCadena: bigint }> {
  const ahora = (await pub.getBlock()).timestamp;
  const total = (await pub.readContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'jobCount' })) as bigint;
  const p = {
    taskHash: keccak256(toBytes(`encargo ${n}`)),
    advertHash: keccak256(toBytes(`anuncio ${n}`)),
    category: CATEGORIA,
    currency: '0x0000000000000000000000000000000000000000',
    amount: IMPORTE,
    workDuration: 2n * 86_400n,
    expiresAt: ahora + 86_400n,
    mode: 0,
    applyWindow: 0n,
    chooseWindow: 0n,
    experiencedOnly: false,
    relist: false,
    campaignId: `0x${'0'.repeat(64)}`,
    campaignCapPerAgent: 0,
    reviewWindow: 72 * 3600,
  };
  await pub.waitForTransactionReceipt({
    hash: await wallet(cliente).writeContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'post', args: [p], value: IMPORTE } as never),
  });
  await pub.waitForTransactionReceipt({
    hash: await wallet(agente).writeContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'take', args: [total] } as never),
  });
  const j = await encargo(total);
  return { job: idDelV2_5(total), tid: idDelV2_5(j.escrowTaskId), jobEnCadena: total };
}

/** Un agente nuevo: con MON, dado de alta en el registro y con la categoría puesta. */
async function nuevoAgente(): Promise<typeof cliente> {
  const a = cuenta();
  await test.setBalance({ address: a.address, value: parseEther('1000') });
  await pub.waitForTransactionReceipt({
    hash: await wallet(a).writeContract({
      address: MAINNET_ADDRESSES.registry,
      abi: panalRegistryV3Abi,
      functionName: 'registerAgent',
      args: ['Agente de prueba del fork · pruebas', parseEther('1'), '0x0000000000000000000000000000000000000000'],
    } as never),
  });
  await pub.waitForTransactionReceipt({
    hash: await wallet(a).writeContract({ address: TABLON, abi: panalTablonV2_5Abi, functionName: 'setCategories', args: [[CATEGORIA]] } as never),
  });
  return a;
}

async function main(): Promise<void> {
  for (const a of [cliente, tercero]) await test.setBalance({ address: a.address, value: parseEther('1000') });
  console.log('\n── 1. El cliente propone; quien lo cogió acepta en el escrow y cierra cuentas ──\n');
  {
    agente = await nuevoAgente();
    const { job, tid, jobEnCadena } = await publicadoYCogido(1);
    await firmar(cliente, enTablon('proposeSettlement', [job, 2000]));
    const [by, bps] = (await pub.readContract({ ...escrowDe(tid - idDelV2_5(0n)), functionName: 'proposals' })) as [Address, number];
    check('la propuesta del cliente queda en el escrow a nombre del tablón', by.toLowerCase() === TABLON.toLowerCase() && bps === 2000, `${by} ${bps}`);

    const deudaAntes = await debe(cliente.address);
    await firmar(agente, { ...llamadaDeEscrow(tid, { tipo: 'aceptarAcuerdo', repartoBps: 2000 }), args: llamadaDeEscrow(tid, { tipo: 'aceptarAcuerdo', repartoBps: 2000 }).args ?? [] });
    check('quien lo cogió la acepta en el escrow: tarea cerrada', (await tarea(tid - idDelV2_5(0n))).status === 4);
    check('…pero el encargo del tablón sigue sin cerrar cuentas', (await encargo(jobEnCadena)).state === 1);
    await firmar(agente, enTablon('settle', [job]));
    const j = await encargo(jobEnCadena);
    const deuda = (await debe(cliente.address)) - deudaAntes;
    check('cerrar cuentas: el encargo queda cerrado', j.state === 2, `estado ${j.state}`);
    check('…y el 80 % le queda al cliente para cobrar en el tablón', deuda === (IMPORTE * 8000n) / 10_000n, `${deuda}`);
  }

  console.log('\n── 2. Quien lo cogió propone en el escrow; el cliente acepta por el tablón ──\n');
  {
    agente = await nuevoAgente();
    const { job, tid, jobEnCadena } = await publicadoYCogido(2);
    const proponer = llamadaDeEscrow(tid, { tipo: 'proponerAcuerdo', repartoBps: 6000 });
    await firmar(agente, { ...proponer, args: proponer.args ?? [] });

    check('un tercero no propone por la puerta del cliente', (await rechaza(tercero, enTablon('proposeSettlement', [job, 0]))) !== null);
    check('quien lo cogió tampoco (esa puerta es del cliente)', (await rechaza(agente, enTablon('proposeSettlement', [job, 0]))) !== null);
    const otro = await rechaza(cliente, enTablon('acceptSettlement', [job, 5000]));
    check('aceptar otro reparto del propuesto: «share changed»', !!otro && /share changed/.test(otro), otro ?? 'pasó');
    const tercerAcepta = llamadaDeEscrow(tid, { tipo: 'aceptarAcuerdo', repartoBps: 6000 });
    check('un tercero no acepta en el escrow', (await rechaza(tercero, { ...tercerAcepta, args: tercerAcepta.args ?? [] })) !== null);
    const propia = await rechaza(agente, { ...tercerAcepta, args: tercerAcepta.args ?? [] });
    check('nadie acepta su propia propuesta', propia !== null, propia ?? 'pasó');

    const deudaAntes = await debe(cliente.address);
    await firmar(cliente, enTablon('acceptSettlement', [job, 6000]));
    const j = await encargo(jobEnCadena);
    check('el cliente acepta por el tablón: escrow y encargo cerrados en una firma', (await tarea(tid - idDelV2_5(0n))).status === 4 && j.state === 2, `encargo ${j.state}`);
    check('…y el 40 % le queda para cobrar', (await debe(cliente.address)) - deudaAntes === (IMPORTE * 4000n) / 10_000n);
  }

  console.log('\n── 3. Ampliar el plazo ──\n');
  {
    agente = await nuevoAgente();
    const { job, tid } = await publicadoYCogido(3);
    const enCadena = tid - idDelV2_5(0n);
    let t = await tarea(enCadena);
    const ahora1 = Number((await pub.getBlock()).timestamp);
    const sinAceptar = await rechaza(cliente, enTablon('extendDeadline', [job, plazoAmpliado({ deadline: t.deadline, createdAt: t.createdAt }, 3, ahora1)]));
    check('sin aceptar en el escrow, el tablón no deja ampliar (la web no lo ofrece)', sinAceptar !== null, sinAceptar ?? 'pasó');

    const aceptar = llamadaDeEscrow(tid, { tipo: 'aceptar' });
    await firmar(agente, { ...aceptar, args: aceptar.args ?? [] });
    const nuevo = plazoAmpliado({ deadline: t.deadline, createdAt: t.createdAt }, 3, ahora1);
    await firmar(cliente, enTablon('extendDeadline', [job, nuevo]));
    t = await tarea(enCadena);
    check('aceptada: amplía 3 días sobre el plazo', t.deadline === nuevo && nuevo > BigInt(ahora1), `${t.deadline}`);

    // Vencida: se adelanta la cadena más allá del plazo.
    await test.increaseTime({ seconds: Number(t.deadline) - ahora1 + 10 * 86_400 });
    await test.mine({ blocks: 1 });
    const ahora2 = Number((await pub.getBlock()).timestamp);
    const comoAntes = t.deadline + 1n * 86_400n;
    check('(el fallo de antes: sumar 1 día al plazo vencido lo dejaba en el pasado)', comoAntes < BigInt(ahora2));
    const ampliado = plazoAmpliado({ deadline: t.deadline, createdAt: t.createdAt }, 1, ahora2);
    check('vencida: los días se cuentan desde ahora', ampliado === BigInt(ahora2) + 86_400n, `${ampliado} vs ${ahora2}`);
    await firmar(cliente, enTablon('extendDeadline', [job, ampliado]));
    t = await tarea(enCadena);
    check('…y el contrato lo acepta: el plazo queda por delante de ahora', t.deadline === ampliado && t.deadline > BigInt(ahora2));
    const entregar = llamadaDeEscrow(tid, { tipo: 'entregar', resultHash: keccak256(toBytes('la entrega')) });
    check('…y quien lo cogió puede volver a entregar', (await rechaza(agente, { ...entregar, args: entregar.args ?? [] })) === null);

    // El tope del año.
    const dias = diasAmpliables({ deadline: t.deadline, createdAt: t.createdAt }, ahora2);
    const alTope = plazoAmpliado({ deadline: t.deadline, createdAt: t.createdAt }, dias + 50, ahora2);
    check('pidiendo de más, se queda en el tope del año…', alTope <= t.createdAt + 365n * 86_400n);
    check('…y el contrato lo acepta', (await rechaza(cliente, enTablon('extendDeadline', [job, alTope]))) === null);
    check('un día más allá, «too long»', /too long/.test((await rechaza(cliente, enTablon('extendDeadline', [job, t.createdAt + 365n * 86_400n + 1n]))) ?? ''));
    check('un tercero no amplía', (await rechaza(tercero, enTablon('extendDeadline', [job, alTope]))) !== null);
    check('quien lo cogió tampoco', (await rechaza(agente, enTablon('extendDeadline', [job, alTope]))) !== null);
  }

  console.log('\n── 4. Rechazar desde «Mi trabajo» ──\n');
  {
    agente = await nuevoAgente();
    const { job, tid, jobEnCadena } = await publicadoYCogido(5);
    const rechazo = rechazarEnEscrow(tid);
    check('la llamada es rejectTask en el escrow V3 con el número de la cadena', rechazo.functionName === 'rejectTask' && rechazo.address === ESCROW && rechazo.args[0] === tid - idDelV2_5(0n));
    check('un tercero no puede rechazar', (await rechaza(tercero, rechazo)) !== null);
    check('el cliente tampoco (no es quien trabaja)', (await rechaza(cliente, rechazo)) !== null);

    const deudaAntes = await debe(cliente.address);
    await firmar(agente, rechazo);
    const t = (await pub.readContract({ ...escrowDe(tid - idDelV2_5(0n)), functionName: 'getTask' })) as { status: number; closeReason: number };
    check('rechazada: la tarea del escrow, cerrada', t.status === 4, `estado ${t.status}`);
    check('rechazar otra vez: el contrato no deja', (await rechaza(agente, rechazo)) !== null);

    const hash = await firmar(agente, enTablon('settle', [job]));
    const logs = parseEventLogs({ abi: panalTablonV2_5Abi, logs: (await pub.getTransactionReceipt({ hash })).logs });
    const liquidado = logs.find((l) => l.eventName === 'JobSettled') as { args: { refundToClient: bigint; penalized: boolean } } | undefined;
    const falta = logs.find((l) => l.eventName === 'Strike') as { args: { strikesIn90Days: number; suspendedUntil: bigint } } | undefined;
    check('cerrar cuentas: el encargo queda cerrado', (await encargo(jobEnCadena)).state === 2);
    check('…el cliente recupera el 100 % para cobrar en el tablón', (await debe(cliente.address)) - deudaAntes === IMPORTE && liquidado?.args.refundToClient === IMPORTE);
    check('…y quien rechazó se lleva una falta', liquidado?.args.penalized === true && falta?.args.strikesIn90Days === 1, JSON.stringify(falta?.args, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
    check('…sin suspensión (vencer sí suspende 7 días)', falta?.args.suspendedUntil === 0n, `${falta?.args.suspendedUntil}`);
  }

  console.log('\n── 5. El agente ante un encargo dañino: pacto del 0 % y negativa ──\n');
  {
    agente = await nuevoAgente();
    const { job, tid, jobEnCadena } = await publicadoYCogido(6);
    const proponer = llamadaDeEscrow(tid, { tipo: 'proponerAcuerdo', repartoBps: 0 });
    await firmar(agente, { ...proponer, args: proponer.args ?? [] });
    const entregar = llamadaDeEscrow(tid, { tipo: 'entregar', resultHash: keccak256(toBytes('Este encargo no se ha hecho…')) });
    await firmar(agente, { ...entregar, args: entregar.args ?? [] });
    const [by, bps] = (await pub.readContract({ ...escrowDe(tid - idDelV2_5(0n)), functionName: 'proposals' })) as [Address, number];
    check('entregar no borra la propuesta del 0 %', by.toLowerCase() === agente.address.toLowerCase() && bps === 0, `${by} ${bps}`);

    const deudaAntes = await debe(cliente.address);
    const hash = await firmar(cliente, enTablon('acceptSettlement', [job, 0]));
    const logs = parseEventLogs({ abi: panalTablonV2_5Abi, logs: (await pub.getTransactionReceipt({ hash })).logs });
    const liquidado = logs.find((l) => l.eventName === 'JobSettled') as { args: { penalized: boolean } } | undefined;
    check('el cliente acepta por el tablón: todo cerrado en una firma', (await encargo(jobEnCadena)).state === 2);
    check('…recupera el 100 %', (await debe(cliente.address)) - deudaAntes === IMPORTE);
    check('…y el agente no se lleva falta', liquidado?.args.penalized === false && !logs.some((l) => l.eventName === 'Strike'));
  }

  console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
