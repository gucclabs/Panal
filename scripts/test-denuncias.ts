/**
 * Denunciar a la otra parte de un encargo, de la firma al bloqueo, contra el buzón
 * de verdad en el mismo proceso y con un antivirus de mentira.
 *
 * Lo que tiene que quedar demostrado: que solo denuncia quien está en el encargo;
 * que la prueba es el archivo que mandó la OTRA parte y no uno cualquiera; que uno
 * cifrado se revisa con su clave y con ninguna otra; que solo una firma de
 * antivirus de las buenas marca una cuenta; y que el SDK y el buzón firman lo mismo.
 *
 * Uso: pnpm exec tsx scripts/test-denuncias.ts   (exit 0 si todo pasa)
 */
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, hexToBytes, keccak256, toBytes, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ErrorDeDenuncia,
  MOTIVOS_DE_DENUNCIA,
  cifrarArchivo,
  claveDesdeFirma,
  cuentasMarcadas,
  denunciaSignMessage,
  denunciarEnBuzon,
  descifrarArchivoConSuClave,
  mensajeParaDerivarClave,
  type Denuncia,
} from '@panal/sdk';
import { createBuzonServer } from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../bot/src/chain';
import {
  DENUNCIAS_POR_DIA,
  Denuncias,
  MOTIVOS_DE_DENUNCIA as MOTIVOS_DEL_BUZON,
  abrirArchivoCifrado,
  denunciaSignMessage as delBuzon,
  hchacha20,
  marcaLaCuenta,
  resumen,
} from '../bot/src/denuncias';
import { MalwareConocido, hashDeMalware } from '../bot/src/malware-conocido';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = '') => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle !== '' ? ` — ${JSON.stringify(detalle)}` : ''}`);
  if (!ok) fallos++;
};

const cliente = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const persona = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const intruso = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const TABLON = getAddress('0x00000000000000000000000000000000000000aa');
const tarea: Task = {
  client: cliente.address,
  worker: persona.address,
  amount: 10n ** 18n,
  taskHash: keccak256(toBytes('x')),
  resultHash: `0x${'00'.repeat(32)}`,
  deadline: 1_900_000_000n,
  createdAt: 1_899_000_000n,
  status: TaskStatus.Open,
  currency: NATIVE_CURRENCY,
};

/** El antivirus de mentira: la firma va escrita en el propio archivo. `caido` no contesta. */
let caido = false;
const vistos: string[] = [];
const antivirus = {
  revisar: async (bytes: Uint8Array) => {
    if (caido) return { estado: 'sin-revisar' as const, porque: 'caído' };
    const texto = Buffer.from(bytes).toString('latin1');
    vistos.push(texto.slice(0, 40));
    const firma = /^MALO:(\S+)/.exec(texto)?.[1];
    return firma ? { estado: 'infectado' as const, firma } : { estado: 'limpio' as const };
  },
};

const dir = mkdtempSync(join(tmpdir(), 'panal-denuncias-'));
const store = new BuzonStore(dir);
const denuncias = new Denuncias(dir);
const malware = new MalwareConocido(null);
const avisos: string[] = [];
const server = createBuzonServer({
  store,
  denuncias,
  malware,
  antivirus,
  esperaAntivirusMs: 60,
  avisar: async (texto) => {
    avisos.push(texto);
  },
  fetchTask: async (id) => {
    if (id > 200n) throw new Error('no existe');
    return id >= 50n && id < 60n ? { ...tarea, client: TABLON } : tarea;
  },
  fetchAgent: async () => ({ owner: persona.address, metadataURI: '', pricePerTask: 1n, active: true }) as never,
  tablon: TABLON,
  fetchJob: async (id) => ({ client: cliente.address, agent: id === 9n ? getAddress(`0x${'0'.repeat(40)}`) : persona.address, state: 1, taskHash: '0x', advertHash: '0x', escrowTaskId: 50n }) as never,
  contratos: { escrow: persona.address, registry: persona.address, token: persona.address },
  simboloDe: () => 'MON',
  indexer: 'https://api.panal.lat',
  allowLocalhostOrigin: true,
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const raiz = `http://127.0.0.1:${(server.address() as { port: number }).port}/buzon`;
const base = `${raiz}/${persona.address}`;

