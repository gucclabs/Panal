/** Si un encargo puede ir cifrado: la decisión, y lo que se pregunta para tomarla. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { getAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { decidirCifrado, type LoQueSeSabe } from '../src/cifrado-de-encargo.js';
import { claveDesdeFirma, mensajeParaDerivarClave, mensajeParaPublicarClave, type Destinatario } from '../src/cifrado.js';
import { PanalClient } from '../src/client.js';

const clave = { cuenta: '0x0000000000000000000000000000000000000001', clave: 'x' } as Destinatario;
const caso = (o: Partial<LoQueSeSabe>) => decidirCifrado({ enBuzon: false, anuncia: true, clave, publicada: true, yaLoVi: false, ...o });

test('la decisión: lo que no se puede comprobar nunca sale como «no»', () => {
  assert.equal(caso({}), 'si');
  assert.equal(caso({ clave: null, publicada: false }), 'sinComprobar', 'dice que cifra y no aparece su clave');
  assert.equal(caso({ anuncia: false }), 'no');
  assert.equal(caso({ anuncia: false, yaLoVi: true }), 'sinComprobar', 'antes aceptaba: le han quitado el aviso');
  assert.equal(caso({ anuncia: undefined }), 'sinComprobar');
  assert.equal(caso({ anuncia: undefined, clave: null, publicada: null }), 'sinComprobar');
  assert.equal(caso({ anuncia: undefined, clave: null, publicada: false }), 'no');
  // En el buzón no hay ficha: manda la clave.
  const persona = { enBuzon: true, anuncia: undefined };
  assert.equal(caso(persona), 'si');
  assert.equal(caso({ ...persona, clave: null, publicada: false }), 'no');
  assert.equal(caso({ ...persona, clave: null, publicada: false, yaLoVi: true }), 'sinComprobar');
  assert.equal(caso({ ...persona, clave: null, publicada: null }), 'sinComprobar');
});

test('checkJobEncryption: pregunta la ficha y la clave, y distingue «no tiene» de «no contesta»', async () => {
  const agente = privateKeyToAccount(generatePrivateKey());
  const k = claveDesdeFirma(agente.address, await agente.signMessage({ message: mensajeParaDerivarClave(agente.address) }));
  const firma = await agente.signMessage({ message: mensajeParaPublicarClave(agente.address, k.publica) });
  const como: { clave: number; ficha: number; cuerpo: unknown; firma: string } = { clave: 200, ficha: 200, cuerpo: { encryptedJobs: true }, firma };
  const server = createServer((req, res) => {
    const json = (s: number, c: unknown) => {
      res.writeHead(s, { 'content-type': 'application/json' });
      res.end(JSON.stringify(c));
    };
    if (req.url?.endsWith('/clave')) return json(como.clave, como.clave === 200 ? { cuenta: agente.address, clave: k.publica, firma: como.firma } : { error: 'x' });
    if (req.url?.endsWith('/agent.json')) return json(como.ficha, como.cuerpo);
    return json(200, { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'no' } });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const p = new PanalClient({ rpcUrl: url, buzonUrl: `${url}/buzon`, indexerUrl: null });
    let botUrl: string | undefined = `${url}/agente`;
    p.getAgent = (async () => ({ metadata: { botUrl } })) as unknown as typeof p.getAgent;
    const mira = async (o: { yaLoVi?: boolean } = {}) => p.checkJobEncryption(agente.address, { allowInsecure: true, ...o });

    const bien = await mira();
    assert.equal(bien.estado, 'si');
    assert.equal(getAddress(bien.destinatario!.cuenta), agente.address);
    assert.equal(bien.destinatario!.clave, k.publica);

    como.cuerpo = {};
    assert.deepEqual(await mira(), { estado: 'no', destinatario: null });
    assert.equal((await mira({ yaLoVi: true })).estado, 'sinComprobar');
    como.cuerpo = { encryptedJobs: true };

    for (const estado of [404, 503]) {
      como.clave = estado;
      assert.equal((await mira()).estado, 'sinComprobar', `la ficha dice que sí y la clave da ${estado}`);
    }
    como.ficha = 500;
    assert.equal((await mira()).estado, 'sinComprobar', 'ni ficha ni clave');
    como.clave = 404;
    assert.equal((await mira()).estado, 'no', 'el buzón dice que no tiene clave');
    como.clave = 200;
    como.ficha = 200;

    // Una clave que no firmó él no vale, aunque el buzón la sirva.
    como.firma = await privateKeyToAccount(generatePrivateKey()).signMessage({ message: mensajeParaPublicarClave(agente.address, k.publica) });
    assert.deepEqual(await mira(), { estado: 'sinComprobar', destinatario: null });
    como.firma = firma;

    // Quien recibe en el buzón no tiene ficha que mirar.
    botUrl = `${url}/buzon/${agente.address}`;
    como.ficha = 500;
    assert.equal((await mira()).estado, 'si');
    como.clave = 404;
    assert.equal((await mira()).estado, 'no');
    // Sin dirección no hay a dónde mandarlo.
    botUrl = undefined;
    como.clave = 200;
    assert.equal((await mira()).estado, 'no');
    // Sin permiso para lo local, la dirección interna ni se pregunta.
    botUrl = `${url}/agente`;
    como.ficha = 200;
    assert.equal((await p.checkJobEncryption(agente.address)).estado, 'sinComprobar');
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
  }
});
