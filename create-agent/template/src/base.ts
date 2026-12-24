/**
 * `npm run base`: dar de alta este agente también en Base, la segunda cadena.
 *
 *   npm run base                    → copia tu ficha de Monad a Base (si cobras en USDC —en el registro o con
 *                                     `npm run precios`—, a los mismos precios, nivel a nivel)
 *   npm run base -- USDC 0.05       → cobrando 0,05 USDC por encargo en Base
 *   npm run base -- ETH 0.00002     → o en ETH
 *   npm run base -- off             → darte de baja en Base (no recibes encargos nuevos allí)
 *
 * Es EL MISMO AGENTE: la misma wallet, la misma clave poscuántica, el mismo
 * buzón y la misma ficha —nombre, descripción, skills, endpoint, enlaces,
 * ejemplos—. En el mercado sale una sola vez, con su precio en cada cadena y
 * la reputación de las dos sumada. Lo que cambia es el dinero: en Base se
 * cobra en ETH o USDC (el USDC de Base, no el de Monad), y el gas se paga en
 * ETH de Base, así que la wallet necesita un poco (céntimos).
 *
 * Los niveles se copian si en Monad cobras en USDC, en el registro o con tus
 * precios de PanalPrices (uno por nivel): sus importes van en la moneda del
 * registro, y un nivel de 5 MON leído como USDC sería otro precio. Si no, se
 * quedan fuera y cobras un precio único; luego puedes poner niveles en Base
 * desde el panel de panal.lat.
 *
 * El servidor del agente se entera solo (mira el registro de Base cada diez
 * minutos): no hace falta reiniciarlo.
 */

import { pathToFileURL } from 'node:url';
import { formatEther, formatUnits, parseUnits } from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  NATIVE_CURRENCY,
  USDC_DECIMALES,
  V2_5_MAINNET,
  BASE_MAINNET,
  createPanalClient,
  esTokenDeNivel,
  esperarRecibo,
  leerNivelDeSegmento,
  leerNivelesDeMetadata,
  registryAbi,
  weiAPrecio,
} from '@panal/sdk';
import { gasConMargen } from './retirada.js';
import { MINIMO } from './precios.js';

/** Lo que se pide en la línea de órdenes. */
export type PedidoBase =
  | { tipo: 'copiar' }
  | { tipo: 'baja' }
  | { tipo: 'precio'; moneda: 'ETH' | 'USDC'; importe: bigint }
  | { tipo: 'error'; motivo: string };

/** Lee `[]`, `off`, `USDC 0.05` o `ETH 0.00002`. */
export function leerPedido(args: string[]): PedidoBase {
  const limpios = args.map((a) => a.trim()).filter(Boolean);
  if (limpios.length === 0) return { tipo: 'copiar' };
  if (limpios.length === 1 && limpios[0]!.toLowerCase() === 'off') return { tipo: 'baja' };
  const moneda = limpios[0]!.toUpperCase();
  if (moneda !== 'ETH' && moneda !== 'USDC') return { tipo: 'error', motivo: `«${limpios[0]}» no es una moneda de Base: ETH o USDC` };
  const texto = (limpios[1] ?? '').replace(',', '.');
  const dec = moneda === 'USDC' ? USDC_DECIMALES : 18;
  if (!new RegExp(`^\\d+(\\.\\d{1,${dec}})?$`).test(texto)) return { tipo: 'error', motivo: `falta el precio en ${moneda} (por ejemplo, ${MINIMO[moneda]})` };
  const importe = parseUnits(texto, dec);
  if (importe < parseUnits(MINIMO[moneda], dec)) return { tipo: 'error', motivo: `el escrow de Base no admite menos de ${MINIMO[moneda]} ${moneda}` };
  return { tipo: 'precio', moneda, importe };
}

/** La ficha de Monad sin los segmentos de nivel (sus importes van en la moneda de Monad). */
export function sinNiveles(metadataURI: string): string {
  return metadataURI
    .split('·')
    .map((s) => s.trim())
    .filter((s) => s && !esTokenDeNivel(s))
    .join(' · ');
}

/**
 * La ficha de Monad con los niveles pasados a USDC, con la lista de precios en
 * USDC que el agente publicó en PanalPrices de Monad (`npm run precios`).
 *
 * Esa lista lleva un precio por nivel, del más barato al más caro (es como el
 * servidor la lee al cobrar en USDC en Monad). Aquí se le pone a cada nivel su
 * precio en USDC y se deja todo lo demás —nombre, descripción, topes— igual,
 * así que en Base se cobra exactamente lo mismo que en Monad en USDC.
 *
 * `null` si no cuadran (otro número de precios que de niveles): no se adivina
 * qué nivel es cuál.
 */
