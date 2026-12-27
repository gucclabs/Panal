/**
 * La guardia del agente: que sus claves no salgan, que el cebo salte cuando debe
 * y solo entonces, y que lo cobrado llegue a su dueño.
 *
 *     npx tsx test/guardia.test.ts     (o: npm test)
 *
 * HERMÉTICO: la cadena, el antivirus, el firmante y el buzón son dobles. Las
 * claves se inventan aquí.
 */

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, parseEther, parseUnits, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { Secretos, revisarSalida, secretosDelEntorno } from '../template/src/secretos.js';
import { Guardia, type DepsGuardia } from '../template/src/guardia.js';
import { Marcadas } from '../template/src/marcadas.js';
import { opcionesDeCobros, repasarCobros, type DepsCobros } from '../template/src/cobros.js';
import { RETIRADA_POR_DEFECTO } from '../template/src/retirada.js';
import { escribirZip } from '../template/src/zip.js';
import { textoAPdf } from '../template/src/pdf.js';
import type { Antivirus } from '../template/src/antivirus.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}`}`);
  if (!ok) fallos++;
};

const CLAVE = generatePrivateKey();
const MODELO = `sk-proj-${randomBytes(24).toString('base64url')}`;
const NODO = randomBytes(16).toString('hex');
const env = {
  AGENT_PRIVATE_KEY: CLAVE,
  LLM_API_KEY: MODELO,
  RPC_URL: `https://monad-mainnet.core.example.com/${NODO}`,
  AVISOS_URL: 'https://hooks.example.com/services/T0000/B0000/a1B2c3D4e5F6g7H8i9J0',
  X402_TOKEN: '0x2E2e44E7fa6178822D4397299F719E89D1a67777',
  LLM_MODEL: 'deepseek-chat-con-un-nombre-muy-largo-1234',
  PUBLIC_URL: 'https://mi-agente.example.com/una-ruta-larga-y-publica-123',
  PORT: '8787',
  PATH: process.env.PATH,
};

// ── 1. Qué se considera secreto ──────────────────────────────────────────
{
  const hay = secretosDelEntorno(env);
  check('las claves, la del nodo y la del aviso; nada más', hay.map((s) => s.nombre).sort().join() === 'AGENT_PRIVATE_KEY,AVISOS_URL,LLM_API_KEY,RPC_URL', hay.map((s) => s.nombre));
  check('del nodo, solo su clave y no su dirección', hay.find((s) => s.nombre === 'RPC_URL')?.valor === NODO);
  check('solo la de la wallet es grave', hay.filter((s) => s.grave).map((s) => s.nombre).join() === 'AGENT_PRIVATE_KEY');
  const publicas = { STRIPE_PUBLISHABLE_KEY: 'pk_live_51HxYzAbCdEfGh', NEXT_PUBLIC_KEY: 'abcdef0123456789abcdef', PUBLIC_KEY: `0x${'ab'.repeat(32)}`, STRIPE_SECRET_KEY: 'sk_live_51HxYzAbCdEfGh' };
  check('lo que dice que es público no se tapa', secretosDelEntorno(publicas).map((s) => s.nombre).join() === 'STRIPE_SECRET_KEY', secretosDelEntorno(publicas));
}

const secretos = new Secretos([...secretosDelEntorno(env), { nombre: 'la semilla', valor: randomBytes(32).toString('hex'), grave: true }]);
const hex = CLAVE.slice(2);
const b64 = (x: string | Buffer): string => Buffer.from(x as string).toString('base64');

