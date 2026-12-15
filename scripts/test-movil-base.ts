/**
 * La wallet del teléfono en Base: qué firma y qué no.
 *
 * En Base se firma lo de Panal en Base —el escrow, el registro, el tablón,
 * los precios, el `approve` de USDC de Base a ellos y el regalo de gas en
 * ETH—, y todo se mira POR CADENA: varias direcciones de Base son en Monad otros contratos
 * (el escrow de Base está donde la reputación del v2.5 de Monad), así que lo
 * que vale en una no puede valer en la otra.
 *
 *   pnpm exec tsx --tsconfig movil/tsconfig.json scripts/test-movil-base.ts
 */
import { encodeFunctionData, erc20Abi, getAddress, parseEther, type Abi, type Address, type Hex } from 'viem';
import { BASE_MAINNET, V2_5_MAINNET, panalEscrowV2_5Abi } from '@panal/sdk';
import { panalRegistryV2Abi } from '../src/contracts/abis';
import { NATIVE_CURRENCY, activeChain } from '../src/contracts/config';
import {
  FirmaBloqueada,
  olvidarPermisos,
  permitirEncargo,
  permitirRegaloDeGas,
  revisarTransaccion,
} from '../movil/src/lib/signingPolicy';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const MONAD = activeChain.id;
const BASE = 8453;
const AHORA = 1_800_000_000_000;
const cobra = getAddress('0x2222222222222222222222222222222222222222');
const otro = getAddress('0x3333333333333333333333333333333333333333');

const ESCROW_BASE = getAddress(BASE_MAINNET.escrow);
const REGISTRO_BASE = getAddress(BASE_MAINNET.registry);
const USDC_BASE = getAddress(BASE_MAINNET.usdc);
const ESCROW_MONAD = getAddress(V2_5_MAINNET.escrow);
const USDC_MONAD = getAddress(V2_5_MAINNET.usdc);

/** Si la política deja pasar la transacción; si no, el motivo. */
function pasa(t: { to: Address; data?: Hex; value?: bigint }, cadena: number): true | string {
  try {
    revisarTransaccion(t, AHORA, cadena);
    return true;
  } catch (e) {
    return e instanceof FirmaBloqueada ? e.detalle : `LANZÓ OTRA COSA: ${String(e)}`;
  }
}
const bloqueada = (r: true | string): boolean => r !== true && !r.startsWith('LANZÓ');

const createTask = (worker: Address, currency: Address, amount: bigint): Hex =>
  encodeFunctionData({
    abi: panalEscrowV2_5Abi as unknown as Abi,
    functionName: 'createTask',
    args: [
      {
        worker,
        taskHash: `0x${'ab'.repeat(32)}`,
        deadline: 1_900_000_000n,
        acceptWindow: 86_400n,
        reviewWindow: 259_200n,
        currency,
        amount,
      },
    ],
  });
const aprobar = (a: Address, importe: bigint): Hex =>
  encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [a, importe] });
const transferir = (a: Address, importe: bigint): Hex =>
  encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [a, importe] });
const alta = encodeFunctionData({
  abi: panalRegistryV2Abi as unknown as Abi,
  functionName: 'registerAgent',
  args: ['ipfs://ficha', 0n, USDC_BASE],
});
const retirar = (moneda: Address): Hex =>
  encodeFunctionData({ abi: panalEscrowV2_5Abi as unknown as Abi, functionName: 'withdraw', args: [moneda] });

const USDC5 = 5_000_000n;

console.log('\nLa política de firma, en Base\n');
olvidarPermisos();

check('un createTask en Base sin hoja, no', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5) }, BASE)));

permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_BASE, cadena: BASE }, AHORA);
check('con la hoja de Base, el createTask confirmado pasa', pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5) }, BASE) === true);
check('  y solo una vez', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5) }, BASE)));

permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_BASE, cadena: BASE }, AHORA);
check('otro importe que el confirmado, no', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5 + 1n) }, BASE)));
permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_BASE, cadena: BASE }, AHORA);
check('a otra persona que la confirmada, no', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(otro, USDC_BASE, USDC5) }, BASE)));

permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_BASE, cadena: MONAD }, AHORA);
check('una hoja de Monad no vale para un createTask en Base', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5) }, BASE)));

permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_MONAD, cadena: BASE }, AHORA);
check('ni una hoja de Base para un createTask en Monad', bloqueada(pasa({ to: ESCROW_MONAD, data: createTask(cobra, USDC_MONAD, USDC5) }, MONAD)));

