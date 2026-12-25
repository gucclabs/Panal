/**
 * Lo que enseña /en-vivo: el orden de los eventos con dos cadenas a la vez, los
 * encargos más grandes sin comparar monedas, y «hace cuánto» en días.
 *
 *     npx tsx scripts/test-en-vivo.ts
 */
import { PANAL_TOKEN_ADDRESS, USDC_BASE_ADDRESS, USDC_TOKEN_ADDRESS } from '../src/contracts/config';
import { timeAgo } from '../src/data/events';
import { losMayores, type TopTask } from '../src/hooks/useTopTasks';
import { masNuevoPrimero, type IndexedEvent } from '../src/lib/indexer';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detalle ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
}

console.log('\n── El orden, con Monad y Base mezclados ──');
const ev = (id: string, cadena: 'monad' | 'base', blockNumber: number, ts: number, logIndex = 0): IndexedEvent =>
  ({ id, cadena, blockNumber, ts, logIndex, contract: 'escrow25', event: 'TaskCreated', txHash: '0x', args: {} }) as IndexedEvent;
// Los números de bloque de verdad: Monad por el 133 millones, Base por el 75.
const orden = [ev('m-viejo', 'monad', 133_000_000, 1000), ev('b-nuevo', 'base', 75_000_000, 2000), ev('m-medio', 'monad', 133_000_900, 1500)]
  .sort(masNuevoPrimero).map((e) => e.id).join();
check('lo más reciente de Base sale primero aunque su bloque sea menor', orden === 'b-nuevo,m-medio,m-viejo', orden);
const mismo = [ev('a', 'monad', 10, 5, 1), ev('b', 'monad', 10, 5, 7), ev('c', 'monad', 11, 5, 0)].sort(masNuevoPrimero).map((e) => e.id).join();
check('en el mismo segundo, por bloque y por orden dentro de él', mismo === 'c,b,a', mismo);

console.log('\n── Los encargos más grandes ──');
const MON = '0x0000000000000000000000000000000000000000';
let n = 0n;
const tarea = (cantidad: bigint, currency: string, createdAt: number, cadena = 143): TopTask =>
  ({ id: n++, client: '0x1', worker: '0x2', amountWei: cantidad, taskHash: '0x', createdAt: BigInt(createdAt), currency, cadena });
const E18 = 10n ** 18n;
const todas = [
  tarea(5n * E18, MON, 100), tarea(9n * E18, MON, 5), // el de 9 MON es de antes
  tarea(1000n * E18, PANAL_TOKEN_ADDRESS, 100), tarea(900n * E18, PANAL_TOKEN_ADDRESS, 100), tarea(800n * E18, PANAL_TOKEN_ADDRESS, 100), tarea(700n * E18, PANAL_TOKEN_ADDRESS, 100),
  tarea(3_000_000n, USDC_TOKEN_ADDRESS, 100), tarea(8_000_000n, USDC_BASE_ADDRESS, 100, 8453),
  tarea(E18 / 1000n, MON, 100, 8453), // ETH: lo nativo de Base
  tarea(0n, MON, 100),
];
const cinco = losMayores(todas, 50, 5);
const de = (t: TopTask) => `${t.amountWei}@${t.cadena}`;
check('están las cuatro monedas, no solo la de números más grandes', new Set(cinco.map((t) => `${t.currency?.toLowerCase()}@${t.cadena}`)).size >= 4, cinco.map(de).join());
check('el mayor en USDC es el de Base, y va delante del otro', cinco[0]!.amountWei === 8_000_000n && cinco[0]!.cadena === 8453 && cinco[1]!.amountWei === 3_000_000n, cinco.map(de).join());
check('lo de antes de la fecha no sale', !cinco.some((t) => t.amountWei === 9n * E18));
check('lo de importe cero no sale', !losMayores(todas, 50, 50).some((t) => t.amountWei === 0n));
check('cinco como mucho', cinco.length === 5, String(cinco.length));
const solo = losMayores(todas.filter((t) => t.currency === PANAL_TOKEN_ADDRESS), 50, 3).map((t) => t.amountWei / E18).join();
check('con una sola moneda, sus mayores en orden', solo === '1000,900,800', solo);
check('sin encargos, lista vacía', losMayores([], 0, 5).length === 0);

console.log('\n── Hace cuánto ──');
const t = (k: string, o?: Record<string, unknown>) => `${k.split('.').at(-1)}:${o?.count ?? ''}`;
const casos: [number, string][] = [[0, 'now:'], [59, 'seconds:59'], [60, 'minutes:1'], [3600, 'hours:1'], [47 * 3600, 'hours:47'], [48 * 3600, 'days:2'], [2588 * 3600, 'days:107']];
for (const [s, bien] of casos) check(`${s} s → ${bien}`, timeAgo(s, t) === bien, timeAgo(s, t));

console.log(fallos === 0 ? '\n✅ todo bien' : `\n❌ ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
