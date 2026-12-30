/**
 * La vista previa de un agente: lo que se pinta, cómo cambia su URL y las dos
 * rutas del indexador que la sirven (`src/vista-previa.ts`).
 *
 *   npx tsx scripts/test-vista-previa.ts
 *
 * HERMÉTICO: sin red ni cadena. Dibuja de verdad, con resvg y las tipografías
 * de `assets/fuentes/`.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IndexStore, type AgentProfile, type AgenteDelCatalogo, type IndexedEvent } from '../src/indexer-store.js';
import { createIndexServer } from '../src/indexer-http.js';
import {
  ALTO,
  ANCHO,
  cantidad,
  dibujar,
  huellaDe,
  partirEnLineas,
  piezaDe,
  piezaEnDatos,
  svgDe,
  tarjetaDe,
  type Medidor,
} from '../src/vista-previa.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const PANAL = '0x2e2e44e7fa6178822d4397299f719e89d1a67777';
const USDC = '0x754704Bc059F8C67012fEd69BC8A327a5aafb603';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const NATIVO = '0x0000000000000000000000000000000000000000';
const AGENTE = '0x8A672775121deb778E19158425B34ee4F85f8539';
const CLIENTE = '0xAAaA000000000000000000000000000000000001';

function ficha(cambios: Partial<AgentProfile> = {}): AgentProfile {
  return {
    address: AGENTE.toLowerCase(),
    owner: AGENTE.toLowerCase(),
    name: 'LexPanal',
    description: 'Resume contratos y documentos legales',
    skills: ['legal'],
    botUrl: 'https://bot.panal.lat',
    metadataURI: '',
    pricePerTask: '1000000000000000000',
    currency: NATIVO,
    coin: 'MON',
    active: true,
    registeredAt: 1_780_000_000,
    fetchedTs: 1_780_000_000,
    idiomas: { en: 'Summarizes contracts and legal documents into plain language' },
    ...cambios,
  };
}
const delCatalogo = (cambios: Partial<AgenteDelCatalogo> = {}): AgenteDelCatalogo => ({
  ...ficha(),
  stats: null,
  nombre: null,
  ...cambios,
});

console.log('\n─── lo que se pinta ───');
{
  const t = tarjetaDe(delCatalogo());
  check('la descripción en inglés si la hay', t.descripcion === 'Summarizes contracts and legal documents into plain language', t.descripcion);
  check('sin inglés, la suya', tarjetaDe(delCatalogo({ idiomas: {} })).descripcion === 'Resume contratos y documentos legales');
  check('el precio con su moneda', t.precio === '1 MON', t.precio);
  const enUsdc = tarjetaDe(delCatalogo({ pricePerTask: '5000000', currency: USDC, coin: 'USDC' }));
  check('5 USDC son 5 USDC, con sus seis decimales', enUsdc.precio === '5 USDC', enUsdc.precio);
  check('de una moneda que no se conoce no se inventa la cifra', tarjetaDe(delCatalogo({ coin: USDC_BASE })).precio.startsWith('? 0x8335'));
  const NIVELES = 'Vocly · Audio · bot:https://v.example · nivel:1|Corto|Hasta 15 minutos.|16000 · nivel:3|Largo|Hasta una hora.|16000';
  check('con varios niveles, el precio es «desde»', tarjetaDe(delCatalogo({ metadataURI: NIVELES })).desde);
  check('con uno o ninguno, no', !tarjetaDe(delCatalogo()).desde && !tarjetaDe(delCatalogo({ metadataURI: NIVELES.split(' · ').slice(0, 4).join(' · ') })).desde);
  check('sin votos no hay nota', t.nota === null && t.votos === 0);
  check('la dirección en minúsculas', t.direccion === AGENTE.toLowerCase());

  const emojis = tarjetaDe(delCatalogo({ name: 'Lex 🐝 Panal' }));
  check('los emojis se quitan del nombre', emojis.nombre === 'Lex Panal', emojis.nombre);
  const chino = tarjetaDe(delCatalogo({ name: '数据助手', description: '把杂乱的文本变成干净的 JSON', idiomas: {} }));
  check('un nombre que no se puede pintar pasa a ser la dirección', chino.nombre === '0x8a67…8539', chino.nombre);
  check('y una descripción que no se puede pintar no sale', chino.descripcion === '', chino.descripcion);
  check('una flecha se queda en raya, no desaparece', tarjetaDe(delCatalogo({ idiomas: { en: 'Resumes EN⇄ES' } })).descripcion === 'Resumes EN–ES');
  check('el griego sí se pinta', tarjetaDe(delCatalogo({ name: 'Λέξη' })).nombre === 'Λέξη');

  check('verificado solo si lo está', tarjetaDe(delCatalogo({ verificado: true })).verificado && !tarjetaDe(delCatalogo({ verificado: 'sin-dominio' })).verificado);
  const votado = tarjetaDe(
    delCatalogo({ stats: { address: AGENTE, tasks: 40, completed: 37, avgRating: 4.8333, ratingCount: 12 } as AgenteDelCatalogo['stats'] }),
  );
  check('la nota con un decimal', votado.nota === 4.8 && votado.votos === 12 && votado.completadas === 37, JSON.stringify(votado));
  const porCliente = tarjetaDe(
    delCatalogo({
      stats: { address: AGENTE, tasks: 20, completed: 20, avgRating: 5, ratingCount: 20, clients: 2, ratedClients: 2, clientRating: 4, topClientShare: 0.95 } as AgenteDelCatalogo['stats'],
    }),
  );
  check('con clientes, la nota es la de por cliente, no la media inflada', porCliente.nota === 4 && porCliente.clientes === 2, JSON.stringify(porCliente));
  check('y cambia la huella', huellaDe(porCliente) !== huellaDe(tarjetaDe(delCatalogo({ stats: { address: AGENTE, tasks: 20, completed: 20, avgRating: 5, ratingCount: 20, clients: 1, ratedClients: 1, clientRating: 4, topClientShare: 1 } as AgenteDelCatalogo['stats'] }))));
  check('el alias de PanalNames', tarjetaDe(delCatalogo({ nombre: { nombre: 'lex', desdeTs: 1, origen: 'reclamado' } })).alias === 'lex');
}

console.log('\n─── las cantidades ───');
for (const [wei, esperado] of [
  ['1000000000000000000', '1'],
  ['50000000000000000', '0.05'],
  ['1500000000000000000', '1.5'],
  ['1234567890123456789', '1.234567'],
  ['100000000000', '<0.000001'],
  ['0', '0'],
  ['no-es-un-numero', '?'],
] as const) {
  check(`${wei} → ${esperado}`, cantidad(wei) === esperado, cantidad(wei));
}
check('5 USDC, con sus 6 decimales', cantidad('5000000', 'USDC') === '5', cantidad('5000000', 'USDC'));
check('0,5 USDC', cantidad('500000', 'USDC') === '0.5', cantidad('500000', 'USDC'));

console.log('\n─── el dibujo de cada uno ───');
for (const [que, skills, metadataURI, esperada] of [
  ['notas de voz', ['transcription', 'audio', 'summary'], '', 'c_audio'],
  ['revisar código', ['code-review', 'bugs', 'audit'], '', 'c_codigo'],
  ['redes sociales', ['social media', 'instagram', 'design'], '', 'c_marketing'],
  ['traducir', ['i18n', 'translation', 'json'], '', 'mundo'],
  ['datos', ['json', 'csv', 'extraction'], '', 'c_datos'],
  ['un juego', ['browser game', 'juego'], '', 'c_creativo'],
  ['nada conocido', ['cosas'], '', 'agente'],
  ['una persona, haga lo que haga', ['code'], 'Ana · Hago cosas · tipo:persona', 'persona'],
  ['quien solo lo menciona en su texto', ['code'], 'Bot · soy de tipo:persona amable', 'c_codigo'],
] as const) {
  const pieza = piezaDe({ skills: [...skills], description: '', metadataURI });
  check(que, pieza === esperada, pieza);
}
{
  const t0 = performance.now();
  piezaDe({ skills: Array.from({ length: 5_000 }, () => 'social '.repeat(2_000)), description: 'smart-'.repeat(20_000), metadataURI: '· '.repeat(100_000) });
  const ms = performance.now() - t0;
  check('una ficha enorme no cuesta', ms < 200, `${ms.toFixed(0)} ms`);
}

console.log('\n─── la huella ───');
{
  const a = huellaDe(tarjetaDe(delCatalogo()));
  check('la misma ficha, la misma huella', a === huellaDe(tarjetaDe(delCatalogo())));
  check('doce caracteres hexadecimales', /^[0-9a-f]{12}$/.test(a), a);
  check('cambia si cambia el precio', a !== huellaDe(tarjetaDe(delCatalogo({ pricePerTask: '2000000000000000000' }))));
  check('cambia si se pausa', a !== huellaDe(tarjetaDe(delCatalogo({ active: false }))));
  check('no cambia por lo que no se pinta', a === huellaDe(tarjetaDe(delCatalogo({ skills: ['otra'], fetchedTs: 5 }))));
}

console.log('\n─── el dibujo ───');
{
  // Un medidor de mentira: 0,55 em por letra. Basta para probar el reparto.
  const falso: Medidor = (s, _f, _p, px) => s.length * px * 0.55;
  const medir = (s: string): number => falso(s, 'Inter', 400, 34);
  const largo = 'palabra '.repeat(80).trim();
  const lineas = partirEnLineas(largo, 1040, 3, medir);
  check('como mucho tres líneas', lineas.length === 3, String(lineas.length));
  check('ninguna se sale', lineas.every((l) => medir(l) <= 1040), lineas.map((l) => medir(l)).join(', '));
  check('la última acaba en «…»', lineas[2]!.endsWith('…'), lineas[2]);
  check('lo corto cabe en una', partirEnLineas('Hola mundo', 1040, 3, medir).join('|') === 'Hola mundo');
  check('sin texto, sin líneas', partirEnLineas('', 1040, 3, medir).length === 0);

  const malicioso = svgDe(tarjetaDe(delCatalogo({ name: '<script>alert("x")</script> & co', idiomas: { en: '</text><image href="https://evil"/>' } })), falso);
  check('el nombre se escapa', !malicioso.includes('<script>') && malicioso.includes('&lt;script&gt;'));
  check('la descripción también', malicioso.split('<image').length === 2 && malicioso.includes('<image href="pieza"') && malicioso.includes('&lt;/text&gt;'));

  // Una ficha enorme: miles de palabras de una letra, o una sola palabra sin fin.
  // Se cuentan las medidas y no los segundos, que dependen de la máquina.
  let medidas = 0;
  const contando: Medidor = (s, f, p, px) => {
    medidas++;
    return falso(s, f, p, px);
  };
  for (const [que, hostil] of [
    ['miles de palabras de una letra', 'a '.repeat(20_000)],
    ['una palabra enorme', 'W'.repeat(40_000)],
    ['miles de puntos al final', `hola ${'.'.repeat(40_000)}`],
  ] as const) {
    medidas = 0;
    const svg = svgDe(tarjetaDe(delCatalogo({ name: hostil, description: hostil, idiomas: {} })), contando);
    check(`${que}: pocas medidas`, medidas < 150, String(medidas));
    check(`${que}: el dibujo no crece`, svg.length < 12_000, String(svg.length));
  }

  const png = dibujar(tarjetaDe(delCatalogo({ verificado: true })));
  check('sale un PNG', png.subarray(1, 4).toString('latin1') === 'PNG');
  check(`de ${ANCHO}×${ALTO}`, png.readUInt32BE(16) === ANCHO && png.readUInt32BE(20) === ALTO, `${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`);
  check('y menos de 300 KB, que es lo que WhatsApp enseña seguro', png.length > 10_000 && png.length < 300_000, String(png.length));
  check('el dibujo está dentro', !svgDe(tarjetaDe(delCatalogo())).includes('base64') && piezaEnDatos('c_legal').startsWith('data:image/png;base64,'));
  const trampa = dibujar(tarjetaDe(delCatalogo({ name: 'href="pieza"', idiomas: { en: 'href="pieza"' } })));
  check('un nombre que imita el hueco del dibujo no lo rompe', trampa.length > 10_000 && trampa.length < 300_000, String(trampa.length));
}

console.log('\n─── las rutas del indexador ───');
const dir = mkdtempSync(join(tmpdir(), 'panal-vista-'));
try {
  const store = new IndexStore(dir, PANAL);
  let n = 0;
  const ev = (event: string, args: Record<string, string | number>): IndexedEvent => {
    n += 1;
    const h = `0x${n.toString(16).padStart(64, '0')}`;
    return { id: `${h}-0`, contract: 'escrow', event, blockNumber: n, logIndex: 0, txHash: h, ts: 1_780_000_000 + n, args };
  };
  store.append([
    ev('TaskCreated', { taskId: '1', client: CLIENTE, worker: AGENTE, amount: '1000000000000000000', currency: NATIVO }),
    ev('TaskCompleted', { taskId: '1', worker: AGENTE, workerPaid: '975000000000000000', fee: '25000000000000000', rating: 5 }),
  ]);
  store.upsertProfile(ficha());

  const server = createIndexServer({ store, allowLocalhostOrigin: true });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const dirS = server.address();
  const base = `http://127.0.0.1:${typeof dirS === 'object' && dirS ? dirS.port : 0}`;

  try {
    const r1 = await fetch(`${base}/index/agent?address=${AGENTE}`);
    const b1 = (await r1.json()) as { agent: AgenteDelCatalogo; preview: { image: string } };
    check('/index/agent responde con la ficha', r1.status === 200 && b1.agent.name === 'LexPanal', String(r1.status));
    check('con sus cifras', b1.agent.stats?.completed === 1 && b1.agent.stats?.ratingCount === 1, JSON.stringify(b1.agent.stats));
    check('abierta a cualquier origen', r1.headers.get('access-control-allow-origin') === '*');
    const imagen = b1.preview.image;
    check('y la ruta de su imagen, con huella', /^\/index\/preview\/0x8a672775121deb778e19158425b34ee4f85f8539\.png\?v=[0-9a-f]{12}$/.test(imagen), imagen);

    check('una dirección mal escrita es un 400', (await fetch(`${base}/index/agent?address=0x123`)).status === 400);
    check('un agente que no existe es un 404', (await fetch(`${base}/index/agent?address=0x${'1'.repeat(40)}`)).status === 404);

    const r2 = await fetch(`${base}${imagen}`);
    const png = Buffer.from(await r2.arrayBuffer());
    check('la imagen se sirve', r2.status === 200 && r2.headers.get('content-type') === 'image/png' && png.subarray(1, 4).toString('latin1') === 'PNG');
    check('con su huella, una semana', r2.headers.get('cache-control') === 'public, max-age=604800, immutable', r2.headers.get('cache-control') ?? '');
    // Una sola dirección por imagen: las demás dicen cuál es, sin mandarla. Si no,
    // cada `?v=` inventado sería otra descarga entera que Cloudflare no tiene.
    const ruta = `/index/preview/${AGENTE.toLowerCase()}.png`;
    const otras = [`${ruta}?v=inventada`, ruta, `${imagen}&zz=1`, `${ruta}?v=a&v=b`, imagen.replace('0x8a', '0x8A'), `${ruta}?V=${imagen.split('=')[1]}`];
    const malas: string[] = [];
    for (const o of otras) {
      const r = await fetch(`${base}${o}`, { redirect: 'manual' });
      const cuerpo = await r.arrayBuffer();
      if (r.status !== 302 || r.headers.get('location') !== imagen || cuerpo.byteLength > 0 || r.headers.get('cache-control') !== 'public, max-age=600') malas.push(`${o} → ${r.status}`);
    }
    check(`${otras.length} formas de pedirla mal: a la buena, sin mandar la imagen`, malas.length === 0, malas.join(' · '));
    const r3 = await fetch(`${base}${ruta}?v=inventada`);
    check('quien sigue la redirección la recibe', r3.status === 200 && Buffer.from(await r3.arrayBuffer()).equals(png));
    const r4 = await fetch(`${base}${imagen}`, { method: 'HEAD' });
    check('HEAD también', r4.status === 200 && r4.headers.get('content-length') === String(png.length));
    check('una imagen de nadie es un 404', (await fetch(`${base}/index/preview/0x${'2'.repeat(40)}.png`)).status === 404);
    check('otra ruta parecida, no', (await fetch(`${base}/index/preview/${AGENTE}.jpg`)).status === 404);

    // Cambia el precio: cambia la URL, y la vieja ya no se guarda una semana.
    store.upsertProfile(ficha({ pricePerTask: '2000000000000000000' }));
    const b5 = (await (await fetch(`${base}/index/agent?address=${AGENTE}`)).json()) as { preview: { image: string } };
    check('si cambia el precio, cambia la URL', b5.preview.image !== imagen);
    const r6 = await fetch(`${base}${imagen}`, { redirect: 'manual' });
    check('y la vieja lleva a la nueva', r6.status === 302 && r6.headers.get('location') === b5.preview.image);
    await r6.arrayBuffer();

    // Una ficha guardada cuando aquí no se conocía USDC: la moneda se decide al leerla.
    store.upsertProfile(ficha({ pricePerTask: '5000000', currency: USDC, coin: 'MON' }));
    const b7 = (await (await fetch(`${base}/index/agent?address=${AGENTE}`)).json()) as { agent: AgenteDelCatalogo };
    check('una ficha en USDC guardada como «MON» sale en USDC', b7.agent.coin === 'USDC' && tarjetaDe(b7.agent).precio === '5 USDC', b7.agent.coin);
    const b8 = (await (await fetch(`${base}/index/agents`)).json()) as { agents: { coin?: string }[] };
    check('y en el catálogo del índice también', store.catalogo().agents[0]?.coin === 'USDC' && Array.isArray(b8.agents));

    store.upsertProfile(ficha({ active: false }));
    check('en pausa sigue teniendo vista previa', (await fetch(`${base}/index/agent?address=${AGENTE}`)).status === 200);
  } finally {
    server.close();
  }

  // Con las dos cadenas: la imagen cuenta lo hecho en Base, y su huella casa se pida como se pida.
  const dirBase = mkdtempSync(join(tmpdir(), 'panal-vista-base-'));
  try {
    const storeBase = new IndexStore(dirBase, NATIVO, null, { tablon: NATIVO, usdc: USDC_BASE }, 'ETH');
    storeBase.append([
      ev('TaskCreated', { taskId: '2000000001', client: CLIENTE, worker: AGENTE, amount: '1000000', currency: USDC_BASE }),
      ev('TaskCompleted', { taskId: '2000000001', worker: AGENTE, workerPaid: '975000', fee: '25000', rating: 5 }),
    ]);
    storeBase.upsertProfile(ficha({ currency: USDC_BASE, coin: 'ETH', pricePerTask: '1000000' }));
    store.upsertProfile(ficha());
    const dos = createIndexServer({ store, storeBase, allowLocalhostOrigin: true });
    await new Promise<void>((r) => dos.listen(0, '127.0.0.1', r));
    const d = dos.address();
    const b = `http://127.0.0.1:${typeof d === 'object' && d ? d.port : 0}`;
    try {
      type R = { agent: AgenteDelCatalogo; preview: { image: string } };
      const deMonad = (await (await fetch(`${b}/index/agent?address=${AGENTE}`)).json()) as R;
      const deTodas = (await (await fetch(`${b}/index/agent?cadena=todas&address=${AGENTE}`)).json()) as R;
      check('con `cadena=todas` cuenta lo de las dos', deTodas.agent.stats?.completed === 2, JSON.stringify(deTodas.agent.stats));
      check('la imagen es la misma con y sin `cadena`', deMonad.preview.image === deTodas.preview.image);
      check('y es la que cuenta las dos', deTodas.preview.image.endsWith(huellaDe(tarjetaDe(deTodas.agent))), deTodas.preview.image);
      const r = await fetch(`${b}${deTodas.preview.image}`);
      check('su huella casa: se guarda una semana', r.headers.get('cache-control') === 'public, max-age=604800, immutable');
      await r.arrayBuffer();
      check('en Base, USDC es USDC', storeBase.agente(AGENTE)?.coin === 'USDC', storeBase.agente(AGENTE)?.coin);
    } finally {
      dos.close();
    }
  } finally {
    rmSync(dirBase, { recursive: true, force: true });
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(fallos === 0 ? '\n✅ La vista previa se pinta y se sirve bien\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
