// Que en un WebView viejo no falten las funciones que la app da por hechas. Aquí se
// quitan de Node, se carga `compat.ts` y se mira que las repuestas valgan lo mismo.
// Sin `randomUUID` no se podía crear ni traer una wallet; sin `AbortSignal.timeout`
// reventaba cada pregunta a la red.
let bien = 0, mal = 0;
const dice = (q, c) => { if (c) { bien++; console.log('  ✅', q); } else { mal++; console.log('  ❌', q); } };

const Cripto = Object.getPrototypeOf(globalThis.crypto);
delete Cripto.randomUUID;
delete AbortSignal.timeout;
delete Object.hasOwn;
dice('de partida, no están', !crypto.randomUUID && !AbortSignal.timeout && !Object.hasOwn);

await import('../src/compat.ts');

const ids = Array.from({ length: 2000 }, () => crypto.randomUUID());
dice('randomUUID da un UUID versión 4', ids.every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x)));
dice('y ninguno repetido', new Set(ids).size === ids.length);

const s = AbortSignal.timeout(30);
dice('AbortSignal.timeout no corta antes de tiempo', !s.aborted);
await new Promise((r) => setTimeout(r, 90));
dice('y corta cuando toca', s.aborted);

dice('hasOwn distingue lo propio de lo heredado', Object.hasOwn({ a: 1 }, 'a') && !Object.hasOwn({}, 'toString'));

// Donde ya están, no se tocan: ni se pisan ni se cambian por las de aquí.
const mias = [crypto.randomUUID, AbortSignal.timeout, Object.hasOwn];
await import('../src/compat.ts?otra');
dice('si ya están, se dejan como están', mias[0] === crypto.randomUUID && mias[1] === AbortSignal.timeout && mias[2] === Object.hasOwn);

console.log(`\n${bien} bien, ${mal} mal`);
if (mal) process.exit(1);
