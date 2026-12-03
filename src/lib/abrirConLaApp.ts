/**
 * La web conectada a la app de Panal le pide que abra lo poscuántico.
 *
 * Lo cifrado para una cuenta con clave poscuántica solo se abre con su semilla,
 * y la semilla está en las 12 palabras del teléfono: la web no la tiene ni la
 * tendrá. Cuando la wallet conectada por WalletConnect es la app de Panal, la
 * web le manda las partes que necesita (`panal_abrirPoscuantico`); la app las
 * enseña en su hoja, quien la usa acepta, y vuelve la clave de contenido de
 * cada sobre. Ver `movil/src/lib/puente.ts` y `abrirPartesConMiSemilla`.
 *
 * Las llaves vuelven SELLADAS para una clave X-Wing de un solo uso que la web
 * manda con cada pedido (`nuevaClaveDeUnUso`, `sellarLlaves`): el cifrado de
 * WalletConnect es X25519, y quien grabara hoy ese tráfico podría abrirlo con
 * un ordenador cuántico. Lo que vuelve tampoco se cree a ciegas: una llave que
 * no abre su sobre deja el sobre sin abrir (lo comprueba su etiqueta), y nada
 * de esto se guarda fuera de la memoria de la pestaña.
 */
import { MAX_PARTES_POSCUANTICAS, abrirLlavesSelladas, nuevaClaveDeUnUso, type PartePoscuantica } from '@panal/sdk';
import type { Address } from 'viem';
import type { AbridorPoscuantico } from '@/lib/cifrado';

/** El pedido. Mismo nombre en `movil/src/lib/puente.ts` (METODO_ABRIR_POSCUANTICO). */
export const METODO_ABRIR_POSCUANTICO = 'panal_abrirPoscuantico';

/** Lo poco que hace falta del proveedor de WalletConnect. */
export interface ProveedorQueAbre {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
  session?: { namespaces?: Record<string, { methods?: string[] } | undefined> };
}

/** ¿La wallet conectada aceptó este pedido al conectar? Solo la app de Panal lo hace. */
export function sabeAbrirPoscuantico(p: ProveedorQueAbre | null | undefined): boolean {
  return !!p?.session?.namespaces?.eip155?.methods?.includes(METODO_ABRIR_POSCUANTICO);
}

/** El abridor para `fijarAbridorPoscuantico`, hablando con la app por este proveedor. */
export function abridorDeLaApp(p: ProveedorQueAbre): AbridorPoscuantico {
  return async (cuenta: Address, partes: PartePoscuantica[]) => {
    if (partes.length === 0) return [];
    if (partes.length > MAX_PARTES_POSCUANTICAS) throw new Error('demasiadas partes de una vez');
    const deUnUso = nuevaClaveDeUnUso();
    try {
      const respuesta = await p.request({ method: METODO_ABRIR_POSCUANTICO, params: [{ cuenta, partes, para: deUnUso.publica }] });
      return abrirLlavesSelladas(respuesta, cuenta, deUnUso, partes.length);
    } finally {
      deUnUso.secreta.fill(0);
    }
  };
}