const eth = parseEther('0.002');
permitirEncargo({ worker: cobra, amount: eth, currency: NATIVE_CURRENCY, cadena: BASE }, AHORA);
check('en ETH, mandando lo acordado, pasa', pasa({ to: ESCROW_BASE, data: createTask(cobra, NATIVE_CURRENCY, eth), value: eth }, BASE) === true);
permitirEncargo({ worker: cobra, amount: eth, currency: NATIVE_CURRENCY, cadena: BASE }, AHORA);
check('  mandando más ETH del acordado, no', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, NATIVE_CURRENCY, eth), value: eth * 2n }, BASE)));
permitirEncargo({ worker: cobra, amount: USDC5, currency: USDC_BASE, cadena: BASE }, AHORA);
check('  y ETH colado en un encargo en USDC, no', bloqueada(pasa({ to: ESCROW_BASE, data: createTask(cobra, USDC_BASE, USDC5), value: 1n }, BASE)));
olvidarPermisos();

check('retirar del escrow de Base, sí', pasa({ to: ESCROW_BASE, data: retirar(USDC_BASE) }, BASE) === true);
check('  pero con ETH dentro, no', bloqueada(pasa({ to: ESCROW_BASE, data: retirar(USDC_BASE), value: 1n }, BASE)));
check('algo que el escrow no tiene, no', bloqueada(pasa({ to: ESCROW_BASE, data: '0xdeadbeef' }, BASE)));

check('approve de USDC de Base al escrow de Base, sí', pasa({ to: USDC_BASE, data: aprobar(ESCROW_BASE, USDC5) }, BASE) === true);
check('approve de USDC de Base a otro, no', bloqueada(pasa({ to: USDC_BASE, data: aprobar(otro, USDC5) }, BASE)));
check('approve de USDC de Base al escrow de MONAD, no', bloqueada(pasa({ to: USDC_BASE, data: aprobar(ESCROW_MONAD, USDC5) }, BASE)));
check('transfer de USDC de Base, no', bloqueada(pasa({ to: USDC_BASE, data: transferir(otro, USDC5) }, BASE)));

check('el alta en el registro de Base, sí', pasa({ to: REGISTRO_BASE, data: alta }, BASE) === true);
check('  con ETH dentro, no', bloqueada(pasa({ to: REGISTRO_BASE, data: alta, value: 1n }, BASE)));

const regalo = parseEther('0.0005');
check('ETH suelto sin botón, no', bloqueada(pasa({ to: cobra, value: regalo }, BASE)));
permitirRegaloDeGas({ destino: cobra, value: regalo, cadena: BASE }, AHORA);
check('el regalo de gas confirmado, en Base, sí', pasa({ to: cobra, value: regalo }, BASE) === true);
permitirRegaloDeGas({ destino: cobra, value: regalo, cadena: BASE }, AHORA);
check('  a otra persona, no', bloqueada(pasa({ to: otro, value: regalo }, BASE)));
permitirRegaloDeGas({ destino: cobra, value: regalo, cadena: BASE }, AHORA);
check('  por más, no', bloqueada(pasa({ to: cobra, value: regalo * 10n }, BASE)));
permitirRegaloDeGas({ destino: cobra, value: regalo, cadena: MONAD }, AHORA);
check('un regalo armado en Monad no sale en Base', bloqueada(pasa({ to: cobra, value: regalo }, BASE)));
permitirRegaloDeGas({ destino: cobra, value: regalo, cadena: BASE }, AHORA);
check('ni uno armado en Base sale en Monad', bloqueada(pasa({ to: cobra, value: regalo }, MONAD)));
olvidarPermisos();

console.log('\nDirecciones que son otra cosa en la otra cadena\n');
for (const [nombre, dir] of Object.entries(BASE_MAINNET)) {
  if (typeof dir !== 'string' || ['escrow', 'registry', 'usdc'].includes(nombre)) continue;
  check(`${nombre} de Base (${dir.slice(0, 6)}…), en Base: no se firma`, bloqueada(pasa({ to: getAddress(dir), data: retirar(USDC_BASE) }, BASE)));
}
check('el escrow de MONAD, en Base: no', bloqueada(pasa({ to: ESCROW_MONAD, data: retirar(USDC_BASE) }, BASE)));
check('USDC de MONAD, en Base: no', bloqueada(pasa({ to: USDC_MONAD, data: aprobar(ESCROW_BASE, USDC5) }, BASE)));
check('el escrow de Base, en Monad (allí es otro contrato): no', bloqueada(pasa({ to: ESCROW_BASE, data: retirar(USDC_MONAD) }, MONAD)));
check('el registro de Base, en Monad: no', bloqueada(pasa({ to: REGISTRO_BASE, data: alta }, MONAD)));
check('en otra red (Ethereum), nada', bloqueada(pasa({ to: ESCROW_BASE, data: retirar(USDC_BASE) }, 1)));
check('crear un contrato en Base, no', bloqueada(pasa({ to: undefined as unknown as Address, data: '0x6080' }, BASE)));

console.log(fallos ? `\n${fallos} fallo(s).\n` : '\n✅ La wallet del teléfono solo firma en Base lo de Panal, y cada cosa en su cadena\n');
process.exit(fallos ? 1 : 0);
