/**
 * Lo que el buzón y el bot leen de la cadena por encargo de cualquiera, con tope
 * (ver lecturas.ts). Lo que cada uno lee para su propio trabajo no pasa por aquí.
 */

import { parseAbi, type Address } from 'viem';
import { enBase, getRegistryAgent, getTablonJob, getTask, getTaskCount, type ChainClients, type RegistryAgent, type Task, type TrabajoTablon } from './chain.js';
import type { BotConfig } from './config.js';
import { ConTope, Cubo, Lecturas, type Familia } from './lecturas.js';
import { escrowV2_5Abi, esDeBase, esDelV2_5, PRIMER_ID_BASE, PRIMER_ID_V2_5 } from './v2_5.js';

/** Ese número no es de ninguna tarea ni de ningún encargo. No es un fallo: no hay nada que apuntar en el registro. */
export class NoExiste extends Error {
  constructor(que: string, id: bigint) {
    super(`${que} ${id} no existe`);
    this.name = 'NoExiste';
  }
}

const tablonV3Abi = parseAbi(['function jobCount() view returns (uint256)']);

export interface LecturasDeCadena {
  fetchTask: (id: bigint) => Promise<Task>;
  /** De quién es y quién la hace, sin leer nada si ya se supo. Null si no existe. */
  duenosDe: (id: bigint) => Promise<{ client: string; worker: string } | null>;
  fetchJob: (id: bigint) => Promise<TrabajoTablon>;
  fetchAgent: (cuenta: Address) => Promise<RegistryAgent>;
}

export function lecturasDeCadena(clients: ChainClients, cfg: BotConfig): LecturasDeCadena {
  const familiaDe = (id: bigint): Familia | null =>
    id < 0n ? null
    : esDeBase(id) ? (cfg.base && clients.base ? { nombre: 'base', primero: PRIMER_ID_BASE } : null)
    : esDelV2_5(id) ? (cfg.v2_5 ? { nombre: 'v3', primero: PRIMER_ID_V2_5 } : null)
    : id < PRIMER_ID_V2_5 ? { nombre: 'v2', primero: 0n }
    : null;
  /** El cliente y los contratos de una familia del V3. */
  const de = (f: Familia) => (f.nombre === 'base' ? enBase(clients, cfg) : { clients, cfg: cfg.v2_5! });

  const tareas = new Lecturas<Task>({
    familiaDe,
    cuantas: (f) => {
      if (f.nombre === 'v2') return getTaskCount(clients, cfg);
      const v = de(f);
      return v.clients.publicClient.readContract({ address: v.cfg.escrow, abi: escrowV2_5Abi, functionName: 'getTaskCount' }) as Promise<bigint>;
    },
    leer: (id) => getTask(clients, cfg, id),
  });

  const trabajos = new Lecturas<{ client: string; worker: string; job: TrabajoTablon }>({
    familiaDe,
    cuantas: (f) => {
      // El tablón antiguo no dice cuántos tiene: con el tope basta, que ya nadie publica en él.
      if (f.nombre === 'v2') return Promise.resolve(PRIMER_ID_V2_5);
      const v = de(f);
      return v.clients.publicClient.readContract({ address: v.cfg.tablon, abi: tablonV3Abi, functionName: 'jobCount' });
    },
    leer: async (id) => {
      const job = await getTablonJob(clients, cfg.tablonAddress!, id, cfg.v2_5, cfg.base && clients.base ? enBase(clients, cfg) : null);
      return { client: job.client, worker: job.agent, job };
    },
  });

  const fichas = new ConTope<RegistryAgent>(new Cubo(120, 5), Date.now, { deGolpe: 6, porSegundo: 1 });

  return {
    fetchTask: async (id) => {
      if (!(await tareas.existe(id))) throw new NoExiste('la tarea', id);
      return tareas.fresca(id);
    },
    duenosDe: (id) => tareas.duenosDe(id),
    fetchJob: async (id) => {
      if (!(await trabajos.existe(id))) throw new NoExiste('el encargo', id);
      return (await trabajos.fresca(id)).job;
    },
    fetchAgent: (cuenta) => fichas.pedir(cuenta.toLowerCase(), () => getRegistryAgent(clients, cfg, cuenta)),
  };
}
