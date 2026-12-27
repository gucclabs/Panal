/**
 * Lo que enseña una ventana que se monta una sola vez, en la raíz, y que puede
 * pedir cualquier sitio de la web o de la app: no pasa de componente en componente.
 * Se lee con `useSyncExternalStore(v.suscribir, v.actual, v.actual)`.
 */
export interface Ventana<T> {
  suscribir: (f: () => void) => () => void;
  actual: () => T | null;
  poner: (que: T | null) => void;
}

export function ventana<T>(): Ventana<T> {
  let puesto: T | null = null;
  const oyentes = new Set<() => void>();
  return {
    suscribir: (f) => {
      oyentes.add(f);
      return () => {
        oyentes.delete(f);
      };
    },
    actual: () => puesto,
    poner: (que) => {
      puesto = que;
      oyentes.forEach((f) => f());
    },
  };
}
