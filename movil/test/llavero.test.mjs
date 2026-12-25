/**
 * El llavero, contra un localStorage y un crypto de mentira.
 *
 * Lo que se comprueba de verdad: que el PIN equivocado NO abre, que las
 * palabras vuelven a salir iguales después de cerrar y reabrir, y que lo
 * guardado en disco no contiene la frase en claro.
 */
import { webcrypto } from 'node:crypto';

const disco = new Map();
globalThis.localStorage = {
  getItem: (k) => (disco.has(k) ? disco.get(k) : null),
  setItem: (k, v) => disco.set(k, String(v)),
  removeItem: (k) => disco.delete(k),
};
// Node 24 ya trae crypto global; solo falta randomUUID en algunas versiones.
if (!globalThis.crypto.randomUUID) globalThis.crypto.randomUUID = webcrypto.randomUUID.bind(webcrypto);
globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

const ll = await import('../src/lib/llavero.ts');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};

console.log('\nllavero vacío');
dice('no hay llavero al empezar', ll.hayLlavero() === false);
dice('listar da lista vacía', ll.listar().length === 0);

console.log('\ncrear el llavero');
const llave = await ll.crearLlavero('123456');
dice('ahora sí hay llavero', ll.hayLlavero() === true);
dice('devuelve una clave', !!llave);
let repitio = false;
try { await ll.crearLlavero('999999'); } catch { repitio = true; }
dice('crear dos veces falla en vez de pisar', repitio);

console.log('\nabrir');
dice('el PIN bueno abre', (await ll.abrir('123456')) !== null);
dice('el PIN malo devuelve null, no revienta', (await ll.abrir('000000')) === null);
dice('un PIN de otra longitud tampoco', (await ll.abrir('12345')) === null);

console.log('\ncrear una wallet');
const { wallet, palabras } = await ll.crearWallet(llave, 'Dueña de Audit');
dice('doce palabras', palabras.length === 12);
dice('dirección con formato', /^0x[0-9a-fA-F]{40}$/.test(wallet.direccion));
dice('nace sin copia apuntada', wallet.copiada === false);
dice('aparece en la lista', ll.listar().length === 1);
dice('la lista NO trae la semilla', ll.listar()[0].semilla === undefined);

console.log('\nlo que queda escrito en el disco');
const crudo = disco.get('panal:llavero:v1');
dice('no está la frase en claro', !crudo.includes(palabras.join(' ')));
// En los VALORES, no en los nombres de los campos: hay uno que se llama `version`,
// que es también una de las 2048 palabras, y cuando tocaba daba una falsa alarma.
const escrito = [];
JSON.parse(crudo, (_, v) => { if (typeof v === 'string') escrito.push(...v.split(/\s+/)); return v; });
dice('ni una sola palabra suelta rastreable', escrito.length > 0 && !palabras.some((p) => escrito.includes(p)));
dice('la dirección sí está en claro', crudo.includes(wallet.direccion));

console.log('\ncerrar y volver a abrir');
const llave2 = await ll.abrir('123456');
const otra = await ll.verPalabras(llave2, wallet.id);
dice('las palabras vuelven iguales', otra.join(' ') === palabras.join(' '));

console.log('\nun PIN equivocado no descifra');
const falsa = await ll.abrir('654321');
dice('ni siquiera abre', falsa === null);

console.log('\nmarcas y borrado');
ll.marcarCopiada(wallet.id);
dice('queda marcada como copiada', ll.listar()[0].copiada === true);
ll.renombrar(wallet.id, '  Otra  ');
dice('renombra y recorta espacios', ll.listar()[0].nombre === 'Otra');
const { wallet: w2 } = await ll.crearWallet(llave2, 'Segunda');
dice('dos wallets', ll.listar().length === 2);
dice('direcciones distintas', w2.direccion !== wallet.direccion);
ll.borrar(wallet.id);
dice('borra solo la suya', ll.listar().length === 1 && ll.listar()[0].id === w2.id);
dice('el llavero sigue abriéndose', (await ll.abrir('123456')) !== null);

console.log('\ntraer una wallet de fuera');
const FRASE = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
// La clave de la cuenta 0 de Hardhat, publicada en su documentación desde
// siempre. Está aquí porque su dirección es conocida y se puede comprobar, y
// porque escribir una de verdad en un test sería exactamente lo que no hay que
// hacer. No tiene nada, en ninguna red.
const CLAVE = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const llave3 = await ll.abrir('123456');

