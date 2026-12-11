/**
 * Los tratos y las fichas privadas, leídos igual por todas las capas.
 *
 *     npx tsx scripts/test-tratos.ts
 *
 * Dos cosas que no comparten código a propósito y que, si se separan, no dan
 * ningún error:
 *
 *   - El token `privado` de la ficha (la de quien solo cobra tratos). Cuatro
 *     lectores lo apartan —web, SDK, app y bot—. Uno que no lo conociera lo
 *     enseñaría de skill, y uno que no lo ARRASTRARA al guardar sacaría a esa
 *     persona al mercado por corregir una tilde.
 *
 *   - El formato de una oferta: el SDK la firma (web y app) y el bot la
 *     comprueba con su copia (`bot/src/tratos-formato.ts`). Si el hash o el
 *     mensaje se calcularan distinto en un lado, el buzón rechazaría TODAS las
 *     ofertas con «bad offer» y nadie sabría por qué.
 *
 * Y lo cifrado: que el enlace lleva la clave, que la descripción se abre solo
 * con ella y solo en su trato, y que el buzón no ve más que términos y sobre.
 */
import { privateKeyToAccount } from 'viem/accounts';
import { keccak256, toBytes, verifyMessage } from 'viem';
import * as sdk from '@panal/sdk';
import { composeAgentMetadata, parseAgentMetadata } from '../src/lib/agentMetadata';
import { armarFicha, partirFicha } from '../movil/src/lib/ficha';
import { caminoDelTrato } from '../src/lib/caminoDelTrato';
import * as botPrivado from '../bot/src/privado';
import * as bot from '../bot/src/tratos-formato';
import {
  FORMATO_DE_LOS_TRATOS_NUEVOS,
  TratoManipulado,
  motivoConClave,
  terminosDelFormato,
  tratoComprobado,
  tratoDeEnlace,
} from '../src/lib/tratos';
import { tratoDeEnlace as tratoDeEnlaceApp } from '../movil/src/lib/enlaceDeTrato';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

/* ── la ficha privada ────────────────────────────────────────────────────── */

console.log('\n── Una ficha privada se lee igual en las cuatro capas ──\n');

const PRIVADA =
  'Marta · Trabajo por trato · bot:https://api.panal.lat/buzon/0x1558cF6a5d9C4d6C0dE7b4b0a2b1D8a3f5E6c7B8 · ' +
  'tipo:persona · privado · logo:https://marta.dev/logo.png';
const PUBLICA = 'Marta · Traduce contratos ES⇄FR · traducción, jurídico · tipo:persona';

for (const seg of ['privado', ' PRIVADO ', 'Privado']) {
  check(`«${seg.trim()}» es el token (SDK)`, sdk.esTokenPrivado(seg));
  check('  y el bot lo ve igual', botPrivado.esTokenPrivado(seg));
}
for (const seg of ['privados', 'privado:sí', 'Trabajo privado', 'es privado']) {
  check(`«${seg}» no lo es`, !sdk.esTokenPrivado(seg) && !botPrivado.esTokenPrivado(seg));
}

check('el SDK la ve privada', sdk.esFichaPrivada(PRIVADA));
check('  el bot también', botPrivado.esFichaPrivada(PRIVADA));
check('  el marketplace también', parseAgentMetadata(PRIVADA).privado === true);
check('  y la app también', partirFicha(PRIVADA).privado === true);
check(
  'una ficha normal no lo es en ninguna',
  !sdk.esFichaPrivada(PUBLICA) &&
    !botPrivado.esFichaPrivada(PUBLICA) &&
    !parseAgentMetadata(PUBLICA).privado &&
    !partirFicha(PUBLICA).privado,
);
check('una ficha vacía tampoco', !sdk.esFichaPrivada('') && !botPrivado.esFichaPrivada(undefined));

console.log('\n── Y no acaba escrito en la tarjeta de nadie ──\n');

const web = parseAgentMetadata(PRIVADA);
check('el marketplace no lo mete de skill', !web.skills.some((s) => s.toLowerCase() === 'privado'));
check('  ni en la descripción', !web.description.toLowerCase().includes('privado'), web.description);
check('  y el nombre sigue siendo el nombre', web.name === 'Marta');
const deSdk = sdk.parseAgentMetadata(PRIVADA);
check('el SDK tampoco', deSdk.name === 'Marta' && !deSdk.skills.some((s) => s.toLowerCase() === 'privado'));
const app = partirFicha(PRIVADA);
check(
  'ni la app, que arma la descripción con todo lo que sobra',
  app.nombre === 'Marta' && !app.descripcion.toLowerCase().includes('privado'),
  app.descripcion,
);

console.log('\n── Editar la ficha no saca a nadie al mercado ──\n');

const editadaWeb = composeAgentMetadata({
  name: web.name,
  description: 'Trabajo por trato, también en inglés',
  skills: web.skills,
  botUrl: web.botUrl,
  marca: web.marca,
  niveles: web.niveles,
  tipo: web.tipo,
  privado: web.privado,
});
check('el panel de la web la devuelve privada', sdk.esFichaPrivada(editadaWeb), editadaWeb);
check('  y sigue siendo persona', sdk.leerTipo(editadaWeb) === 'persona');

const editadaApp = armarFicha(
  app.nombre,
  'Trabajo por trato, también en inglés',
  'https://api.panal.lat/buzon/0x1558cF6a5d9C4d6C0dE7b4b0a2b1D8a3f5E6c7B8',
  app.marca,
  app.niveles,
  app.tipo,
  app.ejemplos,
  app.pregunta,
  app.privado,
);
check('la app también', sdk.esFichaPrivada(editadaApp), editadaApp);
check('  y el bot lee lo que escribió la app', botPrivado.esFichaPrivada(editadaApp));

const normal = parseAgentMetadata(PUBLICA);
const recompuesta = composeAgentMetadata({
  name: normal.name,
  description: normal.description,
  skills: normal.skills,
  botUrl: normal.botUrl,
  marca: normal.marca,
  niveles: normal.niveles,
  tipo: normal.tipo,
  privado: normal.privado,
});
check('una ficha pública sale carácter por carácter como estaba', recompuesta === PUBLICA, recompuesta);

/* ── el formato de una oferta, igual en el SDK y en el bot ───────────────── */

console.log('\n── Las constantes del bot son las del SDK ──\n');