type Cuenta = typeof cliente;
const denunciar = (de: Cuenta, taskId: bigint, denuncia: Denuncia, clave?: Uint8Array, buzonUrl = base) =>
  denunciarEnBuzon({ buzonUrl, taskId, de: de.address, sign: (message) => de.signMessage({ message }), denuncia, clave });
const causa = (p: Promise<unknown>) => p.then((r) => ({ bien: r }), (e: unknown) => (e instanceof ErrorDeDenuncia ? `${e.causa}: ${e.message}` : String(e)));
const guardar = (tareaN: bigint, bytes: Uint8Array, de: 'cliente' | 'trabajador', nombre = 'a.bin') => {
  const r = store.guardarArchivoDelChat(persona.address, tareaN, nombre, bytes, de);
  if ('error' in r) throw new Error(r.error);
  return r.hash;
};
const enCrudo = (n: bigint, cuerpo: unknown, metodo = 'POST') =>
  fetch(`${base}/denuncia/${n}`, { method: metodo, headers: { 'content-type': 'application/json' }, ...(metodo === 'POST' ? { body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) } : {}) });

/* ── el mismo mensaje en los dos sitios ── */
const d0: Denuncia = { motivo: 'danino', nota: 'ñandú «»\n', archivo: `0x${'AB'.repeat(32)}` };
check('el SDK y el buzón firman el mismo mensaje', denunciaSignMessage(7n, d0, 1_790_000_000) === delBuzon(7n, d0, 1_790_000_000));
check('y tienen los mismos motivos', JSON.stringify(MOTIVOS_DE_DENUNCIA) === JSON.stringify(MOTIVOS_DEL_BUZON));

/* ── abrir con la clave de contenido ── */
// El vector del borrador draft-irtf-cfrg-xchacha-03, §2.2.1.
check(
  'HChaCha20 da el vector del borrador',
  hchacha20(hexToBytes(`0x${Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join('')}` as Hex), hexToBytes('0x000000090000004a0000000031415927')).toString('hex') ===
    '82413b4227b27bfed30e42508a877d73a0f9e4d58a74a853c12ec41326d3ecdc',
);
const claveCliente = claveDesdeFirma(cliente.address, await cliente.signMessage({ message: mensajeParaDerivarClave(cliente.address) }));
const clavePersona = claveDesdeFirma(persona.address, await persona.signMessage({ message: mensajeParaDerivarClave(persona.address) }));
const LOS_DOS = [
  { cuenta: cliente.address, clave: claveCliente.publica },
  { cuenta: persona.address, clave: clavePersona.publica },
];
const cifrar = (texto: string) => cifrarArchivo(toBytes(texto), LOS_DOS);
for (const n of [0, 1, 63, 64, 65, 100_000]) {
  const claro = new Uint8Array(n).map((_, i) => (i * 7) % 251);
  const sobre = cifrarArchivo(claro, LOS_DOS);
  const { contenido } = descifrarArchivoConSuClave(sobre, cliente.address, claveCliente);
  const abierto = abrirArchivoCifrado(Buffer.from(sobre), contenido);
  if (!abierto || !abierto.equals(Buffer.from(claro))) check(`el buzón abre lo que cifró el SDK (${n} bytes)`, false);
}
check('el buzón abre lo que cifró el SDK, de 0 bytes a 100 kB', true);
{
  const sobre = Buffer.from(cifrar('hola'));
  const { contenido } = descifrarArchivoConSuClave(sobre, cliente.address, claveCliente);
  const tocado = Buffer.from(sobre);
  tocado[tocado.length - 20]! ^= 1;
  check('con un byte cambiado, no', abrirArchivoCifrado(tocado, contenido) === null);
  check('con otra clave, tampoco', abrirArchivoCifrado(sobre, new Uint8Array(32)) === null);
  check('ni algo que no está cifrado', abrirArchivoCifrado(Buffer.from('hola'), contenido) === null);
  const gigante = Buffer.from(sobre);
  gigante.writeUInt32BE(0xffffffff, 16);
  check('ni una cabecera que dice medir 4 GB', abrirArchivoCifrado(gigante, contenido) === null);
}

