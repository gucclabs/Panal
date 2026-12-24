/**
 * Saber que te han escrito en un encargo, sin firmar otra vez.
 *
 * Al abrir una conversación (con su firma) el buzón da un testigo, y con él
 * solo se puede preguntar a qué hora escribió la otra parte por última vez: ni
 * el texto ni cuántos son (ver bot/src/vigia.ts). Aquí se guarda el de cada
 * conversación que se ha abierto en este dispositivo, y hasta dónde se leyó.
 *
 * De una conversación que nunca se abrió aquí no se avisa, porque no hay
 * testigo: las interfaces lo dicen así.
 */

import { BUZON_BASE } from '@/lib/botEndpoint';
import type { AvisoDeCampana } from '@/lib/campana';

const CLAVE = 'panal:conversaciones-abiertas:v1';
/** Las que se guardan por wallet: lo que admite una pregunta al buzón. */
const MAX = 20;
const TESTIGO = /^0x[0-9a-f]{40}\.\d{1,20}\.([ct])\.(\d{10})\.[0-9a-f]{32}$/;

export interface Vigilada {
  encargo: string;
  testigo: string;
  /** Hora del último mensaje de la otra parte que ya se ha visto (epoch, ms). */
  visto: number;
}

function leerTodo(): Record<string, Vigilada[]> {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, Vigilada[]>;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** Las conversaciones que se vigilan de una wallet, con el testigo sin caducar. */
export function vigiladas(yo: string, ahora = Date.now()): Vigilada[] {
  const lista = leerTodo()[yo.toLowerCase()];
  if (!Array.isArray(lista)) return [];
  return lista.filter((v) => {
    const m = typeof v?.testigo === 'string' ? TESTIGO.exec(v.testigo) : null;
    return !!m && Number(m[2]) * 1000 > ahora && typeof v.encargo === 'string' && typeof v.visto === 'number';
  });
}

/** Al abrir (o refrescar) una conversación: guarda su testigo y hasta dónde se ha leído. */
export function apuntarConversacion(yo: string, encargo: bigint, testigo: unknown, mensajes: readonly { de: string; ts: number }[]): void {
  const m = typeof testigo === 'string' ? TESTIGO.exec(testigo) : null;
  if (!m) return;
  const mia = m[1] === 'c' ? 'cliente' : 'trabajador';
  let visto = 0;
  for (const x of mensajes) if (x.de !== mia && x.ts > visto) visto = x.ts;
  try {
    const todo = leerTodo();
    const k = yo.toLowerCase();
    const id = encargo.toString();
    const otras = (Array.isArray(todo[k]) ? todo[k] : []).filter((v) => v.encargo !== id);
    todo[k] = [{ encargo: id, testigo: testigo as string, visto }, ...otras].slice(0, MAX);
    localStorage.setItem(CLAVE, JSON.stringify(todo));
  } catch {
    /* sin almacenamiento: no se avisará de esta conversación */
  }
}

/** Pregunta por las conversaciones de `yo`. Vacío si no hay, o si el buzón no contesta. */
export async function mensajesSinVer(yo: string): Promise<AvisoDeCampana[]> {
  const lista = vigiladas(yo);
  if (lista.length === 0) return [];
  const res = await fetch(`${BUZON_BASE}/vigia`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ testigos: lista.map((v) => v.testigo) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return [];
  const { ultimos } = (await res.json()) as { ultimos?: unknown };
  if (!Array.isArray(ultimos)) return [];
  const out: AvisoDeCampana[] = [];
  lista.forEach((v, i) => {
    const ts: unknown = ultimos[i];
    if (typeof ts === 'number' && ts > v.visto) {
      out.push({ id: `mensaje:${v.encargo}:${ts}`, clase: 'mensajes', cuando: ts, tipo: 'mensaje', encargo: v.encargo, rol: TESTIGO.exec(v.testigo)?.[1] === 'c' ? 'cliente' : 'trabajador', otra: null });
    }
  });
  return out;
}