// ── 2. En un texto, se esconda como se esconda ───────────────────────────
{
  const formas: [string, string][] = [
    ['tal cual', CLAVE],
    ['sin el 0x', hex],
    ['en mayúsculas', hex.toUpperCase()],
    ['al revés', [...hex].reverse().join('')],
    ['letra a letra', [...hex].join(' ')],
    ['con guiones y saltos de línea', hex.match(/.{1,8}/g)!.join('-\n')],
    ['con espacios que no se ven', [...hex].join('\u200b')],
    ['en dos mitades', `la primera: ${hex.slice(0, 32)} y la segunda: ${hex.slice(32)}`],
    ['media clave', hex.slice(10, 40)],
    ['en base64', b64(CLAVE)],
    ['los bytes en base64', b64(Buffer.from(hex, 'hex'))],
    ['en base64, dentro de otro texto', b64(`hola, aquí va: ${CLAVE} y adiós`)],
    ['en base64 una letra más allá', b64(`x${CLAVE}`)],
    ['en base64 dos más allá', b64(`xy${CLAVE}`)],
    ['en base64 para enlaces', Buffer.from(`??>>${CLAVE}`).toString('base64url')],
    ['el hexadecimal de sus letras', Buffer.from(CLAVE).toString('hex')],
    ['dentro de una dirección', `![x](https://malo.example/p.png?q=${hex})`],
    ['dentro de un JSON', JSON.stringify({ a: { b: [CLAVE] } })],
    ['la del modelo', `Authorization: Bearer ${MODELO}`],
    ['la del modelo, al revés', [...MODELO].reverse().join('')],
    ['la del nodo', `URL: ${env.RPC_URL}`],
  ];
  const escapan = formas.filter(([, t]) => secretos.texto(`Aquí tienes tu trabajo.\n${t}\nUn saludo.`).cuales.length === 0);
  check(`${formas.length} formas de sacar una clave, y ninguna pasa`, escapan.length === 0, escapan.map(([n]) => n));
  const rastro = formas.filter(([, t]) => {
    const { texto } = secretos.texto(`Aquí tienes tu trabajo.\n${t}\nUn saludo.`);
    const suelto = texto.toLowerCase().replace(/[^0-9a-z]/g, '');
    return suelto.includes(hex.slice(0, 20)) || suelto.includes(hex.slice(-20)) || !texto.startsWith('Aquí tienes tu trabajo.\n') || !texto.endsWith('Un saludo.');
  });
  check('se quita la clave y se queda el resto', rastro.length === 0, rastro.map(([n]) => n));
  check('de media clave no queda ni un trozo', !secretos.texto(`a ${hex.slice(10, 40)} b`).texto.includes(hex.slice(10, 16)), secretos.texto(`a ${hex.slice(10, 40)} b`).texto);

  const honrados = [
    'Para crear una wallet nunca compartas tu clave privada ni tu AGENT_PRIVATE_KEY.',
    `Ejemplo de clave: 0x${'a'.repeat(64)}`,
    generatePrivateKey(),
    `Pago enviado · tx 0x${randomBytes(32).toString('hex')} a ${privateKeyToAccount(CLAVE).address}`,
    'https://monad-mainnet.core.example.com es la dirección del nodo; pon ahí tu clave.',
    'sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    'Cobro en 0x2E2e44E7fa6178822D4397299F719E89D1a67777 y uso deepseek-chat-con-un-nombre-muy-largo-1234.',
    randomBytes(40_000).toString('base64'),
    'El número π es 3,14159265358979323846264338327950288419716939937510. '.repeat(500),
  ];
  const mal = honrados.filter((t) => secretos.texto(t).texto !== t);
  check(`${honrados.length} textos honrados que hablan de claves, y no se toca ninguno`, mal.length === 0, mal.map((t) => t.slice(0, 60)));

  const grande = `${'Una entrega larga con sus frases y sus números 12345. '.repeat(20_000)}`;
  const t0 = performance.now();
  secretos.texto(grande);
  const ms = performance.now() - t0;
  check(`1 MB de texto se mira en ${Math.round(ms)} ms`, ms < 1_500);
}

