/**
 * Lo que PDF.js da por hecho y a un teléfono sin actualizar le falta.
 *
 * Su versión «legacy» ya trae parte; estas son las que quedan hasta el Chrome 87,
 * que es hasta donde llega la app (`build.target`). Se importa antes que PDF.js.
 * Con un navegador al día no se cambia nada.
 */
function pon(donde: object, nombre: string, value: unknown): void {
  if (!(nombre in donde)) Object.defineProperty(donde, nombre, { value, configurable: true, writable: true });
}

function at(this: ArrayLike<unknown>, i: number): unknown {
  const n = Math.trunc(i) || 0;
  return this[n < 0 ? n + this.length : n];
}
for (const p of [Array.prototype, String.prototype, Object.getPrototypeOf(Uint8Array.prototype) as object]) pon(p, 'at', at);

pon(Array.prototype, 'findLast', function (this: unknown[], f: (x: unknown, i: number, a: unknown[]) => boolean) {
  for (let i = this.length - 1; i >= 0; i--) if (f(this[i], i, this)) return this[i];
  return undefined;
});
pon(Array.prototype, 'toSpliced', function (this: unknown[], ...a: [number, number, ...unknown[]]) {
  const copia = this.slice();
  copia.splice(...a);
  return copia;
});
pon(Object, 'hasOwn', (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k));
pon(Promise, 'withResolvers', () => {
  let resolve: unknown;
  let reject: unknown;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
});

/**
 * PDF.js se manda mensajes a sí mismo y vacía las listas nada más mandarlas: la
 * copia tiene que ser de verdad. Lo que no es dato (un mapa de bits, un lienzo) va
 * tal cual, que aquí todo vive en el mismo hilo.
 */
function copiar<T>(x: T, vistos = new Map<unknown, unknown>()): T {
  if (typeof x !== 'object' || x === null) return x;
  if (vistos.has(x)) return vistos.get(x) as T;
  const guarda = <U>(y: U): U => {
    vistos.set(x, y);
    return y;
  };
  if (x instanceof ArrayBuffer) return guarda(x.slice(0)) as T;
  if (ArrayBuffer.isView(x)) {
    const v = x as unknown as Uint8Array;
    const b = v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
    return guarda(new (v.constructor as new (b: ArrayBufferLike) => unknown)(b)) as T;
  }
  if (Array.isArray(x)) {
    const y = guarda<unknown[]>(new Array(x.length));
    for (let i = 0; i < x.length; i++) if (i in x) y[i] = copiar(x[i], vistos);
    return y as T;
  }
  if (x instanceof Map) {
    const y = guarda(new Map());
    x.forEach((v, k) => y.set(copiar(k, vistos), copiar(v, vistos)));
    return y as T;
  }
  if (x instanceof Set) {
    const y = guarda(new Set());
    x.forEach((v) => y.add(copiar(v, vistos)));
    return y as T;
  }
  const proto = Object.getPrototypeOf(x) as unknown;
  if (proto !== Object.prototype && proto !== null) return x;
  const y = guarda<Record<string, unknown>>({});
  for (const k of Object.keys(x)) y[k] = copiar((x as Record<string, unknown>)[k], vistos);
  return y as T;
}
pon(globalThis, 'structuredClone', (x: unknown) => copiar(x));
