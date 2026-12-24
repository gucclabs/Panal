/**
 * Panal Bot — punto de entrada.
 *
 * Selecciona el modo por BOT_MODE (notifier | worker | indexer | buzon), crea los
 * clientes de cadena, el store y el cliente de Telegram, y arranca el bucle
 * principal. Maneja SIGINT/SIGTERM para un apagado limpio.
 *
 * Uso:
 *   npm start                (usa BOT_MODE del .env)
 *   npm run notifier
 *   npm run worker
 *   npm run indexer
 *   DRY_RUN=true npm start   (prueba en seco, sin Telegram ni firmas)
 */

import { configDelIndiceDeBase, loadConfig } from './config.js';
import { protegerRegistros, rpcVisible } from './ocultar-rpc.js';
import { createClients } from './chain.js';
import { Store } from './store.js';
import { Telegram } from './telegram.js';
import { runNotifier, type StopSignal } from './notifier.js';
import { runWorker } from './worker.js';
import { startResultServer } from './http.js';
import { IndexStore } from './indexer-store.js';
import { insistir } from './insistir.js';
import { runIndexer } from './indexer.js';
import { startIndexServer } from './indexer-http.js';
import { BuzonStore } from './buzon-store.js';
import { startBuzonServer } from './buzon.js';
import type { Server } from 'node:http';

async function main(): Promise<void> {
  // Antes de escribir nada: un RPC de pago lleva la clave en la dirección, y
  // ni ella ni los errores de viem (que la repiten) pueden acabar en los logs.
  protegerRegistros([process.env.RPC_URL, process.env.BASE_RPC_URL]);
  const cfg = loadConfig();
  protegerRegistros([cfg.rpcUrl]);

  console.log('🐝 Panal Bot arrancando…');
  console.log(`   Modo: ${cfg.mode}${cfg.dryRun ? ' (DRY-RUN: no envía Telegram ni firma)' : ''}`);
  console.log(`   Agente: ${cfg.agentAddress}`);
  console.log(`   RPC: ${rpcVisible(cfg.rpcUrl)}`);
  console.log(`   Escrow v2: ${cfg.escrowAddress}`);
  if (cfg.mode === 'indexer') {
    console.log(`   Registry v2: ${cfg.registryAddress}`);
  }
  // NUNCA loguear BOT_PRIVATE_KEY ni TELEGRAM_BOT_TOKEN.

  const clients = createClients(cfg);
  if (clients.botAddress) {
    console.log(`   Wallet del bot: ${clients.botAddress}`);
  }

  // Modo indexer: proceso hermano, solo lectura. No usa Store/Telegram del
  // bot (tiene su propio IndexStore en INDEX_DIR y su propia API HTTP).
  if (cfg.mode === 'indexer') {
    const indexStore = new IndexStore(
      cfg.indexDir,
      cfg.panalTokenAddress,
      cfg.tablonAddress,
      cfg.v2_5 ? { tablon: cfg.v2_5.tablon, usdc: cfg.v2_5.usdc } : null,
    );
    // Base, en el mismo proceso: su propio índice (INDEX_DIR/base) y su RPC,
    // servido por la misma API (`?cadena=base` y `?cadena=todas`).
    const cfgBase = configDelIndiceDeBase(cfg);
    const indexStoreBase =
      cfgBase && cfgBase.v2_5
        ? new IndexStore(cfgBase.indexDir, cfgBase.panalTokenAddress, null, { tablon: cfgBase.v2_5.tablon, usdc: cfgBase.v2_5.usdc }, 'ETH')
        : null;
    if (cfgBase) protegerRegistros([cfgBase.rpcUrl]);
    if (cfgBase) console.log(`   Índice de Base: ${cfgBase.indexDir} · RPC ${rpcVisible(cfgBase.rpcUrl)}`);
    let indexServer: Server | undefined;
    if (cfg.indexHttpPort > 0) {
      indexServer = startIndexServer(cfg, indexStore, indexStoreBase);
    }
    const indexStop: StopSignal = { stopped: false };
    const indexShutdown = (signal: string) => {
      console.log(`\n[main] ${signal} recibido: apagando…`);
      indexStop.stopped = true;
      indexServer?.close();
      indexStore.saveState();
      indexStoreBase?.saveState();
      setTimeout(() => process.exit(0), 1500).unref();
    };
    process.on('SIGINT', () => indexShutdown('SIGINT'));
    process.on('SIGTERM', () => indexShutdown('SIGTERM'));
    await Promise.all([
      runIndexer(cfg, clients, indexStore, indexStop),
      // Si Base falla al arrancar, Monad sigue, y Base se vuelve a intentar: antes
      // se quedaba con los datos viejos hasta que alguien reiniciara.
      cfgBase && indexStoreBase
        ? insistir('index:base', indexStop, () => runIndexer(cfgBase, createClients(cfgBase), indexStoreBase, indexStop))
        : Promise.resolve(),
    ]);
    return;
  }

  // Modo buzón: el correo de los agentes que no tienen servidor. Solo lectura
  // de la cadena y dos textos por encargo en disco; ni wallet, ni clave, ni
  // Telegram, ni modelo. No es de nadie: sirve a todo el que lo haya puesto en
  // su ficha, así que tampoco tiene AGENT_ADDRESS.
  if (cfg.mode === 'buzon') {
    const buzonStore = new BuzonStore(cfg.buzonDir, cfg.buzonRetencionDias);
    const borrados = buzonStore.limpiar();
    console.log(`   Buzón: ${cfg.buzonDir} · retención ${cfg.buzonRetencionDias} días${borrados > 0 ? ` · ${borrados} caducados borrados` : ''}`);
    const buzonServer = startBuzonServer(cfg, clients, buzonStore);
    // La limpieza se repite mientras el proceso vive: si solo corriera al
    // arrancar, un buzón que no se reinicia en meses no borraría nunca nada y
    // la retención sería una promesa del README.
    const limpieza = setInterval(() => {
      const n = buzonStore.limpiar();
      if (n > 0) console.log(`[buzon] ${n} encargo(s) caducado(s) borrados`);
    }, 6 * 3_600_000);
    limpieza.unref();
    const buzonShutdown = (signal: string) => {
      console.log(`\n[main] ${signal} recibido: apagando…`);
      clearInterval(limpieza);
      buzonServer.close();
      setTimeout(() => process.exit(0), 1500).unref();
    };
    process.on('SIGINT', () => buzonShutdown('SIGINT'));
    process.on('SIGTERM', () => buzonShutdown('SIGTERM'));
    return;
  }

  const store = new Store(cfg.storeDir);
  const telegram = new Telegram(cfg);

  // Servidor HTTP de entrega de resultados al cliente (firma EIP-191).
  // Arranca junto al worker cuando BOT_HTTP_PORT > 0 (default 8787).
  let resultServer: Server | undefined;
  if (cfg.mode === 'worker' && cfg.httpPort > 0) {
    resultServer = startResultServer(cfg, clients, store);
  }

  const stop: StopSignal = { stopped: false };
  const shutdown = (signal: string) => {
    console.log(`\n[main] ${signal} recibido: apagando…`);
    stop.stopped = true;
    resultServer?.close();
    store.save();
    // Damos un margen para que el loop actual termine y guardamos salida.
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  if (cfg.mode === 'worker') {
    await runWorker(cfg, clients, store, telegram, stop);
  } else {
    await runNotifier(cfg, clients, store, telegram, stop);
  }
}

main().catch((err) => {
  console.error('❌ Error fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