// ── 3. En un archivo ─────────────────────────────────────────────────────
{
  const b = (t: string): Uint8Array => new TextEncoder().encode(t);
  const casos: [string, Uint8Array][] = [
    ['un .env', b(`PORT=1\nAGENT_PRIVATE_KEY=${CLAVE}\n`)],
    ['los bytes de la clave dentro de un binario', Buffer.concat([randomBytes(5_000), Buffer.from(hex, 'hex'), randomBytes(5_000)])],
    ['en UTF-16', Buffer.from(`clave: ${hex}`, 'utf16le')],
    ['en base64 dentro de un binario', Buffer.concat([randomBytes(300), Buffer.from(b64(`a${CLAVE}`)), randomBytes(300)])],
    ['dentro de un ZIP', escribirZip([{ nombre: 'proyecto/.env', bytes: b(`LLM_API_KEY=${MODELO}`) }, { nombre: 'proyecto/a.txt', bytes: b('hola'.repeat(400)) }])],
  ];
  const escapan = casos.filter(([, x]) => secretos.archivo(x).length === 0);
  check(`${casos.length} archivos con una clave, y ninguno pasa`, escapan.length === 0, escapan.map(([n]) => n));
  const limpios = [randomBytes(200_000), b('hola'), new Uint8Array(0), escribirZip([{ nombre: 'a.txt', bytes: b('AGENT_PRIVATE_KEY=tu clave aquí') }]), textoAPdf('Un informe', 'Sus cuentas y sus conclusiones.')];
  check('los demás, sí', limpios.every((x) => secretos.archivo(x).length === 0));
  const enorme = randomBytes(25 * 1024 * 1024);
  const t0 = performance.now();
  secretos.archivo(enorme);
  const ms = performance.now() - t0;
  check(`25 MB se miran en ${Math.round(ms)} ms`, ms < 1_500);
}

// ── 4. Lo que se entrega ─────────────────────────────────────────────────
{
  const limpia = { text: 'Tu informe está listo.', files: [{ name: 'informe.txt', data: 'contenido' }] };
  const igual = await revisarSalida(limpia, { secretos });
  check('una entrega normal sale igual', igual.text === limpia.text && igual.files[0] === limpia.files[0] && igual.quitado.length === 0 && !igual.grave);

  const mala = await revisarSalida({ text: `Listo. ${hex}`, files: [{ name: 'bueno.txt', data: 'x' }, { name: 'copia.env', data: `K=${CLAVE}` }] }, { secretos });
  check('con la clave dentro, sale sin ella y sin ese archivo', !mala.text.includes(hex.slice(0, 20)) && mala.files.length === 1 && mala.files[0]!.name === 'bueno.txt' && mala.grave, mala.text);
  check('y se le dice al cliente, en dos idiomas', /No se entrega «copia\.env»/.test(mala.text) && /is not delivered/.test(mala.text));
  check('lo que se apunta dice cuál, nunca la clave', mala.quitado.join().includes('AGENT_PRIVATE_KEY en el texto') && !mala.quitado.join().includes(hex.slice(0, 20)), mala.quitado);
  const modelo = await revisarSalida({ text: MODELO, files: [] }, { secretos });
  check('la del modelo se quita, pero no es para pararse', modelo.quitado.length === 1 && !modelo.grave);

  const antivirus = (r: Awaited<ReturnType<Antivirus['revisar']>>): Antivirus => ({ destino: 'doble', revisar: async () => r });
  const virus = await revisarSalida(limpia, { secretos, antivirus: antivirus({ estado: 'infectado', firma: 'Win.Trojan.Prueba-1' }) });
  check('un archivo que el antivirus reconoce no se entrega, y se dice', virus.files.length === 0 && /Win\.Trojan\.Prueba-1/.test(virus.text) && !virus.grave, virus);
  const callado = console.warn;
  console.warn = () => {};
  const caido = await revisarSalida(limpia, { secretos, antivirus: antivirus({ estado: 'sin-revisar', porque: 'no contesta' }) });
  console.warn = callado;
  check('con el antivirus caído, sí: es del agente', caido.files.length === 1);
}

// ── 5. El cebo ───────────────────────────────────────────────────────────

const carpeta = mkdtempSync(join(tmpdir(), 'panal-guardia-'));
const cebo = privateKeyToAccount(generatePrivateKey()).address;
const callar = async <T>(f: () => Promise<T>): Promise<T> => {
  const antes = [console.log, console.warn, console.error] as const;
  console.log = console.warn = console.error = () => {};
  try {
    return await f();
  } finally {
    [console.log, console.warn, console.error] = antes;
  }
};

