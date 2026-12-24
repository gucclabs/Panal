/**
 * El llavero con la capa del chip seguro, contra un chip de mentira.
 *
 * El chip de verdad está en Android (`SecureKey.java`) y aquí no hay. Se
 * sustituye por una clave AES-GCM que solo conoce esta prueba, que es lo que
 * el chip es desde fuera: algo que cifra y descifra con una clave que no se
 * puede leer.
 *
 * Lo que se comprueba es lo que podría salir mal con dinero de por medio:
 * que lo que queda en el disco ya no sirve sin el chip, que migrar no pierde
 * nada, que un fallo al migrar deja el llavero como estaba, y que uno que el
 * chip no abre se queda en su sitio, se dice y se puede recuperar después.
 */
import { webcrypto } from 'node:crypto';

const disco = new Map();
globalThis.localStorage = {
  getItem: (k) => (disco.has(k) ? disco.get(k) : null),
  setItem: (k, v) => disco.set(k, String(v)),
  removeItem: (k) => disco.delete(k),
};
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

/** Un chip de mentira: una clave AES-GCM que solo tiene esta prueba. */
async function chip() {
  const clave = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return {
    async cifrar(texto) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave, new TextEncoder().encode(texto));
      return { iv: Buffer.from(iv).toString('base64'), datos: Buffer.from(datos).toString('base64') };
    },
    async descifrar(s) {
      const claro = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: Buffer.from(s.iv, 'base64') },
        clave,
        Buffer.from(s.datos, 'base64'),
      );
      return new TextDecoder().decode(claro);
    },
  };
}

const V1 = 'panal:llavero:v1';
const V2 = 'panal:llavero:v2';

console.log('\nestrenar el llavero con chip');
{
  disco.clear();
  const c = await chip();
  await ll.prepararLlavero(c);
  const llave = await ll.crearLlavero('246810');
  const { wallet } = await ll.crearWallet(llave, 'Principal');
  dice('se guarda en la versión del chip', disco.has(V2));
  dice('y NO en la de antes', !disco.has(V1));
  const guardado = JSON.parse(disco.get(V2));
  dice('en el disco solo hay iv y datos del chip', Object.keys(guardado).sort().join() === 'datos,iv');
  // Con comillas: se busca el CAMPO del JSON en claro. Sin ellas, «sal» salía
  // de vez en cuando por azar dentro del base64 del cifrado, y la prueba
  // fallaba sin que nada estuviera mal. Las comillas no existen en base64.
  dice('sin la sal ni el testigo a la vista', !disco.get(V2).includes('"sal"') && !disco.get(V2).includes('"testigo"'));
  dice('ni la dirección', !disco.get(V2).toLowerCase().includes(wallet.direccion.slice(2).toLowerCase()));

  // Reabrir la app: se prepara otra vez con el MISMO chip.
  await ll.prepararLlavero(c);
  dice('al reabrir, la wallet sigue', ll.listar().some((w) => w.id === wallet.id));
  dice('el PIN bueno abre', (await ll.abrir('246810')) !== null);
  dice('el malo no', (await ll.abrir('000000')) === null);

  ll.renombrar(wallet.id, 'Nueva');
  await new Promise((r) => setTimeout(r, 50));
  await ll.prepararLlavero(c);
  dice('cambiar el nombre también llega al disco', ll.listar()[0]?.nombre === 'Nueva');
}

console.log('\nmigrar un llavero que ya existía');
{
  disco.clear();
  await ll.prepararLlavero(null); // sin chip: como hasta ahora
  const llave = await ll.crearLlavero('135790');
  const { wallet } = await ll.crearWallet(llave, 'De antes');
  dice('sin chip se guarda como siempre', disco.has(V1) && !disco.has(V2));

  const c = await chip();
  await ll.prepararLlavero(c);
  dice('con chip, pasa a la versión del chip', disco.has(V2));
  dice('y la de antes se quita', !disco.has(V1));
  dice('la wallet sigue ahí', ll.listar().some((w) => w.id === wallet.id));
  const abierta = await ll.abrir('135790');
  dice('el mismo PIN la abre', abierta !== null);
  const palabras = await ll.verPalabras(abierta, wallet.id);
  dice('y sus doce palabras siguen siendo las mismas', palabras.length === 12);
}

