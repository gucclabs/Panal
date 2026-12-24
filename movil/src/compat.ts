/**
 * Lo que le falta al WebView de un móvil viejo.
 *
 * ESTE MÓDULO SE IMPORTA EL PRIMERO EN `main.tsx`, y tiene que seguir siendo el
 * primero. No vale con poner el código arriba del archivo: en un módulo ES los
 * `import` se evalúan ANTES que el cuerpo, así que un parche escrito encima de
 * los imports se ejecuta después que ellos. Un módulo aparte sí respeta el
 * orden, porque los imports corren en el orden en que están escritos.
 *
 * QUÉ HAY QUE ENTENDER DE LA COMPATIBILIDAD AQUÍ
 *
 * Hay dos suelos distintos y se arreglan en sitios distintos:
 *
 *   - La SINTAXIS (`?.`, `??=`) la traduce `build.target` en `vite.config.ts`.
 *   - Las FUNCIONES que el WebView no trae no las puede traducir nadie: o se
 *     parchean aquí, o el aparato revienta al llamarlas.
 *
 * Y el `minSdkVersion` del APK no decide ninguno de los dos: dice en qué
 * Android se INSTALA, no qué WebView tiene ese Android. Se actualiza por Play
 * Store aparte del sistema, así que dos móviles con la misma versión de Android
 * pueden ejecutar cosas muy distintas.
 */

/**
 * `Object.hasOwn` — Chrome 93, septiembre de 2021.
 *
 * No lo usa nuestro código: lo usa `es-toolkit`, que entra como dependencia de
 * WalletConnect. Sin el parche, la librería de un tercero decide desde qué
 * móvil funciona la app, y además falla en el peor sitio: no al arrancar —eso
 * se vería a la primera— sino al conectar una wallet.
 */
if (!Object.hasOwn) {
  Object.defineProperty(Object, 'hasOwn', {
    value: (objeto: object, clave: PropertyKey): boolean =>
      Object.prototype.hasOwnProperty.call(objeto, clave),
    configurable: true,
    writable: true,
  });
}

/**
 * `crypto.randomUUID` — Chrome 92, julio de 2021.
 *
 * El llavero le pone con él un nombre interno a cada wallet. Sin él, «Crear una
 * wallet» y «Traer la mía» acababan en «no se pudo guardar», que en un móvil
 * viejo es no poder entrar en la app. No es una clave ni sale de una: es la
 * etiqueta con la que se encuentra la wallet en su lista, y sale del mismo
 * generador del sistema (UUID versión 4, RFC 9562).
 */
if (typeof crypto !== 'undefined' && !crypto.randomUUID) {
  Object.defineProperty(crypto, 'randomUUID', {
    value: (): string => {
      const b = crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6]! & 0x0f) | 0x40;
      b[8] = (b[8]! & 0x3f) | 0x80;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
    configurable: true,
    writable: true,
  });
}

/**
 * `AbortSignal.timeout` — Chrome 103, junio de 2022.
 *
 * Es el «si no contesta en tantos segundos, déjalo» de casi todo lo que la app
 * le pregunta a la red. Sin él no es que espere de más: la llamada revienta
 * antes de salir, y el mercado se quedaba en «sin comprobar».
 */
if (typeof AbortSignal !== 'undefined' && !AbortSignal.timeout) {
  Object.defineProperty(AbortSignal, 'timeout', {
    value: (ms: number): AbortSignal => {
      const c = new AbortController();
      setTimeout(() => c.abort(), ms);
      return c.signal;
    },
    configurable: true,
    writable: true,
  });
}