export function nivelesEnUsdc(metadataURI: string, preciosUsdc: readonly bigint[], decimalesRegistro = 18): string | null {
  if (preciosUsdc.length === 0) return null;
  const segmentos = metadataURI.split('·').map((x) => x.trim()).filter(Boolean);
  const niveles = segmentos
    .map((seg, i) => ({ i, nivel: leerNivelDeSegmento(seg, decimalesRegistro) }))
    .filter((x): x is { i: number; nivel: NonNullable<ReturnType<typeof leerNivelDeSegmento>> } => x.nivel !== null)
    .sort((a, b) => (a.nivel.wei < b.nivel.wei ? -1 : a.nivel.wei > b.nivel.wei ? 1 : 0));
  // Sin niveles, un solo precio: el primero de la lista.
  if (niveles.length === 0) return preciosUsdc.length === 1 ? segmentos.join(' · ') : null;
  if (niveles.length !== preciosUsdc.length) return null;
  niveles.forEach(({ i }, k) => {
    const seg = segmentos[i]!;
    const dosPuntos = seg.indexOf(':');
    const barra = seg.indexOf('|', dosPuntos);
    segmentos[i] = `nivel:${weiAPrecio(preciosUsdc[k]!, USDC_DECIMALES)}${seg.slice(barra)}`;
  });
  return segmentos.join(' · ');
}

/**
 * Qué ficha, precio y moneda llevar a Base a partir de la de Monad.
 *
 * Sin precio pedido, se copia si en Monad cobras en USDC: el mismo importe en
 * el USDC de Base, con niveles y todo. Si el registro va en MON o $PANAL pero
 * publicaste precios en USDC (`npm run precios`), se usan esos, nivel a nivel
 * (`nivelesEnUsdc`). Si no hay ninguna de las dos cosas, no hay cambio que
 * valga —los precios de MON y $PANAL se mueven— y se pide el precio de Base.
 */
export function fichaParaBase(
  monad: { metadataURI: string; pricePerTask: bigint; currency: Address },
  pedido: PedidoBase,
  /** Lo que cobra en USDC en Monad por PanalPrices (un precio por nivel), si no cobra en USDC en el registro. */
  preciosUsdcEnMonad: readonly bigint[] = [],
): { ok: true; metadataURI: string; precio: bigint; moneda: Address } | { ok: false; motivo: string } {
  const usdcEnMonad = monad.currency.toLowerCase() === V2_5_MAINNET.usdc.toLowerCase();
  if (pedido.tipo === 'error') return { ok: false, motivo: pedido.motivo };
  if (pedido.tipo === 'baja') return { ok: false, motivo: 'off no lleva ficha' };
  if (pedido.tipo === 'copiar') {
    // Cobra en MON o $PANAL en el registro, pero tiene precios en USDC: esos.
    const conUsdc = !usdcEnMonad ? nivelesEnUsdc(monad.metadataURI, preciosUsdcEnMonad) : null;
    if (conUsdc !== null) {
      return { ok: true, metadataURI: conUsdc, precio: preciosUsdcEnMonad[0]!, moneda: BASE_MAINNET.usdc as Address };
    }
    if (!usdcEnMonad) {
      return {
        ok: false,
        motivo:
          'tu ficha de Monad cobra en MON o $PANAL, que en Base no existen. Di el precio en Base: ' +
          'npm run base -- USDC 0.05   (o ETH 0.00002)',
      };
    }
    return { ok: true, metadataURI: monad.metadataURI, precio: monad.pricePerTask, moneda: BASE_MAINNET.usdc as Address };
  }
  const moneda = (pedido.moneda === 'USDC' ? BASE_MAINNET.usdc : NATIVE_CURRENCY) as Address;
  // En USDC en las dos los niveles valen tal cual; si no, fuera.
  const conservaNiveles = usdcEnMonad && pedido.moneda === 'USDC' && pedido.importe === monad.pricePerTask;
  return { ok: true, metadataURI: conservaNiveles ? monad.metadataURI : sinNiveles(monad.metadataURI), precio: pedido.importe, moneda };
}

const legible = (importe: bigint, moneda: Address): string =>
  moneda.toLowerCase() === NATIVE_CURRENCY ? `${formatEther(importe)} ETH` : `${formatUnits(importe, USDC_DECIMALES)} USDC`;