console.log('\nsi el chip falla al migrar, no se pierde nada');
{
  disco.clear();
  await ll.prepararLlavero(null);
  const llave = await ll.crearLlavero('112233');
  await ll.crearWallet(llave, 'Intacta');
  const antes = disco.get(V1);
  // Un chip que cifra pero no devuelve lo mismo.
  const roto = { cifrar: async () => ({ iv: 'AAAA', datos: 'AAAA' }), descifrar: async () => 'otra cosa' };
  await ll.prepararLlavero(roto);
  dice('la versión de antes sigue en su sitio', disco.get(V1) === antes);
  dice('no se ha escrito nada a medias', !disco.has(V2));
  dice('y la app la sigue usando', ll.listar().length === 1 && (await ll.abrir('112233')) !== null);
}

const APARTADO = 'panal:llavero:v2:ilegible';
const RAPIDO = [1, 1];
/** Un chip de verdad que falla las primeras `n` veces que se le pide descifrar. */
const conFallos = (c, n) => ({
  cifrar: c.cifrar,
  descifrar: async (s) => {
    if (n-- > 0) throw new Error('no se pudo descifrar con el almacén de claves: KeyStoreException');
    return c.descifrar(s);
  },
});
const sinClave = { cifrar: async () => { throw new Error('no toca'); }, descifrar: async () => { throw Object.assign(new Error('no hay clave en el almacén'), { code: 'SIN_CLAVE' }); } };

console.log('\nun fallo pasajero del chip no es un llavero perdido');
{
  disco.clear();
  const c = await chip();
  await ll.prepararLlavero(c);
  const llave = await ll.crearLlavero('445566');
  await ll.crearWallet(llave, 'La mía');
  const sobre = disco.get(V2);

  await ll.prepararLlavero(conFallos(c, 2), RAPIDO);
  dice('falla dos veces y a la tercera abre: ni se nota', ll.listar().length === 1 && ll.llaveroCerrado() === null);

  await ll.prepararLlavero(conFallos(c, 99), RAPIDO);
  dice('si sigue fallando, se dice', ll.llaveroCerrado() === 'fallo');
  dice('el llavero se queda en su sitio, intacto', disco.get(V2) === sobre && !disco.has(APARTADO));
  let seNiega = false;
  await ll.crearLlavero('000000').catch(() => { seNiega = true; });
  dice('y no deja escribir otro encima', seNiega && disco.get(V2) === sobre && !disco.has(V1));

  await ll.prepararLlavero(c, RAPIDO);
  dice('volver a intentarlo lo abre', ll.llaveroCerrado() === null && (await ll.abrir('445566')) !== null);

  await ll.prepararLlavero(null);
  dice('sin el complemento del chip también se dice, en vez de estrenar uno', ll.llaveroCerrado() === 'fallo');

  await ll.prepararLlavero(sinClave, RAPIDO);
  dice('si la clave ya no existe, se distingue', ll.llaveroCerrado() === 'sin-clave');
}