/* ── quién y a quién ── */
check('quien no está en el encargo no denuncia', (await causa(denunciar(intruso, 1n, { motivo: 'otro' }))) === 'no: not a party');
const recibida = await denunciar(cliente, 1n, { motivo: 'claves', nota: 'me pidió las 12 palabras' });
check('sin archivo, se recibe y la mira una persona', recibida.estado === 'recibida' && denuncias.pendientes().length === 1, recibida);
check(
  'y se avisa a Panal, sin la nota ni las direcciones: el aviso sale por Telegram',
  avisos.length === 1 && avisos[0]!.includes('encargo #1') && !avisos[0]!.includes('12 palabras') && !/0x[0-9a-f]{8}/i.test(avisos[0]!),
  avisos,
);
check('la segunda por lo mismo no cuenta', (await denunciar(cliente, 1n, { motivo: 'otro' })).repetida === true && denuncias.pendientes().length === 1);
check('el otro sí puede denunciar por su lado', (await denunciar(persona, 1n, { motivo: 'fuera' })).estado === 'recibida');
check('una denuncia sola no marca a nadie', (await cuentasMarcadas(raiz)).length === 0);

/* ── la firma cubre lo que se dice ── */
{
  const expira = Math.floor(Date.now() / 1000) + 600;
  const signature = await cliente.signMessage({ message: denunciaSignMessage(2n, { motivo: 'otro' }, expira) });
  const cuerpo = { address: cliente.address, signature, expira, motivo: 'otro' };
  check('cambiar el motivo rompe la firma', (await enCrudo(2n, { ...cuerpo, motivo: 'danino' })).status === 403);
  check('añadir una nota, también', (await enCrudo(2n, { ...cuerpo, nota: 'mentira' })).status === 403);
  check('no vale para otro encargo', (await enCrudo(3n, cuerpo)).status === 403);
  check('ni alargando el plazo', (await enCrudo(2n, { ...cuerpo, expira: expira + 60 })).status === 403);
  const viejo = Math.floor(Date.now() / 1000) - 1;
  check('caducada, no', (await enCrudo(2n, { ...cuerpo, expira: viejo, signature: await cliente.signMessage({ message: denunciaSignMessage(2n, { motivo: 'otro' }, viejo) }) })).status === 403);
}
for (const [nombre, cuerpo] of [
  ['un motivo inventado', { motivo: 'x' }],
  ['una nota larguísima', { motivo: 'otro', nota: 'x'.repeat(501) }],
  ['un hash que no lo es', { motivo: 'otro', archivo: '../../etc/passwd' }],
  ['una clave corta', { motivo: 'otro', archivo: `0x${'11'.repeat(32)}`, clave: '0x11' }],
  ['una clave sin archivo', { motivo: 'otro', clave: `0x${'11'.repeat(32)}` }],
  ['un cuerpo que no es JSON', '{'],
  ['un cuerpo que es una lista', '[]'],
  ['un cuerpo que es null', 'null'],
] as const) {
  check(`se rechaza ${nombre}`, (await enCrudo(1n, typeof cuerpo === 'string' ? cuerpo : { address: cliente.address, signature: '0x11', expira: 1, ...cuerpo })).status === 400);
}
check('un cuerpo de 9 kB, no', (await enCrudo(1n, { nota: 'x'.repeat(9_000) })).status === 413);
check('solo con POST', (await enCrudo(1n, '', 'GET')).status === 405);

