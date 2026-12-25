/**
 * La campana, con sus datos: lo que ha pasado, los anuncios y las recompensas.
 *
 * Sin wallet solo pide los anuncios, que son un archivo. Con ella, una petición
 * al indexador por minuto (los encargos, de las dos cadenas) y lo que haga falta
 * alrededor: los tratos guardados, los mensajes de las conversaciones que ya se
 * abrieron y las fichas de los agentes que han cobrado algo tuyo, que son
 * quienes dicen si regalan chat. Nada de esto se le cuenta a nadie: lo pregunta
 * este dispositivo y aquí se queda.
 *
 * La usan la web y la app. Las palabras las pone cada una.
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import { shortAddress, useWallet } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import { leerTareaV3 } from '@/hooks/useMyTasks';
import { finDeRevision } from '@/lib/escrow';
import { fetchCatalogo, fetchEncargosDe } from '@/lib/indexer';
import { leerCobroPorLlamada } from '@/lib/chat';
import { leerBandeja, leerTrato, tratosGuardados, type TratoLeido } from '@/lib/tratos';
import { anunciosALaVista, type Anuncio } from '@/lib/anuncios';
import { traerAnuncios } from '@/lib/anunciosRemotos';
import { mensajesSinVer } from '@/lib/vigia';
import { LEIDOS, PREFERENCIAS, guardar, leer, ponerPreferenciaDeAviso, suscribir } from '@/lib/campanaGuardada';
import {
  avisosDeAnuncios,
  avisosDeEncargos,
  avisosDeRecompensas,
  avisosDeTratos,
  interpretarLeidos,
  interpretarPreferencias,
  leerEncargosDelIndice,
  marcarLeidos,
  nombreParaAviso,
  ordenar,
  sinLeer,
  type AvisoDeCampana,
  type ClaseDeAviso,
  type EncargoDelIndice,
  type Preferencias,
} from '@/lib/campana';
import { calcularLogros, regalosVivos, type Logro, type RegaloDeChat, type RegalosDeUnAgente } from '@/lib/recompensas';

export function usePreferenciasDeAvisos(): [Preferencias, (clase: ClaseDeAviso, encendida: boolean) => void] {
  const crudo = useSyncExternalStore(suscribir, () => leer(PREFERENCIAS));
  const p = useMemo(() => interpretarPreferencias(crudo), [crudo]);
  return [p, ponerPreferenciaDeAviso];
}

/* ── la campana ─────────────────────────────────────────────────────────── */

export interface Campana {
  /** Hay una wallet conectada: sin ella solo hay anuncios. */
  conectada: boolean;
  cargando: boolean;
  avisos: AvisoDeCampana[];
  /** Los que están sin leer, por su id. */
  nuevos: ReadonlySet<string>;
  marcar: (ids: readonly string[]) => void;
  anuncios: Anuncio[];
  regalos: RegaloDeChat[];
  logros: Logro[];
  /** El nombre de un agente por su wallet, si está en el mercado y vale para un aviso. */
  nombreDe: (wallet: string | null) => string | null;
  /** La ficha del agente para su logo. */
  fichaDe: (wallet: string) => { nombre: string; metadataURI: string | null } | null;
  /** Los encargos de esta wallet, o `null` mientras no se hayan podido leer. */
  encargos: readonly EncargoDelIndice[] | null;
  /** El chat que regala un agente, si su ficha lo anuncia y le has encargado algo. */
  regaloDe: (wallet: string) => RegalosDeUnAgente | null;
  /** Hasta cuándo se puede revisar un encargo entregado (epoch, ms). */
  revisarHasta: (encargo: string) => number | null;
  ahora: number;
}

const MIN = 60_000;
const SIN_NADA: never[] = [];

/** Las de esta wallet guardadas en el dispositivo, y las de su bandeja si ya está abierta. */
async function misTratos(yo: Address): Promise<TratoLeido[]> {
  const guardados = tratosGuardados()
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 8);
  const [sueltos, bandeja] = await Promise.all([
    Promise.all(guardados.map((g) => leerTrato(g.id).catch(() => null))),
    leerBandeja(yo).catch(() => null),
  ]);
  const porId = new Map<string, TratoLeido>();
  for (const t of [...sueltos, ...(bandeja?.tratos ?? [])]) if (t) porId.set(t.id, t);
  return [...porId.values()];
}