for (const k of [
  'TRATO_V1',
  'PLAZO_MIN_DIAS',
  'PLAZO_MAX_DIAS',
  'MAX_OFERTAS_TRATO',
  'CADUCIDAD_TRATO_DIAS',
  'MAX_SOBRE_TRATO',
] as const) {
  check(`${k}`, (sdk as Record<string, unknown>)[k] === (bot as Record<string, unknown>)[k]);
}
for (const k of ['MONEDAS_DE_TRATO', 'DECIMALES_DE_TRATO', 'MINIMO_DE_TRATO'] as const) {
  check(`${k}`, JSON.stringify(sdk[k]) === JSON.stringify(bot[k]));
}

console.log('\n── Un precio se escribe igual en los dos lados ──\n');

const precios: [string, sdk.MonedaDeTrato, string | null][] = [
  ['5', 'USDC', '5'],
  ['5,50', 'USDC', '5.5'],
  ['0005.500', '$PANAL', '5.5'],
  ['0,01', 'USDC', '0.01'],
  ['0,0000001', 'USDC', null], // más decimales de los que tiene USDC
  ['0', 'MON', null],
  ['1.000,5', 'USDC', null], // los miles los quita la pantalla, no esto
  ['-3', 'MON', null],
  ['1e3', 'MON', null],
  ['', 'MON', null],
];
for (const [texto, moneda, esperado] of precios) {
  const a = sdk.normalizarPrecio(texto, moneda);
  const b = bot.normalizarPrecio(texto, moneda);
  check(`«${texto}» ${moneda} → ${esperado ?? 'no vale'}`, a === esperado && b === esperado, `sdk ${a} · bot ${b}`);
}

const terminos: [sdk.TerminosDeTrato, ReturnType<typeof sdk.falloDeTerminos>][] = [
  [{ precio: '5', moneda: 'USDC', plazoDias: 7 }, null],
  [{ precio: '0.009', moneda: 'USDC', plazoDias: 7 }, 'minimo'],
  [{ precio: '0.5', moneda: '$PANAL', plazoDias: 7 }, 'minimo'],
  [{ precio: '5.0', moneda: 'USDC', plazoDias: 7 }, 'precio'], // no canónico
  [{ precio: '5', moneda: 'USDC', plazoDias: 0 }, 'plazo'],
  [{ precio: '5', moneda: 'USDC', plazoDias: 61 }, 'plazo'],
  [{ precio: '5', moneda: 'USDC', plazoDias: 1.5 }, 'plazo'],
  [{ precio: '5', moneda: 'EUR' as sdk.MonedaDeTrato, plazoDias: 7 }, 'moneda'],
];
for (const [t, esperado] of terminos) {
  const a = sdk.falloDeTerminos(t);
  const b = bot.falloDeTerminos(t);
  check(`${t.precio} ${t.moneda}, ${t.plazoDias} d → ${esperado ?? 'vale'}`, a === esperado && b === esperado, `sdk ${a} · bot ${b}`);
}
check(
  'el importe en unidades es el mismo',
  sdk.importeDeTrato({ precio: '5.25', moneda: 'USDC', plazoDias: 3 }) === 5_250_000n &&
    bot.importeDeTrato({ precio: '5.25', moneda: 'USDC', plazoDias: 3 }) === 5_250_000n,
);

console.log('\n── Una oferta firmada en la web la acepta el buzón ──\n');

// Cuentas bien conocidas (Anvil), solo para esta prueba.
const quienPaga = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const quienCobra = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');

const id = sdk.nuevoIdDeTrato();
const clave = sdk.nuevaClaveDeTrato();
check('el id tiene la forma que espera el buzón', bot.esIdDeTrato(id) && sdk.esIdDeTrato(id), id);
check('dos ids no se repiten', sdk.nuevoIdDeTrato() !== id);
check('la clave es base64url de 32 bytes', sdk.esClaveDeTrato(clave) && clave.length === 43);

const enlace = sdk.enlaceDeTrato('https://panal.lat/', id, clave);
check('la clave va en el fragmento, que no llega a ningún servidor', enlace === `https://panal.lat/trato/${id}#k=${clave}`, enlace);
const leido = sdk.leerEnlaceDeTrato(enlace);
check('y el enlace se vuelve a leer', leido?.id === id && leido?.clave === clave);
check('un enlace sin clave no vale', sdk.leerEnlaceDeTrato(`https://panal.lat/trato/${id}`) === null);

const contenido: sdk.ContenidoDeOferta = {
  descripcion: 'Logo para una panadería, tres propuestas y el vectorial final.',
  nombre: 'Ana',
};
const sobre = sdk.cifrarOferta(contenido, clave, id);
check('el sobre no lleva la descripción en claro', !sobre.includes('panadería') && !sobre.includes('Ana'));
check('se abre con su clave', sdk.descifrarOferta(sobre, clave, id)?.descripcion === contenido.descripcion);
check('no con otra clave', sdk.descifrarOferta(sobre, sdk.nuevaClaveDeTrato(), id) === null);
check('ni pegado en otro trato', sdk.descifrarOferta(sobre, clave, sdk.nuevoIdDeTrato()) === null);

const t1: sdk.TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 7 };
const hashSdk = sdk.hashDeOferta(id, 1, quienPaga.address, 'paga', t1, sobre);
const hashBot = bot.hashDeOferta(id, 1, quienPaga.address, 'paga', t1, sobre);
check('el hash de la oferta es el mismo', hashSdk === hashBot, `${hashSdk} ≠ ${hashBot}`);
check(
  '  con la dirección en cualquier caja',
  sdk.hashDeOferta(id, 1, quienPaga.address.toLowerCase() as `0x${string}`, 'paga', t1, sobre) === hashBot,
);
check('  y cambia si cambia el precio', bot.hashDeOferta(id, 1, quienPaga.address, 'paga', { ...t1, precio: '6' }, sobre) !== hashBot);
check('  o el sobre', bot.hashDeOferta(id, 1, quienPaga.address, 'paga', t1, sobre + 'A') !== hashBot);

const msgSdk = sdk.mensajeDeOferta(id, 1, 'paga', t1, hashSdk);
check('el mensaje a firmar es el mismo', msgSdk === bot.mensajeDeOferta(id, 1, 'paga', t1, hashBot), msgSdk);
check('  y se lee: dice el precio, el plazo y quién paga', msgSdk.includes('5 USDC, 7 días') && msgSdk.includes('Yo pago'));
const firma = await quienPaga.signMessage({ message: msgSdk });
check(
  'la firma de la web la verifica el buzón',
  await verifyMessage({ address: quienPaga.address, message: bot.mensajeDeOferta(id, 1, 'paga', t1, hashBot), signature: firma }),
);