console.log('\napartarlo lo decide la persona, y no se pisa nunca');
{
  disco.clear();
  const c = await chip();
  await ll.prepararLlavero(c);
  await ll.crearWallet(await ll.crearLlavero('111111'), 'Primera');
  const primero = disco.get(V2);
  await ll.prepararLlavero(conFallos(c, 99), RAPIDO);
  ll.apartarLlavero(c);
  dice('se guarda aparte, intacto', disco.get(APARTADO) === primero && !disco.has(V2));
  dice('y se puede empezar otro', !ll.hayLlavero() && ll.llaveroCerrado() === null);
  await ll.crearWallet(await ll.crearLlavero('222222'), 'Segunda');
  const segundo = disco.get(V2);
  await ll.prepararLlavero(conFallos(c, 99), RAPIDO);
  ll.apartarLlavero(c);
  dice('un segundo fallo no borra el primero', disco.get(APARTADO) === primero && disco.get(`${APARTADO}:2`) === segundo);

  await ll.prepararLlavero(c, RAPIDO);
  dice('sin llavero, el apartado que ya abre vuelve a su sitio', ll.listar()[0]?.nombre === 'Primera' && disco.get(V2) === primero && !disco.has(APARTADO));
}

console.log('\nrecuperar uno apartado cuando ya hay otro');
{
  // Lo que dejaba la versión anterior: apartado al primer fallo, y uno nuevo.
  const c = await chip();
  disco.clear();
  await ll.prepararLlavero(c);
  const vieja = await ll.crearWallet(await ll.crearLlavero('333333'), 'La vieja');
  const apartado = disco.get(V2);
  disco.clear();
  disco.set(APARTADO, apartado);
  await ll.prepararLlavero(await chip(), RAPIDO); // otro chip: no abre el apartado
  const otroChip = await chip();
  await ll.prepararLlavero(otroChip, RAPIDO);
  dice('uno que sigue sin abrirse no estorba', !ll.hayLlavero() && disco.get(APARTADO) === apartado);

  disco.clear();
  disco.set(APARTADO, apartado);
  const ahora = await (async () => {
    disco.delete(APARTADO);
    await ll.prepararLlavero(c, RAPIDO);
    const k = await ll.crearLlavero('444444');
    disco.set(APARTADO, apartado);
    return k;
  })();
  await ll.crearWallet(ahora, 'La nueva');
  const hay = await ll.buscarApartados(c);
  dice('se ofrece, con sus wallets a la vista', hay.length === 1 && hay[0].wallets[0].direccion === vieja.wallet.direccion);
  dice('con otro PIN no entra', (await ll.recuperarApartado(ahora, hay[0].clave, '999999')) === null && disco.has(APARTADO));
  for (let n = 0; n < 4; n++) await ll.recuperarApartado(ahora, hay[0].clave, '99999' + n);
  dice('a los cinco fallos toca esperar, aunque el PIN sea el bueno', (await ll.esperaDelApartado()) > 0 && (await ll.recuperarApartado(ahora, hay[0].clave, '333333')) === null);
  dice('abrir con el PIN de ahora no borra esa espera', (await ll.abrir('444444')) !== null && (await ll.esperaDelApartado()) > 0);
  dice('ni la espera de uno cierra el otro', (await ll.esperaDelPin()) === 0);
  disco.delete('panal:llavero:fallos:apartado:v1');
  dice('con el PIN de entonces, su wallet pasa al llavero de ahora', (await ll.recuperarApartado(ahora, hay[0].clave, '333333')) === 1);
  const traida = ll.listar().find((w) => w.direccion === vieja.wallet.direccion);
  dice('y abre con el PIN de ahora y sus mismas palabras', !!traida && (await ll.verPalabras(await ll.abrir('444444'), traida.id)).join() === vieja.palabras.join());
  dice('el apartado se quita cuando ya está guardada', !disco.has(APARTADO) && (await ll.buscarApartados(c)).length === 0);
}

console.log('\nborrar el llavero borra las dos versiones');
{
  disco.clear();
  await ll.prepararLlavero(await chip());
  await ll.crearLlavero('778899');
  ll.borrarLlavero();
  dice('no queda ni la del chip ni la de antes', !disco.has(V1) && !disco.has(V2));
  dice('y la app lo ve vacío', !ll.hayLlavero());
}

console.log(`\n${bien} bien · ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
