/**
 * La dirección a la que se va a mandar, mirada antes de firmar, sin red.
 *
 * Lo que importa es en qué se equivoca: que no avise de una imitación es dinero
 * perdido, y que avise de una dirección buena enseña a no hacer caso del aviso.
 */
const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => void guardado.set(k, String(v)),
};

const d = await import('../../src/lib/direcciones.ts');
const { delegadoDe } = await import('../../src/hooks/useBarredor.ts');
const sdk = await import('@panal/sdk');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};

const BUENA = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

console.log('\nbien escrita');
dice('tal cual', d.leerDireccion(BUENA) === BUENA);
dice('con espacios alrededor', d.leerDireccion(`  ${BUENA}\n`) === BUENA);
dice('toda en minúsculas', d.leerDireccion(BUENA.toLowerCase()) === BUENA);
dice('toda en mayúsculas', d.leerDireccion(`0x${BUENA.slice(2).toUpperCase()}`) === BUENA);
dice('una letra cambiada de caja', d.leerDireccion(BUENA.replace('0xf39F', '0xf39f')) === null);
dice('un dígito cambiado', d.leerDireccion(BUENA.replace(/6$/, '7')) === null);
dice('le falta uno', d.leerDireccion(BUENA.slice(0, -1)) === null);
dice('la cero', d.leerDireccion(`0x${'0'.repeat(40)}`) === null);
dice('vacía y basura', d.leerDireccion('') === null && d.leerDireccion('0xhola') === null);

console.log('\nde nadie');
{
  const contratos = [
    // MON no tiene contrato: sale como la dirección cero, que ya no pasa antes.
    ...sdk.x402Currencies().map((c) => c.address).filter((a) => !/^0x0+$/.test(a)),
    ...Object.entries(sdk.MAINNET_ADDRESSES).filter(([k]) => k !== 'arbitrator').map(([, a]) => a),
    sdk.REGISTRY_V2_MAINNET,
    sdk.NAMES_V1_MAINNET,
    ...['escrow', 'tablon', 'reputation', 'bans', 'prices', 'usdc', 'currencies'].map((k) => sdk.V2_5_MAINNET[k]),
    ...['usdc', 'escrow', 'tablon', 'reputation', 'bans', 'prices', 'currencies', 'registry', 'names'].map((k) => sdk.BASE_MAINNET[k]),
  ];
  dice(`${contratos.length} contratos de monedas y de Panal, reconocidos`, contratos.length > 25 && contratos.every((c) => d.esContratoConocido(c)));
  dice('también en minúsculas', d.esContratoConocido(contratos[0].toLowerCase()));
  dice('la multifirma de Panal no está: es una cuenta que sí recibe', !d.esContratoConocido(sdk.MAINNET_ADDRESSES.arbitrator));
  dice('la dirección de una persona, no', !d.esContratoConocido(BUENA));
}

console.log('\nimitaciones');
{
  const imita = `0xf39${'a'.repeat(34)}266`;
  dice('mismo principio y mismo final: dice a cuál se parece', d.parecidaA(imita, [BUENA]) === BUENA);
  dice('dé igual la caja', d.parecidaA(imita.toUpperCase().replace('0X', '0x'), [BUENA.toLowerCase()]) === BUENA);
  dice('la misma no se parece a sí misma', d.parecidaA(BUENA.toLowerCase(), [BUENA]) === null);
  dice('si ya la conoces, da igual que otra se le parezca', d.parecidaA(imita, [BUENA, imita]) === null && d.parecidaA(imita, [imita, BUENA]) === null);
  dice('solo el principio, no', d.parecidaA(`0xf39${'a'.repeat(37)}`, [BUENA]) === null);
  dice('solo el final, no', d.parecidaA(`0x${'a'.repeat(37)}266`, [BUENA]) === null);
  dice('sin nadie conocido, nada', d.parecidaA(imita, []) === null);
  dice('a medio escribir, nada', d.parecidaA('0xf39', [BUENA]) === null);
  dice('lo que no es una dirección no molesta', d.parecidaA(imita, ['', 'hola', '0x']) === null);
}

console.log('\nlas que ya usaste');
{
  dice('ninguna al empezar', d.destinosConocidos().length === 0);
  d.recordarDestino(BUENA.toLowerCase());
  d.recordarDestino('0xhola');
  dice('se apunta la buena, y la mala no', JSON.stringify(d.destinosConocidos()) === JSON.stringify([BUENA]));
  d.recordarDestino('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
  d.recordarDestino(BUENA);
  dice('repetida no se duplica: pasa delante', d.destinosConocidos().length === 2 && d.destinosConocidos()[0] === BUENA);
  for (let i = 1; i <= 100; i++) d.recordarDestino(`0x${i.toString(16).padStart(40, '0')}`);
  dice('con tope', d.destinosConocidos().length === 80);
  guardado.set('panal:destinos', '{roto');
  dice('lo guardado roto no tira nada', d.destinosConocidos().length === 0);
  guardado.set('panal:destinos', JSON.stringify([1, null, 'x', BUENA]));
  dice('y se queda con lo que vale', JSON.stringify(d.destinosConocidos()) === JSON.stringify([BUENA]));
  const sitio = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('cerrado'); }, setItem() { throw new Error('lleno'); } };
  d.recordarDestino(BUENA);
  dice('sin sitio donde guardar, no lanza', d.destinosConocidos().length === 0);
  globalThis.localStorage = sitio;
}

console.log('\nla cuenta que delega en un contrato (EIP-7702)');
dice('se lee en cuál', delegadoDe(`0xef0100${'ab'.repeat(20)}`) === `0x${'ab'.repeat(20)}`);
dice('una cuenta normal, ninguno', delegadoDe('0x') === null && delegadoDe(undefined) === null);
dice('un contrato de verdad, tampoco', delegadoDe('0x6080604052') === null && delegadoDe(`0xef0100${'ab'.repeat(21)}`) === null);

console.log(`\n${bien} bien · ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
