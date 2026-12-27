/**
 * Panal — denunciar a la otra parte de un encargo, desde la web y la app.
 *
 * Qué se manda y qué pasa después está en `sdk/src/denuncias.ts`. Aquí: de dónde
 * salió cada archivo, la ventana que lo pide (`DialogoDenuncia`, `HojaDenuncia`) y
 * las cuentas que ya mandaron malware confirmado.
 */
import { ErrorDeDenuncia, cuentasMarcadas, denunciarEnBuzon, type CuentaMarcada, type MotivoDeDenuncia, type RespuestaDeDenuncia } from '@panal/sdk';
import { useQuery } from '@tanstack/react-query';
import type { Address, Hex } from 'viem';
import { BUZON_BASE } from '@/lib/botEndpoint';
import type { Origen } from '@/lib/origen';
import { ventana } from '@/lib/ventana';

/** Lo que se está denunciando: un archivo o, sin `nombre`, a la otra parte. */
export type LoDenunciado = Origen & { nombre?: string };
export const denuncia = ventana<LoDenunciado>();

export const denunciar = (o: {
  que: Origen;
  yo: Address;
  firmar: (mensaje: string) => Promise<string>;
  motivo: MotivoDeDenuncia;
  nota?: string;
}): Promise<RespuestaDeDenuncia> =>
  denunciarEnBuzon({
    buzonUrl: o.que.base,
    taskId: o.que.tarea,
    job: o.que.job,
    de: o.yo,
    sign: (mensaje) => o.firmar(mensaje) as Promise<Hex>,
    denuncia: { motivo: o.motivo, nota: o.nota, archivo: o.que.hash },
    clave: o.que.clave,
  });

/** El texto de un fallo (`denuncia.<clave>`), o null si solo dijo que no a la firma. */
export function claveDeFallo(err: unknown): 'tope' | 'luego' | 'fallo' | null {
  if (err instanceof ErrorDeDenuncia) return err.causa === 'no' ? 'fallo' : err.causa;
  return /reject|denied|rechaz|cancel/i.test(err instanceof Error ? err.message : '') ? null : 'fallo';
}

let pedidas: { lista: Promise<CuentaMarcada[]>; ts: number } | null = null;

/** Las cuentas marcadas, pedidas como mucho cada cinco minutos. Vacía si no contesta: es un aviso. */
export function traerMarcadas(): Promise<CuentaMarcada[]> {
  if (!pedidas || Date.now() - pedidas.ts > 5 * 60_000) {
    pedidas = { lista: cuentasMarcadas(BUZON_BASE, { timeoutMs: 3_000 }).catch(() => []), ts: Date.now() };
  }
  return pedidas.lista;
}

/** Por qué está marcada una cuenta, o null si no lo está (o no se sabe todavía). */
export function useMarca(cuenta: string | null | undefined): string | null {
  const { data } = useQuery({ queryKey: ['cuentas-marcadas'], queryFn: traerMarcadas, staleTime: 5 * 60_000, enabled: !!cuenta });
  return data?.find((m) => m.cuenta === cuenta?.toLowerCase())?.firma ?? null;
}