/** Las fichas de los agentes a los que esta wallet ha pagado algo en los últimos meses. */
async function fichasDeRegalo(agentes: { wallet: string; botUrl: string; nombre: string }[]): Promise<Map<string, RegalosDeUnAgente & { nombre: string }>> {
  const leidas = await Promise.all(
    agentes.map(async (a) => {
      const c = await leerCobroPorLlamada(a.botUrl, a.wallet as Address);
      return c && (c.regalo || c.regaloSiempre)
        ? ([a.wallet, { nombre: a.nombre, ...(c.regalo ? { regalo: c.regalo } : {}), ...(c.regaloSiempre ? { regaloSiempre: c.regaloSiempre } : {}) }] as const)
        : null;
    }),
  );
  return new Map(leidas.filter((x) => x !== null));
}

export function useCampana(): Campana {
  const { address, connected } = useWallet();
  const yo = connected && address ? (address.toLowerCase() as Address) : null;
  const ahora = useAhora(MIN) * 1000;

  const qAnuncios = useQuery({ queryKey: ['campana', 'anuncios'], queryFn: traerAnuncios, staleTime: 10 * MIN, refetchInterval: 30 * MIN, retry: 1 });

  const qEncargos = useQuery({
    queryKey: ['campana', 'encargos', yo],
    enabled: !!yo,
    queryFn: async () => {
      const crudo = await fetchEncargosDe(yo as string);
      if (crudo === null) throw new Error('el indexador no responde');
      return leerEncargosDelIndice(crudo);
    },
    staleTime: 30_000,
    refetchInterval: MIN,
    retry: 1,
  });
  const encargos = qEncargos.data ?? SIN_NADA;

  const qTratos = useQuery({
    queryKey: ['campana', 'tratos', yo],
    enabled: !!yo,
    queryFn: () => misTratos(yo as Address),
    staleTime: MIN,
    refetchInterval: 2 * MIN,
    retry: 1,
  });
  const tratos = qTratos.data ?? SIN_NADA;

  const qMensajes = useQuery({
    queryKey: ['campana', 'mensajes', yo],
    enabled: !!yo,
    queryFn: () => mensajesSinVer(yo as string),
    staleTime: 30_000,
    refetchInterval: MIN,
    retry: 1,
  });

  // El mercado, para llamar a cada agente por su nombre y saber dónde está su ficha.
  const agentesDeAnuncios = (qAnuncios.data ?? []).some((a) => a.agentes.length > 0);
  const { data: catalogo } = useQuery({
    queryKey: ['campana', 'catalogo'],
    enabled: encargos.length > 0 || agentesDeAnuncios,
    queryFn: async () => (await fetchCatalogo()) ?? [],
    staleTime: 10 * MIN,
    retry: 1,
  });
  const porWallet = useMemo(() => {
    const m = new Map<string, { nombre: string; botUrl: string | null; metadataURI: string | null }>();
    for (const a of catalogo ?? []) {
      const k = a.address.toLowerCase();
      if (!m.has(k)) m.set(k, { nombre: a.name, botUrl: a.botUrl, metadataURI: a.metadataURI ?? null });
    }
    return m;
  }, [catalogo]);

  // Un regalo dura como mucho un mes largo desde que se cerró el encargo. Y los
  // que están en marcha, para saber qué darán cuando se paguen.
  const conRegaloPosible = useMemo(() => {
    const wallets = new Set<string>();
    for (const e of encargos) {
      if (!yo || e.cliente !== yo || !e.trabajador) continue;
      const enMarcha = e.estado === 'open' || e.estado === 'delivered';
      if (enMarcha || (e.estado === 'completed' && ahora - e.cambio * 1000 < 62 * 86_400_000)) wallets.add(e.trabajador);
    }
    return [...wallets]
      .map((w) => ({ wallet: w, botUrl: porWallet.get(w)?.botUrl ?? null, nombre: nombreParaAviso(porWallet.get(w)?.nombre) ?? shortAddress(w) }))
      .filter((a): a is { wallet: string; botUrl: string; nombre: string } => !!a.botUrl)
      .sort((a, b) => (a.wallet < b.wallet ? -1 : 1))
      .slice(0, 12);
  }, [encargos, yo, porWallet, ahora]);
  const { data: fichas } = useQuery({
    queryKey: ['campana', 'regalos', conRegaloPosible.map((a) => a.wallet).join()],
    enabled: conRegaloPosible.length > 0,
    queryFn: () => fichasDeRegalo(conRegaloPosible),
    staleTime: 30 * MIN,
    retry: 1,
  });

  // Hasta cuándo se revisa lo entregado: solo lo dice la cadena.
  const porRevisar = useMemo(
    () => encargos.filter((e) => yo && e.cliente === yo && e.estado === 'delivered' && BigInt(e.id) >= 1_000_000_000n).slice(0, 6).map((e) => e.id),
    [encargos, yo],
  );
  const { data: plazos } = useQuery({
    queryKey: ['campana', 'plazos', yo, porRevisar.join()],
    enabled: porRevisar.length > 0,
    queryFn: async () => {
      const m = new Map<string, number>();
      for (const id of porRevisar) {
        const t = await leerTareaV3(BigInt(id), yo as Address).catch(() => null);
        const fin = t ? finDeRevision(t) : null;
        if (fin !== null) m.set(id, Number(fin) * 1000);
      }
      return m;
    },
    staleTime: 10 * MIN,
    retry: 1,
  });

  const logros = useMemo(() => {
    const pagados = new Set(tratos.flatMap((t) => (t.tarea ? [t.tarea.taskId] : [])));
    return calcularLogros(encargos, yo ?? '', pagados);
  }, [encargos, tratos, yo]);
  const regalos = useMemo(() => (yo && fichas ? regalosVivos(encargos, yo, fichas, ahora) : SIN_NADA), [encargos, yo, fichas, ahora]);
  const anuncios = useMemo(() => anunciosALaVista(qAnuncios.data ?? [], ahora), [qAnuncios.data, ahora]);

  // El buzón solo dice de qué encargo es el mensaje; con quién, los encargos.
  const mensajes = useMemo(() => {
    const otraDe = new Map(encargos.map((e) => [e.id, e.cliente === yo ? e.trabajador : e.cliente]));
    return (qMensajes.data ?? []).map((m) => (m.tipo === 'mensaje' ? { ...m, otra: otraDe.get(m.encargo) ?? null } : m));
  }, [qMensajes.data, encargos, yo]);

  const avisos = useMemo(
    () =>
      ordenar(
        [
          ...avisosDeAnuncios(anuncios, ahora),
          ...(yo
            ? [...avisosDeEncargos(encargos, yo), ...avisosDeTratos(tratos, yo), ...mensajes, ...avisosDeRecompensas(regalos, logros, ahora)]
            : []),
        ],
        ahora,
      ),
    [anuncios, ahora, yo, encargos, tratos, mensajes, regalos, logros],
  );

  // Lo leído, por wallet: lo que ya vio una no es lo que ya vio otra.
  const claveLeidos = `${LEIDOS}:${yo ?? 'sin-wallet'}`;
  const crudoLeidos = useSyncExternalStore(suscribir, () => leer(claveLeidos));
  const leidos = useMemo(() => interpretarLeidos(crudoLeidos, ahora), [crudoLeidos, ahora]);
  const [preferencias] = usePreferenciasDeAvisos();
  const nuevos = useMemo(() => new Set(sinLeer(avisos, leidos, preferencias).map((a) => a.id)), [avisos, leidos, preferencias]);
  const marcar = useCallback(
    (ids: readonly string[]) => {
      const antes = interpretarLeidos(leer(claveLeidos), Date.now());
      const despues = marcarLeidos(antes, ids);
      if (despues !== antes) guardar(claveLeidos, JSON.stringify(despues));
    },
    [claveLeidos],
  );

  const nombreDe = useCallback((w: string | null) => (w ? nombreParaAviso(porWallet.get(w.toLowerCase())?.nombre) : null), [porWallet]);
  const fichaDe = useCallback((w: string) => porWallet.get(w.toLowerCase()) ?? null, [porWallet]);
  const regaloDe = useCallback((w: string) => fichas?.get(w.toLowerCase()) ?? null, [fichas]);
  const revisarHasta = useCallback((id: string) => plazos?.get(id) ?? null, [plazos]);

  return {
    conectada: !!yo,
    cargando: qAnuncios.isLoading || (!!yo && qEncargos.isLoading),
    avisos,
    nuevos,
    marcar,
    anuncios,
    regalos,
    logros,
    nombreDe,
    fichaDe,
    encargos: yo ? (qEncargos.data ?? null) : null,
    regaloDe,
    revisarHasta,
    ahora,
  };
}