const conPalabras = await ll.importarWallet(llave3, 'De fuera', FRASE);
dice('entra con doce palabras', conPalabras.ok === true);
dice(
  'y da la dirección de esa frase',
  conPalabras.ok && conPalabras.wallet.direccion === '0x58A57ed9d8d624cBD12e2C467D34787555bB1b25',
);
dice('queda marcada como importada', conPalabras.ok && conPalabras.wallet.importada === true);
dice(
  'y como ya copiada: su copia estaba fuera desde antes',
  conPalabras.ok && conPalabras.wallet.copiada === true,
);
dice(
  'las palabras vuelven a salir',
  (await ll.verPalabras(llave3, conPalabras.wallet.id)).join(' ') === FRASE,
);

const repetida = await ll.importarWallet(llave3, 'La misma', FRASE.toUpperCase());
dice('la misma wallet dos veces se rechaza', repetida.ok === false);
dice('y lo dice sin lanzar nada', !repetida.ok && repetida.pega === 'repetida');

const numerada = await ll.importarWallet(
  llave3,
  'Pegada de una lista',
  FRASE.split(' ').map((p, i) => `${i + 1}. ${p}`).join('\n'),
);
dice('pegada con numeración se rechaza por repetida, no por ilegible', numerada.pega === 'repetida');

const rota = await ll.importarWallet(llave3, 'Rota', FRASE.replace(/yellow$/, 'zoo'));
dice('doce palabras con la suma de control mal NO entran', rota.ok === false);
dice('y lo dice por las palabras', !rota.ok && rota.pega === 'palabras-no-cuadran');

const basura = await ll.importarWallet(llave3, 'Basura', 'hola qué tal');
dice('cualquier cosa se rechaza', basura.ok === false);

const conClave = await ll.importarWallet(llave3, 'Del .env', CLAVE);
dice('entra con una clave privada', conClave.ok === true);
dice(
  'y da su dirección',
  conClave.ok && conClave.wallet.direccion === '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
);
dice('se guarda como clave, no como palabras', conClave.ok && conClave.wallet.tipo === 'clave');
let sinPalabras = false;
try { await ll.verPalabras(llave3, conClave.wallet.id); } catch { sinPalabras = true; }
dice('y no promete doce palabras que no tiene', sinPalabras);
dice(
  'la clave vuelve a salir entera',
  (await ll.verSecreto(llave3, conClave.wallet.id)).texto === CLAVE,
);

console.log('\nla semilla poscuántica');
const semillaPalabras = await ll.semillaPoscuanticaDe(llave3, conPalabras.wallet.id);
dice(
  'una wallet de palabras da la semilla BIP-39 de sus palabras (calculada aparte con PBKDF2)',
  semillaPalabras !== null && Buffer.from(semillaPalabras).toString('hex') === '878386efb78845b3355bd15ea4d39ef97d179cb712b77d5c12b6be415fffeffe5f377ba02bf3f8544ab800b955e51fbff09828f682052a20faa6addbbddfb096',
);
dice('una wallet con clave privada no tiene semilla poscuántica', (await ll.semillaPoscuanticaDe(llave3, conClave.wallet.id)) === null);

console.log('\nfirmar con lo guardado');
const cuentaPalabras = await ll.cuentaDe(llave3, conPalabras.wallet.id);
dice('la cuenta de la frase es la de su dirección', cuentaPalabras.address === conPalabras.wallet.direccion);
const cuentaClave = await ll.cuentaDe(llave3, conClave.wallet.id);
dice('la cuenta de la clave, también', cuentaClave.address === conClave.wallet.direccion);
dice('y sabe firmar', typeof cuentaClave.signMessage === 'function');

console.log('\nlo importado tampoco queda en claro');
const crudo2 = disco.get('panal:llavero:v1');
dice('no está la frase importada', !crudo2.includes(FRASE));
dice('no está la clave importada', !crudo2.includes(CLAVE.slice(2)));

