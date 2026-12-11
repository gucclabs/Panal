/**
 * Panal — los fallos de PIN del llavero esperan, y cerrar la app no lo borra.
 *
 *     npx tsx --tsconfig movil/tsconfig.json scripts/test-movil-pin.ts
 *
 * Sin esperas, con el teléfono desbloqueado en la mano se probaba el millón de
 * PIN a medio segundo cada uno: unos seis días. Se comprueba que los cinco
 * primeros fallos no esperan, que después sí y cada vez más, que durante la
 * espera ni el PIN bueno abre (y no cuenta como fallo), que la huella no
 * espera, que un reloj atrasado no la acorta y que acertar lo deja a cero.
 */

// Lo justo del navegador para que el llavero se guarde (en memoria).
const disco = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => disco.get(k) ?? null,
    setItem: (k: string, v: string) => void disco.set(k, String(v)),
    removeItem: (k: string) => void disco.delete(k),
    clear: () => disco.clear(),
  },
});

const { abrir, crearLlavero, esperaDelPin, esperaTrasFallos, prepararLlavero } = await import('../movil/src/lib/llavero.js');

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

await prepararLlavero(null);
await crearLlavero('246810');
check('el PIN bueno abre', (await abrir('246810')) !== null);

console.log('\n── Los cinco primeros fallos no esperan ──');
for (let i = 1; i <= 5; i++) await abrir('000000');
check('  tras cinco fallos ya hay que esperar 30 s', Math.round(esperaDelPin() / 1000) === 30, String(esperaDelPin()));

console.log('\n── Durante la espera ──');
check('  ni el PIN bueno abre', (await abrir('246810')) === null);
check('  y probar no alarga la espera (no cuenta como fallo)', Math.round(esperaDelPin() / 1000) === 30, String(esperaDelPin()));
check('  la huella sí abre (el PIN lo da el chip tras la huella)', (await abrir('246810', { deHuella: true })) !== null);
check('  y acertar lo deja a cero', esperaDelPin() === 0);

console.log('\n── Cada vez más ──');
for (let i = 1; i <= 5; i++) await abrir('000000');
const ahora = Date.now();
check('  quinto fallo: 30 s', Math.round(esperaDelPin(ahora) / 1000) === 30);
// Pasada la espera, otro fallo: un minuto.
const f = JSON.parse(disco.get('panal:llavero:fallos:v1')!) as { n: number; ultimo: number };
disco.set('panal:llavero:fallos:v1', JSON.stringify({ n: f.n, ultimo: ahora - 31_000 }));
check('  pasados los 30 s se puede probar', esperaDelPin() === 0);
await abrir('000000');
check('  sexto fallo: 1 min', Math.round(esperaDelPin() / 1000) === 60, String(esperaDelPin()));
check('  la escala: 5 min, 15 min, 30 min y luego 1 h siempre', [7, 8, 9, 10, 40].map(esperaTrasFallos).join(',') === [300_000, 900_000, 1_800_000, 3_600_000, 3_600_000].join(','));
check('  un millón de PIN a 1 h cada uno pasa de cien años', (1_000_000 * esperaTrasFallos(10)) / (365 * 86_400_000) > 100);

console.log('\n── El reloj y el disco ──');
check('  atrasar el reloj del teléfono no acorta la espera', Math.round(esperaDelPin(Date.now() - 86_400_000) / 1000) === 60);
check('  los fallos viven en disco (cerrar la app no los borra)', disco.has('panal:llavero:fallos:v1'));

console.log(fallos === 0 ? '\n✅ El PIN no se puede probar a lo bruto\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