const t2: sdk.TerminosDeTrato = { precio: '7.5', moneda: 'USDC', plazoDias: 1 };
const hash2 = sdk.hashDeOferta(id, 2, quienCobra.address, 'cobra', t2, sobre);
const aceptar = sdk.mensajeDeAceptar(id, 2, t2, hash2);
check('aceptar se firma igual en los dos lados', aceptar === bot.mensajeDeAceptar(id, 2, t2, hash2));
check('  y dice «1 día», no «1 días»', aceptar.includes('7.5 USDC, 1 día\n'), aceptar);
check('cancelar también', sdk.mensajeDeCancelar(id) === bot.mensajeDeCancelar(id));

console.log('\n── El formato 2: la cadena va firmada, igual en los dos lados ──\n');
{
  // El 1, byte a byte como antes del formato 2: si no, las firmas de los tratos
  // ya hechos dejarían de valer.
  const v1 = keccak256(
    toBytes(
      JSON.stringify({
        v: 'panal-trato-1',
        id,
        n: 1,
        de: quienPaga.address.toLowerCase(),
        rol: 'paga',
        precio: t1.precio,
        moneda: t1.moneda,
        plazoDias: t1.plazoDias,
        sobre,
      }),
    ),
  );
  check('un trato del formato 1 da el mismo hash que siempre', hashSdk === v1, `${hashSdk} ≠ ${v1}`);
  check('  y el mensaje no nombra cadena', !msgSdk.includes(' en '), msgSdk);
  check('el formato 1 es de Monad', sdk.cadenaDeTerminos(t1) === 143 && bot.cadenaDeTerminos(t1) === 143);

  const t1m: sdk.TerminosDeTrato = { ...t1, cadena: 143 };
  const hm = sdk.hashDeOferta(id, 1, quienPaga.address, 'paga', t1m, sobre);
  check('con cadena, el hash es otro', hm !== hashSdk);
  check('  y el mismo en el buzón', hm === bot.hashDeOferta(id, 1, quienPaga.address, 'paga', t1m, sobre));
  const mm = sdk.mensajeDeOferta(id, 1, 'paga', t1m, hm);
  check('el mensaje dice dónde se paga', mm.includes('5 USDC en Monad, 7 días'), mm);
  check('  igual en el buzón', mm === bot.mensajeDeOferta(id, 1, 'paga', t1m, hm));
  check(
    '  y aceptar también',
    sdk.mensajeDeAceptar(id, 1, t1m, hm) === bot.mensajeDeAceptar(id, 1, t1m, hm) && sdk.mensajeDeAceptar(id, 1, t1m, hm).includes(' en Monad, '),
  );
  const otra = { ...t1, cadena: 8453 };
  check('otra cadena cambia el hash', sdk.hashDeOferta(id, 1, quienPaga.address, 'paga', otra, sobre) !== hm);
  const noAdmitida = { ...t1, cadena: 1 };
  check(
    '  y una que no se admite, no vale',
    sdk.falloDeTerminos(noAdmitida) === 'moneda' && bot.falloDeTerminos(noAdmitida) === 'moneda',
  );
  check('en Base, USDC vale en los dos lados', sdk.falloDeTerminos(otra) === null && bot.falloDeTerminos(otra) === null);
  const enBaseEth = { precio: '0.01', moneda: 'ETH' as const, plazoDias: 7, cadena: 8453 };
  check('  y ETH también', sdk.falloDeTerminos(enBaseEth) === null && bot.falloDeTerminos(enBaseEth) === null);
  for (const [nombre, t] of [
    ['MON en Base', { ...otra, moneda: 'MON' as const }],
    ['$PANAL en Base', { ...otra, moneda: '$PANAL' as const }],
    ['ETH en Monad', { ...enBaseEth, cadena: 143 }],
    ['ETH sin cadena (formato 1, Monad)', { precio: '0.01', moneda: 'ETH' as const, plazoDias: 7 }],
    ['ETH por debajo del mínimo', { ...enBaseEth, precio: '0.000009' }],
  ] as const) {
    check(`${nombre}: no vale en ninguno de los dos lados`, sdk.falloDeTerminos(t) !== null && bot.falloDeTerminos(t) !== null);
  }
  check(
    'el mensaje de un trato en Base dice Base',
    sdk.mensajeDeOferta(id, 1, 'paga', otra, hm).includes('5 USDC en Base, 7 días') &&
      sdk.mensajeDeOferta(id, 1, 'paga', otra, hm) === bot.mensajeDeOferta(id, 1, 'paga', otra, hm),
  );
  check('una cadena que no es un número entero, tampoco', sdk.falloDeTerminos({ ...t1, cadena: 143.5 }) === 'moneda');
  check('las listas de cadenas y monedas son las mismas', JSON.stringify([sdk.CADENAS_DE_TRATO, sdk.MONEDAS_POR_CADENA, sdk.NOMBRE_DE_CADENA]) === JSON.stringify([bot.CADENAS_DE_TRATO, bot.MONEDAS_POR_CADENA, bot.NOMBRE_DE_CADENA]));
  check('MON y $PANAL solo en Monad', sdk.MONEDAS_POR_CADENA[143]!.includes('MON') && sdk.MONEDAS_POR_CADENA[143]!.includes('$PANAL'));
  check(
    '  y en Base, USDC y ETH y nada más',
    JSON.stringify(sdk.MONEDAS_POR_CADENA[8453]) === JSON.stringify(['USDC', 'ETH']),
  );
  check(
    'la numeración: un número de Base no es del V3 de Monad',
    !sdk.esDelV2_5(2_000_000_005n) && sdk.esDeBase(2_000_000_005n) && sdk.idEnLaCadena(2_000_000_005n) === 5n &&
      sdk.esDelV2_5(1_999_999_999n) && !sdk.esDeBase(3_000_000_000n) && sdk.idDeBase(7n) === 2_000_000_007n,
  );
  for (const [nombre, f, t, primera, vale] of [
    ['formato 1 sin cadena', 1, t1, undefined, true],
    ['formato 1 con cadena', 1, t1m, undefined, false],
    ['formato 2 sin cadena', 2, t1, t1m, false],
    ['formato 2 con la cadena de la primera', 2, t1m, t1m, true],
    ['formato 2 con otra cadena', 2, otra, t1m, false],
  ] as const) {
    const a = sdk.ofertaDelFormato(f, t, primera);
    check(`${nombre}: ${vale ? 'vale' : 'no vale'}`, a === vale && bot.ofertaDelFormato(f, t, primera) === vale);
  }

  // La contraoferta de la web y la app sale en el formato de su trato, diga lo que diga el formulario.
  const de1 = { v: 1, ofertas: [{ terminos: t1 }] } as unknown as sdk.Trato;
  const de2 = { v: 2, ofertas: [{ terminos: t1m }] } as unknown as sdk.Trato;
  check('la contraoferta a uno del 1 va sin cadena', terminosDelFormato(de1, t1m).cadena === undefined);
  check('  y a uno del 2, con la de la primera oferta', terminosDelFormato(de2, t1).cadena === 143 && terminosDelFormato(de2, otra).cadena === 143);
  check(
    'con una segunda cadena, los tratos nuevos tienen que salir en el formato 2',
    sdk.CADENAS_DE_TRATO.length === 1 || FORMATO_DE_LOS_TRATOS_NUEVOS === 2,
  );
}