console.log('\nlas esperas del PIN no se saltan con el reloj');
{
  const H = 60 * 60_000;
  // Diez fallos: una hora de espera.
  const f = (o = {}) => ({ n: 10, ultimo: 1_000_000, ...o });
  const falta = (fallos, reloj) => ll.faltaParaProbar(fallos, reloj).falta;

  // Sin reloj del arranque (el navegador, o un fallo de la versión anterior): la hora de pared.
  dice('pared: a la media hora falta media hora', falta(f(), { pared: 1_000_000 + H / 2 }) === H / 2);
  const atras = ll.faltaParaProbar(f(), { pared: 500 });
  dice('pared: un reloj que vuelve atrás cuenta entera desde ahora', atras.falta === H && atras.corregir?.ultimo === 500);

  // Con él, la hora del teléfono no entra en la cuenta.
  const enElFallo = { desdeArranque: 5_000 };
  dice(
    'adelantar la hora del teléfono un día no salta la espera',
    falta(f(enElFallo), { pared: 1_000_000 + 24 * H, desdeArranque: 65_000 }) === H - 60_000,
  );
  dice('atrasarla tampoco la alarga', falta(f(enElFallo), { pared: 0, desdeArranque: 65_000 }) === H - 60_000);
  dice('pasada la hora de verdad, ya se puede', falta(f(enElFallo), { pared: 0, desdeArranque: 5_000 + H }) === 0);
  dice(
    'reiniciar no salta nada: cuenta solo lo que lleva encendido',
    falta(f({ desdeArranque: 50_000 }), { pared: 1_000_000 + 24 * H, desdeArranque: 20_000 }) === H - 20_000,
  );
  dice('tras un reinicio de hace más de una hora, ya se puede', falta(f({ desdeArranque: 50_000 }), { pared: 0, desdeArranque: 2 * H }) === 0);
  dice(
    'un reinicio con más tiempo encendido que en el fallo cuenta la diferencia (se espera de más, nunca de menos)',
    falta(f({ desdeArranque: 50_000 }), { pared: 0, desdeArranque: 51_000 }) === H - 1_000,
  );
  dice(
    'un contador de arranques en el registro (de un `adb`) no cambia nada',
    falta(f({ desdeArranque: 50_000, arranques: 1 }), { pared: 0, desdeArranque: 51_000, arranques: 2 }) === H - 1_000,
  );
  dice(
    'cada vez más: 1, 5, 15 y 30 minutos, y desde el décimo una hora siempre',
    [6, 7, 8, 9, 10, 40].map((n) => ll.esperaTrasFallos(n) / 60_000).join() === '1,5,15,30,60,60',
  );
  dice('con cuatro fallos no hay espera', falta({ n: 4, ultimo: 0 }, { pared: 0 }) === 0);

  // De punta a punta en Node (sin plugin: hora de pared).
  for (let i = 0; i < 5; i++) await ll.abrir('000000');
  const espera = await ll.esperaDelPin();
  dice('tras cinco fallos toca esperar medio minuto', espera > 29_000 && espera <= 30_000);
  dice('durante la espera ni el PIN bueno abre', (await ll.abrir('123456')) === null);
  const guardado = JSON.parse(disco.get('panal:llavero:fallos:v1'));
  dice('el intento durante la espera no cuenta como fallo', guardado.n === 5);
  dice('la huella sí abre durante la espera (el PIN lo da el chip)', (await ll.abrir('123456', { deHuella: true })) !== null);
  disco.set('panal:llavero:fallos:v1', JSON.stringify(guardado));
  disco.set('panal:llavero:fallos:v1', JSON.stringify({ ...guardado, ultimo: guardado.ultimo - 31_000 }));
  dice('pasada la espera, el PIN bueno abre', (await ll.abrir('123456')) !== null);
  dice('y los fallos vuelven a cero', !disco.has('panal:llavero:fallos:v1'));

  // Un fallo guardado con el reloj del arranque se lee entero; lo raro se descarta.
  disco.set('panal:llavero:fallos:v1', JSON.stringify({ n: 5, ultimo: Date.now(), desdeArranque: 'x' }));
  dice('un registro con basura en los relojes sigue esperando por la pared', (await ll.esperaDelPin()) > 29_000);
  disco.delete('panal:llavero:fallos:v1');

  const rl = await import('../src/lib/reloj.ts');
  dice('fuera de Android el reloj solo da la pared', Object.keys(await rl.leerReloj()).join() === 'pared');
  dice('lectura buena', JSON.stringify(rl.lecturaValida(1, { desdeArranque: 9 })) === '{"pared":1,"desdeArranque":9}');
  dice('un reloj negativo o raro no vale', JSON.stringify(rl.lecturaValida(1, { desdeArranque: -5 })) === '{"pared":1}' && JSON.stringify(rl.lecturaValida(1, null)) === '{"pared":1}');
}

console.log('\nwallets escritas por la versión anterior');
const anterior = JSON.parse(crudo2);
delete anterior.wallets[0].tipo;
delete anterior.wallets[0].importada;
disco.set('panal:llavero:v1', JSON.stringify(anterior));
dice('sin `tipo` se leen como palabras', ll.listar()[0].tipo === 'palabras');
dice('y como creadas aquí', ll.listar()[0].importada === false);

console.log('\ndisco corrupto');
disco.set('panal:llavero:v1', '{roto');
dice('no revienta al leer', ll.hayLlavero() === false);
dice('listar devuelve vacío', ll.listar().length === 0);

console.log(`\n${bien} bien, ${mal} mal\n`);
process.exit(mal ? 1 : 0);