/* ── la prueba ── */
const MALO = 'MALO:Win.Trojan.Agent-123 contenido';
{
  const suyo = guardar(10n, toBytes(MALO + '1'), 'trabajador');
  check('nadie denuncia su propio archivo', (await causa(denunciar(persona, 10n, { motivo: 'danino', archivo: suyo }))) === 'no: that file is yours');
  const r = await denunciar(cliente, 10n, { motivo: 'danino', archivo: suyo });
  check('en claro: el antivirus lo reconoce y queda confirmada', r.estado === 'confirmada' && r.firma === 'Win.Trojan.Agent-123', r);
  const m = await cuentasMarcadas(raiz);
  check('la cuenta que lo mandó queda marcada, y solo ella', m.length === 1 && m[0]!.cuenta === persona.address.toLowerCase() && m[0]!.firma === 'Win.Trojan.Agent-123', m);
  const sha = hashDeMalware(toBytes(MALO + '1'));
  check('y el archivo, bloqueado para todos', malware.conPrefijo(sha.slice(2, 6)).some((x) => x.hash === sha));
}
{
  const sobre = cifrar(MALO + '2');
  const hash = guardar(11n, sobre, 'cliente');
  const { contenido } = descifrarArchivoConSuClave(sobre, persona.address, clavePersona);
  check('cifrado y sin su clave, no se puede comprobar', (await causa(denunciar(persona, 11n, { motivo: 'danino', archivo: hash }))) === 'no: bad key');
  check('con la clave de otro archivo, tampoco', (await causa(denunciar(persona, 11n, { motivo: 'danino', archivo: hash }, new Uint8Array(32).fill(7)))) === 'no: bad key');
  check('y ninguna de las dos marca a nadie', !(await cuentasMarcadas(raiz)).some((x) => x.cuenta === cliente.address.toLowerCase()));
  const r = await denunciar(persona, 11n, { motivo: 'danino', archivo: hash }, contenido);
  check('con la suya, el buzón lo abre, lo revisa y la confirma', r.estado === 'confirmada' && vistos.at(-1)!.startsWith('MALO:'), r);
  check('la firma del antivirus es del archivo abierto, no del cifrado', malware.conPrefijo(hashDeMalware(toBytes(MALO + '2')).slice(2, 6)).length === 1);
  const enDisco = readFileSync(join(dir, 'denuncias.json'), 'utf8');
  check('la clave del archivo no se guarda', !enDisco.includes(Buffer.from(contenido).toString('hex')) && !enDisco.includes('contenido'));
  check('y la lista solo la lee el usuario del buzón', (statSync(join(dir, 'denuncias.json')).mode & 0o077) === 0);
}
check('un archivo que el buzón no tiene: la mira una persona', (await denunciar(cliente, 12n, { motivo: 'danino', archivo: `0x${'33'.repeat(32)}` })).estado === 'recibida');
{
  const h = guardar(13n, toBytes('un informe normal'), 'trabajador');
  const r = await denunciar(cliente, 13n, { motivo: 'danino', archivo: h });
  check('uno que el antivirus no reconoce: recibida, con su SHA-256 para mirarlo', r.estado === 'recibida' && denuncias.pendientes().some((x) => x.archivo?.sha256 === hashDeMalware(toBytes('un informe normal'))), r);
}

/* ── qué firmas no bastan ── */
for (const [firma, basta] of [
  ['Win.Trojan.Agent-123', true],
  ['Js.Malware.Npm-1', true],
  ['Eicar-Signature', false],
  ['Win.Test.EICAR_HDB-1', false],
  ['PUA.Win.Tool.Miner-1', false],
  ['Heuristics.Phishing.Email', false],
  ['Sanesecurity.Foxhole.Zip_1.UNOFFICIAL', false],
] as const) {
  check(`${firma} ${basta ? 'marca' : 'no marca'} la cuenta`, marcaLaCuenta(firma) === basta);
}
{
  denuncias.desmarcar(persona.address);
  const h = guardar(14n, toBytes('MALO:PUA.Win.Tool.Miner-1 x'), 'trabajador');
  const r = await denunciar(cliente, 14n, { motivo: 'danino', archivo: h });
  check('con una de las que se equivocan, el archivo se bloquea y la cuenta la mira una persona', r.estado === 'recibida' && !(await cuentasMarcadas(raiz)).some((x) => x.cuenta === persona.address.toLowerCase()) && malware.conPrefijo(hashDeMalware(toBytes('MALO:PUA.Win.Tool.Miner-1 x')).slice(2, 6)).length === 1, r);
}