console.log('\n── El estado de un trato es el mismo en los dos lados ──\n');

const ahora = Date.now();
const base: sdk.Trato = {
  v: 1,
  id,
  rolDelCreador: 'paga',
  creador: quienPaga.address,
  otra: null,
  ofertas: [{ n: 1, de: quienPaga.address, rol: 'paga', terminos: t1, sobre, firma, ts: ahora }],
  creado: ahora,
  actualizado: ahora,
};
const casos: [string, sdk.Trato, sdk.EstadoDeTrato][] = [
  ['recién creado', base, 'negociando'],
  ['aceptado', { ...base, otra: quienCobra.address, aceptado: { por: quienCobra.address, n: 1, firma, ts: ahora } }, 'aceptado'],
  ['cancelado', { ...base, cancelado: { por: quienPaga.address, firma, ts: ahora } }, 'cancelado'],
  ['pagado', { ...base, tarea: { taskId: '1000000042', ts: ahora } }, 'pagado'],
  ['sin moverse quince días', { ...base, actualizado: ahora - 15 * 86_400_000 }, 'caducado'],
];
for (const [nombre, t, esperado] of casos) {
  const a = sdk.estadoDeTrato(t, ahora);
  const b = bot.estadoDeTrato(t as bot.Trato, ahora);
  check(`${nombre} → ${esperado}`, a === esperado && b === esperado, `sdk ${a} · bot ${b}`);
}
const partes = sdk.partesDe({ ...base, otra: quienCobra.address });
const partesBot = bot.partesDe({ ...base, otra: quienCobra.address } as bot.Trato);
check(
  'quién paga y quién cobra',
  partes.paga === quienPaga.address && partes.cobra === quienCobra.address && JSON.stringify(partes) === JSON.stringify(partesBot),
);

console.log('\n── Entrar con el enlace entero, igual en el SDK y el bot ──\n');

const claveA = sdk.nuevaClaveDeTrato();
const idA = sdk.nuevoIdDeTrato();
const accesoA = sdk.accesoDeTrato(claveA, idA);
check('el acceso sale igual en los dos lados', accesoA === bot.accesoDeTrato(claveA, idA));
check('  y el verificador también', sdk.verificadorDeAcceso(accesoA) === bot.verificadorDeAcceso(accesoA));
check('  tiene la forma que espera el buzón', bot.esAccesoDeTrato(accesoA) && bot.esAccesoDeTrato(sdk.verificadorDeAcceso(accesoA)));
check('  otro trato con la misma clave da otro acceso', sdk.accesoDeTrato(claveA, sdk.nuevoIdDeTrato()) !== accesoA);
check('  y no lleva la clave dentro', !accesoA.includes(claveA) && !sdk.verificadorDeAcceso(accesoA).includes(claveA));

console.log('\n── Un pago tiene que ser lo acordado, igual en el SDK y el bot ──\n');

const MONEDAS = {
  MON: '0x0000000000000000000000000000000000000000',
  $PANAL: '0x2e2e44e7fa6178822d4397299f719e89d1a67777',
  USDC: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603',
} as const;
const aceptadoTs = ahora;
const acordado: sdk.Trato = {
  ...base,
  otra: quienCobra.address,
  aceptado: { por: quienCobra.address, n: 1, firma, ts: aceptadoTs },
};
const plazoS = BigInt(acordado.ofertas[0]!.terminos.plazoDias * 86_400);
const creadoS = BigInt(Math.floor(aceptadoTs / 1000) + 60);
const bueno: sdk.EncargoDeTrato = {
  client: quienPaga.address,
  worker: quienCobra.address,
  currency: MONEDAS[acordado.ofertas[0]!.terminos.moneda],
  amount: sdk.importeDeTrato(acordado.ofertas[0]!.terminos),
  createdAt: creadoS,
  deadline: creadoS + plazoS,
  acceptBy: creadoS + plazoS - 900n,
  reviewWindow: 72 * 3_600,
};
const pagos: [string, Partial<sdk.EncargoDeTrato>, sdk.FalloDelPago | null][] = [
  ['como lo crea la web o la app', {}, null],
  ['con la wallet tardando media hora', { deadline: creadoS + plazoS - 1_800n }, null],
  ['al revés', { client: quienCobra.address, worker: quienPaga.address }, 'partes'],
  ['en otra moneda', { currency: MONEDAS.MON }, 'moneda'],
  ['por menos', { amount: bueno.amount - 1n }, 'importe'],
  ['creado antes de aceptar', { createdAt: creadoS - 3_600n, deadline: bueno.deadline - 3_600n }, 'antes'],
  ['con una hora de plazo', { deadline: creadoS + 3_600n }, 'plazo'],
  ['con cinco minutos para aceptar', { acceptBy: creadoS + 300n }, 'aceptar'],
  ['con una semana de revisión', { reviewWindow: 7 * 86_400 }, 'revision'],
];
for (const [nombre, cambio, esperado] of pagos) {
  const e = { ...bueno, ...cambio };
  const a = sdk.falloDelPago(acordado, e, MONEDAS, 143);
  const b = bot.falloDelPago(acordado as bot.Trato, e, MONEDAS, 143);
  check(`${nombre} → ${esperado ?? 'vale'}`, a === esperado && b === esperado, `sdk ${a} · bot ${b}`);
}
check('sin aceptar no hay nada que pagar', sdk.falloDelPago(base, bueno, MONEDAS, 143) === 'sin-acuerdo');
// Las direcciones son las mismas en todas las cadenas: un encargo de otra cadena
// con las mismas cuentas, moneda e importe no paga este trato.
check(
  'un trato de Monad no se da por pagado con un encargo de otra cadena',
  sdk.falloDelPago(acordado, bueno, MONEDAS, 8453) === 'cadena' && bot.falloDelPago(acordado as bot.Trato, bueno, MONEDAS, 8453) === 'cadena',
);
{
  const enMonad: sdk.Trato = {
    ...acordado,
    v: 2,
    ofertas: [{ ...acordado.ofertas[0]!, terminos: { ...acordado.ofertas[0]!.terminos, cadena: 143 } }],
  };
  check('  uno del formato 2 en Monad, pagado en Monad: vale', sdk.falloDelPago(enMonad, bueno, MONEDAS, 143) === null && bot.falloDelPago(enMonad as bot.Trato, bueno, MONEDAS, 143) === null);
  check('  y en otra, no', sdk.falloDelPago(enMonad, bueno, MONEDAS, 8453) === 'cadena');
  check('una moneda que esa cadena no tiene, no', sdk.falloDelPago(acordado, bueno, { MON: MONEDAS.MON }, 143) === 'moneda' && bot.falloDelPago(acordado as bot.Trato, bueno, { MON: MONEDAS.MON }, 143) === 'moneda');
}

