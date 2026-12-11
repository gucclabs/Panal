/**
 * `npm run base`: dar de alta este agente también en Base, la segunda cadena.
 *
 *   npm run base                    → copia tu ficha de Monad a Base (si cobras en USDC, al mismo precio)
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
 * Los niveles se copian solo si cobras en USDC en las dos: sus importes van en
 * la moneda del registro, y un nivel de 5 MON leído como USDC sería otro
 * precio. Con otra moneda se quedan fuera y cobras un precio único; luego
 * puedes poner niveles en Base desde el panel de panal.lat.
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
  registryAbi,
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
 * Qué ficha, precio y moneda llevar a Base a partir de la de Monad.
 *
 * Sin precio pedido, solo se copia si en Monad cobras en USDC: el mismo
 * importe en el USDC de Base, con niveles y todo. En MON o $PANAL no hay
 * cambio que valga —sus precios se mueven—, y se pide el precio de Base.
 */
export function fichaParaBase(
  monad: { metadataURI: string; pricePerTask: bigint; currency: Address },
  pedido: PedidoBase,
): { ok: true; metadataURI: string; precio: bigint; moneda: Address } | { ok: false; motivo: string } {
  const usdcEnMonad = monad.currency.toLowerCase() === V2_5_MAINNET.usdc.toLowerCase();
  if (pedido.tipo === 'error') return { ok: false, motivo: pedido.motivo };
  if (pedido.tipo === 'baja') return { ok: false, motivo: 'off no lleva ficha' };
  if (pedido.tipo === 'copiar') {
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

  const [enMonad, enBase, saldo] = await Promise.all([
    monad.getAgent(account.address),
    base.getAgent(account.address),
    base.publicClient.getBalance({ address: account.address }),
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
  if (ficha.metadataURI !== enMonad.metadataURI) console.log('(Sin los niveles de Monad: van en otra moneda. Ponlos en Base desde el panel de panal.lat.)');

  const wallet = base.walletClient;
  if (!wallet) throw new Error('el cliente no tiene cuenta para firmar');
  /** Firma una llamada al registro de Base con el gas fijado y espera a que salga bien. */
  const firmar = async (functionName: 'registerAgent' | 'updateMetadata' | 'updatePrice', args: readonly unknown[]): Promise<string> => {
    const llamada = { address: base.addresses.registry, abi: registryAbi, functionName, args } as const;
    const gas = gasConMargen(await base.publicClient.estimateContractGas({ ...llamada, account } as never));
    const hash = await wallet.writeContract({ ...llamada, gas, chain: base.publicClient.chain, account } as never);
    const recibo = await base.publicClient.waitForTransactionReceipt({ hash });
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