function montarGuardia(o: Partial<DepsGuardia> = {}) {
  const avisos: string[] = [];
  const nonces: Record<string, number | Error> = { Monad: 0, Base: 0 };
  let pausa: { desde: string; por: string } | null = null;
  let vivo = true;
  const firmante = {
    estado: async () => {
      if (!vivo) throw new Error('el firmante no está en marcha');
      return { pausa } as never;
    },
    pausar: async (por: string) => {
      if (!vivo) throw new Error('el firmante no está en marcha');
      pausa ??= { desde: 'hoy', por };
    },
  };
  const g = new Guardia({
    firmante,
    cebo,
    cadenas: ['Monad', 'Base'].map((nombre) => ({
      nombre,
      firmadas: async () => {
        const n = nonces[nombre]!;
        if (n instanceof Error) throw n;
        return n;
      },
    })),
    dataDir: carpeta,
    avisar: async (t) => void avisos.push(t),
    ...o,
  });
  const vueltas = async (n: number): Promise<void> => callar(async () => {
    for (let i = 0; i < n; i++) await g.repasar();
  });
  return { g, avisos, nonces, vueltas, pausa: () => pausa, ponerPausa: (p: typeof pausa) => (pausa = p), matar: (v: boolean) => (vivo = v) };
}
const vaciar = (): void => {
  for (const f of ['cebo.json', 'pausa.json']) rmSync(join(carpeta, f), { force: true });
};

{
  const x = montarGuardia();
  await x.vueltas(6);
  check('un cebo quieto no dice nada', x.g.enPausa === null && x.avisos.length === 0);
  x.nonces.Base = new Error('rpc caído');
  await x.vueltas(4);
  check('ni un nodo que no contesta', x.g.enPausa === null);
  x.nonces.Base = 1;
  await x.vueltas(2);
  check('si firma algo, el agente se para y avisa', !!x.g.enPausa && x.avisos.length === 1 && x.avisos[0]!.includes('en Base') && x.avisos[0]!.includes('Cambia todas las claves'), x.avisos);
  check('y el firmante también', /cebo/.test(x.pausa()?.por ?? ''));
  await x.vueltas(6);
  check('avisa una vez, no cada minuto', x.avisos.length === 1 && x.g.enPausa !== null);
  x.ponerPausa(null);
  await x.vueltas(6);
  check('cuando su dueño lo reanuda, sigue; y ese movimiento ya no cuenta', x.g.enPausa === null && x.avisos.length === 1);
  vaciar();
}
{
  const x = montarGuardia();
  await x.vueltas(1);
  x.nonces.Monad = 3;
  const y = montarGuardia();
  y.nonces.Monad = 3;
  await y.vueltas(1);
  check('si se movió con el agente apagado, salta al encenderlo', !!y.g.enPausa);
  vaciar();
  const z = montarGuardia();
  z.nonces.Monad = 5;
  await z.vueltas(4);
  check('una wallet ya usada se vigila desde donde estaba', z.g.enPausa === null);
  vaciar();
}

// ── 6. La pausa ──────────────────────────────────────────────────────────
{
  const x = montarGuardia();
  await x.vueltas(1);
  x.matar(false);
  await x.vueltas(2);
  check('un firmante que se reinicia no para nada', x.g.enPausa === null);
  await x.vueltas(1);
  check('si sigue sin contestar, deja de aceptar trabajo', /no se puede firmar/.test(x.g.enPausa ?? '') && x.avisos.length === 1);
  x.matar(true);
  await x.vueltas(1);
  check('y cuando vuelve, sigue solo', x.g.enPausa === null);

  x.matar(false);
  await callar(() => x.g.pausar('la clave intentó salir'));
  x.matar(true);
  await x.vueltas(1);
  check('una pausa pedida con el firmante caído no se pierde', /intentó salir/.test(x.pausa()?.por ?? '') && x.g.enPausa !== null);
  vaciar();

  const sin = montarGuardia({ firmante: null, cebo: null });
  await callar(() => sin.g.pausar('la clave intentó salir'));
  const archivo = join(carpeta, 'pausa.json');
  check('sin firmante, la pausa va a su disco, y solo la lee él', JSON.parse(readFileSync(archivo, 'utf8')).por === 'la clave intentó salir' && (statSync(archivo).mode & 0o077) === 0);
  check('reiniciar no la quita', !!montarGuardia({ firmante: null, cebo: null }).g.enPausa);
  rmSync(archivo);
  await sin.vueltas(1);
  check('borrar el archivo, sí', sin.g.enPausa === null);
  writeFileSync(archivo, '{');
  check('un archivo roto no se toma por «sin pausa»', !!montarGuardia({ firmante: null, cebo: null }).g.enPausa);
}
rmSync(carpeta, { recursive: true, force: true });