console.log('\n── Un enlace pegado se lee igual en la web y en la app ──\n');
{
  const id = sdk.nuevoIdDeTrato();
  const clave = sdk.nuevaClaveDeTrato();
  const web = sdk.enlaceDeTrato('https://panal.lat', id, clave);
  const casos: [string, string, boolean][] = [
    ['el enlace de la web', web, true],
    ['con espacios y un salto de línea alrededor (copiado de un chat)', `  ${web}\n`, true],
    ['el de la app', `panal://trato/${id}#k=${clave}`, true],
    ['la ruta sola', `/trato/${id}#k=${clave}`, true],
    ['sin la clave', web.replace(/#k=.*/, ''), false],
    ['con la clave cortada', web.slice(0, -1), false],
    ['con algo pegado detrás (un punto del chat)', `${web}.`, false],
    ['un id que no es hex', web.replace(id, 'z'.repeat(32)), false],
    ['texto cualquiera', 'hola, te paso el trato', false],
  ];
  for (const [nombre, texto, vale] of casos) {
    const w = tratoDeEnlace(texto);
    const a = tratoDeEnlaceApp(texto);
    check(`${nombre}: ${vale ? 'se abre' : 'no se abre'}`, vale ? w?.id === id && w?.clave === clave : w === null);
    check('  y la app dice lo mismo', JSON.stringify(w) === JSON.stringify(a));
  }
}

console.log('\n── Un trato dirigido: lo mismo en los dos lados, y la invitación de verdad ──\n');
{
  for (const k of [
    'MAX_INVITACION_TRATO',
    'DIRIGIDOS_POR_DIA',
    'DIRIGIDOS_ABIERTOS_POR_CUENTA',
    'DIRIGIDOS_RECIBIDOS_POR_DIA',
    'VIDA_FIRMA_DE_BANDEJA_S',
    'VIDA_FIRMA_DE_BLOQUEO_S',
  ] as const) {
    check(`${k}`, sdk[k] === bot[k]);
  }
  const hasta = 1_800_000_000;
  const msgBandeja = sdk.mensajeDeBandeja(quienCobra.address, hasta);
  check('ver la bandeja se firma igual en los dos lados', msgBandeja === bot.mensajeDeBandeja(quienCobra.address, hasta), msgBandeja);
  check('  y no se parece a ningún mensaje de un trato', !msgBandeja.startsWith('Panal · trato '));
  for (const si of [true, false]) {
    check(
      `${si ? 'bloquear' : 'desbloquear'} también`,
      sdk.mensajeDeBloqueo(quienCobra.address, quienPaga.address, si, hasta) ===
        bot.mensajeDeBloqueo(quienCobra.address, quienPaga.address, si, hasta),
    );
  }
  check(
    'bloquear y desbloquear no se firman igual',
    sdk.mensajeDeBloqueo(quienCobra.address, quienPaga.address, true, hasta) !==
      sdk.mensajeDeBloqueo(quienCobra.address, quienPaga.address, false, hasta),
  );

  // Una invitación como la arma la web: para quien recibe y para quien crea, con sus claves de verdad.
  const firmaDe = async (c: typeof quienPaga) => c.signMessage({ message: sdk.mensajeParaDerivarClave(c.address) });
  const kPaga = sdk.claveDesdeFirma(quienPaga.address, await firmaDe(quienPaga));
  const kCobra = sdk.claveDesdeFirma(quienCobra.address, await firmaDe(quienCobra), sdk.nuevaSemillaPoscuantica());
  const otraCuenta = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
  const kOtra = sdk.claveDesdeFirma(otraCuenta.address, await firmaDe(otraCuenta));
  const idI = sdk.nuevoIdDeTrato();
  const claveI = sdk.nuevaClaveDeTrato();
  const invitacion = sdk.cifrarTexto(sdk.textoDeInvitacion(idI, claveI), [
    { cuenta: quienCobra.address, clave: kCobra.publica, poscuantica: kCobra.poscuantica!.publica },
    { cuenta: quienPaga.address, clave: kPaga.publica },
  ]);
  check('la invitación cabe en lo que acepta el buzón (con la poscuántica)', invitacion.length <= sdk.MAX_INVITACION_TRATO, String(invitacion.length));
  check(
    'el buzón ve para quién va, igual que el SDK',
    JSON.stringify(bot.cuentasDeInvitacion(invitacion)) === JSON.stringify(sdk.destinatariosDe(invitacion)) &&
      bot.cuentasDeInvitacion(invitacion)!.includes(quienCobra.address.toLowerCase()),
  );
  check('  y nada más: ni el id ni la clave del trato', !invitacion.includes(claveI) && !invitacion.includes(idI));
  const abiertaCobra = sdk.descifrarTexto(invitacion, quienCobra.address, kCobra);
  check('quien recibe la abre y saca la clave del trato', sdk.claveDeInvitacion(abiertaCobra, idI) === claveI);
  check('  quien la creó también', sdk.claveDeInvitacion(sdk.descifrarTexto(invitacion, quienPaga.address, kPaga), idI) === claveI);
  let terceraAbre = true;
  try {
    sdk.descifrarTexto(invitacion, otraCuenta.address, kOtra);
  } catch {
    terceraAbre = false;
  }
  check('  una tercera cuenta no la abre', !terceraAbre);
  check('pegada en otro trato no da clave', sdk.claveDeInvitacion(abiertaCobra, sdk.nuevoIdDeTrato()) === null);
  check('  ni un texto cualquiera', sdk.claveDeInvitacion('{"v":1}', idI) === null && sdk.claveDeInvitacion('hola', idI) === null);
  check('el buzón no toma por invitación algo que no es un texto cifrado', bot.cuentasDeInvitacion('{"para":[]}') === null);
  check('un trato con invitación es dirigido', sdk.esDirigido({ invitacion }) && !sdk.esDirigido({}));
}

console.log('\n── Un trato que el buzón no puede falsear ──\n');
{
  // Todo lo que llega del buzón se comprueba en el dispositivo (`comprobarTrato`
  // y, con la clave, `comprobarTratoConClave`). Aquí, un trato firmado de verdad
  // y lo que haría con él un buzón comprometido.
  type Cuenta = typeof quienPaga;
  const intruso = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
  const idV = sdk.nuevoIdDeTrato();
  const claveV = sdk.nuevaClaveDeTrato();
  const T5: sdk.TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 3 };
  const T7: sdk.TerminosDeTrato = { precio: '7.5', moneda: 'USDC', plazoDias: 5 };
  const ofertaV = async (n: number, quien: Cuenta, rol: sdk.RolDeTrato, t: sdk.TerminosDeTrato, k = claveV) => {
    const sobreV = sdk.cifrarOferta({ descripcion: `oferta ${n}`, nombre: quien === quienPaga ? 'Ana' : 'Beto' }, k, idV);
    const hash = sdk.hashDeOferta(idV, n, quien.address, rol, t, sobreV);
    const firma = await quien.signMessage({ message: sdk.mensajeDeOferta(idV, n, rol, t, hash) });
    return { n, de: quien.address, rol, terminos: t, sobre: sobreV, firma, ts: 1_800_000_000_000 + n };
  };
  const acepto = async (quien: Cuenta, o: sdk.OfertaDeTrato) => {
    const hash = sdk.hashDeOferta(idV, o.n, o.de, o.rol, o.terminos, o.sobre);
    return { por: quien.address, n: o.n, firma: await quien.signMessage({ message: sdk.mensajeDeAceptar(idV, o.n, o.terminos, hash) }), ts: 1_800_000_000_100 };
  };
  const o1 = await ofertaV(1, quienPaga, 'paga', T5);
  const o2 = await ofertaV(2, quienCobra, 'cobra', T7);
  const base = {
    v: 1 as const,
    id: idV,
    rolDelCreador: 'paga' as const,
    creador: quienPaga.address,
    otra: quienCobra.address,
    creado: 1_800_000_000_000,
    actualizado: 1_800_000_000_200,
  };
  const negociado: sdk.Trato = { ...base, ofertas: [o1, o2], aceptado: await acepto(quienPaga, o2) };
  const motivo = async (t: unknown) => (await sdk.comprobarTrato(t, idV)) ?? sdk.comprobarTratoConClave(t as sdk.Trato, claveV);

  check('un trato negociado y aceptado, firmado de verdad, pasa', (await motivo(negociado)) === null, String(await motivo(negociado)));
  const pruebaBeto = sdk.pruebaDeParte(claveV, idV, quienCobra.address);
  check('la prueba de parte se calcula igual en el buzón', pruebaBeto === bot.pruebaDeParte(claveV, idV, quienCobra.address));
  check('  y es distinta para cada cuenta y cada trato', pruebaBeto !== sdk.pruebaDeParte(claveV, idV, quienPaga.address) && pruebaBeto !== sdk.pruebaDeParte(claveV, sdk.nuevoIdDeTrato(), quienCobra.address));
  const directo: sdk.Trato = { ...base, ofertas: [o1], aceptado: { ...(await acepto(quienCobra, o1)), prueba: pruebaBeto } };
  check('Beto acepta la primera oferta con su prueba: pasa', (await motivo(directo)) === null, String(await motivo(directo)));
  check('  sin la prueba, no se paga', (await motivo({ ...directo, aceptado: { ...directo.aceptado!, prueba: undefined } })) === 'sin-prueba');
  check(
    '  con la prueba de otra cuenta, tampoco',
    (await motivo({ ...directo, aceptado: { ...directo.aceptado!, prueba: sdk.pruebaDeParte(claveV, idV, intruso.address) } })) === 'sin-prueba',
  );

  // Lo que intentaría un buzón comprometido.
  check('cambiar el precio de una oferta, no: la firma ya no vale', (await motivo({ ...negociado, ofertas: [{ ...o1, terminos: { ...T5, precio: '50' } }, o2] })) === 'firma');
  check('  ni el plazo', (await motivo({ ...negociado, ofertas: [o1, { ...o2, terminos: { ...T7, plazoDias: 1 } }] })) === 'firma');
  check('  ni la moneda', (await motivo({ ...negociado, ofertas: [o1, { ...o2, terminos: { ...T7, moneda: 'MON' } }] })) === 'firma');
  check('cambiar el sobre por otro, no', (await motivo({ ...negociado, ofertas: [{ ...o1, sobre: o2.sobre }, o2] })) === 'firma');
  check('poner su wallet como la otra parte, no', (await motivo({ ...negociado, otra: intruso.address })) === 'otra');
  check('poner su wallet de otra parte sin que haya hecho nada (y sin invitación), no', (await motivo({ ...base, ofertas: [o1], otra: intruso.address })) === 'otra');
  const aceptaIntruso: sdk.Trato = {
    ...base,
    otra: intruso.address,
    ofertas: [o1],
    aceptado: { ...(await acepto(intruso, o1)), prueba: `0x${'ab'.repeat(32)}` },
  };
  check('aceptar con su wallet, firmado y con una prueba inventada: las firmas pasan…', (await sdk.comprobarTrato(aceptaIntruso, idV)) === null);
  check('  …pero sin la clave no hay prueba que valga, y no se paga', sdk.comprobarTratoConClave(aceptaIntruso, claveV) === 'sin-prueba');
  const contraIntruso: sdk.Trato = { ...base, otra: intruso.address, ofertas: [o1, await ofertaV(2, intruso, 'cobra', T5, sdk.nuevaClaveDeTrato())] };
  check('contraofertar con su wallet y un sobre suyo: no se abre con la clave', (await motivo(contraIntruso)) === 'sobre');
  check('una clave que no abre ni la oferta del creador es la de otro enlace', sdk.comprobarTratoConClave(negociado, sdk.nuevaClaveDeTrato()) === 'clave');
  check('  y una que no es clave, igual', sdk.comprobarTratoConClave(negociado, 'hola') === 'clave');
  check('dos ofertas seguidas de la misma persona, no', (await motivo({ ...base, ofertas: [o1, await ofertaV(2, quienPaga, 'paga', T7)] })) !== null);
  check('Beto firmando como quien paga, no', (await motivo({ ...base, ofertas: [o1, await ofertaV(2, quienCobra, 'paga', T7)] })) === 'rol');
  check('aceptar una oferta que no es la última, no', (await motivo({ ...negociado, aceptado: await acepto(quienCobra, o1) })) === 'aceptado');
  check('aceptarse la propia oferta, no', (await motivo({ ...negociado, aceptado: await acepto(quienCobra, o2) })) === 'aceptado');
  check('una aceptación con la firma de otro, no', (await motivo({ ...negociado, aceptado: { ...negociado.aceptado!, por: quienCobra.address } })) !== null);
  const cancelaIntruso = { por: intruso.address, firma: await intruso.signMessage({ message: sdk.mensajeDeCancelar(idV) }), ts: 1 };
  check('cancelar en nombre de quien no es parte, no', (await motivo({ ...base, ofertas: [o1, o2], cancelado: cancelaIntruso })) === 'cancelado');
  check('un encargo pagado sin acuerdo, no', (await motivo({ ...base, ofertas: [o1, o2], tarea: { taskId: '1000000001', ts: 1 } })) !== null);
  check('el trato de otro id, no', (await sdk.comprobarTrato(negociado, sdk.nuevoIdDeTrato())) === 'id');
  check('algo que no es un trato, no', (await sdk.comprobarTrato(null, idV)) === 'forma' && (await sdk.comprobarTrato('hola', idV)) === 'forma' && (await sdk.comprobarTrato({ id: idV }, idV)) === 'forma');
  check('una firma que no es hex, no', (await motivo({ ...negociado, ofertas: [{ ...o1, firma: '0xzz' }, o2] })) === 'forma');
  // El formato 2: lo mismo, y la cadena no se puede quitar, poner ni cambiar.
  const C5: sdk.TerminosDeTrato = { ...T5, cadena: 143 };
  const C7: sdk.TerminosDeTrato = { ...T7, cadena: 143 };
  const c1 = await ofertaV(1, quienPaga, 'paga', C5);
  const c2 = await ofertaV(2, quienCobra, 'cobra', C7);
  const negociado2: sdk.Trato = { ...base, v: 2, ofertas: [c1, c2], aceptado: await acepto(quienPaga, c2) };
  check('un trato del formato 2 firmado de verdad pasa', (await motivo(negociado2)) === null, String(await motivo(negociado2)));
  check('  quitarle la cadena a una oferta, no: la firma ya no vale', (await motivo({ ...negociado2, ofertas: [c1, { ...c2, terminos: T7 }] })) === 'formato');
  check('  y quitársela a todas, tampoco', (await motivo({ ...negociado2, v: 1, ofertas: [{ ...c1, terminos: T5 }, { ...c2, terminos: T7 }] })) === 'firma');
  check('  pasarlo al formato 1 sin tocar las ofertas, no', (await motivo({ ...negociado2, v: 1 })) === 'formato');
  check('ponerle cadena a un trato del formato 1, no', (await motivo({ ...negociado, ofertas: [o1, { ...o2, terminos: C7 }] })) === 'formato');
  check('  ni pasarlo al 2 y ponérsela a todas', (await motivo({ ...negociado, v: 2, ofertas: [{ ...o1, terminos: C5 }, { ...o2, terminos: C7 }] })) === 'firma');
  // Base ya es una cadena de los tratos: la contraoferta tiene forma, pero
  // muda el trato de cadena, y eso es otro trato.
  {
    const enOtra = await motivo({ ...base, v: 2, ofertas: [c1, await ofertaV(2, quienCobra, 'cobra', { ...T7, cadena: 8453 })] });
    check('una contraoferta firmada en otra cadena, no', enOtra === 'formato', String(enOtra));
  }

  // Ataques al formato 2. Cada intento tiene que dar un motivo, nunca pasar ni
  // hacer fallar la comprobación (un fallo sería un trato que no se puede abrir).
  const conCadena = (c: unknown) => ({ ...negociado2, ofertas: [{ ...c1, terminos: { ...C5, cadena: c } }, c2] });
  for (const [nombre, c] of [
    ['como texto', '143'],
    ['null', null],
    ['booleana', true],
    ['en una lista', [143]],
    ['en un objeto', { id: 143 }],
    ['negativa', -143],
    ['con decimales', 143.5],
    ['infinita (1e400 en el JSON)', JSON.parse('1e400') as number],
    ['enorme', 2 ** 53],
    ['cero', 0],
    ['la de la testnet', 10143],
  ] as const) {
    const m = await motivo(conCadena(c)).catch(() => 'lanza');
    check(`cadena ${nombre}: ni pasa ni rompe la comprobación`, m !== null && m !== 'lanza', String(m));
  }
  const escritaDeOtraForma = JSON.parse(JSON.stringify(negociado2).replaceAll('"cadena":143', '"cadena":1.43e2')) as sdk.Trato;
  check(
    'la misma cadena escrita de otra forma en el JSON (1.43e2) es el mismo trato: firma y buzón calculan lo mismo',
    (await motivo(escritaDeOtraForma)) === null,
  );
  const conProto = JSON.parse(
    JSON.stringify(negociado).replace('"terminos":{', '"terminos":{"__proto__":{"cadena":8453},'),
  ) as sdk.Trato;
  check(
    'un «__proto__» colado en los términos no les pone cadena: sigue siendo de Monad y del formato 1',
    (await motivo(conProto)) === null && sdk.cadenaDeTerminos(conProto.ofertas[0]!.terminos) === 143,
  );
  check('  y no contamina los objetos de nadie', ({} as { cadena?: unknown }).cadena === undefined);

  // 400 mutaciones al azar (semilla fija, así la CI repite siempre las mismas) de
  // lo que va firmado en un trato del formato 2 negociado y aceptado.
  let semilla = 0x2545f491;
  const azar = (n: number): number => {
    semilla ^= semilla << 13;
    semilla ^= semilla >>> 17;
    semilla ^= semilla << 5;
    return (semilla >>> 0) % n;
  };
  const raros: unknown[] = [null, true, 0, -1, 1.5, 2 ** 53, '', 'x', '143', [], {}, 8453, 10143, 'MON', intruso.address, `0x${'00'.repeat(65)}`];
  const campos = ['v', 'n', 'de', 'rol', 'precio', 'moneda', 'plazoDias', 'cadena', 'sobre', 'firma', 'a.n', 'a.por', 'a.firma'] as const;
  let pasan = 0;
  let lanzan = 0;
  let probadas = 0;
  for (let i = 0; i < 400; i++) {
    const t = structuredClone(negociado2) as unknown as Record<string, unknown> & {
      ofertas: Record<string, unknown>[];
      aceptado: Record<string, unknown>;
    };
    const o = t.ofertas[azar(2)]!;
    const terminos = o.terminos as Record<string, unknown>;
    const campo = campos[azar(campos.length)]!;
    const valor = raros[azar(raros.length)];
    if (campo === 'v') t.v = valor;
    else if (campo.startsWith('a.')) t.aceptado[campo.slice(2)] = valor;
    else if (['precio', 'moneda', 'plazoDias', 'cadena'].includes(campo)) terminos[campo] = valor;
    else o[campo] = valor;
    if (JSON.stringify(t) === JSON.stringify(negociado2)) continue;
    probadas++;
    try {
      if ((await motivo(t)) === null) pasan++;
    } catch {
      lanzan++;
    }
  }
  check(`${probadas} mutaciones al azar de lo firmado: ninguna pasa`, pasan === 0 && probadas > 300, `${pasan} pasan de ${probadas}`);
  check('  y ninguna hace fallar la comprobación', lanzan === 0, String(lanzan));
  check(
    'demasiadas ofertas, no',
    (await sdk.comprobarTrato({ ...negociado, ofertas: Array.from({ length: sdk.MAX_OFERTAS_TRATO + 1 }, () => o1) }, idV)) === 'forma',
  );

  // El estado se calcula de lo firmado, no del que diga el buzón.
  const leidoV = await tratoComprobado({ ...negociado, estado: 'pagado' }, idV);
  check('el estado que diga el buzón no cuenta: se calcula aquí', leidoV.estado === 'aceptado');
  let lanzo = false;
  try {
    await tratoComprobado({ ...negociado, otra: intruso.address }, idV);
  } catch (e) {
    lanzo = e instanceof TratoManipulado && e.motivo === 'otra';
  }
  check('  y un trato manipulado no se enseña: TratoManipulado', lanzo);

  // Los aceptados antes de la prueba (8-dic) no la llevan: solo se exige si aún se puede pagar.
  const sinPrueba: sdk.Trato = { ...directo, aceptado: { ...directo.aceptado!, prueba: undefined } };
  const aceptadoSinPrueba = await tratoComprobado(sinPrueba, idV);
  check('uno aceptado sin la prueba y sin pagar: alarma, no se paga', motivoConClave(aceptadoSinPrueba, claveV) === 'sin-prueba');
  const pagadoSinPrueba = await tratoComprobado({ ...sinPrueba, tarea: { taskId: '1000000001', ts: 1 } }, idV);
  check('  ya pagado (de antes de la prueba): no es alarma, el pago lo mira la cadena', motivoConClave(pagadoSinPrueba, claveV) === null);
  const ajeno = await tratoComprobado({ ...negociado, ofertas: [o1, o2] }, idV);
  check('  pero un sobre que no se abre es alarma en cualquier estado', motivoConClave({ ...ajeno, estado: 'pagado', ofertas: [o1, { ...o2, sobre: 'x' }] }, claveV) === 'sobre');
}

console.log('\n── El camino del trato (lo que pintan la web y la app) ──\n');
{
  const c = (estado: sdk.EstadoDeTrato, aceptado: boolean, encargo?: { status: number; cierre?: number } | null) =>
    caminoDelTrato({ estado, aceptado: aceptado ? { n: 1 } : undefined }, encargo);
  const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  check('negociando: 1 de 5, lo siguiente es acordar', eq(c('negociando', false), { hechos: 1, siguiente: 'acordado', desvio: null }));
  check('aceptado: 2 de 5, lo siguiente es pagar', eq(c('aceptado', true), { hechos: 2, siguiente: 'pagado', desvio: null }));
  check('cancelado antes de acordar: 1 y en gris', eq(c('cancelado', false), { hechos: 1, siguiente: null, desvio: 'cancelado' }));
  check('caducado ya acordado: 2 y en gris', eq(c('caducado', true), { hechos: 2, siguiente: null, desvio: 'caducado' }));
  check('pagado sin leer el encargo: se queda en pagado', eq(c('pagado', true), { hechos: 3, siguiente: 'entregado', desvio: null }));
  check('pagado y abierto: falta la entrega', eq(c('pagado', true, { status: 0 }), { hechos: 3, siguiente: 'entregado', desvio: null }));
  check('entregado: falta cobrar', eq(c('pagado', true, { status: 1 }), { hechos: 4, siguiente: 'cobrado', desvio: null }));
  check('en disputa: entregado y con aviso', eq(c('pagado', true, { status: 3 }), { hechos: 4, siguiente: 'cobrado', desvio: 'disputa' }));
  check('aprobado: los cinco', eq(c('pagado', true, { status: 2, cierre: 1 }), { hechos: 5, siguiente: null, desvio: null }));
  check('  liberado por tiempo, también', eq(c('pagado', true, { status: 2, cierre: 2 }), { hechos: 5, siguiente: null, desvio: null }));
  check('  por los jueces: cerrado, pero «resuelto»', c('pagado', true, { status: 2, cierre: 3 }).desvio === 'resuelto');
  check('  por acuerdo: «resuelto»', c('pagado', true, { status: 2, cierre: 5 }).desvio === 'resuelto');
  check('vencido sin entrega: el dinero vuelve', eq(c('pagado', true, { status: 4, cierre: 7 }), { hechos: 3, siguiente: null, desvio: 'devuelto' }));
}

console.log('\n── Avisos ──\n');

check('un enlace en la descripción se ve', sdk.contieneEnlaces('mira www.ejemplo.com antes de pagar'));
check('  y uno con https también', sdk.contieneEnlaces('https://bit.ly/x'));
check('  pero «5.5 USDC» no es un enlace', !sdk.contieneEnlaces('Te pago 5.5 USDC por el logo, ¿vale?'));

console.log(fallos === 0 ? '\nTodo bien.\n' : `\n${fallos} fallo(s).\n`);
process.exit(fallos === 0 ? 0 : 1);