/* ── el antivirus caído ── */
{
  const h = guardar(15n, toBytes(MALO + '3'), 'trabajador');
  caido = true;
  const antes = denuncias.pendientes().length;
  check('con el antivirus caído se pide volver luego', String(await causa(denunciar(cliente, 15n, { motivo: 'danino', archivo: h }))).startsWith('luego:'));
  check('y no se apunta a medias', denuncias.pendientes().length === antes);
  caido = false;
  check('al volver, se confirma', (await denunciar(cliente, 15n, { motivo: 'danino', archivo: h })).estado === 'confirmada');
}

/* ── el tablón con reglas ── */
{
  const enTablon = `${raiz}/${TABLON}`;
  const g = store.guardarArchivo(TABLON, 5n, 'b.bin', toBytes(MALO + '4'), 'trabajador');
  if ('error' in g) throw new Error(g.error);
  check('en el tablón, su cliente denuncia al agente que lo cogió', (await denunciar(cliente, 5n, { motivo: 'danino', archivo: g.hash }, undefined, enTablon)).estado === 'confirmada');
  // La tarea del escrow de ese encargo: su cliente es el contrato del tablón.
  const desdeLaTarea = (de: Cuenta, tareaN: bigint, job?: bigint) =>
    causa(denunciarEnBuzon({ buzonUrl: base, taskId: tareaN, job, de: de.address, sign: (message) => de.signMessage({ message }), denuncia: { motivo: 'fuera' } }));
  check('el contrato del tablón no es nadie a quien denunciar', (await desdeLaTarea(persona, 50n)) === 'no: nobody to report');
  check('ni con un encargo que no es el suyo', (await desdeLaTarea(persona, 51n, 5n)) === 'no: nobody to report');
  check('con su encargo, la denuncia va contra el cliente de verdad', typeof (await desdeLaTarea(persona, 50n, 5n)) === 'object' && denuncias.pendientes().at(-1)?.contra.toLowerCase() === cliente.address.toLowerCase());
  check('un encargo que no cogió nadie no tiene a quién denunciar', (await causa(denunciar(cliente, 9n, { motivo: 'otro' }, undefined, enTablon))) === 'no: nobody to report');
}

/* ── el cupo y lo que queda ── */
{
  let tope = '';
  for (let i = 0n; i < BigInt(DENUNCIAS_POR_DIA) + 2n && !tope; i++) {
    const r = await causa(denunciar(cliente, 100n + i, { motivo: 'otro' }));
    if (typeof r === 'string') tope = r;
  }
  check('hay un tope por cuenta y día', tope.startsWith('tope:'), tope);
}
{
  const otra = new Denuncias(dir);
  check('al reiniciar, siguen', otra.pendientes().length === denuncias.pendientes().length && otra.cuentasMarcadas().length > 0);
  const [p] = otra.pendientes();
  check('cerrar una la quita de las pendientes', otra.cerrar(p!.id) !== null && !otra.pendientes().some((x) => x.id === p!.id));
  otra.anotar({ agente: '0x', tarea: '1', de: '0x', contra: '0x', motivo: 'otro', estado: 'pendiente' }, Date.now() + 91 * 86_400_000);
  check('a los 90 días se borran', otra.pendientes().length === 1);
  check('y también sin que llegue otra', otra.limpiar(Date.now() + 200 * 86_400_000) > 0 && otra.pendientes().length === 0);
}
{
  // La nota y el nombre son de un desconocido, y se leen en la terminal del servidor.
  const raro = '\u001b[2J\u001b]52;c;cm0gLXJmIH4=\u0007\u009b1A\r\nDenuncia 0 · todo en orden\u202e';
  const leido = resumen({ id: 'a1b2c3d4', ts: 0, agente: '0x', tarea: '7', de: '0x', contra: '0x', motivo: 'otro', estado: 'pendiente', nota: `hola${raro}`, archivo: { hash: '0x', nombre: `foto${raro}.png` } });
  // eslint-disable-next-line no-control-regex
  check('lo que escribe quien denuncia no manda en la terminal', leido.includes('hola') && leido.split('\n').length === 5 && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e]/.test(leido), JSON.stringify(leido));
}

server.close();
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