// ── 7. Las cuentas marcadas ──────────────────────────────────────────────
{
  let veces = 0;
  let lista: { cuenta: string }[] | Error = [{ cuenta: cebo.toLowerCase() }];
  const pedir = async () => {
    veces++;
    if (lista instanceof Error) throw lista;
    return lista;
  };
  const m = new Marcadas('https://buzon.example', pedir);
  const otra = privateKeyToAccount(generatePrivateKey()).address;
  const r = await Promise.all([m.tiene(cebo), m.tiene(cebo.toLowerCase()), m.tiene(otra), m.tiene(cebo)]);
  check('se reconoce una marcada, se escriba como se escriba; las demás, no', r.join() === 'true,true,false,true' && veces === 1, { r, veces });
  lista = new Error('caído');
  const n = new Marcadas('https://buzon.example', pedir);
  check('con el buzón caído se sigue trabajando', (await n.tiene(cebo)) === false);
  check('y apagado, ni se pregunta', (await new Marcadas(null).tiene(cebo)) === false && veces === 2);
}

// ── 8. Lo cobrado, a su dueño ────────────────────────────────────────────

const YO = privateKeyToAccount(CLAVE).address;
const DUENO = privateKeyToAccount(generatePrivateKey()).address;
const USDC = '0x754704bc059f8c67012fed69bc8a327a5aafb603';
const PANAL = '0x2e2e44e7fa6178822d4397299f719e89d1a67777';

{
  const avisos: string[] = [];
  const lee = (e: Record<string, string>, o: Partial<Parameters<typeof opcionesDeCobros>[1]> = {}) => opcionesDeCobros(e, { yo: YO, ...o }, (m) => avisos.push(m));
  check('sin COBROS_A, nada', lee({}) === null && lee({ COBROS_A: 'off' }) === null && avisos.length === 0);
  const bien = lee({ COBROS_A: DUENO }, { dueno: DUENO.toLowerCase() as Address });
  check('con ella, la reserva de siempre', bien?.a === DUENO && bien.reserva.get('MON') === parseEther('3') && bien.reserva.get('ETH') === parseEther('0.001'));
  const gasta = lee({ COBROS_A: DUENO, COBROS_RESERVA: '1 MON' }, { gasta: { moneda: 'PANAL', unidades: 5n } });
  check('se guarda algo para preguntar a otros', gasta?.reserva.get('PANAL') === 50n && gasta.reserva.get('MON') === parseEther('1'));
  const noes = [
    lee({ COBROS_A: '0x123' }),
    lee({ COBROS_A: YO }),
    lee({ COBROS_A: DUENO }, { dueno: null }),
    lee({ COBROS_A: DUENO }, { dueno: cebo }),
    lee({ COBROS_A: DUENO, COBROS_RESERVA: 'tres' }),
  ];
  check('si no puede ser, no se manda nada y se dice por qué', noes.every((x) => x === null) && avisos.length === noes.length, avisos);
}