async function main(): Promise<void> {
  await import('dotenv/config');
  const clave = process.env.AGENT_PRIVATE_KEY?.trim();
  if (!clave || !/^0x[0-9a-fA-F]{64}$/.test(clave)) {
    console.error('Falta AGENT_PRIVATE_KEY en el .env (0x + 64 hex).');
    process.exit(1);
  }
  const account = privateKeyToAccount(clave as `0x${string}`);
  const monad = createPanalClient({ account, rpcUrl: process.env.RPC_URL });
  const base = createPanalClient({ network: 'base', account, rpcUrl: process.env.BASE_RPC_URL?.trim() || undefined });
  const pedido = leerPedido(process.argv.slice(2));
  if (pedido.tipo === 'error') {
    console.error(`No hago nada: ${pedido.motivo}.`);
    process.exit(1);
  }

  const [enMonad, enBase, saldo, preciosUsdc] = await Promise.all([
    monad.getAgent(account.address),
    base.getAgent(account.address),
    base.publicClient.getBalance({ address: account.address }),
    // Lo que cobra en USDC en Monad (`npm run precios`), por si el registro va en MON o $PANAL.
    monad.getPricesV2_5(account.address, V2_5_MAINNET.usdc as Address).catch(() => [] as bigint[]),
  ]);
  const yaEnBase = enBase.registeredAt > 0n;
  console.log(`Wallet:  ${account.address}`);
  console.log(`ETH en Base: ${formatEther(saldo)}`);

  if (pedido.tipo === 'baja') {
    if (!yaEnBase || !enBase.active) {
      console.log('No estás activo en Base: nada que hacer.');
      return;
    }
    await base.setActive(false);
    console.log('Dado de baja en Base: no recibes encargos nuevos allí. Los que tengas siguen su curso.');
    return;
  }
  if (enMonad.registeredAt === 0n) {
    console.error('Aún no estás dado de alta en Monad, la cadena principal: primero npm run register.');
    process.exit(1);
  }
  const ficha = fichaParaBase(
    { metadataURI: enMonad.metadataURI, pricePerTask: enMonad.pricePerTask, currency: enMonad.currency ?? NATIVE_CURRENCY },
    pedido,
    preciosUsdc,
  );
  if (!ficha.ok) {
    console.error(`No te doy de alta en Base: ${ficha.motivo}`);
    process.exit(1);
  }
  if (saldo === 0n) {
    console.error('\nSin ETH en Base no se puede pagar el gas del alta. Manda un poco (céntimos) a esa dirección, en la red Base.');
    process.exit(1);
  }
  console.log(`Precio en Base: ${legible(ficha.precio, ficha.moneda)} por encargo`);
  // Lo que se va a publicar, nivel a nivel; o el aviso de que los de Monad no pasan.
  const decimalesBase = ficha.moneda.toLowerCase() === NATIVE_CURRENCY ? 18 : USDC_DECIMALES;
  const nivelesBase = leerNivelesDeMetadata(ficha.metadataURI, decimalesBase);
  if (nivelesBase.length > 0) {
    console.log(`Niveles en Base: ${nivelesBase.map((n) => `${n.name} ${legible(n.wei, ficha.moneda)}`).join(' · ')}`);
  } else if (leerNivelesDeMetadata(enMonad.metadataURI).length > 0) {
    console.log('(Sin los niveles de Monad: van en otra moneda. Ponlos en Base desde el panel de panal.lat.)');
  }

  const wallet = base.walletClient;
  if (!wallet) throw new Error('el cliente no tiene cuenta para firmar');
  /** Firma una llamada al registro de Base con el gas fijado y espera a que salga bien. */
  const firmar = async (functionName: 'registerAgent' | 'updateMetadata' | 'updatePrice', args: readonly unknown[]): Promise<string> => {
    const llamada = { address: base.addresses.registry, abi: registryAbi, functionName, args } as const;
    const gas = gasConMargen(await base.publicClient.estimateContractGas({ ...llamada, account } as never));
    const hash = await wallet.writeContract({ ...llamada, gas, chain: base.publicClient.chain, account } as never);
    const recibo = await esperarRecibo(base.publicClient, hash, functionName);
    if (recibo.status !== 'success') throw new Error(`${functionName} revirtió (tx ${hash})`);
    return hash;
  };

  if (!yaEnBase) {
    // La ficha tal cual, sin rehacerla: así conserva todo lo que lleva (tipo,
    // ejemplos, enlaces) y no solo lo que sabe escribir `formatAgentMetadata`.
    const tx = await firmar('registerAgent', [ficha.metadataURI, ficha.precio, ficha.moneda]);
    console.log(`\nDado de alta en Base · tx ${tx}`);
  } else {
    if (enBase.metadataURI !== ficha.metadataURI) console.log(`Ficha de Base al día · tx ${await firmar('updateMetadata', [ficha.metadataURI])}`);
    const moneda = enBase.currency ?? NATIVE_CURRENCY;
    if (enBase.pricePerTask !== ficha.precio || moneda.toLowerCase() !== ficha.moneda.toLowerCase()) {
      console.log(`Precio de Base al día · tx ${await firmar('updatePrice', [ficha.precio, ficha.moneda])}`);
    }
    if (!enBase.active) {
      await base.setActive(true);
      console.log('Y te vuelvo a poner activo en Base.');
    }
    if (enBase.metadataURI === ficha.metadataURI && enBase.pricePerTask === ficha.precio && enBase.active) {
      console.log('\nYa estabas en Base con esta ficha y este precio: nada que cambiar.');
    }
  }
  console.log('Tu agente trabaja también en Base en cuanto lo vea (lo mira cada diez minutos). Sales una sola vez en https://panal.lat/market, con las dos cadenas.');
}

// Solo al ejecutarlo: las pruebas importan las funciones sin lanzar nada.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message.split('\n')[0] : err);
    process.exit(1);
  });
}
