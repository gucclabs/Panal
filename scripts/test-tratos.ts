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
import { verifyMessage } from 'viem';
import * as sdk from '@panal/sdk';
import { composeAgentMetadata, parseAgentMetadata } from '../src/lib/agentMetadata';
import { armarFicha, partirFicha } from '../movil/src/lib/ficha';
import * as botPrivado from '../bot/src/privado';
import * as bot from '../bot/src/tratos-formato';
import { tratoDeEnlace } from '../src/lib/tratos';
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
  const a = sdk.falloDelPago(acordado, e, MONEDAS);
  const b = bot.falloDelPago(acordado as bot.Trato, e, MONEDAS);
  check(`${nombre} → ${esperado ?? 'vale'}`, a === esperado && b === esperado, `sdk ${a} · bot ${b}`);
}
check('sin aceptar no hay nada que pagar', sdk.falloDelPago(base, bueno, MONEDAS) === 'sin-acuerdo');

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

console.log('\n── Avisos ──\n');

check('un enlace en la descripción se ve', sdk.contieneEnlaces('mira www.ejemplo.com antes de pagar'));
check('  y uno con https también', sdk.contieneEnlaces('https://bit.ly/x'));
check('  pero «5.5 USDC» no es un enlace', !sdk.contieneEnlaces('Te pago 5.5 USDC por el logo, ¿vale?'));

console.log(fallos === 0 ? '\nTodo bien.\n' : `\n${fallos} fallo(s).\n`);
process.exit(fallos === 0 ? 0 : 1);
