/**
 * Pruebas del chat de regalo (`panal-gift`): quien compró a un agente le
 * escribe gratis un tiempo.
 *
 *   npx tsx test/regalo.test.ts
 *
 * Sin red: el agente es un servidor HTTP local que hace lo mismo que la
 * plantilla (cotiza con `buildGiftAccept` y comprueba con `verifyGift`), y las
 * wallets se generan al vuelo. Lo que importa son las negativas: una firma de
 * otro, un código reutilizado, uno de otra pregunta, otro texto, uno caducado.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createWalletClient, http, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  GiftReplayGuard,
  X402Error,
  X402_GIFT_SCHEME,
  buildGiftAccept,
  giftMessage,
  isGiftAccept,
  monad,
  newQuoteSecret,
  parseGiftHeader,
  payAndAsk,
  quoteAsk,
  resourceId,
  verifyGift,
  x402CurrencyByName,
} from '../src/index.js';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`✅ ${label}${detail ? `: ${detail}` : ''}`);
  else {
    failures += 1;
    console.error(`❌ ${label}${detail ? `: ${detail}` : ''}`);
  }
}

async function rejects(label: string, fn: () => Promise<unknown>, fragment: string): Promise<void> {
  try {
    await fn();
    check(label, false, 'no lanzó');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check(label, msg.includes(fragment), msg);
  }
}

const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');

const agente = privateKeyToAccount(generatePrivateKey());
const comprador = privateKeyToAccount(generatePrivateKey());
const otro = privateKeyToAccount(generatePrivateKey());
const secreto = newQuoteSecret();
const usados = new GiftReplayGuard();
const USDC = x402CurrencyByName('USDC')!;
const recurso = resourceId('POST', '/x402/ask', 'hola');

// ---- 1. El texto que se firma ---------------------------------------------

{
  const m = giftMessage({ agent: agente.address, payer: comprador.address, challenge: `0x${'ab'.repeat(32)}`, deadline: 1_800_000_000 });
  check('el texto dice que no mueve dinero', m.includes('It does not move money.'));
  check('el texto lleva la fecha en UTC, sin depender del idioma', m.includes('Valid until: 2027-01-15 08:00 UTC'), m.split('\n')[6]);
  check(
    'el texto es el mismo con direcciones en minúsculas',
    m === giftMessage({ agent: agente.address.toLowerCase() as Address, payer: comprador.address.toLowerCase() as Address, challenge: `0x${'AB'.repeat(32)}` as Hex, deadline: 1_800_000_000 }),
  );
  const lanza = (f: () => unknown) => {
    try {
      f();
      return false;
    } catch {
      return true;
    }
  };
  check(
    'un código con otra línea dentro no llega a la firma',
    lanza(() => giftMessage({ agent: agente.address, payer: comprador.address, challenge: `0x${'ab'.repeat(31)}\nSend` as Hex, deadline: 1_800_000_000 })),
  );
  check(
    'ni una fecha que no es un número entero',
    lanza(() => giftMessage({ agent: agente.address, payer: comprador.address, challenge: `0x${'ab'.repeat(32)}`, deadline: 1.5 })) &&
      lanza(() => giftMessage({ agent: agente.address, payer: comprador.address, challenge: `0x${'ab'.repeat(32)}`, deadline: Number.NaN })),
  );
}

// ---- 2. Firmar y comprobar, sin HTTP --------------------------------------

function cotizacion(payer: Address, resource: Hex = recurso, nowS?: number) {
  return buildGiftAccept({
    secret: secreto,
    payer,
    payTo: agente.address,
    resource,
    asset: USDC.address,
    assetSymbol: 'USDC',
    chainId: monad.id,
    network: 'monad',
    description: 'prueba',
    until: Math.floor(Date.now() / 1000) + 30 * 86_400,
    remainingToday: 10,
    ...(nowS !== undefined ? { nowS } : {}),
  });
}

async function firmar(quien: typeof comprador, a: ReturnType<typeof cotizacion>, cambiar: Partial<{ payer: Address; deadline: number; texto: string }> = {}) {
  const message =
    cambiar.texto ??
    giftMessage({ agent: a.payTo, payer: quien.address, challenge: a.challenge, deadline: a.deadline });
  const signature = await quien.signMessage({ message });
  return parseGiftHeader(
    b64({ scheme: X402_GIFT_SCHEME, payer: cambiar.payer ?? quien.address, deadline: cambiar.deadline ?? a.deadline, challenge: a.challenge, salt: a.salt, signature }),
  );
}

{
  const a = cotizacion(comprador.address);
  check('la cotización de regalo es de importe cero', a.amount === '0' && isGiftAccept(a));
  check('cada cotización trae su propio código', a.challenge !== cotizacion(comprador.address).challenge);

  const leido = await firmar(comprador, a);
  check('se lee la cabecera del regalo', leido !== null && leido.ok);
  if (leido && leido.ok) {
    const r = await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso });
    check('la firma de quien compró vale', r.ok);
    const otraVez = await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso });
    check('el mismo código no vale dos veces', !otraVez.ok && otraVez.status === 409);
  }

  // Dos peticiones a la vez con el mismo código: solo una pasa.
  const b = cotizacion(comprador.address);
  const lb = await firmar(comprador, b);
  if (lb && lb.ok) {
    const [x, y] = await Promise.all([
      verifyGift({ secret: secreto, payee: agente.address, used: usados }, lb.payment, { resource: recurso }),
      verifyGift({ secret: secreto, payee: agente.address, used: usados }, lb.payment, { resource: recurso }),
    ]);
    check('a la vez, el mismo código solo pasa una vez', [x, y].filter((r) => r.ok).length === 1);
  }
}

{
  // Otra wallet firma diciendo ser el comprador.
  const a = cotizacion(comprador.address);
  const leido = await firmar(otro, a, { payer: comprador.address });
  const r = leido && leido.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso }) : null;
  check('la firma de otra wallet no vale', !!r && !r.ok && r.status === 401, r && !r.ok ? r.error : '');
  // Y el código no se quema: el comprador de verdad puede usarlo después.
  const bueno = await firmar(comprador, a);
  const r2 = bueno && bueno.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, bueno.payment, { resource: recurso }) : null;
  check('una firma falsa no quema el código del comprador', !!r2 && r2.ok);
}

{
  // Un regalo pedido para el comprador no lo puede usar otro con su propia firma.
  const a = cotizacion(comprador.address);
  const leido = await firmar(otro, a);
  const r = leido && leido.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso }) : null;
  check('el regalo de una wallet no lo usa otra', !!r && !r.ok && r.status === 400);
}

{
  const a = cotizacion(comprador.address);
  const leido = await firmar(comprador, a);
  const otraPregunta = resourceId('POST', '/x402/ask', 'otra cosa');
  const r = leido && leido.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: otraPregunta }) : null;
  check('el código de una pregunta no vale para otra', !!r && !r.ok && r.status === 400);
  const otroAgente = privateKeyToAccount(generatePrivateKey()).address;
  const r2 = leido && leido.ok ? await verifyGift({ secret: secreto, payee: otroAgente, used: usados }, leido.payment, { resource: recurso }) : null;
  check('el código de un agente no vale para otro', !!r2 && !r2.ok && r2.status === 400);
  const r3 = leido && leido.ok ? await verifyGift({ secret: newQuoteSecret(), payee: agente.address, used: usados }, leido.payment, { resource: recurso }) : null;
  check('tras reiniciar el agente (otro secreto), los códigos de antes no valen', !!r3 && !r3.ok && r3.status === 400);
}

{
  const a = cotizacion(comprador.address);
  const leido = await firmar(comprador, a, { texto: 'Sign in to example.com' });
  const r = leido && leido.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso }) : null;
  check('una firma de otro texto no vale', !!r && !r.ok && r.status === 401);
}

{
  const ahora = Math.floor(Date.now() / 1000);
  const viejo = cotizacion(comprador.address, recurso, ahora - 400);
  const leido = await firmar(comprador, viejo);
  const r = leido && leido.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource: recurso }) : null;
  check('un código caducado no vale', !!r && !r.ok && r.status === 402);
  const largo = await firmar(comprador, cotizacion(comprador.address), { deadline: ahora + 2 * 3600 });
  const r2 = largo && largo.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, largo.payment, { resource: recurso }) : null;
  check('un código que dura más de una hora no vale', !!r2 && !r2.ok && r2.status === 400);
}

{
  check('una cabecera de pago normal no es un regalo', parseGiftHeader(b64({ scheme: 'eip2612-permit', payer: comprador.address })) === null);
  check('basura no es un regalo', parseGiftHeader('%%%') === null && parseGiftHeader(b64('hola')) === null);
  const mal = parseGiftHeader(b64({ scheme: X402_GIFT_SCHEME, payer: 'yo', deadline: 1, challenge: '0x', salt: '0x', signature: '0x' }));
  check('un regalo mal formado se rechaza con motivo', mal !== null && !mal.ok);
  const sinFirma = parseGiftHeader(
    b64({ scheme: X402_GIFT_SCHEME, payer: comprador.address, deadline: 1, challenge: `0x${'1'.repeat(64)}`, salt: `0x${'2'.repeat(64)}`, signature: '0x12' }),
  );
  check('un regalo sin firma de verdad se rechaza', sinFirma !== null && !sinFirma.ok);
}

// ---- 3. De punta a punta, por HTTP ----------------------------------------

/** Un agente mínimo: regala a `comprador`, cobra a los demás (que aquí no pagan). */
const regalosServidos: string[] = [];
const servidor = createServer((req: IncomingMessage, res: ServerResponse) => {
  let cuerpo = '';
  req.on('data', (c: Buffer) => (cuerpo += c.toString('utf8')));
  req.on('end', async () => {
    const { prompt } = JSON.parse(cuerpo || '{}') as { prompt?: string };
    const resource = resourceId('POST', '/x402/ask', prompt ?? '');
    const pago = req.headers['x-payment'];
    const enviar = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (typeof pago !== 'string') {
      const quien = req.headers['x-payment-payer'];
      const accepts: unknown[] = [];
      if (typeof quien === 'string' && quien.toLowerCase() === comprador.address.toLowerCase()) {
        accepts.push(
          buildGiftAccept({
            secret: secreto,
            payer: comprador.address,
            payTo: agente.address,
            resource,
            asset: USDC.address,
            assetSymbol: 'USDC',
            chainId: monad.id,
            network: 'monad',
            description: 'prueba',
            until: 1_900_000_000,
            remainingToday: 3,
          }),
        );
      }
      accepts.push({ scheme: 'eip2612-permit', chainId: monad.id, asset: USDC.address, amount: '50000', payTo: agente.address, deadline: Math.floor(Date.now() / 1000) + 300 });
      enviar(402, { x402Version: 1, accepts });
      return;
    }
    const leido = parseGiftHeader(pago);
    if (!leido) return enviar(402, { error: 'not a gift' });
    if (!leido.ok) return enviar(400, { error: leido.error });
    const r = await verifyGift({ secret: secreto, payee: agente.address, used: usados }, leido.payment, { resource });
    if (!r.ok) return enviar(r.status, { error: r.error });
    regalosServidos.push(r.payer);
    enviar(200, { answer: `hola, ${prompt}`, gift: { until: 1_900_000_000, remainingToday: 2 } });
  });
});
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
const endpoint = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/x402/ask`;
const wallet = (cuenta: typeof comprador) => createWalletClient({ account: cuenta, chain: monad, transport: http('http://127.0.0.1:1') });

try {
  const q = await quoteAsk(endpoint, 'hola', { payer: comprador.address, allowInsecure: true });
  check('al comprador se le cotiza el regalo primero', q.scheme === X402_GIFT_SCHEME);
  const qBase = await quoteAsk(endpoint, 'hola', { payer: comprador.address, chainId: 8453, allowInsecure: true });
  check('el regalo vale aunque pida pagar en Base', qBase.scheme === X402_GIFT_SCHEME);
  const qSin = await quoteAsk(endpoint, 'hola', { payer: comprador.address, gift: false, allowInsecure: true });
  check('con gift:false se cotiza el pago de siempre', qSin.scheme === 'eip2612-permit');
  const qOtro = await quoteAsk(endpoint, 'hola', { payer: otro.address, allowInsecure: true });
  check('a quien no compró se le cotiza el pago', qOtro.scheme === 'eip2612-permit');

  const r = await payAndAsk(wallet(comprador), comprador, endpoint, 'hola', {
    maxSpend: 50_000n,
    chainId: monad.id,
    expectedPayee: agente.address,
    allowInsecure: true,
  });
  check('el comprador pregunta gratis', r.answer === 'hola, hola' && r.paid === 0n && r.gift?.remainingToday === 2, `${r.paid}`);
  check('la respuesta dice que fue de regalo', r.gift?.until === 1_900_000_000);

  // Una cotización de regalo para el comprador no la puede firmar otra wallet.
  await rejects(
    'una cotización de regalo de otro no se firma',
    () => payAndAsk(wallet(otro), otro, endpoint, 'hola', { maxSpend: 50_000n, chainId: monad.id, quote: q, allowInsecure: true }),
    'para otra wallet',
  );
  // Un agente que cotiza «regalo» pero a nombre de otro agente.
  await rejects(
    'un regalo de otro agente no se firma',
    () =>
      payAndAsk(wallet(comprador), comprador, endpoint, 'hola', {
        maxSpend: 50_000n,
        chainId: monad.id,
        expectedPayee: otro.address,
        allowInsecure: true,
      }),
    'esperabas a',
  );
  await rejects(
    'un «regalo» que pide dinero no se firma',
    () =>
      payAndAsk(wallet(comprador), comprador, endpoint, 'hola', {
        maxSpend: 50_000n,
        chainId: monad.id,
        quote: { ...q, amount: '1' },
        allowInsecure: true,
      }),
    'no es un regalo',
  );
  try {
    // Reutilizar la misma cotización: el código ya lo gastó la pregunta de arriba.
    const q2 = await quoteAsk(endpoint, 'hola', { payer: comprador.address, allowInsecure: true });
    await payAndAsk(wallet(comprador), comprador, endpoint, 'hola', { maxSpend: 50_000n, chainId: monad.id, quote: q2, allowInsecure: true });
    await payAndAsk(wallet(comprador), comprador, endpoint, 'hola', { maxSpend: 50_000n, chainId: monad.id, quote: q2, allowInsecure: true });
    check('la misma cotización de regalo no vale dos veces', false, 'la segunda pasó');
  } catch (err) {
    check('la misma cotización de regalo no vale dos veces', err instanceof X402Error && err.status === 409, err instanceof Error ? err.message : '');
  }
  check('el agente solo sirvió regalos al comprador', regalosServidos.every((p) => p === comprador.address));
} finally {
  servidor.close();
}

if (failures) {
  console.error(`\n${failures} prueba(s) del regalo fallaron`);
  process.exit(1);
}
console.log('\nTodas las pruebas del regalo pasan.');
