/**
 * La subida de un adjunto grande directo al servidor del agente
 * (`subirArchivoGrandeAlAgente`): que llega entero y abre con la clave del
 * agente, que sigue desde donde se cortó sin volver a mandar lo que ya llegó,
 * que se recoloca si el agente dice otra cosa, que lo que no es de la red no
 * se reintenta, y que un archivo cambiado no sale.
 *
 * Hermético: el agente es un `fetch` de mentira que hace lo mismo que el motor
 * (abre lo que llega y al final comprueba el hash).
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import {
  AbrirArchivoGrande,
  ErrorDeArchivoGrande,
  claveDesdeFirma,
  fuenteDeBytes,
  mensajeParaDerivarClave,
  prepararArchivoGrande,
  subirArchivoGrandeAlAgente,
  type ClaveDeCifrado,
  type Destinatario,
  type FuenteDeBytes,
} from '../src/index.js';

const agente = privateKeyToAccount('0x2223456789012345678901234567890123456789012345678901234567890123');
const otro = privateKeyToAccount('0x3323456789012345678901234567890123456789012345678901234567890123');
const semilla = (n: number): Uint8Array => new Uint8Array(64).fill(n);
type Cuenta = typeof agente;

async function claveDe(c: Cuenta, s: Uint8Array): Promise<ClaveDeCifrado> {
  return claveDesdeFirma(c.address, await c.signMessage({ message: mensajeParaDerivarClave(c.address) }), s);
}
const para = (c: Cuenta, k: ClaveDeCifrado): Destinatario[] => [
  { cuenta: c.address, clave: k.publica, ...(k.poscuantica ? { poscuantica: k.poscuantica.publica } : {}) },
];

/** Un archivo de `n` bytes que no se repite: si algo se descoloca, no cuadra. */
function archivo(n: number): Uint8Array {
  const b = new Uint8Array(n);
  let x = 7;
  for (let i = 0; i < n; i++) b[i] = x = (x * 1103515245 + 12345) & 0xff;
  return b;
}

const PARTE = 64 * 1024;
const BASE = 'https://agente.example';

/**
 * Un agente de mentira: abre según llega y al final comprueba el hash, como el
 * motor. `trampa` deja meter fallos antes de atender cada petición.
 */
function agenteDeMentira(o: { k: ClaveDeCifrado; hash: string; size: number; trampa?: (n: number, metodo: string, desde: number) => Response | 'cortar' | 'tragar' | null }) {
  let abrir = new AbrirArchivoGrande({ yo: agente.address, secreta: o.k, hash: o.hash, size: o.size });
  let recibidos = 0;
  let salida: Uint8Array[] = [];
  let completo = false;
  let peticiones = 0;
  let bytesPut = 0;
  const reset = () => {
    abrir = new AbrirArchivoGrande({ yo: agente.address, secreta: o.k, hash: o.hash, size: o.size });
    recibidos = 0;
    salida = [];
  };
  const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const n = ++peticiones;
    assert.equal(String(url), `${BASE}/grande/7/${o.hash.toLowerCase()}`);
    assert.equal(init?.redirect, 'error');
    const h = init?.headers as Record<string, string>;
    assert.equal(h['x-panal-signature'], '0xfirma');
    const metodo = init?.method ?? 'GET';
    const desde = Number(h['x-panal-offset'] ?? -1);
    const t = o.trampa?.(n, metodo, desde) ?? null;
    if (t === 'cortar') throw new TypeError('fetch failed');
    if (t instanceof Response) return t;
    if (metodo === 'GET') return json(200, { recibidos: completo ? o.size : recibidos, completo });
    const cuerpo = new Uint8Array(init!.body as Uint8Array);
    if (desde !== recibidos) return json(409, { error: 'a destiempo', recibidos });
    bytesPut += cuerpo.length;
    try {
      salida.push(...(await abrir.empujar(cuerpo)));
      recibidos += cuerpo.length;
      if (recibidos === o.size) {
        salida.push(...(await abrir.terminar()));
        completo = true;
      }
    } catch (err) {
      reset();
      return json(422, { error: String(err), recibidos: 0 });
    }
    // Llegó y se guardó, pero la respuesta se pierde por el camino.
    if (t === 'tragar') throw new TypeError('fetch failed');
    return json(200, { recibidos, completo });
  }) as typeof fetch;
  return {
    f,
    reiniciar: reset,
    get salida() {
      return Buffer.concat(salida);
    },
    get completo() {
      return completo;
    },
    get bytesPut() {
      return bytesPut;
    },
  };
}

const sinEsperas = () => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void) => real(fn, 0)) as typeof setTimeout;
  return () => {
    globalThis.setTimeout = real;
  };
};

test('llega entero, en partes, y el agente lo abre con su clave', async () => {
  const k = await claveDe(agente, semilla(1));
  const plano = archivo(300_000);
  const g = await prepararArchivoGrande(fuenteDeBytes(plano), para(agente, k));
  const a = agenteDeMentira({ k, hash: g.hash, size: g.size });
  const progreso: number[] = [];
  const r = await subirArchivoGrandeAlAgente({
    base: BASE + '/',
    taskId: 7n,
    preparado: g,
    cabeceras: () => ({ 'x-panal-address': '0xcliente', 'x-panal-signature': '0xfirma' }),
    alProgresar: (p) => progreso.push(p.hechos),
    fetchImpl: a.f,
    parte: PARTE,
  });
  assert.equal(r.hash, g.hash);
  assert.ok(a.completo);
  assert.deepEqual(a.salida, Buffer.from(plano));
  assert.equal(a.bytesPut, g.size, 'cada byte se mandó una vez');
  assert.ok(progreso.length >= 4 && progreso.at(-1) === g.size);
});

