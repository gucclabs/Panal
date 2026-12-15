/**
 * Abrir un trato desde un enlace.
 *
 * El enlace llega de tres maneras —la página de la web, el `panal://trato/…`
 * del botón «Abrir en la app» y pegado a mano— y las tres tienen que dar la
 * misma ruta, con la clave. Y solo los de un trato: cualquier otro `panal://`
 * (como los `panal://wc` de cuando la app hacía de wallet de la web) no abre
 * nada.
 */
const t = await import('../src/lib/enlaceDeTrato.ts');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};

const ID = '0123456789abcdef0123456789abcdef';
const CLAVE = 'A'.repeat(42) + 'Q';
const RUTA = `/trato/${ID}#k=${CLAVE}`;

console.log('\nlos tres caminos');
dice('el de la web', t.tratoDeEnlace(`https://www.panal.lat/trato/${ID}#k=${CLAVE}`)?.clave === CLAVE);
dice('el de la app', t.tratoDeEnlace(`panal://trato/${ID}#k=${CLAVE}`)?.id === ID);
dice('pegado con espacios alrededor', t.tratoDeEnlace(`  https://panal.lat/trato/${ID}#k=${CLAVE}\n`)?.id === ID);
dice('la ruta lleva la clave detrás de #k=', t.rutaDeTrato(ID, CLAVE) === RUTA);

console.log('\nlo que no vale');
dice('sin clave, no', t.tratoDeEnlace(`https://panal.lat/trato/${ID}`) === null);
dice('con la clave cortada, no', t.tratoDeEnlace(`https://panal.lat/trato/${ID}#k=${CLAVE.slice(0, 20)}`) === null);
dice('con el id en mayúsculas, no', t.tratoDeEnlace(`https://panal.lat/trato/${ID.toUpperCase()}#k=${CLAVE}`) === null);
dice('otra página de Panal, no', t.tratoDeEnlace('https://panal.lat/agente/0x1234') === null);

console.log('\nun panal://trato/… que llega de fuera');
let avisos = 0;
const dejar = t.alLlegarEnlaceDeTrato(() => avisos++);
dice('uno de WalletConnect no es de un trato', t.abrirEnlaceDeTrato('panal://wc?uri=wc%3Aabc') === false);
dice('panal:// a secas tampoco', t.abrirEnlaceDeTrato('panal://') === false);
dice('nada pendiente todavía', t.recogerEnlaceDeTrato() === null && avisos === 0);
dice('uno de un trato sí', t.abrirEnlaceDeTrato(`panal://trato/${ID}#k=${CLAVE}`) === true);
dice('y avisa a la app', avisos === 1);
dice('que recoge su ruta', t.recogerEnlaceDeTrato() === RUTA);
dice('el del botón de la web, con la clave en la consulta', t.abrirEnlaceDeTrato(`panal://trato/${ID}?k=${CLAVE}`) === true && t.recogerEnlaceDeTrato() === RUTA);
avisos = 1;
dice('una sola vez', t.recogerEnlaceDeTrato() === null);
dice('uno de un trato roto es del trato (el puente no lo empareja)', t.abrirEnlaceDeTrato(`panal://trato/${ID}`) === true);
dice('pero no deja nada que abrir', t.recogerEnlaceDeTrato() === null && avisos === 1);
dejar();
t.abrirEnlaceDeTrato(`panal://trato/${ID}#k=${CLAVE}`);
dice('sin oyente, queda pendiente para cuando monte la app', avisos === 1 && t.recogerEnlaceDeTrato() === RUTA);

/*
 * Y se puede cargar fuera de la app: `scripts/test-tratos.ts` lo importa en
 * Node, sin el alias `~/` ni Capacitor. Lo nativo va en `enlacesNativos.ts`.
 */
console.log('\nse carga fuera de la app');
{
  const { readFileSync } = await import('node:fs');
  const fuente = readFileSync(new URL('../src/lib/enlaceDeTrato.ts', import.meta.url), 'utf8');
  dice('sin imports de `~/`', !/from '~\//.test(fuente));
  dice('ni de Capacitor', !/@capacitor\//.test(fuente));
  const nativo = readFileSync(new URL('../src/lib/enlacesNativos.ts', import.meta.url), 'utf8');
  dice('el oyente nativo solo pasa los enlaces a abrirEnlaceDeTrato', /addListener\('enlace', \(\{ url \}\) => void abrirEnlaceDeTrato\(url\)\)/.test(nativo));
  dice('y en Play no escucha', /if \(EN_PLAY \|\|/.test(nativo));
}

console.log(`\n${bien} bien · ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
