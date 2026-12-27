/**
 * El panel de la web, abierto por un encargo concreto.
 *
 * Un aviso de «Ver la entrega» o «Leer el mensaje» dejaba en `/dashboard`, con
 * la lista entera delante y el encargo por buscar. Lo que se quiere ver va en la
 * dirección y el panel lo abre al llegar; nada de esto firma: abre lo mismo que
 * abriría su botón.
 */

const QUE_VER = ['entrega', 'conversacion', 'aceptar', 'entregar'] as const;
export type QueVer = (typeof QUE_VER)[number];

export interface EncargoPedido {
  id: bigint;
  ver: QueVer | null;
}

export const rutaDelEncargo = (id: string | bigint, ver?: QueVer): string => `/dashboard?encargo=${id}${ver ? `&ver=${ver}` : ''}`;

/** El encargo que pide la dirección, o `null` si no pide ninguno (o no es un número). */
export function encargoDelPanel(params: URLSearchParams): EncargoPedido | null {
  const id = params.get('encargo');
  if (!id || !/^\d{1,20}$/.test(id)) return null;
  return { id: BigInt(id), ver: QUE_VER.find((q) => q === params.get('ver')) ?? null };
}