test('un corte de red: pregunta cuánto tiene y sigue desde ahí, sin repetir lo que llegó', async () => {
  const restaurar = sinEsperas();
  try {
    const k = await claveDe(agente, semilla(1));
    const plano = archivo(400_000);
    const g = await prepararArchivoGrande(fuenteDeBytes(plano), para(agente, k));
    // La tercera petición se corta antes de llegar; la quinta llega pero su respuesta se pierde.
    const a = agenteDeMentira({ k, hash: g.hash, size: g.size, trampa: (n) => (n === 3 ? 'cortar' : n === 5 ? 'tragar' : null) });
    await subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE });
    assert.deepEqual(a.salida, Buffer.from(plano));
    assert.equal(a.bytesPut, g.size, 'lo que ya tenía el agente no se volvió a mandar');
  } finally {
    restaurar();
  }
});

test('un reintento más tarde con lo mismo preparado sigue donde se quedó', async () => {
  const restaurar = sinEsperas();
  try {
    const k = await claveDe(agente, semilla(1));
    const plano = archivo(500_000);
    const g = await prepararArchivoGrande(fuenteDeBytes(plano), para(agente, k));
    // Se cae la red del todo a partir de la cuarta petición: la subida se rinde.
    let caida = true;
    const a = agenteDeMentira({ k, hash: g.hash, size: g.size, trampa: (n) => (caida && n >= 4 ? 'cortar' : null) });
    const subir = () => subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE });
    await assert.rejects(subir(), (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'red');
    const antes = a.bytesPut;
    assert.ok(antes > 0 && antes < g.size);
    caida = false;
    await subir();
    assert.deepEqual(a.salida, Buffer.from(plano));
    assert.equal(a.bytesPut, g.size);
    // Y otra vez, ya entero: no manda nada.
    await subir();
    assert.equal(a.bytesPut, g.size);
  } finally {
    restaurar();
  }
});

test('si el agente se reinició y lo perdió, vuelve a empezar desde cero', async () => {
  const restaurar = sinEsperas();
  try {
    const k = await claveDe(agente, semilla(1));
    const plano = archivo(300_000);
    const g = await prepararArchivoGrande(fuenteDeBytes(plano), para(agente, k));
    // Antes de la quinta petición el agente se reinicia: lo que tenía a medias se pierde.
    const a = agenteDeMentira({ k, hash: g.hash, size: g.size, trampa: (n) => (n === 5 ? (a.reiniciar(), null) : null) });
    await subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE });
    assert.deepEqual(a.salida, Buffer.from(plano));
    assert.ok(a.completo);
  } finally {
    restaurar();
  }
});

test('lo que no es de la red no se reintenta: sin permiso, para', async () => {
  const k = await claveDe(agente, semilla(1));
  const g = await prepararArchivoGrande(fuenteDeBytes(archivo(200_000)), para(agente, k));
  let puts = 0;
  const a = agenteDeMentira({
    k,
    hash: g.hash,
    size: g.size,
    trampa: (_n, metodo) => {
      if (metodo === 'PUT') {
        puts++;
        return new Response(JSON.stringify({ error: 'la firma no es del cliente de esta tarea' }), { status: 401 });
      }
      return null;
    },
  });
  await assert.rejects(
    subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE }),
    (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'permiso',
  );
  assert.equal(puts, 1);
});

test('cifrado para otro: el agente no lo abre y la subida acaba en «rechazado»', async () => {
  const k = await claveDe(agente, semilla(1));
  const ko = await claveDe(otro, semilla(2));
  const g = await prepararArchivoGrande(fuenteDeBytes(archivo(200_000)), para(otro, ko));
  const a = agenteDeMentira({ k, hash: g.hash, size: g.size });
  await assert.rejects(
    subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE }),
    (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'rechazado',
  );
  assert.equal(a.completo, false);
});

test('si el archivo cambió desde que se eligió, no sale nada distinto', async () => {
  const restaurar = sinEsperas();
  try {
    const k = await claveDe(agente, semilla(1));
    const plano = archivo(3 * 1024 * 1024);
    let cambiado = false;
    // Una fuente que devuelve otro contenido en la segunda vuelta (el archivo se editó).
    const fuente: FuenteDeBytes = {
      size: plano.length,
      leer: async (desde, hasta) => {
        const b = plano.slice(desde, hasta);
        if (cambiado && desde >= 1024 * 1024) b[0] = b[0]! ^ 1;
        return b;
      },
    };
    const g = await prepararArchivoGrande(fuente, para(agente, k));
    cambiado = true;
    const a = agenteDeMentira({ k, hash: g.hash, size: g.size });
    await assert.rejects(
      subirArchivoGrandeAlAgente({ base: BASE, taskId: 7n, preparado: g, cabeceras: () => ({ 'x-panal-signature': '0xfirma' }), fetchImpl: a.f, parte: PARTE }),
      (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'cambiado',
    );
    assert.equal(a.completo, false);
  } finally {
    restaurar();
  }
});

test('el tope al preparar: 300 MB de serie, el que diga el agente si se pasa', async () => {
  const k = await claveDe(agente, semilla(1));
  const enorme: FuenteDeBytes = { size: 301 * 1024 * 1024, leer: async () => new Uint8Array(0) };
  await assert.rejects(prepararArchivoGrande(enorme, para(agente, k)), (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'grande');
  const chico: FuenteDeBytes = { size: 2 * 1024 * 1024, leer: async () => new Uint8Array(0) };
  await assert.rejects(prepararArchivoGrande(chico, para(agente, k), undefined, 1024 * 1024), (e: unknown) => e instanceof ErrorDeArchivoGrande && e.codigo === 'grande');
});