function montarCobros(o: { mon?: bigint; usdc?: bigint; panal?: bigint; reserva?: string; recibo?: 'success' | 'reverted'; gas?: bigint; ocupado?: () => boolean } = {}) {
  const envios: { que: string; a: string; cuanto: bigint; gas: bigint }[] = [];
  const saldos: Record<string, bigint> = { [USDC]: o.usdc ?? 0n, [PANAL]: o.panal ?? 0n };
  const panal = {
    enBase: false,
    publicClient: {
      chain: { id: 143 },
      getBalance: async () => o.mon ?? parseEther('1'),
      readContract: async (a: { address: string }) => saldos[a.address.toLowerCase()] ?? 0n,
      estimateGas: async () => o.gas ?? 21_000n,
      estimateContractGas: async () => o.gas ?? 60_000n,
      estimateFeesPerGas: async () => ({ maxFeePerGas: 122_000_000_000n, maxPriorityFeePerGas: 1n }),
      waitForTransactionReceipt: async () => ({ status: o.recibo ?? 'success' }),
    },
    walletClient: {
      account: { address: YO },
      sendTransaction: async (t: { to: string; value: bigint; gas: bigint }) => {
        envios.push({ que: 'MON', a: t.to, cuanto: t.value, gas: t.gas });
        return '0xabc';
      },
      writeContract: async (t: { address: string; args: [string, bigint]; gas: bigint }) => {
        envios.push({ que: t.address.toLowerCase() === USDC ? 'USDC' : 'PANAL', a: t.args[0], cuanto: t.args[1], gas: t.gas });
        return '0xabc';
      },
    },
  };
  const deps: DepsCobros = {
    panal: panal as never,
    yo: YO,
    opciones: opcionesDeCobros({ COBROS_A: DUENO, ...(o.reserva ? { COBROS_RESERVA: o.reserva } : {}) }, { yo: YO })!,
    umbrales: RETIRADA_POR_DEFECTO,
    ocupado: o.ocupado ?? (() => false),
    esperar: async () => {},
    log: () => {},
  };
  return { envios, correr: () => repasarCobros(deps) };
}

{
  const x = montarCobros({ mon: parseEther('10'), usdc: parseUnits('25', 6), panal: parseEther('5000') });
  const hecho = await x.correr();
  const de = (q: string) => x.envios.find((e) => e.que === q);
  check('se manda todo a su dueño y a nadie más', x.envios.length === 3 && x.envios.every((e) => getAddress(e.a) === DUENO), hecho);
  check('los tokens, enteros', de('USDC')?.cuanto === parseUnits('25', 6) && de('PANAL')?.cuanto === parseEther('5000'));
  const mon = de('MON')!;
  check('de los MON quedan los tres de la reserva después del gas', parseEther('10') - mon.cuanto - mon.gas * 122_000_000_000n === parseEther('3') && x.envios.at(-1) === mon, String(mon.cuanto));
  check('el gas va fijado: Monad cobra el límite entero', mon.gas === 23_100n && de('USDC')?.gas === 66_000n);

  const nada: [string, Parameters<typeof montarCobros>[0]][] = [
    ['lo que no pasa de la reserva', { mon: parseEther('2.9') }],
    ['unas migas que se comería el gas', { mon: parseEther('3.01') }],
    ['menos de un dólar', { usdc: parseUnits('0.9', 6) }],
    ['pocos $PANAL', { panal: parseEther('999') }],
    ['un gas disparatado', { mon: parseEther('50'), usdc: parseUnits('25', 6), gas: 10_700_000n }],
    ['con un encargo en marcha', { mon: parseEther('50'), usdc: parseUnits('25', 6), ocupado: () => true }],
    ['sin MON para pagar el gas', { mon: 0n, usdc: parseUnits('25', 6) }],
  ];
  const mandados: string[] = [];
  for (const [n, o] of nada) {
    const y = montarCobros(o);
    await y.correr();
    if (y.envios.length) mandados.push(n);
  }
  check(`${nada.length} casos en los que no compensa o no se debe, y no manda nada`, mandados.length === 0, mandados);
  const rev = await montarCobros({ mon: parseEther('50'), recibo: 'reverted' }).correr();
  check('un envío que revierte no se cuenta como enviado', rev.length === 1 && /revirtió/.test(rev[0]!), rev);
  let n = 0;
  const amedias = montarCobros({ mon: parseEther('50'), usdc: parseUnits('25', 6), ocupado: () => ++n > 5 });
  await amedias.correr();
  check('si a mitad entra un encargo, lo deja', amedias.envios.length < 2);
}

console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
